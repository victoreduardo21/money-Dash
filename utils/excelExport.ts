import * as XLSX from 'xlsx';
import {
  Currency,
  CreditTransaction,
  Goal,
  Investment,
  Language,
  PersonalTransaction,
  Subscription,
  TransactionType,
} from '../types';

function formatShortDate(dateStr: string | undefined, isPT: boolean): string {
  if (!dateStr) return '';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return isPT
    ? `${parts[2]}/${parts[1]}/${parts[0]}`
    : `${parts[1]}/${parts[2]}/${parts[0]}`;
}

function autoFitColumns(rows: Record<string, unknown>[]): { wch: number }[] {
  if (!rows.length) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    const maxVal = rows.reduce((max, row) => {
      const len = String(row[key] ?? '').length;
      return Math.max(max, len);
    }, key.length);
    return { wch: Math.min(Math.max(maxVal + 3, 12), 45) };
  });
}

export function exportTransactionsToExcel(params: {
  transactions: PersonalTransaction[];
  totals: { income: number; expense: number; balance: number };
  currency: Currency;
  language: Language;
  startDate?: string;
  endDate?: string;
  filterCategory?: string;
  filterType?: string;
  userName?: string;
}) {
  const {
    transactions,
    totals,
    currency,
    language,
    startDate,
    endDate,
    filterCategory,
    filterType,
    userName,
  } = params;
  const isPT = language === 'pt-BR';

  const summaryRows = [
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Relatório' : 'Report',
      [isPT ? 'Valor' : 'Value']: isPT
        ? 'Extrato de Transações — Money Dashs'
        : 'Transactions Statement — Money Dashs',
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Usuário' : 'User',
      [isPT ? 'Valor' : 'Value']: userName || '-',
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Moeda' : 'Currency',
      [isPT ? 'Valor' : 'Value']: currency,
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Período' : 'Period',
      [isPT ? 'Valor' : 'Value']:
        startDate || endDate
          ? `${startDate || '...'} → ${endDate || '...'}`
          : isPT
            ? 'Todo o histórico'
            : 'All time',
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Filtro Categoria' : 'Category Filter',
      [isPT ? 'Valor' : 'Value']:
        !filterCategory || filterCategory === 'ALL'
          ? isPT
            ? 'Todas'
            : 'All'
          : filterCategory,
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Filtro Tipo' : 'Type Filter',
      [isPT ? 'Valor' : 'Value']:
        !filterType || filterType === 'ALL'
          ? isPT
            ? 'Todos'
            : 'All'
          : filterType,
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Total de Receitas' : 'Total Income',
      [isPT ? 'Valor' : 'Value']: Number(totals.income.toFixed(2)),
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Total de Despesas' : 'Total Expenses',
      [isPT ? 'Valor' : 'Value']: Number(totals.expense.toFixed(2)),
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Saldo Líquido' : 'Net Balance',
      [isPT ? 'Valor' : 'Value']: Number(totals.balance.toFixed(2)),
    },
    {
      [isPT ? 'Indicador' : 'Metric']: isPT ? 'Qtd. Lançamentos' : 'Transactions Count',
      [isPT ? 'Valor' : 'Value']: transactions.length,
    },
  ];

  const txRows = transactions.map((tx) => ({
    [isPT ? 'Data' : 'Date']: formatShortDate(tx.date, isPT),
    [isPT ? 'Descrição' : 'Description']: tx.description || '',
    [isPT ? 'Categoria' : 'Category']: tx.category || '',
    [isPT ? 'Tipo' : 'Type']:
      tx.type === TransactionType.Receita
        ? isPT
          ? 'Receita'
          : 'Income'
        : isPT
          ? 'Despesa'
          : 'Expense',
    [isPT ? 'Moeda' : 'Currency']: tx.currency || currency,
    [isPT ? 'Valor' : 'Amount']:
      tx.type === TransactionType.Receita
        ? Number((Number(tx.amount) || 0).toFixed(2))
        : -Number((Number(tx.amount) || 0).toFixed(2)),
  }));

  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  summarySheet['!cols'] = autoFitColumns(summaryRows);
  XLSX.utils.book_append_sheet(wb, summarySheet, isPT ? 'Resumo' : 'Summary');

  const txSheet = XLSX.utils.json_to_sheet(
    txRows.length
      ? txRows
      : [{ [isPT ? 'Aviso' : 'Notice']: isPT ? 'Nenhuma transação encontrada.' : 'No transactions found.' }]
  );
  txSheet['!cols'] = autoFitColumns(txRows);
  XLSX.utils.book_append_sheet(wb, txSheet, isPT ? 'Transações' : 'Transactions');

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `extrato_transacoes_${currency}_${dateTag}.xlsx`);
}

export function exportReportsToExcel(params: {
  transactions: PersonalTransaction[];
  creditTransactions: CreditTransaction[];
  investments: Investment[];
  goals: Goal[];
  subscriptions: Subscription[];
  monthlyData: { name: string; income: number; expense: number; balance: number }[];
  monthTotals: {
    rec: number;
    despReal: number;
    saldoTotal: number;
    patrimonioTotalAtivos: number;
    patrimonioInvestimentos: number;
    patrimonioMetas: number;
  };
  selectedMonth: string;
  selectedYear: string;
  currency: Currency;
  language: Language;
  userName?: string;
}) {
  const {
    transactions,
    creditTransactions,
    investments,
    goals,
    subscriptions,
    monthlyData,
    monthTotals,
    selectedMonth,
    selectedYear,
    currency,
    language,
    userName,
  } = params;
  const isPT = language === 'pt-BR';

  const wb = XLSX.utils.book_new();

  // Sheet 1: Summary
  const summaryRows = [
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Relatório Financeiro' : 'Financial Report', [isPT ? 'Valor' : 'Value']: 'Money Dashs' },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Usuário' : 'User', [isPT ? 'Valor' : 'Value']: userName || '-' },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Mês Analisado' : 'Selected Month', [isPT ? 'Valor' : 'Value']: selectedMonth },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Moeda' : 'Currency', [isPT ? 'Valor' : 'Value']: currency },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Receita do Mês' : 'Monthly Income', [isPT ? 'Valor' : 'Value']: Number(monthTotals.rec.toFixed(2)) },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Custo de Vida (Despesas Reais)' : 'Real Expenses', [isPT ? 'Valor' : 'Value']: Number(monthTotals.despReal.toFixed(2)) },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Investimentos Tradicionais' : 'Investments', [isPT ? 'Valor' : 'Value']: Number(monthTotals.patrimonioInvestimentos.toFixed(2)) },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Valor Guardado em Metas' : 'Saved in Goals', [isPT ? 'Valor' : 'Value']: Number(monthTotals.patrimonioMetas.toFixed(2)) },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Patrimônio Total em Ativos' : 'Total Asset Equity', [isPT ? 'Valor' : 'Value']: Number(monthTotals.patrimonioTotalAtivos.toFixed(2)) },
    { [isPT ? 'Indicador' : 'Metric']: isPT ? 'Saldo Disponível em Conta' : 'Available Cash Balance', [isPT ? 'Valor' : 'Value']: Number(monthTotals.saldoTotal.toFixed(2)) },
  ];
  const s1 = XLSX.utils.json_to_sheet(summaryRows);
  s1['!cols'] = autoFitColumns(summaryRows);
  XLSX.utils.book_append_sheet(wb, s1, isPT ? 'Resumo Mensal' : 'Monthly Summary');

  // Sheet 2: Annual Cash Flow
  const flowRows = monthlyData.map((m) => ({
    [isPT ? 'Mês' : 'Month']: m.name,
    [isPT ? 'Receitas' : 'Income']: Number(m.income.toFixed(2)),
    [isPT ? 'Gastos Reais' : 'Expenses']: Number(m.expense.toFixed(2)),
    [isPT ? 'Saldo Acumulado' : 'Running Balance']: Number(m.balance.toFixed(2)),
  }));
  const s2 = XLSX.utils.json_to_sheet(flowRows);
  s2['!cols'] = autoFitColumns(flowRows);
  XLSX.utils.book_append_sheet(wb, s2, isPT ? `Fluxo ${selectedYear}` : `Cashflow ${selectedYear}`);

  // Sheet 3: Transactions for selected year & currency
  const txRows = transactions
    .filter((tx) => (tx.currency || 'BRL') === currency && (!selectedYear || tx.date.startsWith(selectedYear)))
    .map((tx) => ({
      [isPT ? 'Data' : 'Date']: formatShortDate(tx.date, isPT),
      [isPT ? 'Descrição' : 'Description']: tx.description,
      [isPT ? 'Categoria' : 'Category']: tx.category,
      [isPT ? 'Tipo' : 'Type']: tx.type,
      [isPT ? 'Valor' : 'Amount']:
        tx.type === TransactionType.Receita
          ? Number((Number(tx.amount) || 0).toFixed(2))
          : -Number((Number(tx.amount) || 0).toFixed(2)),
    }));
  const s3 = XLSX.utils.json_to_sheet(
    txRows.length ? txRows : [{ [isPT ? 'Aviso' : 'Notice']: isPT ? 'Sem lançamentos no ano selecionado.' : 'No records for selected year.' }]
  );
  s3['!cols'] = autoFitColumns(txRows);
  XLSX.utils.book_append_sheet(wb, s3, isPT ? 'Transações' : 'Transactions');

  // Sheet 4: Investments & Goals
  const assetRows = [
    ...investments
      .filter((i) => (i.currency || 'BRL') === currency && !i.goalId)
      .map((i) => ({
        [isPT ? 'Tipo' : 'Type']: isPT ? 'Investimento' : 'Investment',
        [isPT ? 'Nome' : 'Name']: i.name,
        [isPT ? 'Categoria' : 'Category']: i.category || '-',
        [isPT ? 'Valor Aplicado / Meta' : 'Initial / Target']: Number((Number(i.initialAmount) || 0).toFixed(2)),
        [isPT ? 'Valor Atual' : 'Current Value']: Number((Number(i.currentValue) || 0).toFixed(2)),
        [isPT ? 'Rentabilidade (%)' : 'Yield (%)']: Number(i.yieldRate || 0),
      })),
    ...goals
      .filter((g) => (g.currency || 'BRL') === currency)
      .map((g) => ({
        [isPT ? 'Tipo' : 'Type']: isPT ? 'Meta' : 'Goal',
        [isPT ? 'Nome' : 'Name']: g.title,
        [isPT ? 'Categoria' : 'Category']: g.category || '-',
        [isPT ? 'Valor Aplicado / Meta' : 'Initial / Target']: Number((Number(g.targetAmount) || 0).toFixed(2)),
        [isPT ? 'Valor Atual' : 'Current Value']: Number((Number(g.currentAmount) || 0).toFixed(2)),
        [isPT ? 'Rentabilidade (%)' : 'Yield (%)']:
          g.targetAmount > 0 ? Number(((g.currentAmount / g.targetAmount) * 100).toFixed(1)) : 0,
      })),
  ];
  const s4 = XLSX.utils.json_to_sheet(
    assetRows.length ? assetRows : [{ [isPT ? 'Aviso' : 'Notice']: isPT ? 'Sem ativos ou metas.' : 'No assets or goals.' }]
  );
  s4['!cols'] = autoFitColumns(assetRows);
  XLSX.utils.book_append_sheet(wb, s4, isPT ? 'Investimentos e Metas' : 'Assets & Goals');

  // Sheet 5: Subscriptions
  const subRows = subscriptions
    .filter((s) => (s.currency || 'BRL') === currency)
    .map((s) => ({
      [isPT ? 'Serviço' : 'Service']: s.description,
      [isPT ? 'Categoria' : 'Category']: s.category,
      [isPT ? 'Vencimento (Dia)' : 'Due Day']: s.dueDay,
      [isPT ? 'Status' : 'Status']: s.status,
      [isPT ? 'Valor' : 'Amount']: Number((Number(s.amount) || 0).toFixed(2)),
    }));
  const s5 = XLSX.utils.json_to_sheet(
    subRows.length ? subRows : [{ [isPT ? 'Aviso' : 'Notice']: isPT ? 'Sem assinaturas.' : 'No subscriptions.' }]
  );
  s5['!cols'] = autoFitColumns(subRows);
  XLSX.utils.book_append_sheet(wb, s5, isPT ? 'Assinaturas' : 'Subscriptions');

  // Sheet 6: Credit Card Transactions
  const creditRows = creditTransactions
    .filter((ctx) => !selectedYear || ctx.date.startsWith(selectedYear))
    .map((ctx) => ({
      [isPT ? 'Data' : 'Date']: formatShortDate(ctx.date, isPT),
      [isPT ? 'Descrição' : 'Description']: ctx.description,
      [isPT ? 'Categoria' : 'Category']: ctx.category,
      [isPT ? 'Parcelas' : 'Installments']: `${ctx.installments || 1}/${ctx.totalInstallments || 1}`,
      [isPT ? 'Status' : 'Status']: ctx.status || 'PENDING',
      [isPT ? 'Valor' : 'Amount']: Number((Number(ctx.amount) || 0).toFixed(2)),
    }));
  const s6 = XLSX.utils.json_to_sheet(
    creditRows.length ? creditRows : [{ [isPT ? 'Aviso' : 'Notice']: isPT ? 'Sem faturas de cartão.' : 'No credit entries.' }]
  );
  s6['!cols'] = autoFitColumns(creditRows);
  XLSX.utils.book_append_sheet(wb, s6, isPT ? 'Cartão de Crédito' : 'Credit Cards');

  XLSX.writeFile(wb, `relatorio_financeiro_${currency}_${selectedMonth}.xlsx`);
}
