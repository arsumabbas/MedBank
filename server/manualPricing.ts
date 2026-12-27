/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type SubscriptionDurationCode = '6m' | '1y' | '2y';
export type ManualRequestType = 'new' | 'renewal' | 'addon';
export type RenewalPolicy = 'extend_from_expiry' | 'start_immediately';

export interface ManualPricingConfig {
  currency: string;
  minorUnitScale: 1 | 100;
  price6mMinor: number | null;
  price1yMinor: number | null;
  price2yMinor: number | null;
  duration6mEnabled: boolean;
  duration1yEnabled: boolean;
  duration2yEnabled: boolean;
  includedQbankSlugs: string[];
  renewalPolicy: RenewalPolicy;
  version: number;
  updatedAt: string | null;
}

export interface QBankAddonPricingItem {
  qbankSlug: string;
  addonPriceMinor: number | null;
  isAvailable: boolean;
  isAddonEnabled: boolean;
  requiredPlan: 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king' | null;
  isActive: boolean;
  isIncludedDefault?: boolean;
  updatedAt?: string | null;
}

export interface BankTransferPublicConfig {
  bankName: string;
  accountTitle: string;
  accountNumberOrIban: string;
  branchOrRouting: string;
  transferInstructions: string;
  supportedMethods: string[];
  referenceInstructions: string;
  supportContact: string;
  paymentQrImageUrl: string | null;
  configured: boolean;
  updatedAt: string | null;
}

export interface QuotedAddonItem {
  slug: string;
  name?: string;
  priceMinor: number;
}

export interface ManualQuoteResult {
  ok: boolean;
  error?: string;
  requestType: ManualRequestType;
  durationCode: SubscriptionDurationCode | null;
  durationMonths: number;
  currency: string;
  minorUnitScale: 1 | 100;
  includedQbanks: string[];
  addonQbanks: QuotedAddonItem[];
  baseAmountMinor: number;
  addonsAmountMinor: number;
  totalAmountMinor: number;
  snapshot: Record<string, unknown>;
}

export const DURATION_MONTHS: Record<SubscriptionDurationCode, number> = {
  '6m': 6,
  '1y': 12,
  '2y': 24,
};

export const DURATION_LABELS: Record<SubscriptionDurationCode, string> = {
  '6m': '6 Months',
  '1y': '1 Year (12 Months)',
  '2y': '2 Years (24 Months)',
};

export function normalizeCurrencyCode(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(cleaned) ? cleaned : 'PKR';
}

/**
 * Pure integer decimal parser (never uses floating point arithmetic).
 * Example: parseDecimalToMinorUnits("10000.50", 100) -> 1000050.
 */
export function parseDecimalToMinorUnits(
  rawInput: string | number | null | undefined,
  minorUnitScale: 1 | 100 = 100
): number | null {
  if (rawInput === null || rawInput === undefined || rawInput === '') {
    return null;
  }
  const str =
    typeof rawInput === 'number'
      ? Number.isFinite(rawInput)
        ? String(rawInput)
        : ''
      : String(rawInput).trim().replace(/,/g, '');

  if (!str || !/^\d+(\.\d+)?$/.test(str)) {
    return null;
  }

  const [wholePart, fracPart = ''] = str.split('.');
  const wholeInt = Number.parseInt(wholePart, 10);
  if (!Number.isSafeInteger(wholeInt) || wholeInt < 0) return null;

  if (minorUnitScale === 1) {
    if (fracPart && Number.parseInt(fracPart, 10) !== 0) {
      return null;
    }
    return wholeInt;
  }

  if (fracPart.length > 2) {
    const trailing = fracPart.slice(2);
    if (!/^0+$/.test(trailing)) {
      return null;
    }
  }
  const paddedFrac = (fracPart.slice(0, 2) + '00').slice(0, 2);
  const fracInt = Number.parseInt(paddedFrac, 10);
  const result = wholeInt * 100 + fracInt;
  return Number.isSafeInteger(result) ? result : null;
}

export function formatMinorUnits(
  amountMinor: number | null | undefined,
  currency = 'PKR',
  minorUnitScale: 1 | 100 = 100
): string {
  if (typeof amountMinor !== 'number' || !Number.isInteger(amountMinor)) {
    return 'Not configured';
  }
  const code = normalizeCurrencyCode(currency);
  if (minorUnitScale === 1) {
    return `${code} ${amountMinor.toLocaleString('en-US')}`;
  }
  const whole = Math.floor(Math.abs(amountMinor) / 100);
  const frac = Math.abs(amountMinor) % 100;
  const sign = amountMinor < 0 ? '-' : '';
  const formattedWhole = whole.toLocaleString('en-US');
  if (frac === 0 && code === 'PKR') {
    return `${sign}${code} ${formattedWhole}`;
  }
  return `${sign}${code} ${formattedWhole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Reliable UTC calendar-month addition handling month-end clamping cleanly.
 * Example: Jan 31 + 1 month -> Feb 28 (or Feb 29 in leap years).
 * Jan 31 + 6 months -> Jul 31.
 * Feb 29, 2024 + 12 months -> Feb 28, 2025.
 */
export function addCalendarMonths(baseDate: Date, months: number): Date {
  const safeMonths = Math.max(0, Math.trunc(months));
  const year = baseDate.getUTCFullYear();
  const month = baseDate.getUTCMonth();
  const day = baseDate.getUTCDate();
  const hour = baseDate.getUTCHours();
  const minute = baseDate.getUTCMinutes();
  const second = baseDate.getUTCSeconds();
  const ms = baseDate.getUTCMilliseconds();

  const totalMonths = month + safeMonths;
  const targetYear = year + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;

  // Last day of targetMonth
  const lastDayOfTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);

  return new Date(
    Date.UTC(targetYear, targetMonth, clampedDay, hour, minute, second, ms)
  );
}

export function getDefaultManualPricingConfig(): ManualPricingConfig {
  return {
    currency: 'PKR',
    minorUnitScale: 100,
    price6mMinor: null,
    price1yMinor: null,
    price2yMinor: null,
    duration6mEnabled: true,
    duration1yEnabled: true,
    duration2yEnabled: true,
    includedQbankSlugs: [],
    renewalPolicy: 'extend_from_expiry',
    version: 1,
    updatedAt: null,
  };
}

export async function loadManualPricingConfig(
  serviceClient: SupabaseClient | null
): Promise<ManualPricingConfig> {
  const fallback = getDefaultManualPricingConfig();
  if (!serviceClient) return fallback;

  try {
    const { data, error } = await serviceClient
      .from('manual_pricing_config')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (error || !data) return fallback;

    const row = data as Record<string, unknown>;
    const rawScale = row.minor_unit_scale === 1 ? 1 : 100;
    const rawPolicy =
      row.renewal_policy === 'start_immediately'
        ? 'start_immediately'
        : 'extend_from_expiry';

    return {
      currency: normalizeCurrencyCode(row.currency),
      minorUnitScale: rawScale,
      price6mMinor:
        typeof row.price_6m_minor === 'number' && Number.isInteger(row.price_6m_minor)
          ? row.price_6m_minor
          : null,
      price1yMinor:
        typeof row.price_1y_minor === 'number' && Number.isInteger(row.price_1y_minor)
          ? row.price_1y_minor
          : null,
      price2yMinor:
        typeof row.price_2y_minor === 'number' && Number.isInteger(row.price_2y_minor)
          ? row.price_2y_minor
          : null,
      duration6mEnabled:
        typeof row.duration_6m_enabled === 'boolean' ? row.duration_6m_enabled : true,
      duration1yEnabled:
        typeof row.duration_1y_enabled === 'boolean' ? row.duration_1y_enabled : true,
      duration2yEnabled:
        typeof row.duration_2y_enabled === 'boolean' ? row.duration_2y_enabled : true,
      includedQbankSlugs: Array.isArray(row.included_qbank_slugs)
        ? (row.included_qbank_slugs as unknown[])
            .map((s) => String(s).trim().toLowerCase())
            .filter(Boolean)
        : [],
      renewalPolicy: rawPolicy,
      version: typeof row.version === 'number' ? row.version : 1,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    };
  } catch {
    return fallback;
  }
}

export async function loadQBankAddonPricing(
  serviceClient: SupabaseClient | null,
  includedSlugs: string[] = []
): Promise<QBankAddonPricingItem[]> {
  if (!serviceClient) return [];

  const includedSet = new Set(includedSlugs.map((s) => s.trim().toLowerCase()));
  try {
    const { data, error } = await serviceClient
      .from('qbank_addon_pricing')
      .select('*')
      .order('qbank_slug', { ascending: true });

    if (error || !Array.isArray(data)) return [];

    return (data as Array<Record<string, unknown>>).map((row) => {
      const slug = String(row.qbank_slug || '').trim().toLowerCase();
      return {
        qbankSlug: slug,
        addonPriceMinor:
          typeof row.addon_price_minor === 'number' &&
          Number.isInteger(row.addon_price_minor)
            ? row.addon_price_minor
            : null,
        isAvailable:
          typeof row.is_available === 'boolean' ? row.is_available : true,
        isAddonEnabled:
          typeof row.is_addon_enabled === 'boolean' ? row.is_addon_enabled : false,
        requiredPlan:
          typeof row.required_plan === 'string'
            ? (row.required_plan as 'free' | 'basic' | 'plus' | 'pro' | 'premium' | 'king')
            : null,
        isActive: typeof row.is_active === 'boolean' ? row.is_active : true,
        isIncludedDefault: includedSet.has(slug),
        updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
      };
    });
  } catch {
    return [];
  }
}

export async function loadBankTransferConfig(
  serviceClient: SupabaseClient | null
): Promise<BankTransferPublicConfig> {
  const empty: BankTransferPublicConfig = {
    bankName: '',
    accountTitle: '',
    accountNumberOrIban: '',
    branchOrRouting: '',
    transferInstructions: '',
    supportedMethods: ['Bank Transfer / IBFT', 'RAAST'],
    referenceInstructions:
      'Include your generated Payment Request ID in the bank transfer remarks.',
    supportContact: '',
    paymentQrImageUrl: null,
    configured: false,
    updatedAt: null,
  };
  if (!serviceClient) return empty;

  try {
    const { data, error } = await serviceClient
      .from('bank_transfer_config')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (error || !data) return empty;
    const row = data as Record<string, unknown>;
    const bankName = String(row.bank_name || '').trim();
    const accountTitle = String(row.account_title || '').trim();
    const accountNumberOrIban = String(row.account_number_or_iban || '').trim();
    return {
      bankName,
      accountTitle,
      accountNumberOrIban,
      branchOrRouting: String(row.branch_or_routing || '').trim(),
      transferInstructions: String(row.transfer_instructions || '').trim(),
      supportedMethods: Array.isArray(row.supported_methods)
        ? (row.supported_methods as unknown[]).map((s) => String(s).trim()).filter(Boolean)
        : empty.supportedMethods,
      referenceInstructions:
        String(row.reference_instructions || '').trim() || empty.referenceInstructions,
      supportContact: String(row.support_contact || '').trim(),
      paymentQrImageUrl:
        typeof row.payment_qr_image_url === 'string' && row.payment_qr_image_url.trim()
          ? row.payment_qr_image_url.trim()
          : null,
      configured: Boolean(bankName && accountTitle && accountNumberOrIban),
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
    };
  } catch {
    return empty;
  }
}

/**
 * Server-authoritative integer-only quote calculator.
 * Never reads or trusts any client-supplied price or total.
 */
export function calculateManualQuote(params: {
  config: ManualPricingConfig;
  addonPricing: QBankAddonPricingItem[];
  catalogNamesBySlug?: Map<string, string>;
  requestType: ManualRequestType;
  durationCode?: SubscriptionDurationCode | null;
  selectedAddonSlugs?: string[];
  existingActive?: boolean;
}): ManualQuoteResult {
  const { config, addonPricing, catalogNamesBySlug, requestType } = params;
  const currency = normalizeCurrencyCode(config.currency);
  const includedQbanks = Array.from(
    new Set(config.includedQbankSlugs.map((s) => s.trim().toLowerCase()).filter(Boolean))
  );

  const requestedAddons = Array.from(
    new Set(
      (params.selectedAddonSlugs || [])
        .map((s) => String(s).trim().toLowerCase())
        .filter(Boolean)
    )
  );

  let durationCode: SubscriptionDurationCode | null = params.durationCode ?? null;
  let durationMonths = 0;
  let baseAmountMinor = 0;

  if (requestType === 'new' || requestType === 'renewal') {
    if (!durationCode || !(durationCode in DURATION_MONTHS)) {
      return {
        ok: false,
        error: 'Please choose a valid subscription duration (6m, 1y, or 2y).',
        requestType,
        durationCode: null,
        durationMonths: 0,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    if (includedQbanks.length !== 3) {
      return {
        ok: false,
        error:
          'Subscription package configuration is incomplete: the site owner must configure the 3 included QBanks first.',
        requestType,
        durationCode,
        durationMonths: 0,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    const enabledMap: Record<SubscriptionDurationCode, boolean> = {
      '6m': config.duration6mEnabled,
      '1y': config.duration1yEnabled,
      '2y': config.duration2yEnabled,
    };
    const priceMap: Record<SubscriptionDurationCode, number | null> = {
      '6m': config.price6mMinor,
      '1y': config.price1yMinor,
      '2y': config.price2yMinor,
    };

    if (!enabledMap[durationCode]) {
      return {
        ok: false,
        error: `The ${DURATION_LABELS[durationCode]} subscription option is currently disabled.`,
        requestType,
        durationCode,
        durationMonths: 0,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    const rawPrice = priceMap[durationCode];
    if (typeof rawPrice !== 'number' || !Number.isInteger(rawPrice) || rawPrice <= 0) {
      return {
        ok: false,
        error: `Pricing for ${DURATION_LABELS[durationCode]} has not been configured by the owner yet.`,
        requestType,
        durationCode,
        durationMonths: 0,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    durationMonths = DURATION_MONTHS[durationCode];
    baseAmountMinor = rawPrice;
  } else {
    // requestType === 'addon'
    if (!params.existingActive) {
      return {
        ok: false,
        error:
          'An active subscription is required to purchase standalone add-on QBanks. Select a subscription package instead.',
        requestType,
        durationCode: null,
        durationMonths: 0,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks: [],
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }
    if (requestedAddons.length === 0) {
      return {
        ok: false,
        error: 'Select at least one additional QBank add-on to purchase.',
        requestType,
        durationCode: null,
        durationMonths: 0,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks: [],
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }
    durationCode = null;
    durationMonths = 0;
  }

  const addonBySlug = new Map(addonPricing.map((item) => [item.qbankSlug, item]));
  const includedSet = new Set(requestType === 'addon' ? [] : includedQbanks);
  const quotedAddons: QuotedAddonItem[] = [];
  let addonsAmountMinor = 0;

  for (const slug of requestedAddons) {
    if (includedSet.has(slug)) {
      return {
        ok: false,
        error: `QBank "${slug}" is already included in the base package at no extra cost.`,
        requestType,
        durationCode,
        durationMonths,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks: requestType === 'addon' ? [] : includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    const cfg = addonBySlug.get(slug);
    if (!cfg || !cfg.isAvailable || !cfg.isActive || !cfg.isAddonEnabled) {
      return {
        ok: false,
        error: `QBank "${slug}" is not available as an add-on right now.`,
        requestType,
        durationCode,
        durationMonths,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks: requestType === 'addon' ? [] : includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    if (
      typeof cfg.addonPriceMinor !== 'number' ||
      !Number.isInteger(cfg.addonPriceMinor) ||
      cfg.addonPriceMinor <= 0
    ) {
      return {
        ok: false,
        error: `Add-on price for "${slug}" has not been configured by the owner yet.`,
        requestType,
        durationCode,
        durationMonths,
        currency,
        minorUnitScale: config.minorUnitScale,
        includedQbanks: requestType === 'addon' ? [] : includedQbanks,
        addonQbanks: [],
        baseAmountMinor: 0,
        addonsAmountMinor: 0,
        totalAmountMinor: 0,
        snapshot: {},
      };
    }

    quotedAddons.push({
      slug,
      name: catalogNamesBySlug?.get(slug) || slug,
      priceMinor: cfg.addonPriceMinor,
    });
    addonsAmountMinor += cfg.addonPriceMinor;
  }

  const totalAmountMinor = baseAmountMinor + addonsAmountMinor;
  const effectiveIncluded = requestType === 'addon' ? [] : includedQbanks;

  return {
    ok: true,
    requestType,
    durationCode,
    durationMonths,
    currency,
    minorUnitScale: config.minorUnitScale,
    includedQbanks: effectiveIncluded,
    addonQbanks: quotedAddons,
    baseAmountMinor,
    addonsAmountMinor,
    totalAmountMinor,
    snapshot: {
      pricingVersion: config.version,
      currency,
      minorUnitScale: config.minorUnitScale,
      requestType,
      durationCode,
      durationMonths,
      renewalPolicy: config.renewalPolicy,
      baseAmountMinor,
      addonsAmountMinor,
      totalAmountMinor,
      includedQbanks: effectiveIncluded,
      addonQbanks: quotedAddons,
      capturedAt: new Date().toISOString(),
    },
  };
}
