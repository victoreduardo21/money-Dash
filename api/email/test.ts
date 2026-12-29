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
} from './_shared.js';

export default async function handler(req: any, res: any) {
  if (applyCors(req, res, 'POST,OPTIONS')) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const body = parseRequestBody(req);
  const { email, name, language } = body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const isPT = language !== 'en-US';

  try {
    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({ success: false, error: isPT ? 'E-mail inválido.' : 'Invalid email.' });
    }

    const clientIp = getClientIp(req);
    if (!checkRateLimit(`test:${clientIp}`, 5, 10 * 60 * 1000)) {
      return res.status(429).json({
        success: false,
        error: isPT ? 'Aguarde antes de enviar outro teste.' : 'Please wait before sending another test.',
      });
    }

    const mail = createMailTransporter();
    if (!mail) {
      return res.status(400).json({
        success: false,
        configured: false,
        error: isPT
          ? 'SMTP não configurado. Defina SMTP_HOST, SMTP_USER e SMTP_PASS nas variáveis de ambiente do servidor.'
          : 'SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in environment variables.',
      });
    }

    const safeName = escapeHtml(name ? String(name).trim().slice(0, 80) : isPT ? 'Usuário' : 'User');
    const html = buildEmailLayout(
      isPT ? 'Teste de Envio SMTP' : 'SMTP Delivery Test',
      isPT
        ? `<p style="margin:0 0 12px;">Olá, <strong>${safeName}</strong>!</p>
           <p style="margin:0;">O servidor de e-mail SMTP do seu <strong>Money Dashs</strong> está funcionando corretamente. Agora você pode receber tokens de validação e lembretes de contas perto do vencimento.</p>`
        : `<p style="margin:0 0 12px;">Hello, <strong>${safeName}</strong>!</p>
           <p style="margin:0;">Your <strong>Money Dashs</strong> SMTP mail server is working properly. You can now receive verification tokens and upcoming bill reminders.</p>`,
      'Money Dashs • GTS - Global Tech Software'
    );

    await mail.transporter.sendMail({
      from: mail.from,
      to: normalizedEmail,
      subject: isPT ? 'Teste de E-mail — Money Dashs' : 'Email Test — Money Dashs',
      text: isPT
        ? 'Seu servidor SMTP do Money Dashs está configurado e funcionando corretamente.'
        : 'Your Money Dashs SMTP server is configured and working properly.',
      html,
    });

    return res.status(200).json({
      success: true,
      message: isPT ? 'E-mail de teste enviado com sucesso!' : 'Test email sent successfully!',
    });
  } catch (err: any) {
    console.error('[API /api/email/test] Error:', err?.code, err?.responseCode, err?.message || err);
    return res.status(500).json({
      success: false,
      error: formatSmtpError(
        err,
        isPT,
        isPT ? 'Falha ao enviar e-mail de teste. Verifique as configurações SMTP.' : 'Failed to send test email. Check SMTP settings.'
      ),
    });
  }
}
