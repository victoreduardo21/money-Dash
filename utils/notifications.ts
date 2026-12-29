import { CalendarEvent, CreditCard, CreditTransaction, Language, Subscription } from '../types';

export const PUSH_ENABLED_KEY = 'gts_device_notifications';
export const PUSH_DAYS_BEFORE_KEY = 'gts_push_days_before';
export const PUSH_DEDUP_KEY = 'gts_push_sent_daily_v1';
export const EMAIL_ALERT_DEDUP_KEY = 'gts_email_alert_sent_daily_v1';
export const EMAIL_SYS_NOTIF_DEDUP_KEY = 'gts_sys_notif_email_ids_v1';

export interface UpcomingBillAlert {
  id: string;
  title: string;
  dueDate: string; // YYYY-MM-DD
  daysLeft: number;
  amountLabel?: string;
  kind: 'subscription' | 'creditCard' | 'task' | 'overdraft';
}

export function isPushNotificationEnabled(): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  return (
    Notification.permission === 'granted' &&
    localStorage.getItem(PUSH_ENABLED_KEY) === 'true'
  );
}

export function setPushNotificationEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PUSH_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function getPushDaysBefore(): number {
  try {
    const val = parseInt(localStorage.getItem(PUSH_DAYS_BEFORE_KEY) || '3', 10);
    if (Number.isFinite(val) && val >= 0 && val <= 30) return val;
  } catch {
    // ignore
  }
  return 3;
}

export function setPushDaysBefore(days: number): void {
  try {
    const safe = Math.min(30, Math.max(0, Math.round(days)));
    localStorage.setItem(PUSH_DAYS_BEFORE_KEY, String(safe));
  } catch {
    // ignore
  }
}

/**
 * Displays a notification using Service Worker registration when available
 * (required on Android Chrome / installed PWAs), falling back to window.Notification.
 */
export async function showLocalPushNotification(
  title: string,
  options?: NotificationOptions
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const payload: NotificationOptions = {
    icon: '/favicon.png',
    badge: '/favicon.png',
    vibrate: [150, 80, 150],
    ...options,
  } as NotificationOptions;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, payload);
        return true;
      }
    }
  } catch (err) {
    console.warn('[Notifications] SW showNotification fallback:', err);
  }

  try {
    new Notification(title, payload);
    return true;
  } catch (err) {
    console.warn('[Notifications] Failed to display notification:', err);
    return false;
  }
}

function getDaysDiffFromToday(dateStr: string): number {
  if (!dateStr) return 999;
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return 999;
  const [y, m, d] = parts.map(Number);
  const target = new Date(y, m - 1, d);
  target.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function getInvoiceDueDate(txDateStr: string, closingDay: number, dueDay: number): string {
  if (!txDateStr) return '';
  const clean = txDateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return txDateStr;
  let year = parseInt(parts[0], 10);
  let month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (day >= closingDay) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  const safeDueDay = Math.min(28, Math.max(1, dueDay));
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDueDay).padStart(2, '0')}`;
}

export function getUpcomingBillAlerts(params: {
  tasks: CalendarEvent[];
  subscriptions: Subscription[];
  creditCards: CreditCard[];
  creditTransactions: CreditTransaction[];
  daysBefore: number;
  language: Language;
}): UpcomingBillAlert[] {
  const {
    tasks = [],
    subscriptions = [],
    creditCards = [],
    creditTransactions = [],
    daysBefore,
    language,
  } = params;
  const isPT = language === 'pt-BR';
  const today = new Date();
  const curYear = today.getFullYear();
  const curMonth = today.getMonth() + 1;

  const alerts: UpcomingBillAlert[] = [];

  // 1. Active subscriptions due within current month up to daysBefore (includes overdue this month)
  subscriptions.forEach((sub) => {
    if (sub.status !== 'ACTIVE') return;
    const dueDay = Math.min(28, Math.max(1, Number(sub.dueDay) || 1));
    const dueDate = `${curYear}-${String(curMonth).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
    const diff = getDaysDiffFromToday(dueDate);
    if (diff <= daysBefore) {
      alerts.push({
        id: `sub-${sub.id}-${dueDate}`,
        title: `${sub.description}`,
        dueDate,
        daysLeft: diff,
        amountLabel: `${sub.currency === 'USD' ? '$' : 'R$'} ${Number(sub.amount || 0).toLocaleString(language, { minimumFractionDigits: 2 })}`,
        kind: 'subscription',
      });
    }
  });

  // 2. Credit card invoices due up to daysBefore (includes overdue up to 60 days)
  creditCards.forEach((card) => {
    const activeTxs = creditTransactions.filter(
      (tx) => tx.cardId === card.id && tx.status !== 'PAID'
    );
    const dueMap: Record<string, number> = {};
    activeTxs.forEach((tx) => {
      const dueDate = getInvoiceDueDate(
        tx.date,
        Number(card.closingDay) || 10,
        Number(card.dueDay) || 15
      );
      dueMap[dueDate] = (dueMap[dueDate] || 0) + (Number(tx.amount) || 0);
    });

    Object.entries(dueMap).forEach(([dueDate, totalDue]) => {
      if (totalDue <= 0) return;
      const diff = getDaysDiffFromToday(dueDate);
      if (diff >= -60 && diff <= daysBefore) {
        alerts.push({
          id: `card-${card.id}-${dueDate}`,
          title: isPT ? `Fatura ${card.name}` : `Invoice ${card.name}`,
          dueDate,
          daysLeft: diff,
          amountLabel: `${card.currency === 'USD' ? '$' : 'R$'} ${totalDue.toLocaleString(language, { minimumFractionDigits: 2 })}`,
          kind: 'creditCard',
        });
      }
    });
  });

  // 3. Pending calendar reminders due up to daysBefore (includes overdue up to 30 days)
  tasks.forEach((task) => {
    if (task.done || !task.date) return;
    const dueDate = task.date.split('T')[0];
    const diff = getDaysDiffFromToday(dueDate);
    if (diff >= -30 && diff <= daysBefore) {
      alerts.push({
        id: `task-${task.id}-${dueDate}`,
        title: task.description,
        dueDate,
        daysLeft: diff,
        kind: 'task',
      });
    }
  });

  // 4. Active unpaid overdrafts (matches Header bell notifications)
  creditTransactions.forEach((tx) => {
    if (tx.isOverdraft && tx.status !== 'PAID') {
      const parentCard = creditCards.find((c) => c.id === tx.cardId);
      const currencySymbol = parentCard?.currency === 'USD' ? '$' : 'R$';
      const dueDate = (tx.date || new Date().toISOString()).split('T')[0];
      alerts.push({
        id: `overdraft-${tx.id}`,
        title: isPT ? `Cheque Especial: ${tx.description}` : `Overdraft: ${tx.description}`,
        dueDate,
        daysLeft: Math.min(0, getDaysDiffFromToday(dueDate)),
        amountLabel: `${currencySymbol} ${Number(tx.amount || 0).toLocaleString(language, { minimumFractionDigits: 2 })}`,
        kind: 'overdraft',
      });
    }
  });

  return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function getAlreadySentToday(storageKey: string): string[] {
  try {
    const todayTag = new Date().toISOString().slice(0, 10);
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (parsed?.date !== todayTag || !Array.isArray(parsed?.ids)) return [];
    return parsed.ids;
  } catch {
    return [];
  }
}

export function markSentToday(storageKey: string, ids: string[]): void {
  try {
    const todayTag = new Date().toISOString().slice(0, 10);
    const existing = getAlreadySentToday(storageKey);
    const merged = Array.from(new Set([...existing, ...ids]));
    localStorage.setItem(storageKey, JSON.stringify({ date: todayTag, ids: merged }));
  } catch {
    // ignore
  }
}
