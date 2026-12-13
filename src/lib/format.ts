import type { SaleLine } from '../types/pos';

export function money(n: number): string {
  const safe = Number.isFinite(n) ? n : 0;
  return `AU$${safe.toFixed(2)}`;
}

export function cents(n: number): number {
  return Math.round((+n || 0) * 100);
}

/**
 * Split a transaction's tax across its lines in whole cents so the lines always add up to the transaction tax.
 */
export function allocTax(
  lines: { totalC: number; rate: number }[],
  targetCents: number | null
): number[] {
  const raw = lines.map((l) => (l.totalC * l.rate) / (100 + l.rate));
  const fl = raw.map(Math.floor);
  const out = fl.slice();
  const target =
    targetCents == null
      ? Math.round(raw.reduce((a, b) => a + b, 0))
      : targetCents;
  let rem = target - fl.reduce((a, b) => a + b, 0);
  const ord = raw
    .map((r, i) => [r - fl[i], i] as [number, number])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; k < ord.length && rem > 0; k++, rem--) {
    out[ord[k][1]]++;
  }
  return out;
}

export function taxLabel(lines: SaleLine[]): string {
  const rates = Array.from(new Set(lines.map((l) => l.taxRate)));
  return rates.length === 1 ? ` (${Math.round(rates[0] * 1000) / 10}%)` : '';
}

export function formatAuDateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-AU');
}

export function formatAuShortDateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatAuTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTransferTime(ms: number): string {
  return new Date(ms).toLocaleString('en-AU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function localDateInput(d: Date = new Date()): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}

export function inDateRange(time: number, from: string, to: string): boolean {
  if (from && time < new Date(`${from}T00:00:00`).getTime()) return false;
  if (to) {
    const e = new Date(`${to}T00:00:00`);
    e.setDate(e.getDate() + 1);
    if (time >= e.getTime()) return false;
  }
  return true;
}
