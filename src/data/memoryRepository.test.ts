import { describe, it, expect } from 'vitest';
import { createSeededMemoryRepository } from './memoryRepository';

describe('MemoryRepository', () => {
  it('stores and replaces monthly memos without changing financial records', async () => {
    const repo = createSeededMemoryRepository();
    const before = await repo.listAllFixedCosts();
    expect(await repo.getMonthlyMemo('2026-11')).toBe('');
    await repo.setMonthlyMemo('2026-11', '첫 줄\n두 번째 줄');
    await repo.setMonthlyMemo('2026-12', '다음 달');
    await repo.setMonthlyMemo('2026-11', '수정');
    expect(await repo.listMonthlyMemos()).toEqual([
      { yearMonth: '2026-11', content: '수정' }, { yearMonth: '2026-12', content: '다음 달' },
    ]);
    expect(await repo.listAllFixedCosts()).toEqual(before);
    await expect(repo.setMonthlyMemo('2026-00', '오류')).rejects.toThrow();
    await repo.deleteAllMonthlyMemos();
    expect(await repo.listMonthlyMemos()).toEqual([]);
  });

  it('stores and retrieves the synced monthly emergency reserve separately from monthly memos', async () => {
    const repo = createSeededMemoryRepository();
    expect(await repo.getMonthlyEmergencyReserve()).toBeNull();

    const reserve = {
      balance: 3_000_000,
      updatedOn: '2026-11-30',
      coveredUntilYearMonth: '2027-05',
      updatedAt: '2026-11-30T04:00:00.000Z',
    };
    await repo.setMonthlyEmergencyReserve(reserve);
    await repo.deleteAllMonthlyMemos();

    expect(await repo.getMonthlyEmergencyReserve()).toEqual(reserve);
  });

  it('시드 고정비 39개 로드', async () => {
    const repo = createSeededMemoryRepository();
    expect(await repo.listFixedCosts('2026-07')).toHaveLength(39);
  });
  it('고정비 추가/수정/삭제', async () => {
    const repo = createSeededMemoryRepository();
    const added = await repo.addFixedCost({
      paymentMethod: '삼성카드', category: '구독', name: '테스트',
      amount: 5000, variability: '고정', active: true, sortOrder: 99, yearMonth: '2026-07',
    });
    expect((await repo.listFixedCosts('2026-07'))).toHaveLength(40);
    await repo.updateFixedCost(added.id, { amount: 6000 });
    const found = (await repo.listFixedCosts('2026-07')).find((f) => f.id === added.id);
    expect(found?.amount).toBe(6000);
    await repo.deleteFixedCost(added.id);
    expect(await repo.listFixedCosts('2026-07')).toHaveLength(39);
  });
  it('copies the previous month fixed costs when a new month is opened', async () => {
    const repo = createSeededMemoryRepository();
    const result = await repo.copyPreviousMonthFixedCosts('2026-08');
    const july = await repo.listFixedCosts('2026-07');
    const august = await repo.listFixedCosts('2026-08');

    expect(result).toMatchObject({ copiedCount: july.length });
    expect(august).toHaveLength(july.length);
    expect(august[0]).toMatchObject({ yearMonth: '2026-08', name: july[0].name, amount: july[0].amount });
    expect(august[0].id).not.toBe(july[0].id);
  });
  it('replaces the current month with the full previous-month fixed-cost list', async () => {
    const repo = createSeededMemoryRepository();
    const july = await repo.listFixedCosts('2026-07');
    const changedItem = july[0];
    await repo.addFixedCost({ ...changedItem, yearMonth: '2026-08', amount: changedItem.amount + 1 });
    await repo.addFixedCost({
      paymentMethod: '현금이체', category: '기타', name: '대상 월에만 있는 항목',
      amount: 1234, variability: '고정', active: true, sortOrder: 999, yearMonth: '2026-08',
    });

    const result = await repo.copyPreviousMonthFixedCosts('2026-08');
    const august = await repo.listFixedCosts('2026-08');

    expect(result).toMatchObject({ copiedCount: july.length });
    expect(august).toHaveLength(july.length);
    expect(august.find((item) => item.category === changedItem.category && item.name === changedItem.name)?.amount)
      .toBe(changedItem.amount);
    expect(august.find((item) => item.name === '대상 월에만 있는 항목')).toBeUndefined();
  });
  it('카드별 실제값 upsert (같은 월·카드는 덮어쓰기)', async () => {
    const repo = createSeededMemoryRepository();
    await repo.setActual('2026-07', '현대카드', 104000);
    await repo.setActual('2026-07', '현대카드', 120000);
    const list = await repo.listActuals('2026-07');
    expect(list).toHaveLength(1);
    expect(list[0].actualAmount).toBe(120000);
  });
  it('고정수입은 월별 수정 이력을 유지하고 다음 달 기본값은 보존한다', async () => {
    const repo = createSeededMemoryRepository();
    const salary = (await repo.listIncomeTemplates()).find((item) => item.name === '월급');
    expect(salary).toBeDefined();
    if (!salary) throw new Error('월급 고정수입이 없습니다.');

    await repo.setFixedIncome('2026-07', salary.id, 5200000);

    const july = await repo.listIncomes('2026-07');
    const august = await repo.listIncomes('2026-08');
    expect(july.find((item) => item.name === '월급')?.amount).toBe(5200000);
    expect(august.find((item) => item.name === '월급')?.amount).toBe(5400000);
  });
  it('아동수당 기본값은 2026년 8월부터 210,000원이다', async () => {
    const repo = createSeededMemoryRepository();

    const july = await repo.listIncomes('2026-07');
    const august = await repo.listIncomes('2026-08');
    const september = await repo.listIncomes('2026-09');

    expect(july.find((item) => item.name === '아동수당')?.amount).toBe(105000);
    expect(august.find((item) => item.name === '아동수당')?.amount).toBe(210000);
    expect(september.find((item) => item.name === '아동수당')?.amount).toBe(210000);
  });
  it('추가지출 CRUD + 월 필터', async () => {
    const repo = createSeededMemoryRepository();
    const a = await repo.addExtraSpending({ card: '현대카드', name: '코스트코', amount: 120000, spentOn: '2026-06-10' });
    await repo.addExtraSpending({ card: '신한카드', name: '지난달', amount: 5000, spentOn: '2026-05-10' });
    expect(await repo.listExtraSpendings('2026-07')).toHaveLength(1);
    expect(await repo.listAllExtraSpendings()).toHaveLength(2);
    await repo.updateExtraSpending(a.id, { amount: 130000 });
    expect((await repo.listExtraSpendings('2026-07'))[0].amount).toBe(130000);
    await repo.updateExtraSpending(a.id, { isSettled: true });
    expect((await repo.listExtraSpendings('2026-07'))[0].isSettled).toBe(true);
    await repo.updateExtraSpending(a.id, { isSettled: false });
    expect((await repo.listExtraSpendings('2026-07'))[0].isSettled).toBe(false);
    await repo.updateExtraSpending(a.id, { spentOn: '2026-06-20' });
    expect(await repo.listExtraSpendings('2026-07')).toHaveLength(0);
    expect(await repo.listExtraSpendings('2026-08')).toHaveLength(1);
    await repo.deleteExtraSpending(a.id);
    expect(await repo.listExtraSpendings('2026-07')).toHaveLength(0);
    await repo.deleteAllExtraSpendings();
    expect(await repo.listAllExtraSpendings()).toHaveLength(0);
  });

  it('stores a direct opening balance for each month', async () => {
    const repo = createSeededMemoryRepository();
    await repo.setMonthlyAccountBalance('2026-07', '월급통장', 100000);
    await repo.setMonthlyAccountBalance('2026-08', '월급통장', 150000);
    const balances = await repo.listMonthlyAccountBalances();
    expect(balances).toHaveLength(2);
    expect(balances[0]).toMatchObject({ yearMonth: '2026-07', accountName: '월급통장', openingAmount: 100000, isManual: true });
  });
});
