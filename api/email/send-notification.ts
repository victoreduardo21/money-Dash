import crypto from 'crypto';
import {
  EMAIL_REGEX,
  applyCors,
  buildEmailLayout,
  checkRateLimit,
  createMailTransporter,
  escapeHtml,
  formatSmtpError,
  getClientIp,
  parseRequestBody,
  recentNotificationEmails,
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (applyCors(req, res, 'POST,OPTIONS')) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const body = parseRequestBody(req);
  const { email, name, title, message, language } = body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanTitle = String(title || '').trim().slice(0, 140);
  const cleanMessage = String(message || '').trim().slice(0, 2000);
  const isPT = language !== 'en-US';

  try {
    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({ success: false, error: isPT ? 'E-mail inválido.' : 'Invalid email.' });
    }
    if (!cleanTitle || !cleanMessage) {
      return res.status(400).json({
        success: false,
        error: isPT ? 'Título e mensagem são obrigatórios.' : 'Title and message are required.',
      });
    }

    const dedupKey = crypto
      .createHash('sha256')
      .update(`${normalizedEmail}|${cleanTitle}|${cleanMessage}`)
      .digest('hex');
    const now = Date.now();
    for (const [k, ts] of recentNotificationEmails.entries()) {
      if (now - ts > 10 * 60 * 1000) recentNotificationEmails.delete(k);
    }
    if (recentNotificationEmails.has(dedupKey)) {
      return res.status(200).json({ success: true, deduplicated: true });
    }

    const clientIp = getClientIp(req);
    if (
      !checkRateLimit(`ip:${clientIp}`, 100, 15 * 60 * 1000) ||
      !checkRateLimit(`notif:${normalizedEmail}`, 20, 60 * 60 * 1000)
    ) {
      return res.status(429).json({
        success: false,
        error: isPT ? 'Limite de envio de notificações atingido.' : 'Notification rate limit exceeded.',
      });
    }

    const mail = createMailTransporter();
    if (!mail) {
      return res.status(400).json({
        success: false,
        configured: false,
        error: isPT ? 'SMTP não configurado no servidor.' : 'SMTP is not configured on the server.',
      });
    }

    const safeName = escapeHtml(name ? String(name).trim().slice(0, 80) : isPT ? 'Usuário' : 'User');
    const safeTitle = escapeHtml(cleanTitle);
    const safeMessageHtml = escapeHtml(cleanMessage).replace(/\r?\n/g, '<br />');

    const html = buildEmailLayout(
      isPT ? 'Notificação do Sistema' : 'System Notification',
      `<p style="margin:0 0 12px;">${isPT ? 'Olá' : 'Hello'}, <strong>${safeName}</strong>,</p>
       <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:10px;padding:16px 18px;margin:16px 0;">
         <div style="font-size:15px;font-weight:700;color:#0f172a;margin-bottom:6px;">${safeTitle}</div>
         <div style="font-size:14px;color:#334155;line-height:1.6;">${safeMessageHtml}</div>
       </div>
       <p style="margin:0;color:#64748b;font-size:12px;">${isPT ? 'Você também recebeu este aviso nas notificações do app Money Dashs.' : 'You also received this alert in the Money Dashs app.'}</p>`,
      isPT
        ? 'Notificação enviada automaticamente pelo Money Dashs (GTS - Global Tech Software).'
        : 'Automated notification sent by Money Dashs (GTS - Global Tech Software).'
    );

    await mail.transporter.sendMail({
      from: mail.from,
      to: normalizedEmail,
      subject: `Money Dashs: ${cleanTitle}`,
      text: `${cleanTitle}\n\n${cleanMessage}`,
      html,
    });

    recentNotificationEmails.set(dedupKey, now);
    return res.status(200).json({ success: true });
  } catch (err: any) {
    console.error('[API /api/email/send-notification] Error:', err?.code, err?.responseCode, err?.message || err);
    return res.status(500).json({
      success: false,
      error: formatSmtpError(
        err,
        isPT,
        isPT ? 'Falha ao enviar notificação por e-mail.' : 'Failed to send notification email.'
      ),
    });
  }
}
