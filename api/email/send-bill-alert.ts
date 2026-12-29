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
  const { email, name, items, language } = body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const isPT = language !== 'en-US';

  try {
    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({ success: false, error: 'E-mail inválido.' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Nenhum alerta informado.' });
    }

    const clientIp = getClientIp(req);
    if (
      !checkRateLimit(`ip:${clientIp}`, 15, 15 * 60 * 1000) ||
      !checkRateLimit(`alert:${normalizedEmail}`, 6, 60 * 60 * 1000)
    ) {
      return res.status(429).json({ success: false, error: 'Limite de envio de alertas atingido. Tente mais tarde.' });
    }

    const mail = createMailTransporter();
    if (!mail) {
      return res.status(400).json({
        success: false,
        configured: false,
        error: isPT ? 'SMTP não configurado no servidor.' : 'SMTP is not configured on the server.',
      });
    }

    const safeItems = items.slice(0, 30).map((it: any) => ({
      title: escapeHtml(String(it?.title || 'Conta').slice(0, 120)),
      dueDate: escapeHtml(String(it?.dueDate || '').slice(0, 20)),
      daysLeft: Number.isFinite(Number(it?.daysLeft)) ? Number(it.daysLeft) : 0,
      amountLabel: escapeHtml(String(it?.amountLabel || '').slice(0, 40)),
    }));

    const rowsHtml = safeItems
      .map((it) => {
        const badgeColor = it.daysLeft < 0 ? '#dc2626' : it.daysLeft === 0 ? '#d97706' : '#2563eb';
        const statusLabel =
          it.daysLeft < 0
            ? isPT ? 'Atrasado' : 'Overdue'
            : it.daysLeft === 0
              ? isPT ? 'Vence hoje' : 'Due today'
              : isPT ? `Em ${it.daysLeft} dia(s)` : `In ${it.daysLeft} day(s)`;
        return `<tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a;">${it.title}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:#475569;white-space:nowrap;">${it.dueDate}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;color:${badgeColor};font-weight:700;white-space:nowrap;">${statusLabel}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0f172a;white-space:nowrap;">${it.amountLabel || '-'}</td>
        </tr>`;
      })
      .join('');

    const safeName = escapeHtml(name ? String(name).trim().slice(0, 80) : isPT ? 'Usuário' : 'User');
    const bodyHtml = isPT
      ? `<p style="margin:0 0 12px;">Olá, <strong>${safeName}</strong>,</p>
         <p style="margin:0 0 16px;">Identificamos <strong>${safeItems.length}</strong> conta(s) ou compromisso(s) próximos do vencimento no seu Money Dashs:</p>
         <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;font-size:13px;">
           <thead>
             <tr style="background:#f8fafc;">
               <th align="left" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Descrição</th>
               <th align="left" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Data</th>
               <th align="left" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Prazo</th>
               <th align="right" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Valor</th>
             </tr>
           </thead>
           <tbody>${rowsHtml}</tbody>
         </table>`
      : `<p style="margin:0 0 12px;">Hello, <strong>${safeName}</strong>,</p>
         <p style="margin:0 0 16px;">We found <strong>${safeItems.length}</strong> upcoming bill(s) or reminder(s) in your Money Dashs:</p>
         <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;font-size:13px;">
           <thead>
             <tr style="background:#f8fafc;">
               <th align="left" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Item</th>
               <th align="left" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Date</th>
               <th align="left" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Status</th>
               <th align="right" style="padding:10px 12px;color:#475569;font-size:11px;text-transform:uppercase;">Amount</th>
             </tr>
           </thead>
           <tbody>${rowsHtml}</tbody>
         </table>`;

    const html = buildEmailLayout(
      isPT ? 'Lembrete de Contas a Vencer' : 'Upcoming Bills Reminder',
      bodyHtml,
      isPT
        ? 'Você recebeu este e-mail porque ativou os alertas de vencimento no Money Dashs.'
        : 'You received this email because bill reminders are enabled in Money Dashs.'
    );

    await mail.transporter.sendMail({
      from: mail.from,
      to: normalizedEmail,
      subject: isPT
        ? `Money Dashs: ${safeItems.length} conta(s) perto do vencimento`
        : `Money Dashs: ${safeItems.length} upcoming bill(s)`,
      text: safeItems
        .map((i) => `- ${i.title} (${i.dueDate}) ${i.amountLabel || ''}`.trim())
        .join('\n'),
      html,
    });

    return res.status(200).json({ success: true, sentCount: safeItems.length });
  } catch (err: any) {
    console.error('[API /api/email/send-bill-alert] Error:', err?.code, err?.responseCode, err?.message || err);
    return res.status(500).json({
      success: false,
      error: formatSmtpError(
        err,
        isPT,
        isPT ? 'Falha ao enviar alerta de vencimento por e-mail.' : 'Failed to send bill alert email.'
      ),
    });
  }
}
