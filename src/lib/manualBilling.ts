/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function normalizeCurrency(raw?: string | null): string {
  const cleaned = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : 'PKR';
}

export function formatMinorUnits(
  amountMinor: number | null | undefined,
  currency = 'PKR',
  minorUnitScale: 1 | 100 = 100
): string {
  if (typeof amountMinor !== 'number' || !Number.isInteger(amountMinor)) {
    return 'Pricing pending owner setup';
  }
  const code = normalizeCurrency(currency);
  if (minorUnitScale === 1) {
    return `${code} ${amountMinor.toLocaleString('en-US')}`;
  }
  const whole = Math.floor(Math.abs(amountMinor) / 100);
  const frac = Math.abs(amountMinor) % 100;
  const sign = amountMinor < 0 ? '-' : '';
  const wholeFormatted = whole.toLocaleString('en-US');
  if (frac === 0 && code === 'PKR') {
    return `${sign}${code} ${wholeFormatted}`;
  }
  return `${sign}${code} ${wholeFormatted}.${String(frac).padStart(2, '0')}`;
}

export function minorUnitsToInputString(
  amountMinor: number | null | undefined,
  minorUnitScale: 1 | 100 = 100
): string {
  if (typeof amountMinor !== 'number' || !Number.isInteger(amountMinor)) return '';
  if (minorUnitScale === 1) return String(amountMinor);
  const whole = Math.floor(amountMinor / 100);
  const frac = amountMinor % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}

export function parseDecimalToMinorUnits(
  rawInput: string | number | null | undefined,
  minorUnitScale: 1 | 100 = 100
): number | null {
  if (rawInput === null || rawInput === undefined || rawInput === '') return null;
  const str = String(rawInput).trim().replace(/,/g, '');
  if (!str || !/^\d+(\.\d+)?$/.test(str)) return null;

  const [wholePart, fracPart = ''] = str.split('.');
  const wholeInt = Number.parseInt(wholePart, 10);
  if (!Number.isSafeInteger(wholeInt) || wholeInt < 0) return null;

  if (minorUnitScale === 1) {
    if (fracPart && Number.parseInt(fracPart, 10) !== 0) return null;
    return wholeInt;
  }

  if (fracPart.length > 2 && !/^0+$/.test(fracPart.slice(2))) return null;
  const paddedFrac = (fracPart.slice(0, 2) + '00').slice(0, 2);
  const fracInt = Number.parseInt(paddedFrac, 10);
  const result = wholeInt * 100 + fracInt;
  return Number.isSafeInteger(result) ? result : null;
}

export function sanitizePostLoginRedirect(nextParam: string | null | undefined): string {
  if (!nextParam || typeof nextParam !== 'string') return '/dashboard';
  const trimmed = nextParam.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return '/dashboard';
  if (/^\/(login|signup|forgot-password|reset-password)(\?|\/|$)/i.test(trimmed)) {
    return '/dashboard';
  }
  return trimmed;
}

export function formatSerialGrouping(rawInput: string): string {
  const cleaned = rawInput
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const withoutPrefix = cleaned.startsWith('QB') ? cleaned.slice(2) : cleaned;
  const body = withoutPrefix.slice(0, 16);
  if (!body) return rawInput.toUpperCase().startsWith('Q') ? cleaned : '';
  const groups: string[] = [];
  for (let i = 0; i < body.length; i += 4) {
    groups.push(body.slice(i, i + 4));
  }
  return `QB-${groups.join('-')}`;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
