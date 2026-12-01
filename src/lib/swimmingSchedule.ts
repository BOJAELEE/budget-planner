const SWIMMING_PAYMENT_START_MONTH = 2026 * 12 + 4;
const SWIMMING_SKIP_MONTH = 2026 * 12 + 10;
const SWIMMING_COMBINED_START_MONTH = 2026 * 12 + 11;
const SWIMMING_PAYMENT_CYCLE_MONTHS = 3;
const SWIMMING_PAYMENT_MONTHS_PER_CYCLE = 2;

/**
 * Legacy 2-on 1-off schedule for 2026-05..2026-09, skips 2026-11,
 * then switches to every-3-months combined payment starting 2026-12.
 */
export function isSwimmingPaymentMonth(yearMonth: string): boolean {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(yearMonth);
  if (!match) return false;
  const monthIndex = Number(match[1]) * 12 + Number(match[2]) - 1;
  if (monthIndex >= SWIMMING_COMBINED_START_MONTH) {
    return (monthIndex - SWIMMING_COMBINED_START_MONTH) % SWIMMING_PAYMENT_CYCLE_MONTHS === 0;
  }
  if (monthIndex === SWIMMING_SKIP_MONTH) return false;
  const elapsedMonths = monthIndex - SWIMMING_PAYMENT_START_MONTH;
  return elapsedMonths >= 0 && elapsedMonths % SWIMMING_PAYMENT_CYCLE_MONTHS < SWIMMING_PAYMENT_MONTHS_PER_CYCLE;
}
