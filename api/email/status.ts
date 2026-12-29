import { applyCors, getSmtpConfig } from './_shared.js';

export default function handler(req: any, res: any) {
  if (applyCors(req, res, 'GET,OPTIONS')) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cfg = getSmtpConfig();
  return res.status(200).json({
    configured: cfg.configured,
    host: cfg.configured ? cfg.host : null,
    from: cfg.configured ? cfg.from : null,
    missingEnvVars: cfg.missing,
  });
}
