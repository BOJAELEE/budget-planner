import { describe, expect, it } from 'vitest';
import { cardPaymentPlan, cardPaymentSalaryImpact, extraSpendingBeyondAllowance } from './cardPaymentPlan';
import { calculateDashboardScenario } from './calc';

describe('card payment funding plan', () => {
  it.each([
    { shortage: -10000, reserveUsed: 0, monthlyEmergencyUsed: 0, extraEmergencyNeeded: 0, totalNeeded: 0 },
    { shortage: 0, reserveUsed: 0, monthlyEmergencyUsed: 0, extraEmergencyNeeded: 0, totalNeeded: 0 },
    { shortage: 50000, reserveUsed: 0, monthlyEmergencyUsed: 50000, extraEmergencyNeeded: 0, totalNeeded: 0 },
    { shortage: 150000, reserveUsed: 0, monthlyEmergencyUsed: 150000, extraEmergencyNeeded: 0, totalNeeded: 0 },
    { shortage: 441268, reserveUsed: 0, monthlyEmergencyUsed: 441268, extraEmergencyNeeded: 0, totalNeeded: 0 },
    { shortage: 500000, reserveUsed: 0, monthlyEmergencyUsed: 500000, extraEmergencyNeeded: 0, totalNeeded: 0 },
    { shortage: 650000, reserveUsed: 0, monthlyEmergencyUsed: 500000, extraEmergencyNeeded: 150000, totalNeeded: 150000 },
    { shortage: 900000, reserveUsed: 0, monthlyEmergencyUsed: 500000, extraEmergencyNeeded: 400000, totalNeeded: 400000 },
    { shortage: 1516084, reserveUsed: 0, monthlyEmergencyUsed: 500000, extraEmergencyNeeded: 1016084, totalNeeded: 1016084 },
  ])('excludes 500,000 won auto-transfer emergency allowance for shortage $shortage', ({ shortage, ...expected }) => {
    const plan = cardPaymentPlan(shortage);
    expect(plan).toEqual(expected);
    expect(plan.reserveUsed + plan.monthlyEmergencyUsed + plan.extraEmergencyNeeded).toBe(Math.max(shortage, 0));
    expect(plan.extraEmergencyNeeded).toBe(plan.totalNeeded);
  });

  it('reflects income surplus only at settlement and matches uncovered amount on fixed-cost deficit', () => {
    const balances = { 월급통장: 100000, 비상금통장: 200000, 여행통장: 300000 };
    const surplusScenario = calculateDashboardScenario(5240496, 1393216, 5610000, 5540496, balances);
    const surplusPlan = cardPaymentPlan(surplusScenario.shortage);
    expect(surplusScenario.uncoveredAmount).toBe(593216);
    expect(surplusPlan.reserveUsed).toBe(0);
    expect(surplusPlan.monthlyEmergencyUsed).toBe(500000);
    expect(surplusPlan.totalNeeded).toBe(523712);
    expect(surplusPlan.extraEmergencyNeeded).toBe(523712);

    const deficitScenario = calculateDashboardScenario(5240496, 1393216, 5400000, 5540496, balances);
    const deficitPlan = cardPaymentPlan(deficitScenario.shortage);
    expect(deficitPlan.extraEmergencyNeeded).toBe(deficitScenario.uncoveredAmount);
    expect(deficitPlan.totalNeeded).toBe(deficitScenario.uncoveredAmount);
    expect(surplusScenario.balanceProjection.balancesAfter).toEqual(balances);
    expect(balances).toEqual({ 월급통장: 100000, 비상금통장: 200000, 여행통장: 300000 });
  });

  it('computes the transfer delta caused by salary variations against baseline salary', () => {
    expect(cardPaymentSalaryImpact(1_316_084, -1_316_084, 200_000)).toEqual({
      salaryDelta: 200_000,
      baselineTransferAmount: 1_016_084,
      transferDelta: -200_000,
    });
    expect(cardPaymentSalaryImpact(1_916_084, -1_916_084, -400_000)).toEqual({
      salaryDelta: -400_000,
      baselineTransferAmount: 1_016_084,
      transferDelta: 400_000,
    });
    expect(cardPaymentSalaryImpact(0, 500_000, 1_890_000)).toEqual({
      salaryDelta: 1_890_000,
      baselineTransferAmount: 890_000,
      transferDelta: -890_000,
    });
    expect(cardPaymentSalaryImpact(690_000, -690_000, -300_000)).toEqual({
      salaryDelta: -300_000,
      baselineTransferAmount: 0,
      transferDelta: 190_000,
    });
    expect(cardPaymentSalaryImpact(1_516_084, -1_516_084, 0)).toEqual({
      salaryDelta: 0,
      baselineTransferAmount: 1_016_084,
      transferDelta: 0,
    });
  });

  it('calculates additional spending beyond the 500,000 won monthly emergency allowance', () => {
    expect(extraSpendingBeyondAllowance(1_515_926)).toBe(1_015_926);
    expect(extraSpendingBeyondAllowance(500_000)).toBe(0);
    expect(extraSpendingBeyondAllowance(200_000)).toBe(0);
    expect(extraSpendingBeyondAllowance(-50_000)).toBe(0);
  });
});
