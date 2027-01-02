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
  confirmedRevenue: number;
  estimatedRevenue: number;
  unknownCostRevenue: number;
  confirmedCogs: number;
  estimatedCogs: number;
  confirmedGrossProfit: number;
  estimatedGrossProfit: number;
  profitCompleteness: 'complete' | 'estimated' | 'incomplete';
  unknownCostSalesCount: number;
  estimatedCostSalesCount: number;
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
    _sum: {
      total: true,
      confirmedRevenue: true,
      estimatedRevenue: true,
      unknownCostRevenue: true,
      confirmedCogs: true,
      estimatedCogs: true,
      confirmedGrossProfit: true,
      estimatedGrossProfit: true,
    },
    _count: { _all: true },
  });
  const returns = await client.saleReturn.findMany({
    where: { businessId, createdAt: { gte: range.from, lte: range.to } },
    include: { items: true },
  });
  const returnsTotal = roundMoney(returns.reduce((a, r) => a + num(r.totalRefund), 0));
  const returnByStatus = (status: string) =>
    roundMoney(
      returns.reduce(
        (a, r) =>
          a +
          r.items
            .filter((it) => (it.costStatus ?? 'confirmed') === status)
            .reduce((b, it) => b + num(it.unitRefund) * num(it.quantity), 0),
        0,
      ),
    );
  const returnCogsByStatus = (status: string) =>
    roundMoney(
      returns.reduce(
        (a, r) =>
          a +
          r.items
            .filter((it) => (it.costStatus ?? 'confirmed') === status)
            .reduce((b, it) => b + num(it.cogsReversed), 0),
        0,
      ),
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
  const [unknownCostSalesCount, estimatedCostSalesCount] = await Promise.all([
    client.sale.count({ where: { ...where, costStatus: 'unknown' } }),
    client.sale.count({ where: { ...where, costStatus: 'estimated' } }),
  ]);

  const revenue = roundMoney(num(agg._sum.total) - returnsTotal);
  const confirmedRevenue = roundMoney(num(agg._sum.confirmedRevenue) - returnByStatus('confirmed'));
  const estimatedRevenue = roundMoney(num(agg._sum.estimatedRevenue) - returnByStatus('estimated'));
  const unknownCostRevenue = roundMoney(num(agg._sum.unknownCostRevenue) - returnByStatus('unknown'));
  const confirmedCogs = roundMoney(num(agg._sum.confirmedCogs) - returnCogsByStatus('confirmed'));
  const estimatedCogs = roundMoney(num(agg._sum.estimatedCogs) - returnCogsByStatus('estimated'));
  const confirmedGrossProfit = roundMoney(confirmedRevenue - confirmedCogs);
  const estimatedGrossProfit = roundMoney(estimatedRevenue - estimatedCogs);
  const profitCompleteness =
    unknownCostRevenue > 0 ? 'incomplete' : estimatedRevenue > 0 ? 'estimated' : 'complete';
  return {
    salesCount: agg._count._all,
    revenue,
    cogs: confirmedCogs,
    grossProfit: confirmedGrossProfit,
    confirmedRevenue,
    estimatedRevenue,
    unknownCostRevenue,
    confirmedCogs,
    estimatedCogs,
    confirmedGrossProfit,
    estimatedGrossProfit,
    profitCompleteness,
    unknownCostSalesCount,
    estimatedCostSalesCount,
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
    select: { quantityOnHand: true, weightedAvgCost: true, stockStatus: true, costStatus: true },
  });
  return roundMoney(
    products.reduce((a, p) => {
      const stockKnown = p.stockStatus === 'known' || p.stockStatus === 'out_of_stock';
      const costKnown = p.costStatus === 'confirmed' || p.costStatus === 'estimated';
      if (!stockKnown || !costKnown) return a;
      return a + num(p.quantityOnHand) * num(p.weightedAvgCost);
    }, 0),
  );
}

export async function getInventoryIncompleteCount(businessId: string, client: DbClient = prisma) {
  const products = await client.product.findMany({
    where: { businessId, deletedAt: null },
    select: { stockStatus: true, costStatus: true },
  });
  return {
    unknownStockCount: products.filter((p) => p.stockStatus !== 'known' && p.stockStatus !== 'out_of_stock').length,
    unknownCostCount: products.filter((p) => p.costStatus === 'unknown').length,
    estimatedCostCount: products.filter((p) => p.costStatus === 'estimated').length,
  };
}

export interface ProductSalesRow {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  revenue: number;
  cogs: number;
  profit: number;
  confirmedRevenue: number;
  estimatedRevenue: number;
  unknownCostRevenue: number;
  confirmedCogs: number;
  estimatedCogs: number;
  confirmedGrossProfit: number;
  estimatedGrossProfit: number;
  unknownCostSales: number;
  costStatus: 'confirmed' | 'estimated' | 'unknown';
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
      costStatus: true,
      product: { select: { id: true, name: true, unit: true } },
    },
  });
  const map = new Map<string, ProductSalesRow>();
  for (const it of items) {
    const cur = map.get(it.productId) ?? {
      productId: it.productId,
      name: it.product.name,
      unit: it.product.unit,
      quantity: 0,
      revenue: 0,
      cogs: 0,
      profit: 0,
      confirmedRevenue: 0,
      estimatedRevenue: 0,
      unknownCostRevenue: 0,
      confirmedCogs: 0,
      estimatedCogs: 0,
      confirmedGrossProfit: 0,
      estimatedGrossProfit: 0,
      unknownCostSales: 0,
      costStatus: 'confirmed',
    };
    const status = it.costStatus === 'unknown' ? 'unknown' : it.costStatus === 'estimated' ? 'estimated' : 'confirmed';
    const revenue = num(it.lineTotal);
    cur.quantity = roundMoney(cur.quantity + num(it.quantity));
    cur.revenue = roundMoney(cur.revenue + revenue);
    if (status === 'unknown') {
      cur.unknownCostRevenue = roundMoney(cur.unknownCostRevenue + revenue);
      cur.unknownCostSales++;
      cur.costStatus = 'unknown';
    } else if (status === 'estimated') {
      cur.estimatedRevenue = roundMoney(cur.estimatedRevenue + revenue);
      cur.estimatedCogs = roundMoney(cur.estimatedCogs + num(it.cogs));
      if (cur.costStatus !== 'unknown') cur.costStatus = 'estimated';
    } else {
      cur.confirmedRevenue = roundMoney(cur.confirmedRevenue + revenue);
      cur.confirmedCogs = roundMoney(cur.confirmedCogs + num(it.cogs));
    }
    cur.confirmedGrossProfit = roundMoney(cur.confirmedRevenue - cur.confirmedCogs);
    cur.estimatedGrossProfit = roundMoney(cur.estimatedRevenue - cur.estimatedCogs);
    cur.cogs = roundMoney(cur.confirmedCogs + cur.estimatedCogs);
    cur.profit = roundMoney(cur.confirmedGrossProfit);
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
    .filter((p) => {
      if (p.stockStatus !== 'known' && p.stockStatus !== 'out_of_stock') return false;
      return num(p.quantityOnHand) <= num(p.minStockLevel);
    })
    .map((p) => ({
      id: p.id,
      name: p.name,
      quantityOnHand: num(p.quantityOnHand),
      minStockLevel: num(p.minStockLevel),
      unit: p.unit,
      stockStatus: p.stockStatus,
      stockLevel: p.stockStatus === 'out_of_stock' || num(p.quantityOnHand) <= 0 ? 'out' : 'low',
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
  const [suppliers, openPurchases] = await Promise.all([
    client.supplier.findMany({ where: { businessId }, orderBy: { name: 'asc' } }),
    client.purchase.findMany({
      where: { businessId, deletedAt: null, supplierId: { not: null }, balanceDue: { gt: 0 } },
      select: { supplierId: true, balanceDue: true },
    }),
  ]);
  const openBySupplier = new Map<string, number>();
  for (const p of openPurchases) {
    if (!p.supplierId) continue;
    openBySupplier.set(p.supplierId, roundMoney((openBySupplier.get(p.supplierId) ?? 0) + num(p.balanceDue)));
  }
  return suppliers
    .map((s) => {
      const openBalance = openBySupplier.get(s.id) ?? 0;
      // Never hide an unpaid purchase just because the supplier balance was not updated.
      const balance = Math.max(num(s.balance), openBalance);
      return {
        id: s.id,
        name: s.name,
        phone: s.phone,
        email: s.email,
        balance,
        openPurchaseBalance: openBalance,
      };
    })
    .filter((s) => s.balance > 0)
    .sort((a, b) => b.balance - a.balance);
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
  confirmedRevenue: number;
  estimatedRevenue: number;
  unknownCostRevenue: number;
  cogs: number;
  confirmedCogs: number;
  estimatedCogs: number;
  grossProfit: number;
  confirmedGrossProfit: number;
  estimatedGrossProfit: number;
  profitCompleteness: 'complete' | 'estimated' | 'incomplete';
  unknownCostSalesCount: number;
  estimatedCostSalesCount: number;
  expenses: number;
  netProfit: number;
  confirmedNetProfit: number;
  estimatedNetProfit: number;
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
  previous?: { revenue: number; grossProfit: number; estimatedGrossProfit?: number; netProfit: number; expenses: number };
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
  const confirmedNetProfit = roundMoney(sales.confirmedGrossProfit - expenses);
  const estimatedNetProfit = roundMoney(sales.estimatedGrossProfit - expenses);
  const netProfit = confirmedNetProfit;

  let previous: PeriodReport['previous'];
  if (opts.compare !== false && period !== 'custom') {
    const prevRange = previousPeriod(range);
    const [pSales, pExp] = await Promise.all([
      getSalesSummary(businessId, prevRange),
      getExpensesTotal(businessId, prevRange),
    ]);
    previous = {
      revenue: pSales.revenue,
      grossProfit: pSales.confirmedGrossProfit,
      estimatedGrossProfit: pSales.estimatedGrossProfit,
      netProfit: roundMoney(pSales.confirmedGrossProfit - pExp),
      expenses: pExp,
    };
  }

  return {
    period: range,
    revenue: sales.revenue,
    confirmedRevenue: sales.confirmedRevenue,
    estimatedRevenue: sales.estimatedRevenue,
    unknownCostRevenue: sales.unknownCostRevenue,
    cogs: sales.confirmedCogs,
    confirmedCogs: sales.confirmedCogs,
    estimatedCogs: sales.estimatedCogs,
    grossProfit: sales.confirmedGrossProfit,
    confirmedGrossProfit: sales.confirmedGrossProfit,
    estimatedGrossProfit: sales.estimatedGrossProfit,
    profitCompleteness: sales.profitCompleteness,
    unknownCostSalesCount: sales.unknownCostSalesCount,
    estimatedCostSalesCount: sales.estimatedCostSalesCount,
    expenses,
    netProfit,
    confirmedNetProfit,
    estimatedNetProfit,
    netProfitNote:
      sales.profitCompleteness === 'complete'
        ? 'Confirmed net profit = confirmed gross profit - operating expenses.'
        : 'Profit is incomplete because some sales have unknown or estimated purchase costs. Confirmed net profit only includes sales with confirmed costs; estimated profit is shown separately.',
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
    confirmedRevenue: report.confirmedRevenue,
    estimatedRevenue: report.estimatedRevenue,
    unknownCostRevenue: report.unknownCostRevenue,
    cogs: report.confirmedCogs,
    confirmedCogs: report.confirmedCogs,
    estimatedCogs: report.estimatedCogs,
    grossProfit: report.confirmedGrossProfit,
    confirmedGrossProfit: report.confirmedGrossProfit,
    estimatedGrossProfit: report.estimatedGrossProfit,
    profitCompleteness: report.profitCompleteness,
    expenses: report.expenses,
    netProfit: report.confirmedNetProfit,
    confirmedNetProfit: report.confirmedNetProfit,
    estimatedNetProfit: report.estimatedNetProfit,
    unknownCostSalesCount: report.unknownCostSalesCount,
    estimatedCostSalesCount: report.estimatedCostSalesCount,
    note: report.netProfitNote,
  };
}

export async function getDashboard(businessId: string) {
  const todayRange = resolvePeriod('today');
  const monthRange = resolvePeriod('this_month');
  const prevMonthRange = resolvePeriod('last_month');
  const [todaySales, todayExpenses, todayPurchases, monthSales, monthExpenses, prevMonthSales, prevMonthExpenses, todayCash, debts, inventoryValue, topProducts, lowStock, monthPurchases, incomplete] =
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
      getInventoryIncompleteCount(businessId),
    ]);
  const todayNet = roundMoney(todaySales.confirmedGrossProfit - todayExpenses);
  const monthNet = roundMoney(monthSales.confirmedGrossProfit - monthExpenses);

  return {
    today: {
      sales: todaySales.revenue,
      salesCount: todaySales.salesCount,
      purchases: todayPurchases.total,
      cogs: todaySales.confirmedCogs,
      confirmedCogs: todaySales.confirmedCogs,
      estimatedCogs: todaySales.estimatedCogs,
      grossProfit: todaySales.confirmedGrossProfit,
      confirmedGrossProfit: todaySales.confirmedGrossProfit,
      estimatedGrossProfit: todaySales.estimatedGrossProfit,
      unknownCostRevenue: todaySales.unknownCostRevenue,
      profitCompleteness: todaySales.profitCompleteness,
      unknownCostSalesCount: todaySales.unknownCostSalesCount,
      expenses: todayExpenses,
      netProfit: todayNet,
      confirmedNetProfit: todayNet,
      estimatedNetProfit: roundMoney(todaySales.estimatedGrossProfit - todayExpenses),
      moneyReceived: todayCash,
    },
    month: {
      revenue: monthSales.revenue,
      confirmedRevenue: monthSales.confirmedRevenue,
      estimatedRevenue: monthSales.estimatedRevenue,
      unknownCostRevenue: monthSales.unknownCostRevenue,
      cogs: monthSales.confirmedCogs,
      confirmedCogs: monthSales.confirmedCogs,
      estimatedCogs: monthSales.estimatedCogs,
      grossProfit: monthSales.confirmedGrossProfit,
      confirmedGrossProfit: monthSales.confirmedGrossProfit,
      estimatedGrossProfit: monthSales.estimatedGrossProfit,
      profitCompleteness: monthSales.profitCompleteness,
      unknownCostSalesCount: monthSales.unknownCostSalesCount,
      expenses: monthExpenses,
      netProfit: monthNet,
      confirmedNetProfit: monthNet,
      estimatedNetProfit: roundMoney(monthSales.estimatedGrossProfit - monthExpenses),
      purchases: monthPurchases.total,
      previousMonth: {
        revenue: prevMonthSales.revenue,
        grossProfit: prevMonthSales.confirmedGrossProfit,
        estimatedGrossProfit: prevMonthSales.estimatedGrossProfit,
        expenses: prevMonthExpenses,
        netProfit: roundMoney(prevMonthSales.confirmedGrossProfit - prevMonthExpenses),
      },
    },
    debts,
    inventoryValue,
    inventoryIncomplete: incomplete,
    topProducts,
    lowStock,
    paymentBreakdown: monthSales.paymentBreakdown,
  };
}
