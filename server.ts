import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { PluggyClient } from 'pluggy-sdk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local .env / .env.local if present without overriding existing environment variables
for (const envFile of ['.env.local', '.env']) {
  const envPath = path.join(__dirname, envFile);
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
    } catch {
      // ignore unreadable .env file
    }
  }
}

const app = express();
app.use(express.json());

const PORT = parseInt(process.env.PORT || '3000', 10);

// Pluggy Client initialization
const PLUGGY_CLIENT_ID = process.env.PLUGGY_CLIENT_ID || 'a4a26fd8-a803-4985-be8d-f56a0f3aa868';
const PLUGGY_CLIENT_SECRET = process.env.PLUGGY_CLIENT_SECRET || 'rtJpjYaHbOIvpU64J8AfoAtu17471qQN_hiOoppefRk';

let pluggyClient: PluggyClient | null = null;
try {
  pluggyClient = new PluggyClient({
    clientId: PLUGGY_CLIENT_ID,
    clientSecret: PLUGGY_CLIENT_SECRET,
  });
} catch (err) {
  console.error('[Pluggy] Failed to initialize PluggyClient:', err);
}

// In-memory cache for recent webhook events
const recentWebhookEvents: any[] = [];

// Helper: Synchronize an item's real accounts & transactions directly from Pluggy
async function syncPluggyItem(itemId: string, userId?: string) {
  if (!pluggyClient) {
    pluggyClient = new PluggyClient({
      clientId: PLUGGY_CLIENT_ID,
      clientSecret: PLUGGY_CLIENT_SECRET,
    });
  }

  // 1. Fetch Item details (Bank Name, status)
  let itemData: any = null;
  try {
    itemData = await pluggyClient.fetchItem(itemId);
  } catch (e: any) {
    console.warn(`[Pluggy Sync] fetchItem(${itemId}) warning:`, e.message);
  }

  const connector = itemData?.connector || null;
  const bankName = connector?.name || 'Banco Conectado';

  // 2. Fetch all real accounts for this item
  const accountsResponse = await pluggyClient.fetchAccounts(itemId);
  const rawAccounts: any[] = accountsResponse.results || [];

  const accounts: any[] = [];
  const allTransactions: any[] = [];

  for (const acc of rawAccounts) {
    const isCreditCard = acc.type === 'CREDIT';
    const isInvestment = String(acc.type) === 'INVESTMENT';

    const accountObj = {
      id: acc.id,
      itemId: acc.itemId,
      type: isCreditCard ? 'CREDIT' : isInvestment ? 'INVESTMENT' : 'BANK',
      subtype: acc.subtype || (isCreditCard ? 'CREDIT_CARD' : isInvestment ? 'INVESTMENT_ACCOUNT' : 'CHECKING_ACCOUNT'),
      name: acc.name || `${bankName} ${isCreditCard ? 'Cartão' : 'Conta'}`,
      balance: Math.round(Number(acc.balance || 0) * 100) / 100, // REAL BANK BALANCE
      currencyCode: acc.currencyCode || 'BRL',
      bankName: acc.bankData?.institutionName || (acc.bankData as any)?.name || bankName,
      accountNumber: acc.number || '••••',
      agency: (acc as any).agency || undefined,
      creditLimit: acc.creditData?.creditLimit ? Number(acc.creditData.creditLimit) : undefined,
      availableCreditLimit: acc.creditData?.availableCreditLimit ? Number(acc.creditData.availableCreditLimit) : undefined,
      userId: userId || undefined,
      color: connector?.primaryColor || '#4F46E5',
      autoSyncTransactions: true,
      updatedAt: new Date().toISOString(),
    };
    accounts.push(accountObj);

    // 3. Fetch real transactions for this account
    try {
      const txResponse = await pluggyClient.fetchTransactions(acc.id, {
        pageSize: 100,
      });

      const rawTxs = txResponse.results || [];
      for (const tx of rawTxs) {
        const rawAmt = Number(tx.amount) || 0;
        const isCredit = tx.type === 'CREDIT' || (tx.type !== 'DEBIT' && rawAmt > 0);
        const positiveAmount = Math.round(Math.abs(rawAmt) * 100) / 100;

        let formattedDate = new Date().toISOString().split('T')[0];
        if (tx.date) {
          try {
            formattedDate = new Date(tx.date).toISOString().split('T')[0];
          } catch (e) {
            // fallback
          }
        }

        allTransactions.push({
          id: tx.id,
          accountId: acc.id,
          itemId: acc.itemId,
          bankName: accountObj.bankName,
          description: (tx.description || tx.descriptionRaw || 'Movimentação Bancária').trim(),
          amount: positiveAmount,
          date: formattedDate,
          category: tx.category || (isCredit ? 'Receita Bancária' : 'Despesa Bancária'),
          type: isCredit ? 'CREDIT' : 'DEBIT',
          status: tx.status || 'POSTED',
          userId: userId || undefined,
          imported: false,
        });
      }
    } catch (txErr: any) {
      console.warn(`[Pluggy Sync] fetchTransactions for account ${acc.id} error:`, txErr.message);
    }
  }

  return { itemData, bankName, accounts, transactions: allTransactions };
}

// 1. Generate Connect Token for the Pluggy Connect Widget
app.post('/api/connect-token', async (req, res) => {
  try {
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }

    const { clientUserId, webhookUrl } = req.body || {};
    const connectToken = await pluggyClient.createConnectToken(undefined, {
      clientUserId: clientUserId || undefined,
      webhookUrl: webhookUrl || undefined,
    });

    return res.json({
      success: true,
      accessToken: connectToken.accessToken,
    });
  } catch (error: any) {
    console.error('[API /api/connect-token] Error:', error.message || error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Falha ao gerar Connect Token na Pluggy',
    });
  }
});

// Alias endpoint for /api/pluggy/connect-token
app.post('/api/pluggy/connect-token', async (req, res) => {
  try {
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }

    const { clientUserId } = req.body || {};
    const connectToken = await pluggyClient.createConnectToken(undefined, {
      clientUserId: clientUserId || undefined,
    });

    return res.json({
      success: true,
      accessToken: connectToken.accessToken,
    });
  } catch (error: any) {
    console.error('[API /api/pluggy/connect-token] Error:', error.message || error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Falha ao gerar Connect Token',
    });
  }
});

// 2. Sync an Item (Fetch real bank accounts & real transactions)
app.post('/api/pluggy/sync', async (req, res) => {
  try {
    const { itemId, userId } = req.body;
    if (!itemId) {
      return res.status(400).json({ success: false, error: 'itemId é obrigatório' });
    }

    const result = await syncPluggyItem(itemId, userId);
    if (!result) {
      return res.status(500).json({ success: false, error: 'Falha ao inicializar cliente Pluggy' });
    }

    return res.json({
      success: true,
      item: result.itemData,
      bankName: result.bankName,
      accounts: result.accounts,
      transactions: result.transactions,
    });
  } catch (error: any) {
    console.error('[API /api/pluggy/sync] Error:', error.message || error);
    return res.status(500).json({
      success: false,
      error: error.message || 'Falha ao sincronizar contas da Pluggy',
    });
  }
});

// 3. Official Webhooks Handler requested by User (/api/webhooks/pluggy)
async function handleItemCreated(itemId: string) {
  console.log(`[Pluggy Webhook Handler] item/created: ${itemId}`);
  await syncPluggyItem(itemId);
}

async function handleItemUpdated(itemId: string) {
  console.log(`[Pluggy Webhook Handler] item/updated: ${itemId}`);
  await syncPluggyItem(itemId);
}

async function handleItemError(itemId: string, error: any) {
  console.error(`[Pluggy Webhook Handler] item/error: ${itemId}`, error);
}

// POST /api/webhooks/pluggy
app.post('/api/webhooks/pluggy', async (req, res) => {
  const event = req.body || {};

  console.log('Received webhook:', event.event);
  console.log('Event ID:', event.eventId);
  console.log('Item ID:', event.itemId);

  // Store in recent webhook memory
  recentWebhookEvents.unshift({
    event: event.event,
    eventId: event.eventId,
    itemId: event.itemId,
    error: event.error || null,
    receivedAt: new Date().toISOString(),
  });
  if (recentWebhookEvents.length > 30) recentWebhookEvents.pop();

  // IMPORTANT: Return 2XX within 5 seconds as required by Pluggy
  res.status(200).json({ received: true });

  // Process event in background
  try {
    switch (event.event) {
      case 'item/created':
        await handleItemCreated(event.itemId);
        break;
      case 'item/updated':
        await handleItemUpdated(event.itemId);
        break;
      case 'item/error':
        await handleItemError(event.itemId, event.error);
        break;
      case 'transactions/created':
        await handleItemUpdated(event.itemId);
        break;
      default:
        console.log(`[Pluggy Webhook] Received unhandled event: ${event.event}`);
    }
  } catch (bgError: any) {
    console.error('[Pluggy Webhook] Background execution error:', bgError.message || bgError);
  }
});

// GET /api/webhooks/pluggy (Status, testing & health check)
app.get('/api/webhooks/pluggy', (req, res) => {
  res.json({
    status: 'active',
    endpoint: '/api/webhooks/pluggy',
    supportedEvents: ['item/created', 'item/updated', 'item/error', 'transactions/created', 'all'],
    recentEvents: recentWebhookEvents.slice(0, 10),
    timestamp: new Date().toISOString(),
  });
});

// List webhooks registered in Pluggy
app.get('/api/pluggy/webhooks', async (req, res) => {
  try {
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }
    const response = await pluggyClient.fetchWebhooks();
    return res.json({ success: true, webhooks: response.results });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// Register or ensure webhook in Pluggy
app.post('/api/pluggy/webhooks', async (req, res) => {
  try {
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }
    const { url, event = 'all' } = req.body || {};
    const targetUrl = url || 'https://moneydashs.com/api/webhooks/pluggy';

    const existing = await pluggyClient.fetchWebhooks();
    const match = existing.results.find(w => w.url === targetUrl && w.event === event);
    if (match) {
      return res.json({ success: true, message: 'Webhook já cadastrado', webhook: match });
    }

    const newWebhook = await pluggyClient.createWebhook(event as any, targetUrl);
    return res.json({ success: true, message: 'Webhook cadastrado com sucesso', webhook: newWebhook });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// Delete webhook
app.delete('/api/pluggy/webhooks/:id', async (req, res) => {
  try {
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }
    await pluggyClient.deleteWebhook(req.params.id);
    return res.json({ success: true, message: 'Webhook removido' });
  } catch (error: any) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// 4. List Connectors (Brazilian Banks)
app.get('/api/pluggy/connectors', async (req, res) => {
  try {
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }

    const { name, sandbox } = req.query;
    const response = await pluggyClient.fetchConnectors({
      name: name ? String(name) : undefined,
      sandbox: sandbox === 'true',
    });

    return res.json({
      success: true,
      connectors: response.results,
    });
  } catch (error: any) {
    console.error('[API /api/pluggy/connectors] Error:', error.message);
    return res.status(500).json({
      success: false,
      error: error.message || 'Falha ao buscar conectores',
    });
  }
});

// 5. Delete an item / bank connection
app.delete('/api/pluggy/item/:itemId', async (req, res) => {
  try {
    const { itemId } = req.params;
    if (!pluggyClient) {
      pluggyClient = new PluggyClient({
        clientId: PLUGGY_CLIENT_ID,
        clientSecret: PLUGGY_CLIENT_SECRET,
      });
    }

    await pluggyClient.deleteItem(itemId);
    return res.json({ success: true, message: 'Item desconectado na Pluggy' });
  } catch (error: any) {
    console.error('[API DELETE /api/pluggy/item] Error:', error.message);
    return res.status(500).json({ success: false, error: error.message });
  }
});

// ============================================================================
// SMTP EMAIL SERVICE, TOKEN VERIFICATION & BILL REMINDER ROUTES
// All credentials come strictly from process.env (never hardcoded).
// ============================================================================

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 45 * 1000;

interface VerificationRecord {
  hash: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

const verificationStore = new Map<string, VerificationRecord>();
const emailRateLimitStore = new Map<string, number[]>();

function stripOuterQuotes(value: string): string {
  let clean = value.trim();
  while (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

function parseMailFrom(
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

function getSmtpConfig() {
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

function createMailTransporter() {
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

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOtpSecret(): string {
  return (
    stripOuterQuotes(process.env.OTP_SECRET || '') ||
    stripOuterQuotes(process.env.SMTP_PASS || '') ||
    stripOuterQuotes(process.env.SMTP_USER || '')
  );
}

function hashVerificationCode(email: string, code: string, expiresAt?: number): string {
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

function safeHexEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function createVerificationToken(email: string, code: string, expiresAt: number, sentAt: number): string | null {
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

function verifyVerificationToken(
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

function formatSmtpError(err: any, isPT: boolean, fallback: string): string {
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

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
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

function cleanupVerificationStore() {
  const now = Date.now();
  for (const [key, rec] of verificationStore.entries()) {
    if (rec.expiresAt < now) verificationStore.delete(key);
  }
}

function buildEmailLayout(title: string, bodyHtml: string, footerText: string): string {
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

// 1. Check SMTP configuration status (never exposes secrets)
app.get('/api/email/status', (req, res) => {
  const cfg = getSmtpConfig();
  return res.json({
    configured: cfg.configured,
    host: cfg.configured ? cfg.host : null,
    from: cfg.configured ? cfg.from : null,
    missingEnvVars: cfg.missing,
  });
});

// 2. Send 6-digit verification token by email
app.post('/api/email/send-verification', async (req, res) => {
  try {
    cleanupVerificationStore();
    const { email, name, purpose, language } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const isPT = language !== 'en-US';

    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({
        success: false,
        error: isPT ? 'Endereço de e-mail inválido.' : 'Invalid email address.',
      });
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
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
          ? 'Servidor SMTP não configurado. Defina SMTP_HOST, SMTP_USER e SMTP_PASS nas variáveis de ambiente.'
          : 'SMTP server is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS in environment variables.',
      });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const hash = hashVerificationCode(normalizedEmail, code);
    const now = Date.now();
    const expiresAt = now + OTP_TTL_MS;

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

    return res.json({
      success: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      verificationToken: verificationToken || undefined,
      message: isPT
        ? 'Código de verificação enviado para o seu e-mail.'
        : 'Verification code sent to your email.',
    });
  } catch (err: any) {
    const emailKey = String(req.body?.email || '').trim().toLowerCase();
    if (emailKey) verificationStore.delete(emailKey);
    const isPT = req.body?.language !== 'en-US';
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
});

// 3. Verify 6-digit token
app.post('/api/email/verify-code', (req, res) => {
  cleanupVerificationStore();
  const { email, code, verificationToken, language } = req.body || {};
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

  if (typeof verificationToken === 'string' && verificationToken.includes('.')) {
    const check = verifyVerificationToken(verificationToken, normalizedEmail, normalizedCode);
    if (check.valid) {
      verificationStore.delete(normalizedEmail);
      return res.json({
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
  return res.json({
    success: true,
    verified: true,
    verifiedAt: new Date().toISOString(),
    message: isPT ? 'E-mail validado com sucesso!' : 'Email verified successfully!',
  });
});

// 4. Send upcoming bill alert summary email
app.post('/api/email/send-bill-alert', async (req, res) => {
  try {
    const { email, name, items, language } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const isPT = language !== 'en-US';

    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({ success: false, error: 'E-mail inválido.' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Nenhum alerta informado.' });
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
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

    return res.json({ success: true, sentCount: safeItems.length });
  } catch (err: any) {
    console.error('[API /api/email/send-bill-alert] Error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'Falha ao enviar alerta de vencimento por e-mail.',
    });
  }
});

// 4b. Send general app/system notification email (with 10-min dedup to prevent duplicates)
const recentNotificationEmails = new Map<string, number>();

app.post('/api/email/send-notification', async (req, res) => {
  try {
    const { email, name, title, message, language } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cleanTitle = String(title || '').trim().slice(0, 140);
    const cleanMessage = String(message || '').trim().slice(0, 2000);
    const isPT = language !== 'en-US';

    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({ success: false, error: isPT ? 'E-mail inválido.' : 'Invalid email.' });
    }
    if (!cleanTitle || !cleanMessage) {
      return res.status(400).json({ success: false, error: isPT ? 'Título e mensagem são obrigatórios.' : 'Title and message are required.' });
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
      return res.json({ success: true, deduplicated: true });
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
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
    return res.json({ success: true });
  } catch (err: any) {
    const code = String(err?.code || '');
    const responseCode = Number(err?.responseCode || 0);
    console.error('[API /api/email/send-notification] Error:', code, responseCode, err?.message || err);
    let friendly = 'Falha ao enviar notificação por e-mail.';
    if (code === 'EAUTH' || responseCode === 535) {
      friendly = 'Falha de autenticação SMTP (verifique SMTP_USER e SMTP_PASS / senha de app).';
    } else if (code === 'ETIMEDOUT' || code === 'ECONNECTION' || code === 'ESOCKET') {
      friendly = 'Não foi possível conectar ao servidor SMTP.';
    }
    return res.status(500).json({
      success: false,
      error: friendly,
    });
  }
});

// 5. Send test email to verify SMTP delivery
app.post('/api/email/test', async (req, res) => {
  try {
    const { email, name, language } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const isPT = language !== 'en-US';

    if (!EMAIL_REGEX.test(normalizedEmail) || normalizedEmail.length > 160) {
      return res.status(400).json({ success: false, error: isPT ? 'E-mail inválido.' : 'Invalid email.' });
    }

    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
    if (!checkRateLimit(`test:${clientIp}`, 5, 10 * 60 * 1000)) {
      return res.status(429).json({ success: false, error: isPT ? 'Aguarde antes de enviar outro teste.' : 'Please wait before sending another test.' });
    }

    const mail = createMailTransporter();
    if (!mail) {
      return res.status(400).json({
        success: false,
        configured: false,
        error: isPT
          ? 'SMTP não configurado. Defina SMTP_HOST, SMTP_USER e SMTP_PASS nas variáveis de ambiente.'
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

    return res.json({
      success: true,
      message: isPT ? 'E-mail de teste enviado com sucesso!' : 'Test email sent successfully!',
    });
  } catch (err: any) {
    const isPT = req.body?.language !== 'en-US';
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
});

// Health check
app.get('/api/health', (req, res) => {
  const smtp = getSmtpConfig();
  res.json({
    status: 'ok',
    pluggyReady: Boolean(PLUGGY_CLIENT_ID && PLUGGY_CLIENT_SECRET),
    smtpReady: smtp.configured,
    webhookEndpoint: '/api/webhooks/pluggy',
    timestamp: new Date().toISOString(),
  });
});

// Vite Middleware for development
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Serve static files in production
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get(/.*/, (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Running on http://localhost:${PORT}`);
    console.log(`[Server] Pluggy Open Finance API initialized.`);
    console.log(`[Server] Webhook listening on /api/webhooks/pluggy`);
  });
}

startServer().catch((err) => {
  console.error('[Server] Failed to start:', err);
  process.exit(1);
});
