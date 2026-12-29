import crypto from 'crypto';
import {
  EMAIL_REGEX,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  applyCors,
  buildEmailLayout,
  checkRateLimit,
  cleanupVerificationStore,
  createMailTransporter,
  createVerificationToken,
  escapeHtml,
  formatSmtpError,
  getClientIp,
  hashVerificationCode,
  parseRequestBody,
  verificationStore,
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (applyCors(req, res, 'POST,OPTIONS')) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const body = parseRequestBody(req);
  const { email, name, purpose, language } = body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const isPT = language !== 'en-US';

  try {
    cleanupVerificationStore();

    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({
        success: false,
        error: isPT ? 'Endereço de e-mail inválido.' : 'Invalid email address.',
      });
    }

    const clientIp = getClientIp(req);
    if (
      !checkRateLimit(`ip:${clientIp}`, 10, 15 * 60 * 1000) ||
      !checkRateLimit(`verify:${normalizedEmail}`, 5, 15 * 60 * 1000)
    ) {
      return res.status(429).json({
        success: false,
        error: isPT
          ? 'Muitas solicitações. Aguarde alguns minutos antes de tentar novamente.'
          : 'Too many requests. Please wait a few minutes before trying again.',
      });
    }

    const existing = verificationStore.get(normalizedEmail);
    if (existing && Date.now() - existing.sentAt < OTP_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existing.sentAt)) / 1000);
      return res.status(429).json({
        success: false,
        error: isPT
          ? `Aguarde ${waitSec}s para solicitar um novo código.`
          : `Please wait ${waitSec}s before requesting a new code.`,
      });
    }

    const mail = createMailTransporter();
    if (!mail) {
      return res.status(400).json({
        success: false,
        configured: false,
        error: isPT
          ? 'Servidor SMTP não configurado. Defina SMTP_HOST, SMTP_USER e SMTP_PASS nas variáveis de ambiente do servidor.'
          : 'SMTP server is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in environment variables.',
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();
    const expiresAt = now + OTP_TTL_MS;
    const hash = hashVerificationCode(normalizedEmail, code);

    verificationStore.set(normalizedEmail, {
      hash,
      expiresAt,
      attempts: 0,
      sentAt: now,
    });

    const verificationToken = createVerificationToken(normalizedEmail, code, expiresAt, now);

    const safeName = escapeHtml(name ? String(name).trim().slice(0, 80) : isPT ? 'Usuário' : 'User');
    const safePurpose = escapeHtml(
      purpose
        ? String(purpose).trim().slice(0, 120)
        : isPT
          ? 'validação de e-mail e segurança da conta'
          : 'email validation and account security'
    );

    const subject = isPT
      ? `Seu código de verificação Money Dashs: ${code}`
      : `Your Money Dashs verification code: ${code}`;

    const bodyHtml = isPT
      ? `<p style="margin:0 0 12px;">Olá, <strong>${safeName}</strong>,</p>
         <p style="margin:0 0 16px;">Use o token abaixo para concluir a <strong>${safePurpose}</strong>:</p>
         <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:20px;text-align:center;margin:20px 0;">
           <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.25em;color:#0f172a;">${code}</span>
         </div>
         <p style="margin:0 0 8px;color:#475569;font-size:13px;">Este código expira em <strong>10 minutos</strong> e não deve ser compartilhado com ninguém.</p>
         <p style="margin:0;color:#64748b;font-size:12px;">Se você não solicitou este código, ignore este e-mail com segurança.</p>`
      : `<p style="margin:0 0 12px;">Hello, <strong>${safeName}</strong>,</p>
         <p style="margin:0 0 16px;">Use the verification token below to complete <strong>${safePurpose}</strong>:</p>
         <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:20px;text-align:center;margin:20px 0;">
           <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:800;letter-spacing:0.25em;color:#0f172a;">${code}</span>
         </div>
         <p style="margin:0 0 8px;color:#475569;font-size:13px;">This code expires in <strong>10 minutes</strong>. Do not share it with anyone.</p>
         <p style="margin:0;color:#64748b;font-size:12px;">If you did not request this code, you can safely ignore this email.</p>`;

    const html = buildEmailLayout(
      isPT ? 'Código de Verificação (Token)' : 'Verification Token',
      bodyHtml,
      isPT
        ? 'Mensagem automática enviada pelo sistema Money Dashs (GTS - Global Tech Software).'
        : 'Automated message sent by Money Dashs (GTS - Global Tech Software).'
    );

    await mail.transporter.sendMail({
      from: mail.from,
      to: normalizedEmail,
      subject,
      text: isPT
        ? `Olá, ${name || 'Usuário'}. Seu código de verificação Money Dashs é: ${code} (válido por 10 minutos).`
        : `Hello, ${name || 'User'}. Your Money Dashs verification code is: ${code} (valid for 10 minutes).`,
      html,
    });

    return res.status(200).json({
      success: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      verificationToken: verificationToken || undefined,
      message: isPT
        ? 'Código de verificação enviado para o seu e-mail.'
        : 'Verification code sent to your email.',
    });
  } catch (err: any) {
    verificationStore.delete(normalizedEmail);
    console.error('[API /api/email/send-verification] Error:', err?.code, err?.responseCode, err?.message || err);
    return res.status(500).json({
      success: false,
      error: formatSmtpError(
        err,
        isPT,
        isPT
          ? 'Falha ao enviar e-mail via SMTP. Verifique as credenciais e tente novamente.'
          : 'Failed to send email via SMTP. Check credentials and try again.'
      ),
    });
  }
}
