import { roundMoney } from '@benixms/shared';
import { prisma, type DbClient } from '../db.js';
import { previousPeriod, resolvePeriod, type PeriodRange } from '../lib/periods.js';

function num(v: unknown): number {
  if (v === null || v === undefined) return 0;
  return Number(v);
}

export interface SalesSummary {
  salesCount: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  returnsTotal: number;
  itemsSold: number;
  paymentBreakdown: { method: string; amount: number }[];
}

export async function getSalesSummary(
  businessId: string,
  range: PeriodRange,
  client: DbClient = prisma,
): Promise<SalesSummary> {
  const where = { businessId, deletedAt: null, createdAt: { gte: range.from, lte: range.to } };
  const agg = await client.sale.aggregate({
    where,
    _sum: { total: true, cogs: true, grossProfit: true },
    _count: { _all: true },
  });
  const returns = await client.saleReturn.findMany({
    where: { businessId, createdAt: { gte: range.from, lte: range.to } },
    include: { items: true },
  });
  const returnsTotal = roundMoney(returns.reduce((a, r) => a + num(r.totalRefund), 0));
  const cogsReversed = roundMoney(
    returns.reduce((a, r) => a + r.items.reduce((b, it) => b + num(it.cogsReversed), 0), 0),
  );
  const items = await client.saleItem.aggregate({
    where: { sale: where },
    _sum: { quantity: true },
  });
  const paymentGroups = await client.payment.groupBy({
    by: ['method'],
    where: { businessId, direction: 'IN', date: { gte: range.from, lte: range.to } },
    _sum: { amount: true },
  });

  const revenue = roundMoney(num(agg._sum.total) - returnsTotal);
  const cogs = roundMoney(num(agg._sum.cogs) - cogsReversed);
  return {
    salesCount: agg._count._all,
    revenue,
    cogs,
    grossProfit: roundMoney(revenue - cogs),
    returnsTotal,
    itemsSold: roundMoney(num(items._sum.quantity)),
    paymentBreakdown: paymentGroups
      .map((g) => ({ method: g.method, amount: roundMoney(num(g._sum.amount)) }))
      .sort((a, b) => b.amount - a.amount),
  };
}

export async function getExpensesTotal(businessId: string, range: PeriodRange, client: DbClient = prisma) {
  const agg = await client.expense.aggregate({
    where: { businessId, date: { gte: range.from, lte: range.to } },
    _sum: { amount: true },
  });
  return roundMoney(num(agg._sum.amount));
}

export async function getPurchasesTotal(businessId: string, range: PeriodRange, client: DbClient = prisma) {
  const agg = await client.purchase.aggregate({
    where: { businessId, deletedAt: null, purchaseDate: { gte: range.from, lte: range.to } },
    _sum: { total: true },
    _count: { _all: true },
  });
  return { total: roundMoney(num(agg._sum.total)), count: agg._count._all };
}

export async function getCashReceived(businessId: string, range: PeriodRange, client: DbClient = prisma) {
  const agg = await client.payment.aggregate({
    where: { businessId, direction: 'IN', date: { gte: range.from, lte: range.to } },
    _sum: { amount: true },
  });
  return roundMoney(num(agg._sum.amount));
}

export async function getDebtsTotals(businessId: string, client: DbClient = prisma) {
  const [cust, supp] = await Promise.all([
    client.customer.aggregate({ where: { businessId }, _sum: { outstandingBalance: true } }),
    client.supplier.aggregate({ where: { businessId }, _sum: { balance: true } }),
  ]);
  return {
    customerDebts: roundMoney(num(cust._sum.outstandingBalance)),
    supplierDebts: roundMoney(num(supp._sum.balance)),
  };
}

export async function getInventoryValuation(businessId: string, client: DbClient = prisma) {
  const products = await client.product.findMany({
    where: { businessId, deletedAt: null },
    select: { quantityOnHand: true, weightedAvgCost: true },
  });
  return roundMoney(products.reduce((a, p) => a + num(p.quantityOnHand) * num(p.weightedAvgCost), 0));
}

export async function getProductSales(businessId: string, range: PeriodRange, client: DbClient = prisma) {
  const items = await client.saleItem.findMany({
    where: {
      sale: { businessId, deletedAt: null, createdAt: { gte: range.from, lte: range.to } },
    },
    select: {
      productId: true,
      quantity: true,
      lineTotal: true,
      cogs: true,
      product: { select: { id: true, name: true, unit: true } },
    },
  });
  const map = new Map<
    string,
    { productId: string; name: string; unit: string; quantity: number; revenue: number; cogs: number; profit: number }
  >();
  for (const it of items) {
    const cur = map.get(it.productId) ?? {
      productId: it.productId,
      name: it.product.name,
      unit: it.product.unit,
      quantity: 0,
      revenue: 0,
      cogs: 0,
      profit: 0,
    };
    cur.quantity = roundMoney(cur.quantity + num(it.quantity));
    cur.revenue = roundMoney(cur.revenue + num(it.lineTotal));
    cur.cogs = roundMoney(cur.cogs + num(it.cogs));
    cur.profit = roundMoney(cur.revenue - cur.cogs);
    map.set(it.productId, cur);
  }
  return map;
}

export async function getBestSelling(businessId: string, range: PeriodRange, limit = 5, client: DbClient = prisma) {
  const map = await getProductSales(businessId, range, client);
  return [...map.values()].sort((a, b) => b.quantity - a.quantity).slice(0, limit);
}

export async function getLowStockProducts(businessId: string, client: DbClient = prisma) {
  const products = await client.product.findMany({
    where: { businessId, deletedAt: null, isActive: true },
    orderBy: { quantityOnHand: 'asc' },
  });
  return products
    .filter((p) => num(p.quantityOnHand) <= num(p.minStockLevel))
    .map((p) => ({
      id: p.id,
      name: p.name,
      quantityOnHand: num(p.quantityOnHand),
      minStockLevel: num(p.minStockLevel),
      unit: p.unit,
      stockLevel: num(p.quantityOnHand) <= 0 ? 'out' : 'low',
    }));
}

export async function getExpiringProducts(businessId: string, days = 30, client: DbClient = prisma) {
  const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const products = await client.product.findMany({
    where: {
      businessId,
      deletedAt: null,
      expiryDate: { not: null, lte: until },
    },
    orderBy: { expiryDate: 'asc' },
  });
  const now = Date.now();
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    quantityOnHand: num(p.quantityOnHand),
    unit: p.unit,
    expiryDate: p.expiryDate,
    batchNumber: p.batchNumber,
    expired: p.expiryDate ? p.expiryDate.getTime() < now : false,
    daysUntilExpiry: p.expiryDate ? Math.ceil((p.expiryDate.getTime() - now) / (24 * 60 * 60 * 1000)) : null,
  }));
}

export async function getCustomerDebts(
  businessId: string,
  opts: { overdueOnly?: boolean } = {},
  client: DbClient = prisma,
) {
  const customers = await client.customer.findMany({
    where: { businessId, outstandingBalance: { gt: 0 } },
    orderBy: { outstandingBalance: 'desc' },
  });
  const now = Date.now();
  const overdueInvoices = await client.invoice.findMany({
    where: { businessId, balanceDue: { gt: 0 }, dueDate: { lt: new Date(now) } },
    select: { customerId: true, dueDate: true, balanceDue: true },
  });
  const overdueByCustomer = new Map<string, { amount: number; oldestDue: Date }>();
  for (const inv of overdueInvoices) {
    if (!inv.customerId || !inv.dueDate) continue;
    const cur = overdueByCustomer.get(inv.customerId) ?? { amount: 0, oldestDue: inv.dueDate };
    cur.amount = roundMoney(cur.amount + num(inv.balanceDue));
    if (inv.dueDate.getTime() < cur.oldestDue.getTime()) cur.oldestDue = inv.dueDate;
    overdueByCustomer.set(inv.customerId, cur);
  }
  let rows = customers.map((c) => {
    const overdue = overdueByCustomer.get(c.id);
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      email: c.email,
      outstandingBalance: num(c.outstandingBalance),
      creditLimit: num(c.creditLimit),
      overdue: Boolean(overdue),
      overdueAmount: overdue ? overdue.amount : 0,
      daysOverdue: overdue ? Math.floor((now - overdue.oldestDue.getTime()) / (24 * 60 * 60 * 1000)) : 0,
    };
  });
  if (opts.overdueOnly) rows = rows.filter((r) => r.overdue);
  return rows;
}

export async function getSupplierBalances(businessId: string, client: DbClient = prisma) {
  const suppliers = await client.supplier.findMany({
    where: { businessId, balance: { gt: 0 } },
    orderBy: { balance: 'desc' },
  });
  return suppliers.map((s) => ({
    id: s.id,
    name: s.name,
    phone: s.phone,
    email: s.email,
    balance: num(s.balance),
  }));
}

export async function getTrendingProducts(
  businessId: string,
  range: PeriodRange,
  direction: 'up' | 'down' | 'all' = 'all',
  limit = 5,
  client: DbClient = prisma,
) {
  const prev = previousPeriod(range);
  const [curMap, prevMap] = await Promise.all([
    getProductSales(businessId, range, client),
    getProductSales(businessId, prev, client),
  ]);
  const ids = new Set<string>([...curMap.keys(), ...prevMap.keys()]);
  const rows = [...ids].map((id) => {
    const cur = curMap.get(id);
    const p = prevMap.get(id);
    const currentQty = cur?.quantity ?? 0;
    const previousQty = p?.quantity ?? 0;
    const name = cur?.name ?? p?.name ?? id;
    const changePercent = previousQty > 0 ? roundMoney(((currentQty - previousQty) / previousQty) * 100) : null;
    return {
      productId: id,
      name,
      currentQty,
      previousQty,
      currentRevenue: cur?.revenue ?? 0,
      previousRevenue: p?.revenue ?? 0,
      changePercent,
      hasHistory: previousQty > 0,
    };
  });
  let filtered = rows;
  if (direction === 'up') filtered = rows.filter((r) => r.currentQty > r.previousQty);
  if (direction === 'down') filtered = rows.filter((r) => r.currentQty < r.previousQty);
  return filtered
    .sort((a, b) => b.currentQty - a.currentQty)
    .slice(0, limit);
}

export async function getSlowMovingProducts(businessId: string, days = 30, client: DbClient = prisma) {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const sold = await getProductSales(businessId, { from, to }, client);
  const products = await client.product.findMany({
    where: { businessId, deletedAt: null, isActive: true, quantityOnHand: { gt: 0 } },
  });
  return products
    .filter((p) => !sold.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      quantityOnHand: num(p.quantityOnHand),
      unit: p.unit,
      stockValue: roundMoney(num(p.quantityOnHand) * num(p.weightedAvgCost)),
    }))
    .sort((a, b) => b.stockValue - a.stockValue)
    .slice(0, 20);
}

export interface PeriodReport {
  period: { from: Date; to: Date };
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  netProfitNote: string;
  salesCount: number;
  purchases: { total: number; count: number };
  cashReceived: number;
  returnsTotal: number;
  customerDebts: number;
  supplierDebts: number;
  inventoryValue: number;
  itemsSold: number;
  paymentBreakdown: { method: string; amount: number }[];
  bestSelling: Awaited<ReturnType<typeof getBestSelling>>;
  slowMoving: Awaited<ReturnType<typeof getSlowMovingProducts>>;
  previous?: { revenue: number; grossProfit: number; netProfit: number; expenses: number };
}

export async function getPeriodReport(
  businessId: string,
  period: string,
  fromStr?: string,
  toStr?: string,
  opts: { includeSlowMoving?: boolean; compare?: boolean } = {},
): Promise<PeriodReport> {
  const range = resolvePeriod(period, fromStr, toStr);
  const [sales, expenses, purchases, cashReceived, debts, inventoryValue, bestSelling] = await Promise.all([
    getSalesSummary(businessId, range),
    getExpensesTotal(businessId, range),
    getPurchasesTotal(businessId, range),
    getCashReceived(businessId, range),
    getDebtsTotals(businessId),
    getInventoryValuation(businessId),
    getBestSelling(businessId, range, 10),
  ]);
  const netProfit = roundMoney(sales.grossProfit - expenses);

  let previous: PeriodReport['previous'];
  if (opts.compare !== false && period !== 'custom') {
    const prevRange = previousPeriod(range);
    const [pSales, pExp] = await Promise.all([
      getSalesSummary(businessId, prevRange),
      getExpensesTotal(businessId, prevRange),
    ]);
    previous = {
      revenue: pSales.revenue,
      grossProfit: pSales.grossProfit,
      netProfit: roundMoney(pSales.grossProfit - pExp),
      expenses: pExp,
    };
  }

  return {
    period: range,
    revenue: sales.revenue,
    cogs: sales.cogs,
    grossProfit: sales.grossProfit,
    expenses,
    netProfit,
    netProfitNote: 'Net profit = gross profit (revenue - COGS) - operating expenses. Excludes owner withdrawals and taxes not recorded as expenses.',
    salesCount: sales.salesCount,
    purchases,
    cashReceived,
    returnsTotal: sales.returnsTotal,
    customerDebts: debts.customerDebts,
    supplierDebts: debts.supplierDebts,
    inventoryValue,
    itemsSold: sales.itemsSold,
    paymentBreakdown: sales.paymentBreakdown,
    bestSelling,
    slowMoving: opts.includeSlowMoving ? await getSlowMovingProducts(businessId) : [],
    previous,
  };
}

export async function getProfitSummary(businessId: string, period: string, fromStr?: string, toStr?: string) {
  const report = await getPeriodReport(businessId, period, fromStr, toStr, { compare: false });
  return {
    period: report.period,
    revenue: report.revenue,
    cogs: report.cogs,
    grossProfit: report.grossProfit,
    expenses: report.expenses,
    netProfit: report.netProfit,
    note: report.netProfitNote,
  };
}

export async function getDashboard(businessId: string) {
  const todayRange = resolvePeriod('today');
  const monthRange = resolvePeriod('this_month');
  const prevMonthRange = resolvePeriod('last_month');
  const [todaySales, todayExpenses, todayPurchases, monthSales, monthExpenses, prevMonthSales, prevMonthExpenses, todayCash, debts, inventoryValue, topProducts, lowStock, monthPurchases] =
    await Promise.all([
      getSalesSummary(businessId, todayRange),
      getExpensesTotal(businessId, todayRange),
      getPurchasesTotal(businessId, todayRange),
      getSalesSummary(businessId, monthRange),
      getExpensesTotal(businessId, monthRange),
      getSalesSummary(businessId, prevMonthRange),
      getExpensesTotal(businessId, prevMonthRange),
      getCashReceived(businessId, todayRange),
      getDebtsTotals(businessId),
      getInventoryValuation(businessId),
      getBestSelling(businessId, monthRange, 5),
      getLowStockProducts(businessId),
      getPurchasesTotal(businessId, monthRange),
    ]);

  return {
    today: {
      sales: todaySales.revenue,
      salesCount: todaySales.salesCount,
      purchases: todayPurchases.total,
      grossProfit: todaySales.grossProfit,
      expenses: todayExpenses,
      netProfit: roundMoney(todaySales.grossProfit - todayExpenses),
      moneyReceived: todayCash,
    },
    month: {
      revenue: monthSales.revenue,
      grossProfit: monthSales.grossProfit,
      expenses: monthExpenses,
      netProfit: roundMoney(monthSales.grossProfit - monthExpenses),
      purchases: monthPurchases.total,
      previousMonth: {
        revenue: prevMonthSales.revenue,
        grossProfit: prevMonthSales.grossProfit,
        expenses: prevMonthExpenses,
        netProfit: roundMoney(prevMonthSales.grossProfit - prevMonthExpenses),
      },
    },
    debts,
    inventoryValue,
    topProducts,
    lowStock,
    paymentBreakdown: monthSales.paymentBreakdown,
  };
}
