import React, { useState, useEffect, useMemo } from 'react';
import {
  Currency,
  Language,
  MonthlyBudget,
  MonthlyBudgetItem,
  Subscription,
} from '../types';
import {
  Calculator,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  Wallet,
  TrendingDown,
  PiggyBank,
  RefreshCw,
  DollarSign,
} from 'lucide-react';
import CategorySelect from '../components/CategorySelect';

interface SalaryBudgetProps {
  budgets: MonthlyBudget[];
  subscriptions?: Subscription[];
  onSaveBudget: (budget: Omit<MonthlyBudget, 'id'> & { id?: string }) => Promise<void>;
  language: Language;
  selectedCurrency: Currency;
  onCurrencyChange: (currency: Currency) => void;
  customCategories?: string[];
  categoryRenames?: Record<string, string>;
  onAddCustomCategory?: (name: string) => Promise<void> | void;
  onRenameCategory?: (oldName: string, newName: string) => Promise<void> | void;
}

const EXPENSE_CATEGORIES_PT = [
  'Moradia',
  'Contas Básicas',
  'Alimentação',
  'Transporte',
  'Cartão & Parcelas',
  'Saúde',
  'Educação',
  'Lazer',
  'Outros',
];

const EXPENSE_CATEGORIES_EN = [
  'Housing',
  'Utilities',
  'Food & Groceries',
  'Transport',
  'Credit & Installments',
  'Health',
  'Education',
  'Leisure',
  'Others',
];

export const SalaryBudget: React.FC<SalaryBudgetProps> = ({
  budgets = [],
  subscriptions = [],
  onSaveBudget,
  language,
  selectedCurrency,
  onCurrencyChange,
  customCategories,
  categoryRenames,
  onAddCustomCategory,
  onRenameCategory,
}) => {
  const isPT = language === 'pt-BR';
  const categories = isPT ? EXPENSE_CATEGORIES_PT : EXPENSE_CATEGORIES_EN;

  const activeBudget = useMemo(() => {
    const selCurr = selectedCurrency.toUpperCase();
    return budgets.find((b) => (b.currency || 'BRL').toUpperCase() === selCurr) || null;
  }, [budgets, selectedCurrency]);

  const [salaryInput, setSalaryInput] = useState<string>('');
  const [extraIncomes, setExtraIncomes] = useState<MonthlyBudgetItem[]>([]);
  const [expenses, setExpenses] = useState<MonthlyBudgetItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  // Quick add extra income
  const [showExtraIncomeForm, setShowExtraIncomeForm] = useState(false);
  const [extraName, setExtraName] = useState('');
  const [extraAmount, setExtraAmount] = useState('');

  // Quick add monthly cost
  const [costName, setCostName] = useState('');
  const [costAmount, setCostAmount] = useState('');
  const [costCategory, setCostCategory] = useState(categories[0]);

  // Inline edit state for cost items
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('');

  // Sync local state when Firestore budget or currency changes
  useEffect(() => {
    if (activeBudget) {
      setSalaryInput(activeBudget.salary > 0 ? String(activeBudget.salary) : '');
      setExtraIncomes(Array.isArray(activeBudget.extraIncomes) ? activeBudget.extraIncomes : []);
      setExpenses(Array.isArray(activeBudget.expenses) ? activeBudget.expenses : []);
    } else {
      setSalaryInput('');
      setExtraIncomes([]);
      setExpenses([]);
    }
    setEditingId(null);
  }, [activeBudget, selectedCurrency]);

  useEffect(() => {
    setCostCategory(categories[0]);
  }, [language]);

  const parseNumeric = (raw: string): number => {
    const normalized = raw.replace(/\s+/g, '').replace(',', '.');
    const val = parseFloat(normalized);
    return isNaN(val) || val < 0 ? 0 : val;
  };

  const formatCurrency = (val: number, cur: Currency = selectedCurrency) => {
    const symbol = cur === 'BRL' ? 'R$ ' : '$ ';
    const abs = Math.abs(Number(val) || 0);
    const formatted = abs.toLocaleString(cur === 'BRL' ? 'pt-BR' : 'en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return val < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
  };

  const persistBudget = async (
    nextSalary: number,
    nextExtras: MonthlyBudgetItem[],
    nextExpenses: MonthlyBudgetItem[]
  ) => {
    setIsSaving(true);
    try {
      await onSaveBudget({
        ...(activeBudget?.id ? { id: activeBudget.id } : {}),
        currency: selectedCurrency,
        salary: Math.max(0, nextSalary),
        extraIncomes: nextExtras,
        expenses: nextExpenses,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const salaryValue = parseNumeric(salaryInput);
  const savedSalaryValue = activeBudget ? Number(activeBudget.salary) || 0 : 0;
  const hasUnsavedSalary = Math.abs(salaryValue - savedSalaryValue) > 0.009;

  const extraIncomeTotal = useMemo(
    () => extraIncomes.filter((i) => i.enabled !== false).reduce((acc, i) => acc + (Number(i.amount) || 0), 0),
    [extraIncomes]
  );

  const totalIncome = salaryValue + extraIncomeTotal;

  // Compute running cumulative sums for each cost item
  const expensesWithRunning = useMemo(() => {
    let runningSum = 0;
    return expenses.map((item) => {
      const amt = item.enabled !== false ? Number(item.amount) || 0 : 0;
      runningSum += amt;
      return {
        ...item,
        cumulativeTotal: runningSum,
        remainingAfterItem: totalIncome - runningSum,
      };
    });
  }, [expenses, totalIncome]);

  const totalExpenses = useMemo(
    () => expenses.filter((i) => i.enabled !== false).reduce((acc, i) => acc + (Number(i.amount) || 0), 0),
    [expenses]
  );

  const leftover = totalIncome - totalExpenses;
  const spentPercent = totalIncome > 0 ? Math.min(100, Math.round((totalExpenses / totalIncome) * 100)) : 0;
  const leftoverPercent = totalIncome > 0 ? Math.max(0, Math.round((leftover / totalIncome) * 100)) : 0;

  const categoryBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    expenses
      .filter((e) => e.enabled !== false)
      .forEach((e) => {
        const cat = e.category || (isPT ? 'Outros' : 'Others');
        map[cat] = (map[cat] || 0) + (Number(e.amount) || 0);
      });
    return Object.entries(map)
      .map(([category, total]) => ({
        category,
        total,
        shareOfIncome: totalIncome > 0 ? Math.round((total / totalIncome) * 100) : 0,
        shareOfExpenses: totalExpenses > 0 ? Math.round((total / totalExpenses) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total);
  }, [expenses, totalIncome, totalExpenses, isPT]);

  const activeCurrencySubs = useMemo(
    () =>
      subscriptions.filter(
        (s) => s.status === 'ACTIVE' && (s.currency || 'BRL').toUpperCase() === selectedCurrency.toUpperCase()
      ),
    [subscriptions, selectedCurrency]
  );

  const handleSaveSalarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistBudget(salaryValue, extraIncomes, expenses);
  };

  const handleAddExtraIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = extraName.trim();
    const amt = parseNumeric(extraAmount);
    if (!name || amt <= 0) return;

    const newItem: MonthlyBudgetItem = {
      id: `inc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      amount: amt,
      category: isPT ? 'Renda Extra' : 'Extra Income',
      enabled: true,
    };
    const nextExtras = [...extraIncomes, newItem];
    setExtraIncomes(nextExtras);
    setExtraName('');
    setExtraAmount('');
    setShowExtraIncomeForm(false);
    await persistBudget(salaryValue, nextExtras, expenses);
  };

  const handleDeleteExtraIncome = async (id: string) => {
    const nextExtras = extraIncomes.filter((i) => i.id !== id);
    setExtraIncomes(nextExtras);
    await persistBudget(salaryValue, nextExtras, expenses);
  };

  const handleAddCost = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = costName.trim();
    const amt = parseNumeric(costAmount);
    if (!name || amt <= 0) return;

    const newCost: MonthlyBudgetItem = {
      id: `cost_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      amount: amt,
      category: costCategory,
      enabled: true,
    };
    const nextExpenses = [...expenses, newCost];
    setExpenses(nextExpenses);
    setCostName('');
    setCostAmount('');
    await persistBudget(salaryValue, extraIncomes, nextExpenses);
  };

  const handleToggleCostEnabled = async (id: string) => {
    const nextExpenses = expenses.map((item) =>
      item.id === id ? { ...item, enabled: item.enabled === false } : item
    );
    setExpenses(nextExpenses);
    await persistBudget(salaryValue, extraIncomes, nextExpenses);
  };

  const handleDeleteCost = async (id: string) => {
    const nextExpenses = expenses.filter((item) => item.id !== id);
    setExpenses(nextExpenses);
    await persistBudget(salaryValue, extraIncomes, nextExpenses);
  };

  const startEditCost = (item: MonthlyBudgetItem) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditAmount(String(item.amount));
    setEditCategory(item.category || categories[0]);
  };

  const handleSaveEditCost = async (id: string) => {
    const name = editName.trim();
    const amt = parseNumeric(editAmount);
    if (!name || amt <= 0) return;

    const nextExpenses = expenses.map((item) =>
      item.id === id ? { ...item, name, amount: amt, category: editCategory } : item
    );
    setExpenses(nextExpenses);
    setEditingId(null);
    await persistBudget(salaryValue, extraIncomes, nextExpenses);
  };

  const handleImportSubscriptions = async () => {
    if (activeCurrencySubs.length === 0) return;
    const existingNames = new Set(expenses.map((e) => e.name.trim().toLowerCase()));
    const toAdd: MonthlyBudgetItem[] = activeCurrencySubs
      .filter((s) => !existingNames.has(s.description.trim().toLowerCase()))
      .map((s) => ({
        id: `sub_${s.id}_${Date.now()}`,
        name: s.description,
        amount: Number(s.amount) || 0,
        category: isPT ? 'Contas Básicas' : 'Utilities',
        enabled: true,
      }));

    if (toAdd.length === 0) return;
    const nextExpenses = [...expenses, ...toAdd];
    setExpenses(nextExpenses);
    await persistBudget(salaryValue, extraIncomes, nextExpenses);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
              {isPT ? 'Salário & Custos do Mês' : 'Monthly Salary & Costs'}
            </h2>
            <p className="text-xs md:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {isPT
                ? 'Informe quanto ganha no mês, some todos os seus custos e veja quanto sobra no final.'
                : 'Enter your monthly earnings, add up every cost, and see what remains at the end of the month.'}
            </p>
          </div>
        </div>

        {/* CURRENCY TOGGLE */}
        <div className="flex items-center gap-3 self-start md:self-auto">
          {isSaving && (
            <span className="text-xs font-medium text-slate-400">
              {isPT ? 'Salvando...' : 'Saving...'}
            </span>
          )}
          <div className="bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 flex gap-1">
            <button
              type="button"
              onClick={() => onCurrencyChange('BRL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCurrency === 'BRL'
                  ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              BRL (R$)
            </button>
            <button
              type="button"
              onClick={() => onCurrencyChange('USD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCurrency === 'USD'
                  ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              USD ($)
            </button>
          </div>
        </div>
      </div>

      {/* 3 MAIN KPI METRICS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* TOTAL GANHOS */}
        <div className="bg-white dark:bg-slate-800/90 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isPT ? 'Quanto Ganho no Mês' : 'Monthly Earnings'}
            </span>
            <Wallet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <p className="text-2xl md:text-3xl font-bold text-slate-900 dark:text-white tracking-tight tabular-nums">
            {formatCurrency(totalIncome)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            {isPT ? 'Salário: ' : 'Salary: '}
            {formatCurrency(salaryValue)}
            {extraIncomeTotal > 0 && (
              <>
                {' · '}
                {isPT ? 'Extras: ' : 'Extras: '}
                {formatCurrency(extraIncomeTotal)}
              </>
            )}
          </p>
        </div>

        {/* TOTAL CUSTOS */}
        <div className="bg-white dark:bg-slate-800/90 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isPT ? 'Soma Total dos Custos' : 'Total Monthly Costs'}
            </span>
            <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <p className="text-2xl md:text-3xl font-bold text-rose-600 dark:text-rose-400 tracking-tight tabular-nums">
            {formatCurrency(totalExpenses)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            {expenses.filter((e) => e.enabled !== false).length}{' '}
            {isPT ? 'custos ativos' : 'active costs'}
            {' · '}
            {totalIncome > 0
              ? `${spentPercent}% ${isPT ? 'do ganho comprometido' : 'of earnings'}`
              : isPT
              ? 'Informe seu salário'
              : 'Enter your salary'}
          </p>
        </div>

        {/* QUANTO SOBRA NO FINAL */}
        <div className="bg-white dark:bg-slate-800/90 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isPT ? 'Quanto Me Sobra no Final' : 'Remaining at Month End'}
            </span>
            <PiggyBank
              className={`w-4 h-4 ${
                leftover >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            />
          </div>
          <p
            className={`text-2xl md:text-3xl font-bold tracking-tight tabular-nums ${
              leftover >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatCurrency(leftover)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            {leftover >= 0
              ? isPT
                ? `Saldo positivo · ${leftoverPercent}% livre`
                : `Positive balance · ${leftoverPercent}% free`
              : isPT
              ? `Faltam ${formatCurrency(Math.abs(leftover))} para fechar as contas`
              : `Short by ${formatCurrency(Math.abs(leftover))}`}
          </p>
        </div>
      </div>

      {/* MAIN TWO-COLUMN LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: SALARY + COST ADDER + ITEMIZED RUNNING LIST */}
        <div className="lg:col-span-8 space-y-6">
          {/* SALARY & EXTRA INCOME CARD */}
          <div className="bg-white dark:bg-slate-800/90 p-5 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isPT ? '1. Meu Salário e Ganhos do Mês' : '1. Monthly Salary & Earnings'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isPT
                    ? 'Digite quanto você recebe por mês e clique em salvar.'
                    : 'Enter your monthly take-home salary and save.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExtraIncomeForm((v) => !v)}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline self-start sm:self-auto whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showExtraIncomeForm
                  ? isPT
                    ? 'Fechar renda extra'
                    : 'Close extra income'
                  : isPT
                  ? '+ Adicionar renda extra'
                  : '+ Add extra income'}
              </button>
            </div>

            <form onSubmit={handleSaveSalarySubmit} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                  {selectedCurrency === 'BRL' ? 'R$' : '$'}
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={salaryInput}
                  onChange={(e) => setSalaryInput(e.target.value)}
                  onBlur={() => {
                    if (hasUnsavedSalary) {
                      persistBudget(salaryValue, extraIncomes, expenses);
                    }
                  }}
                  placeholder={isPT ? 'Ex: 3500.00' : 'Ex: 3500.00'}
                  aria-label={isPT ? 'Salário mensal' : 'Monthly salary'}
                  className="w-full pl-12 pr-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-lg font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {hasUnsavedSalary
                    ? isPT
                      ? 'Salvar Salário'
                      : 'Save Salary'
                    : isPT
                    ? 'Salário Salvo'
                    : 'Salary Saved'}
                </span>
              </button>
            </form>

            {/* EXTRA INCOMES SUB-FORM */}
            {showExtraIncomeForm && (
              <form
                onSubmit={handleAddExtraIncome}
                className="pt-4 border-t border-slate-100 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-12 gap-3"
              >
                <div className="sm:col-span-6">
                  <input
                    type="text"
                    required
                    value={extraName}
                    onChange={(e) => setExtraName(e.target.value)}
                    placeholder={isPT ? 'Descrição (ex: Vale, Freela, Comissão)' : 'Description (e.g. Bonus, Freelance)'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="sm:col-span-3 relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    {selectedCurrency === 'BRL' ? 'R$' : '$'}
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={extraAmount}
                    onChange={(e) => setExtraAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold text-xs hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                  >
                    {isPT ? 'Adicionar Ganho' : 'Add Earning'}
                  </button>
                </div>
              </form>
            )}

            {/* EXTRA INCOMES LIST */}
            {extraIncomes.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/70">
                {extraIncomes.map((inc) => (
                  <div key={inc.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{inc.name}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{formatCurrency(inc.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteExtraIncome(inc.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                        title={isPT ? 'Remover' : 'Remove'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* MONTHLY COSTS ADDER + RUNNING SUM TABLE */}
          <div className="bg-white dark:bg-slate-800/90 p-5 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isPT ? '2. Meus Custos do Mês (Soma Automática)' : '2. Monthly Costs (Auto-Sum)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isPT
                    ? 'Adicione aluguel, contas, mercado, parcelas e veja os custos somando linha por linha.'
                    : 'Add rent, utilities, groceries, or installments and watch the running total update.'}
                </p>
              </div>

              {activeCurrencySubs.length > 0 && (
                <button
                  type="button"
                  onClick={handleImportSubscriptions}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isPT ? 'Puxar Assinaturas Fixas' : 'Import Subscriptions'}</span>
                </button>
              )}
            </div>

            {/* ADD COST FORM */}
            <form onSubmit={handleAddCost} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <input
                  type="text"
                  required
                  value={costName}
                  onChange={(e) => setCostName(e.target.value)}
                  placeholder={isPT ? 'Qual é o custo? (Ex: Aluguel, Luz, Mercado...)' : 'Cost name (e.g. Rent, Internet...)'}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-3 relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                  {selectedCurrency === 'BRL' ? 'R$' : '$'}
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={costAmount}
                  onChange={(e) => setCostAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-2">
                <CategorySelect
                  value={costCategory}
                  onChange={setCostCategory}
                  baseCategories={categories}
                  customCategories={customCategories}
                  categoryRenames={categoryRenames}
                  onAddCustomCategory={onAddCustomCategory}
                  onRenameCategory={onRenameCategory}
                  language={language}
                  compact
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isPT ? 'Somar Custo' : 'Add Cost'}</span>
                </button>
              </div>
            </form>

            {/* RUNNING TOTAL LIST */}
            {expensesWithRunning.length === 0 ? (
              <div className="py-12 text-center border-t border-slate-100 dark:border-slate-700">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  {isPT ? 'Nenhum custo mensal adicionado ainda' : 'No monthly costs added yet'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  {isPT
                    ? 'Adicione seus gastos mensais acima (aluguel, energia, alimentação, parcelas) para ir somando automaticamente e calcular quanto sobra do seu salário.'
                    : 'Add your monthly bills and expenses above to automatically sum them up and calculate your remaining balance.'}
                </p>
              </div>
            ) : (
              <div className="border-t border-slate-100 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/70">
                {expensesWithRunning.map((item, idx) => {
                  const isEnabled = item.enabled !== false;
                  const isEditing = editingId === item.id;

                  return (
                    <div
                      key={item.id}
                      className={`py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-opacity ${
                        isEnabled ? 'opacity-100' : 'opacity-50'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="sm:col-span-5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                          />
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                            className="sm:col-span-3 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-white tabular-nums"
                          />
                          <div className="sm:col-span-2">
                            <CategorySelect
                              value={editCategory}
                              onChange={setEditCategory}
                              baseCategories={categories}
                              customCategories={customCategories}
                              categoryRenames={categoryRenames}
                              onAddCustomCategory={onAddCustomCategory}
                              onRenameCategory={onRenameCategory}
                              language={language}
                              compact
                              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200"
                            />
                          </div>
                          <div className="sm:col-span-2 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleSaveEditCost(item.id)}
                              className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 cursor-pointer"
                              title={isPT ? 'Confirmar' : 'Confirm'}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="p-2 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                              title={isPT ? 'Cancelar' : 'Cancel'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {/* LEFT INFO */}
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              onChange={() => handleToggleCostEnabled(item.id)}
                              aria-label={isPT ? `Incluir ${item.name} na soma` : `Include ${item.name}`}
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-sm font-semibold text-slate-900 dark:text-white truncate ${
                                  !isEnabled ? 'line-through' : ''
                                }`}
                              >
                                {String(idx + 1).padStart(2, '0')}. {item.name}
                              </p>
                              <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                <span>{item.category}</span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {isPT ? 'Soma acumulada:' : 'Running sum:'}{' '}
                                  <strong className="text-slate-700 dark:text-slate-300">
                                    {formatCurrency(item.cumulativeTotal)}
                                  </strong>
                                </span>
                                {totalIncome > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className={
                                        item.remainingAfterItem >= 0
                                          ? 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-rose-600 dark:text-rose-400'
                                      }
                                    >
                                      {isPT ? 'Sobra após este:' : 'Left after:'}{' '}
                                      {formatCurrency(item.remainingAfterItem)}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* RIGHT VALUE & ACTIONS */}
                          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-7 sm:pl-0">
                            <span className="text-sm font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                              -{formatCurrency(item.amount)}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditCost(item)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors cursor-pointer"
                                title={isPT ? 'Editar custo' : 'Edit cost'}
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCost(item.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                                title={isPT ? 'Excluir custo' : 'Delete cost'}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: FINAL MONTHLY RESULT SUMMARY */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-800/90 p-5 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-700 lg:sticky lg:top-6 space-y-5">
          <div className="border-b border-slate-100 dark:border-slate-700 pb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isPT ? 'Fechamento do Mês' : 'Monthly Summary'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isPT ? 'Resumo automático entre ganhos e custos' : 'Automatic earnings vs. costs breakdown'}
            </p>
          </div>

          {/* CONSUMPTION BAR */}
          <div>
            <div className="flex justify-between text-xs font-medium text-slate-500 dark:text-slate-400 mb-2 tabular-nums">
              <span>{isPT ? 'Comprometido com custos' : 'Used by costs'}</span>
              <span>{spentPercent}%</span>
            </div>
            <div className="w-full bg-slate-100 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  leftover >= 0 ? 'bg-blue-600' : 'bg-rose-600'
                }`}
                style={{ width: `${spentPercent}%` }}
              />
            </div>
          </div>

          {/* CATEGORY BREAKDOWN */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isPT ? 'Custos por categoria' : 'Costs by category'}
            </p>
            {categoryBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                {isPT ? 'Adicione custos para ver a divisão.' : 'Add costs to see the breakdown.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-700/70">
                {categoryBreakdown.map((cat) => (
                  <div key={cat.category} className="py-2 flex items-center justify-between text-xs gap-2">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate block">
                        {cat.category}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {totalIncome > 0
                          ? `${cat.shareOfIncome}% ${isPT ? 'do salário' : 'of income'}`
                          : `${cat.shareOfExpenses}% ${isPT ? 'dos custos' : 'of costs'}`}
                      </span>
                    </div>
                    <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                      {formatCurrency(cat.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* FINAL RESULT CALCULATION */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-700 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">
                {isPT ? 'Total que ganho' : 'Total earnings'}
              </span>
              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatCurrency(totalIncome)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">
                {isPT ? 'Total dos custos' : 'Total costs'}
              </span>
              <span className="font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                -{formatCurrency(totalExpenses)}
              </span>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                  {isPT ? 'Sobra no final do mês' : 'Net leftover'}
                </span>
                <span className="text-[11px] text-slate-400">
                  {leftover >= 0
                    ? isPT
                      ? 'Valor livre para guardar ou gastar'
                      : 'Free amount left'
                    : isPT
                    ? 'Custos acima do salário'
                    : 'Costs exceed earnings'}
                </span>
              </div>
              <span
                className={`text-xl font-bold tabular-nums ${
                  leftover >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatCurrency(leftover)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SalaryBudget;
