import type { FixedCost, Income, IncomeTemplate, MonthlyCardActual, ExtraSpending, CardMethod, AccountName, MonthlyAccountBalance } from '../types';
import { type Repository, type ExtraSpendingInput, type ExtraSpendingPatch, type IncomeInput } from './repository';
import { SEED_FIXED_COSTS, SEED_INCOME_TEMPLATES } from './seedData';
import { billingMonthFor, previousYearMonth } from '../lib/billing';
import { defaultIncomeAmount } from '../lib/incomeDefaults';
import { validateMonthlyMemo } from '../lib/monthlyMemo';
import type { MonthlyEmergencyReserveRecord } from '../lib/monthlyEmergencyReserve';

const uid = () =>
  (globalThis.crypto?.randomUUID?.() ?? `id_${Math.random().toString(36).slice(2)}`);

export class MemoryRepository implements Repository {
  private fixedCosts: FixedCost[] = [];
  private incomes: Income[] = [];
  private incomeTemplates: IncomeTemplate[] = [];
  private actuals: MonthlyCardActual[] = [];
  private extras: ExtraSpending[] = [];
  private monthlyAccountBalances: MonthlyAccountBalance[] = [];
  private monthlyMemos = new Map<string, string>();
  private monthlyEmergencyReserve: MonthlyEmergencyReserveRecord | null = null;

  async getMonthlyMemo(yearMonth: string) {
    validateMonthlyMemo({ yearMonth, content: '' });
    return this.monthlyMemos.get(yearMonth) ?? '';
  }
  async setMonthlyMemo(yearMonth: string, content: string) {
    const memo = validateMonthlyMemo({ yearMonth, content });
    this.monthlyMemos.set(memo.yearMonth, memo.content);
  }
  async listMonthlyMemos() {
    return [...this.monthlyMemos].map(([yearMonth, content]) => ({ yearMonth, content }))
      .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth));
  }
  async deleteAllMonthlyMemos() {
    this.monthlyMemos.clear();
  }

  async getMonthlyEmergencyReserve() {
    return this.monthlyEmergencyReserve ? { ...this.monthlyEmergencyReserve } : null;
  }
  async setMonthlyEmergencyReserve(record: MonthlyEmergencyReserveRecord) {
    this.monthlyEmergencyReserve = { ...record };
  }

  async listFixedCosts(yearMonth: string) {
    return this.fixedCosts.filter((item) => item.yearMonth === yearMonth)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }
  async listAllFixedCosts() {
    return [...this.fixedCosts].sort((a, b) => a.yearMonth.localeCompare(b.yearMonth) || a.sortOrder - b.sortOrder);
  }
  async copyPreviousMonthFixedCosts(yearMonth: string) {
    const previousItems = await this.listFixedCosts(previousYearMonth(yearMonth));
    this.fixedCosts = [
      ...this.fixedCosts.filter((item) => item.yearMonth !== yearMonth),
      ...previousItems.map((item) => ({ ...item, id: uid(), yearMonth })),
    ];
    return { copiedCount: previousItems.length };
  }
  async addFixedCost(data: Omit<FixedCost, 'id'>) {
    const item = { ...data, id: uid() };
    this.fixedCosts.push(item);
    return item;
  }
  async updateFixedCost(id: string, patch: Partial<Omit<FixedCost, 'id'>>) {
    const i = this.fixedCosts.findIndex((f) => f.id === id);
    if (i >= 0) this.fixedCosts[i] = { ...this.fixedCosts[i], ...patch };
  }
  async deleteFixedCost(id: string) {
    this.fixedCosts = this.fixedCosts.filter((f) => f.id !== id);
  }

  async listIncomes(yearMonth: string) {
    const monthlyItems = this.incomes.filter((income) => income.yearMonth === yearMonth);
    const fixedIncome = this.incomeTemplates
      .filter((template) => template.active)
      .map((template) => monthlyItems.find((income) => income.templateId === template.id) ?? {
        id: `default-${template.id}-${yearMonth}`,
        yearMonth,
        type: '고정수입' as const,
        name: template.name,
        amount: defaultIncomeAmount(template, yearMonth),
        active: template.active,
        templateId: template.id,
      });
    const nonFixedIncome = monthlyItems.filter((income) => (
      income.type !== '고정수입' || !this.incomeTemplates.some((template) => template.id === income.templateId && template.active)
    ));
    return [...fixedIncome, ...nonFixedIncome];
  }
  async listAllIncomes() {
    return [...this.incomes];
  }
  async addIncome(data: IncomeInput) {
    const item = { ...data, id: uid() };
    this.incomes.push(item);
    return item;
  }
  async updateIncome(id: string, patch: Partial<Omit<Income, 'id'>>) {
    const i = this.incomes.findIndex((x) => x.id === id);
    if (i >= 0) this.incomes[i] = { ...this.incomes[i], ...patch };
  }
  async deleteIncome(id: string) {
    this.incomes = this.incomes.filter((x) => x.id !== id);
  }
  async listIncomeTemplates() {
    return [...this.incomeTemplates];
  }
  async addIncomeTemplate(data: Omit<IncomeTemplate, 'id'>) {
    const item = { ...data, id: uid() };
    this.incomeTemplates.push(item);
    return item;
  }
  async updateIncomeTemplate(id: string, patch: Partial<Omit<IncomeTemplate, 'id'>>) {
    const index = this.incomeTemplates.findIndex((item) => item.id === id);
    if (index >= 0) this.incomeTemplates[index] = { ...this.incomeTemplates[index], ...patch };
  }
  async deleteIncomeTemplate(id: string) {
    this.incomeTemplates = this.incomeTemplates.filter((item) => item.id !== id);
  }
  async setFixedIncome(yearMonth: string, templateId: string, amount: number) {
    const template = this.incomeTemplates.find((item) => item.id === templateId);
    if (!template) throw new Error('고정수입 항목을 찾을 수 없습니다.');
    const index = this.incomes.findIndex((item) => item.yearMonth === yearMonth && item.templateId === templateId);
    const item: Income = {
      id: index >= 0 ? this.incomes[index].id : uid(),
      yearMonth,
      type: '고정수입',
      name: template.name,
      amount,
      active: template.active,
      templateId,
    };
    if (index >= 0) this.incomes[index] = item;
    else this.incomes.push(item);
  }

  async listActuals(yearMonth: string) {
    return this.actuals.filter((a) => a.yearMonth === yearMonth);
  }
  async setActual(yearMonth: string, card: CardMethod, amount: number) {
    const i = this.actuals.findIndex(
      (a) => a.yearMonth === yearMonth && a.paymentMethod === card,
    );
    if (i >= 0) this.actuals[i] = { ...this.actuals[i], actualAmount: amount };
    else this.actuals.push({ id: uid(), yearMonth, paymentMethod: card, actualAmount: amount });
  }
  async listAllActuals() {
    return [...this.actuals];
  }
  async deleteAllActuals() {
    this.actuals = [];
  }

  async listExtraSpendings(yearMonth: string) {
    return this.extras
      .filter((e) => e.yearMonth === yearMonth)
      .sort((a, b) => b.spentOn.localeCompare(a.spentOn) || b.createdAt.localeCompare(a.createdAt));
  }
  async addExtraSpending(data: ExtraSpendingInput) {
    const item: ExtraSpending = {
      ...data,
      yearMonth: billingMonthFor(data.card, data.spentOn),
      id: uid(),
      createdAt: new Date().toISOString(),
      isSettled: false,
    };
    this.extras.push(item);
    return item;
  }
  async updateExtraSpending(id: string, patch: ExtraSpendingPatch) {
    const i = this.extras.findIndex((e) => e.id === id);
    if (i >= 0) {
      const next = { ...this.extras[i], ...patch };
      this.extras[i] = (patch.card !== undefined || patch.spentOn !== undefined)
        ? { ...next, yearMonth: billingMonthFor(next.card, next.spentOn) }
        : next;
    }
  }
  async deleteExtraSpending(id: string) {
    this.extras = this.extras.filter((e) => e.id !== id);
  }
  async listAllExtraSpendings() {
    return [...this.extras];
  }
  async deleteAllExtraSpendings() {
    this.extras = [];
  }

  async listMonthlyAccountBalances() {
    return [...this.monthlyAccountBalances].sort((a, b) => a.yearMonth.localeCompare(b.yearMonth) || a.accountName.localeCompare(b.accountName));
  }
  async setMonthlyAccountBalance(yearMonth: string, accountName: AccountName, openingAmount: number) {
    const index = this.monthlyAccountBalances.findIndex((item) => item.yearMonth === yearMonth && item.accountName === accountName);
    const item: MonthlyAccountBalance = {
      id: index >= 0 ? this.monthlyAccountBalances[index].id : uid(), yearMonth, accountName,
      openingAmount: Math.max(0, Math.round(openingAmount)), isManual: true,
    };
    if (index >= 0) this.monthlyAccountBalances[index] = item;
    else this.monthlyAccountBalances.push(item);
  }
  async replaceAutomaticMonthlyAccountBalances(items: MonthlyAccountBalance[]) {
    this.monthlyAccountBalances = [
      ...this.monthlyAccountBalances.filter((item) => item.isManual),
      ...items.map((item) => ({ ...item, isManual: false })),
    ];
  }
  async replaceMonthlyAccountBalances(items: MonthlyAccountBalance[]) {
    this.monthlyAccountBalances = items.map((item) => ({ ...item, openingAmount: Math.max(0, item.openingAmount) }));
  }
}

export function createSeededMemoryRepository(): MemoryRepository {
  const repo = new MemoryRepository();
  SEED_FIXED_COSTS.forEach((f) => void repo.addFixedCost({ ...f, yearMonth: '2026-07' }));
  SEED_INCOME_TEMPLATES.forEach((income) => void repo.addIncomeTemplate(income));
  return repo;
}
