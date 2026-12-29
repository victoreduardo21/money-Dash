export function normalizeReferralCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 20);
}

export function getShortDisplayName(fullName?: string): string {
  const clean = String(fullName || '').trim();
  if (!clean) return 'Usuário Money Dashs';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 30);
  return `${parts[0]} ${parts[parts.length - 1][0]}.`.slice(0, 30);
}

export function generateReferralCodeCandidate(name?: string, seed?: string): string {
  const cleanPrefix = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3)
    .padEnd(3, 'X');

  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';

  if (seed && seed.length >= 4) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    for (let i = 0; i < 4; i++) {
      suffix += chars[(hash >>> (i * 5)) % chars.length];
    }
  } else {
    for (let i = 0; i < 4; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
  }

  return `MD-${cleanPrefix}${suffix}`;
}

export function getCurrentMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getMonthKeyFromIso(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return getCurrentMonthKey(d);
}

export function formatMonthKeyLabel(monthKey: string, language: 'pt-BR' | 'en-US' = 'pt-BR'): string {
  const [y, m] = String(monthKey || '').split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString(language, { month: 'long', year: 'numeric' });
}

export const PENDING_REFERRAL_STORAGE_KEY = 'gts_pending_referral_code';
