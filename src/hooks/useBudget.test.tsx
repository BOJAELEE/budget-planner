import { describe, it, expect } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { RepositoryProvider } from '../data/RepositoryContext';
import { createSeededMemoryRepository, MemoryRepository } from '../data/memoryRepository';
import { useBudget } from './useBudget';
import type { ReactNode } from 'react';

describe('useBudget', () => {
  it('uses the previous month income and balance for the selected billing month', async () => {
    const repo = new MemoryRepository();
    await repo.addIncome({
      yearMonth: '2026-07', type: '기타수입', name: '이월 수입', amount: 123456, active: true,
    });
    await repo.setMonthlyAccountBalance('2026-07', '월급통장', 654321);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );

    const { result } = renderHook(() => useBudget('2026-08'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.derived.incomeYearMonth).toBe('2026-07');
    expect(result.current.derived.incomeSum).toBe(123456);
    expect(result.current.derived.balanceYearMonth).toBe('2026-07');
    expect(result.current.derived.balanceProjection.startingBalances['월급통장']).toBe(654321);
  });

  it('does not automatically create a new fixed-cost month while loading a billing month', async () => {
    const repo = createSeededMemoryRepository();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );

    const { result } = renderHook(() => useBudget('2026-09'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(await repo.listFixedCosts('2026-08')).toHaveLength(0);
  });

  it('carries bank balances forward unchanged despite an uncovered budget amount', async () => {
    const repo = new MemoryRepository();
    await repo.addFixedCost({
      yearMonth: '2026-07', paymentMethod: '현금이체', category: '생활비',
      name: '생활비', amount: 700000, variability: '고정', active: true, sortOrder: 0,
    });
    await repo.copyPreviousMonthFixedCosts('2026-08');
    await repo.setMonthlyAccountBalance('2026-07', '월급통장', 300000);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );

    const { result } = renderHook(() => useBudget('2026-09'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.derived.balanceProjection.startingBalances['월급통장']).toBe(300000);
    expect(result.current.derived.uncoveredAmount).toBe(200_000);
    expect((await repo.listMonthlyAccountBalances()).find((item) => item.yearMonth === '2026-07' && item.accountName === '월급통장' && item.isManual)?.openingAmount).toBe(300000);
    expect((await repo.listMonthlyAccountBalances()).some((item) => !item.isManual)).toBe(false);
  });

  it('preserves previously saved automatic balances without making new deductions', async () => {
    const repo = new MemoryRepository();
    await repo.replaceMonthlyAccountBalances([{
      id: 'old-auto', yearMonth: '2026-09', accountName: '월급통장',
      openingAmount: 123_000, isManual: false,
    }]);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );

    const { result } = renderHook(() => useBudget('2026-11'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.derived.balanceProjection.startingBalances['월급통장']).toBe(123_000);
    expect(await repo.listMonthlyAccountBalances()).toEqual([{
      id: 'old-auto', yearMonth: '2026-09', accountName: '월급통장',
      openingAmount: 123_000, isManual: false,
    }]);
  });

  it('시드 + 추가지출 로드 후 파생값 계산(V2)', async () => {
    const repo = createSeededMemoryRepository();
    await repo.addExtraSpending({ card: '현대카드', name: '코스트코', amount: 100000, spentOn: '2026-07-10' });
    await repo.addExtraSpending({ card: '신한카드', name: '외식', amount: 50000, spentOn: '2026-07-10' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );
    const { result } = renderHook(() => useBudget('2026-08'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    // 전체 고정비 합계 = 현금이체 4,664,052 + 카드기준선(현대 104,000 + 신한 831,816) = 5,599,868
    expect(result.current.derived.transferSum).toBe(4664052);
    expect(result.current.derived.fixedTotal).toBe(5599868);
    expect(result.current.derived.incomeSum).toBe(5505000);
    // 추가지출 합계 150,000 → 총 필요 예산 5,749,868, 잔여 = 5,505,000 − 5,749,868 = −244,868
    expect(result.current.derived.extraTotal).toBe(150000);
    expect(result.current.derived.totalBudget).toBe(5749868);
    expect(result.current.derived.remaining).toBe(-244868);
    // 카드별 추가지출
    expect(result.current.derived.extraByCard['현대카드']).toBe(100000);
    expect(result.current.derived.extraByCard['신한카드']).toBe(50000);
    expect(result.current.derived.extraByCard['삼성카드']).toBe(0);
    expect(result.current.derived.cardFixedTotal).toBe(935816);
    expect(result.current.derived.cardExtraTotal).toBe(150000);
    expect(result.current.derived.expectedCardTotal).toBe(1085816);
    expect(result.current.derived.actualCardTotal).toBe(1085816);
    expect(result.current.derived.enteredActualByCard['현대카드']).toBeUndefined();
    await act(async () => { await result.current.setActual('현대카드', 200000); });
    expect(result.current.derived.expectedByCard['현대카드']).toBe(204000);
    expect(result.current.derived.actualByCard['현대카드']).toBe(200000);
    expect(result.current.derived.actualCardTotal).toBe(1081816);
    expect(result.current.derived.totalBudget).toBe(5745868);
    expect(result.current.derived.remaining).toBe(-240868);
    expect(result.current.availableMonths).toContain('2026-08');
  });

  it('결재완 항목을 예상에서만 제외하고 직접 입력한 실제 카드값은 유지한다', async () => {
    const repo = new MemoryRepository();
    await repo.addFixedCost({
      yearMonth: '2026-07', paymentMethod: '현대카드', category: '구독',
      name: '고정비', amount: 100_000, variability: '고정', active: true, sortOrder: 0,
    });
    const extra = await repo.addExtraSpending({ card: '현대카드', name: '추가지출', amount: 30_000, spentOn: '2026-07-01' });
    await repo.setActual('2026-08', '현대카드', 150_000);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );
    const { result } = renderHook(() => useBudget('2026-08'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.derived.expectedByCard['현대카드']).toBe(130_000);
    expect(result.current.derived.actualByCard['현대카드']).toBe(150_000);

    await repo.updateExtraSpending(extra.id, { isSettled: true });
    await act(async () => { await result.current.reload(); });
    expect(result.current.derived.expectedByCard['현대카드']).toBe(100_000);
    expect(result.current.derived.actualByCard['현대카드']).toBe(150_000);
    expect(result.current.derived.extraTotal).toBe(0);
  });

  it('reads and updates only the source month salary linked to income templates', async () => {
    const repo = createSeededMemoryRepository();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RepositoryProvider repo={repo}>{children}</RepositoryProvider>
    );
    const { result } = renderHook(() => useBudget('2026-08'), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.derived.salaryAmount).toBe(5_400_000);
    expect(result.current.derived.defaultSalaryAmount).toBe(5_400_000);
    expect(result.current.derived.salaryDelta).toBe(0);
    expect(result.current.derived.incomeSum).toBe(5_505_000);

    await act(async () => { await result.current.setSalary(5_000_000); });
    expect(result.current.derived.salaryAmount).toBe(5_000_000);
    expect(result.current.derived.defaultSalaryAmount).toBe(5_400_000);
    expect(result.current.derived.salaryDelta).toBe(-400_000);
    expect(result.current.derived.incomeSum).toBe(5_105_000);
    expect(result.current.derived.expectedScenario.shortage).toBe(494_868);

    const julyIncomes = await repo.listIncomes('2026-07');
    expect(julyIncomes.find((item) => item.name === '월급')?.amount).toBe(5_000_000);
    const augustIncomes = await repo.listIncomes('2026-08');
    expect(augustIncomes.find((item) => item.name === '월급')?.amount).toBe(5_400_000);
  });
});
