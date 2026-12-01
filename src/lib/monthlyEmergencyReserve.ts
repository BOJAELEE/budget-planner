import { MONTHLY_EMERGENCY_AMOUNT } from './calc';
import { dateInKorea, formatYearMonth, shiftYearMonth } from './billing';

export const MONTHLY_EMERGENCY_RESERVE_BALANCE_KEY = 'budgetPlanner.monthlyEmergencyReserveBalance';
export const MONTHLY_EMERGENCY_RESERVE_ROW_KEY = '0000-01';
export const MONTHLY_EMERGENCY_TRANSFER_CUTOFF_DAY = 28;

export type EmergencyReserveCoverage = {
  coveredUntilYearMonth: string | null;
  coveredMonths: number;
  isAfterTransfer: boolean;
  label: string;
};

export type MonthlyEmergencyReserveRecord = {
  balance: number;
  updatedOn: string;
  coveredUntilYearMonth: string | null;
  updatedAt?: string;
};

export type EmergencyReserveMonthStatus = {
  isUncovered: boolean;
  label: string;
  detail: string | null;
};

/**
 * Calculates through which month the 500,000 won monthly emergency reserve account is funded.
 * Days 1-27 include this month's pending transfer; days 28+ assume this month's transfer already ran.
 */
export function calculateEmergencyReserveCoverage(
  balanceAmount: number,
  date: Date = new Date(),
): EmergencyReserveCoverage {
  const [year, month, day] = dateInKorea(date).split('-').map(Number);
  const currentYearMonth = `${year}-${String(month).padStart(2, '0')}`;
  const isAfterTransfer = day >= MONTHLY_EMERGENCY_TRANSFER_CUTOFF_DAY;
  const coveredMonths = Math.floor(Math.max(balanceAmount, 0) / MONTHLY_EMERGENCY_AMOUNT);

  if (!isAfterTransfer && coveredMonths === 0) {
    return {
      coveredUntilYearMonth: null,
      coveredMonths: 0,
      isAfterTransfer: false,
      label: '충당 못하는 달',
    };
  }

  const offset = isAfterTransfer ? coveredMonths : coveredMonths - 1;
  const coveredUntilYearMonth = shiftYearMonth(currentYearMonth, offset);
  return {
    coveredUntilYearMonth,
    coveredMonths,
    isAfterTransfer,
    label: `${formatYearMonth(coveredUntilYearMonth)} 충당금까지`,
  };
}

function isYearMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}$/.test(value);
}

/**
 * Parses either a JSON reserve record or a legacy plain-number string.
 */
export function parseMonthlyEmergencyReserveRecord(
  raw: string | null | undefined,
  date: Date = new Date(),
): MonthlyEmergencyReserveRecord | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  try {
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.balance !== 'number' || !Number.isFinite(parsed.balance) || parsed.balance < 0) {
        return null;
      }
      const balance = Math.round(parsed.balance);
      const coveredUntilYearMonth =
        parsed.coveredUntilYearMonth === null
          ? null
          : isYearMonth(parsed.coveredUntilYearMonth)
            ? parsed.coveredUntilYearMonth
            : calculateEmergencyReserveCoverage(balance, date).coveredUntilYearMonth;
      const updatedOn =
        typeof parsed.updatedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.updatedOn)
          ? parsed.updatedOn
          : dateInKorea(date);
      const updatedAt =
        typeof parsed.updatedAt === 'string' && !Number.isNaN(Date.parse(parsed.updatedAt))
          ? parsed.updatedAt
          : undefined;

      return updatedAt !== undefined
        ? { balance, updatedOn, coveredUntilYearMonth, updatedAt }
        : { balance, updatedOn, coveredUntilYearMonth };
    }

    const legacyBalance = Number(trimmed);
    if (!Number.isFinite(legacyBalance) || legacyBalance < 0) return null;
    const normalized = Math.round(legacyBalance);
    return {
      balance: normalized,
      updatedOn: dateInKorea(date),
      coveredUntilYearMonth: calculateEmergencyReserveCoverage(normalized, date).coveredUntilYearMonth,
    };
  } catch {
    return null;
  }
}

export function serializeMonthlyEmergencyReserveRecord(record: MonthlyEmergencyReserveRecord): string {
  return JSON.stringify(record);
}

export function buildMonthlyEmergencyReserveRecord(
  amount: number,
  date: Date = new Date(),
): MonthlyEmergencyReserveRecord {
  const normalized = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  const updatedOn = dateInKorea(date);
  const coverage = calculateEmergencyReserveCoverage(normalized, date);
  return {
    balance: normalized,
    updatedOn,
    coveredUntilYearMonth: coverage.coveredUntilYearMonth,
    updatedAt: date.toISOString(),
  };
}

export function cacheMonthlyEmergencyReserveRecord(record: MonthlyEmergencyReserveRecord): boolean {
  try {
    localStorage.setItem(MONTHLY_EMERGENCY_RESERVE_BALANCE_KEY, serializeMonthlyEmergencyReserveRecord(record));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the anchored monthly emergency reserve record from localStorage,
 * migrating legacy plain-number entries transparently.
 */
export function loadMonthlyEmergencyReserveRecord(date: Date = new Date()): MonthlyEmergencyReserveRecord | null {
  try {
    const raw = localStorage.getItem(MONTHLY_EMERGENCY_RESERVE_BALANCE_KEY);
    return parseMonthlyEmergencyReserveRecord(raw, date);
  } catch {
    return null;
  }
}

/**
 * Persists the balance along with the anchored coveredUntilYearMonth at save time
 * so future calendar months do not push coverage forward automatically.
 */
export function saveMonthlyEmergencyReserveRecord(
  amount: number,
  date: Date = new Date(),
): MonthlyEmergencyReserveRecord | null {
  const record = buildMonthlyEmergencyReserveRecord(amount, date);
  return cacheMonthlyEmergencyReserveRecord(record) ? record : null;
}

function effectiveTimestampMs(record: MonthlyEmergencyReserveRecord): number {
  const iso = record.updatedAt ?? `${record.updatedOn}T00:00:00.000Z`;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Resolves between local cache and remote record by recency, flagging local-only or newer local records for upload.
 */
export function pickNewerReserveRecord(
  local: MonthlyEmergencyReserveRecord | null,
  remote: MonthlyEmergencyReserveRecord | null,
): { record: MonthlyEmergencyReserveRecord | null; shouldPushLocal: boolean } {
  if (!local && !remote) return { record: null, shouldPushLocal: false };
  if (local && !remote) return { record: local, shouldPushLocal: true };
  if (!local && remote) return { record: remote, shouldPushLocal: false };
  if (local && remote && effectiveTimestampMs(local) > effectiveTimestampMs(remote)) {
    return { record: local, shouldPushLocal: true };
  }
  return { record: remote, shouldPushLocal: false };
}

/**
 * Evaluates whether the viewed month is covered by the saved reserve record.
 */
export function emergencyReserveStatusForMonth(
  record: MonthlyEmergencyReserveRecord | null,
  viewedYearMonth: string,
): EmergencyReserveMonthStatus | null {
  if (!record) return null;

  if (record.coveredUntilYearMonth === null) {
    return {
      isUncovered: true,
      label: '충당 못하는 달',
      detail: null,
    };
  }

  if (viewedYearMonth > record.coveredUntilYearMonth) {
    return {
      isUncovered: true,
      label: '충당 못하는 달',
      detail: `${formatYearMonth(record.coveredUntilYearMonth)}까지`,
    };
  }

  return {
    isUncovered: false,
    label: `${formatYearMonth(record.coveredUntilYearMonth)} 충당금까지`,
    detail: null,
  };
}
