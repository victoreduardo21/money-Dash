import crypto from 'crypto';
import nodemailer from 'nodemailer';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 45 * 1000;

export interface VerificationRecord {
  hash: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

export const verificationStore = new Map<string, VerificationRecord>();
const emailRateLimitStore = new Map<string, number[]>();
export const recentNotificationEmails = new Map<string, number>();

export function applyCors(req: any, res: any, methods = 'GET,POST,OPTIONS'): boolean {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return true;
  }
  return false;
}

export function parseRequestBody(req: any): Record<string, any> {
  if (!req || req.body == null) return {};
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === 'object' ? req.body : {};
}

export function stripOuterQuotes(value: string): string {
  let clean = value.trim();
  while (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

export function parseMailFrom(
  rawFrom: string,
  fallbackUser: string
): { display: string; sender: string | { name: string; address: string } } {
  const cleaned = stripOuterQuotes(rawFrom).replace(/\\"/g, '"').trim();
  const angleMatch = cleaned.match(/^(.*?)<\s*([^<>]+?)\s*>$/);

  if (angleMatch) {
    const name = stripOuterQuotes(angleMatch[1]).trim();
    const address = stripOuterQuotes(angleMatch[2]).trim();
    if (EMAIL_REGEX.test(address)) {
      return {
        display: name ? `${name} <${address}>` : address,
        sender: name ? { name, address } : address,
      };
    }
  }

  if (EMAIL_REGEX.test(cleaned)) {
    return { display: cleaned, sender: cleaned };
  }

  if (EMAIL_REGEX.test(fallbackUser)) {
    return {
      display: `Money Dashs <${fallbackUser}>`,
      sender: { name: 'Money Dashs', address: fallbackUser },
    };
  }

  return { display: cleaned, sender: cleaned };
}

export function getSmtpConfig() {
  const host = stripOuterQuotes(process.env.SMTP_HOST || '');
  const port = parseInt(stripOuterQuotes(process.env.SMTP_PORT || '465'), 10);
  const secureEnv = stripOuterQuotes(process.env.SMTP_SECURE || '');
  const secure = secureEnv
    ? secureEnv.toLowerCase() === 'true'
    : port === 465;
  const user = stripOuterQuotes(process.env.SMTP_USER || '');
  const pass = stripOuterQuotes(process.env.SMTP_PASS || '');
  const rawFrom = process.env.SMTP_FROM || (user ? `Money Dashs <${user}>` : '');
  const parsedFrom = parseMailFrom(rawFrom, user);

  const missing: string[] = [];
  if (!host) missing.push('SMTP_HOST');
  if (!user) missing.push('SMTP_USER');
  if (!pass) missing.push('SMTP_PASS');

  return {
    configured: missing.length === 0,
    host,
    port: Number.isFinite(port) && port > 0 ? port : 465,
    secure,
    user,
    pass,
    from: parsedFrom.display,
    fromSender: parsedFrom.sender,
    missing,
  };
}

export function createMailTransporter() {
  const cfg = getSmtpConfig();
  if (!cfg.configured) return null;
  return {
    transporter: nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    }),
    from: cfg.fromSender,
  };
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getOtpSecret(): string {
  return (
    stripOuterQuotes(process.env.OTP_SECRET || '') ||
    stripOuterQuotes(process.env.SMTP_PASS || '') ||
    stripOuterQuotes(process.env.SMTP_USER || '')
  );
}

export function hashVerificationCode(email: string, code: string, expiresAt?: number): string {
  const normalizedEmail = email.toLowerCase().trim();
  const secret = getOtpSecret();
  if (expiresAt != null && secret) {
    return crypto
      .createHmac('sha256', secret)
      .update(`${normalizedEmail}:${code}:${expiresAt}`)
      .digest('hex');
  }
  return crypto
    .createHash('sha256')
    .update(`${normalizedEmail}:${code}`)
    .digest('hex');
}

export function safeHexEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function createVerificationToken(email: string, code: string, expiresAt: number, sentAt: number): string | null {
  const secret = getOtpSecret();
  if (!secret) return null;
  const normalizedEmail = email.toLowerCase().trim();
  const payload = {
    e: normalizedEmail,
    x: expiresAt,
    s: sentAt,
    h: hashVerificationCode(normalizedEmail, code, expiresAt),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

export function verifyVerificationToken(
  token: string,
  email: string,
  code: string
): { valid: boolean; reason?: 'invalid_token' | 'expired' | 'wrong_code' } {
  const secret = getOtpSecret();
  if (!secret || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'invalid_token' };
  }
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) {
    return { valid: false, reason: 'invalid_token' };
  }
  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('hex');
  if (!safeHexEqual(sig, expectedSig)) {
    return { valid: false, reason: 'invalid_token' };
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    const normalizedEmail = email.toLowerCase().trim();
    if (!payload || payload.e !== normalizedEmail || typeof payload.x !== 'number' || typeof payload.h !== 'string') {
      return { valid: false, reason: 'invalid_token' };
    }
    if (payload.x < Date.now()) {
      return { valid: false, reason: 'expired' };
    }
    const candidateHash = hashVerificationCode(normalizedEmail, code, payload.x);
    if (!safeHexEqual(candidateHash, payload.h)) {
      return { valid: false, reason: 'wrong_code' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'invalid_token' };
  }
}

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const prev = emailRateLimitStore.get(key) || [];
  const valid = prev.filter((ts) => now - ts < windowMs);
  if (valid.length >= maxRequests) {
    emailRateLimitStore.set(key, valid);
    return false;
  }
  valid.push(now);
  emailRateLimitStore.set(key, valid);
  return true;
}

export function cleanupVerificationStore() {
  const now = Date.now();
  for (const [key, rec] of verificationStore.entries()) {
    if (rec.expiresAt < now) verificationStore.delete(key);
  }
}

export function getClientIp(req: any): string {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return String(req?.ip || req?.socket?.remoteAddress || 'unknown');
}

export function formatSmtpError(err: any, isPT: boolean, fallback: string): string {
  const code = String(err?.code || '');
  const responseCode = Number(err?.responseCode || 0);
  if (code === 'EAUTH' || responseCode === 535 || responseCode === 534) {
    return isPT
      ? 'Falha de autenticação SMTP. Verifique SMTP_USER e SMTP_PASS (senha de app do Gmail) no servidor.'
      : 'SMTP authentication failed. Check SMTP_USER and SMTP_PASS (Gmail app password).';
  }
  if (code === 'ETIMEDOUT' || code === 'ECONNECTION' || code === 'ESOCKET' || code === 'ECONNREFUSED') {
    return isPT
      ? 'Não foi possível conectar ao servidor SMTP. Verifique SMTP_HOST, SMTP_PORT e SMTP_SECURE.'
      : 'Could not connect to the SMTP server. Check SMTP_HOST, SMTP_PORT, and SMTP_SECURE.';
  }
  if (code === 'ENOTFOUND') {
    return isPT
      ? 'Servidor SMTP não encontrado. Confira o valor de SMTP_HOST.'
      : 'SMTP host not found. Check SMTP_HOST.';
  }
  if (responseCode === 550 || responseCode === 553) {
    return isPT
      ? 'Endereço de e-mail rejeitado pelo servidor SMTP. Confira se o e-mail está digitado corretamente.'
      : 'Email address rejected by SMTP server. Please check for typos.';
  }
  return fallback;
}

export function buildEmailLayout(title: string, bodyHtml: string, footerText: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background-color:#0f172a;padding:24px 28px;">
              <div style="color:#ffffff;font-size:18px;font-weight:800;letter-spacing:-0.02em;">Money Dashs</div>
              <div style="color:#94a3b8;font-size:12px;margin-top:4px;">${escapeHtml(title)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;color:#1e293b;font-size:14px;line-height:1.6;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;padding:16px 28px;border-top:1px solid #e2e8f0;color:#64748b;font-size:11px;line-height:1.5;">
              ${escapeHtml(footerText)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
