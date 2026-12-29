import {
  EMAIL_REGEX,
  OTP_MAX_ATTEMPTS,
  applyCors,
  cleanupVerificationStore,
  hashVerificationCode,
  parseRequestBody,
  safeHexEqual,
  verificationStore,
  verifyVerificationToken,
} from './_shared.js';

export default function handler(req: any, res: any) {
  if (applyCors(req, res, 'POST,OPTIONS')) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  cleanupVerificationStore();
  const body = parseRequestBody(req);
  const { email, code, verificationToken, language } = body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedCode = String(code || '').replace(/\D/g, '');
  const isPT = language !== 'en-US';

  if (!EMAIL_REGEX.test(normalizedEmail) || normalizedCode.length !== 6) {
    return res.status(400).json({
      success: false,
      error: isPT ? 'Informe um e-mail válido e o código de 6 dígitos.' : 'Provide a valid email and 6-digit code.',
    });
  }

  const record = verificationStore.get(normalizedEmail);
  if (record && record.attempts >= OTP_MAX_ATTEMPTS) {
    verificationStore.delete(normalizedEmail);
    return res.status(429).json({
      success: false,
      error: isPT ? 'Limite de tentativas excedido. Solicite um novo código.' : 'Maximum attempts exceeded. Request a new code.',
    });
  }

  // Prefer stateless HMAC verification token (works across serverless instances)
  if (typeof verificationToken === 'string' && verificationToken.includes('.')) {
    const check = verifyVerificationToken(verificationToken, normalizedEmail, normalizedCode);
    if (check.valid) {
      verificationStore.delete(normalizedEmail);
      return res.status(200).json({
        success: true,
        verified: true,
        verifiedAt: new Date().toISOString(),
        message: isPT ? 'E-mail validado com sucesso!' : 'Email verified successfully!',
      });
    }
    if (check.reason === 'expired') {
      verificationStore.delete(normalizedEmail);
      return res.status(400).json({
        success: false,
        error: isPT ? 'Código expirado. Solicite um novo token.' : 'Code expired. Request a new token.',
      });
    }
    if (check.reason === 'wrong_code') {
      if (record) {
        record.attempts += 1;
        verificationStore.set(normalizedEmail, record);
        return res.status(400).json({
          success: false,
          error: isPT
            ? `Código inválido. Restam ${Math.max(0, OTP_MAX_ATTEMPTS - record.attempts)} tentativa(s).`
            : `Invalid code. ${Math.max(0, OTP_MAX_ATTEMPTS - record.attempts)} attempt(s) remaining.`,
        });
      }
      return res.status(400).json({
        success: false,
        error: isPT ? 'Código inválido. Confira os 6 dígitos e tente novamente.' : 'Invalid code. Check the 6 digits and try again.',
      });
    }
  }

  // Fallback to in-memory store
  if (!record || record.expiresAt < Date.now()) {
    verificationStore.delete(normalizedEmail);
    return res.status(400).json({
      success: false,
      error: isPT ? 'Código expirado ou inexistente. Solicite um novo token.' : 'Code expired or not found. Request a new token.',
    });
  }

  const candidateHash = hashVerificationCode(normalizedEmail, normalizedCode);
  if (!safeHexEqual(candidateHash, record.hash)) {
    record.attempts += 1;
    verificationStore.set(normalizedEmail, record);
    return res.status(400).json({
      success: false,
      error: isPT
        ? `Código inválido. Restam ${Math.max(0, OTP_MAX_ATTEMPTS - record.attempts)} tentativa(s).`
        : `Invalid code. ${Math.max(0, OTP_MAX_ATTEMPTS - record.attempts)} attempt(s) remaining.`,
    });
  }

  verificationStore.delete(normalizedEmail);
  return res.status(200).json({
    success: true,
    verified: true,
    verifiedAt: new Date().toISOString(),
    message: isPT ? 'E-mail validado com sucesso!' : 'Email verified successfully!',
  });
}
