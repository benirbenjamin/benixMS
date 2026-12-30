import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { api } from './api';
import { styles } from './styles';
import { MenuRow, Row, money, shortDate } from './ui';

type SubKey =
  | null
  | 'customers'
  | 'suppliers'
  | 'expenses'
  | 'debts'
  | 'notifications'
  | 'reports'
  | 'settings';

export function MoreView({
  businessId,
  businessName,
  currency,
  pending,
  syncing,
  onSync,
  onLogout,
  refreshAll,
  notifications: appNotifications = [],
  onMarkAllRead,
}: {
  businessId: string;
  businessName: string;
  currency: string;
  pending: number;
  syncing: boolean;
  onSync: () => void;
  onLogout: () => void;
  refreshAll: () => void;
  notifications?: any[];
  onMarkAllRead?: () => void;
}) {
  const [sub, setSub] = useState<SubKey>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [debts, setDebts] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [dashboard, setDashboard] = useState<any>(null);
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '' });
  const [supplierForm, setSupplierForm] = useState({ name: '', phone: '' });
  const [expenseForm, setExpenseForm] = useState({ description: '', amount: '' });

  async function loadSub(key: SubKey) {
    if (!key || !businessId) return;
    setLoading(true);
    try {
      if (key === 'customers') setCustomers((await api.listCustomers(businessId)) as any[]);
      else if (key === 'suppliers') setSuppliers((await api.listSuppliers(businessId)) as any[]);
      else if (key === 'expenses') setExpenses((await api.listExpenses(businessId)) as any[]);
      else if (key === 'debts') setDebts(await api.debts(businessId));
      else if (key === 'notifications') setNotifications((await api.listNotifications(businessId)) as any[]);
      else if (key === 'reports') setDashboard(await api.dashboard(businessId));
    } catch (e) {
      Alert.alert('Load failed', e instanceof Error ? e.message : 'Could not load data');
    } finally {
      setLoading(false);
    }
  }

  function openSub(key: SubKey) {
    setSub(key);
    if (key) void loadSub(key);
  }

  async function addCustomer() {
    if (!customerForm.name.trim()) return;
    setBusy(true);
    try {
      await api.createCustomer(businessId, {
        name: customerForm.name.trim(),
        phone: customerForm.phone.trim() || undefined,
      });
      setCustomerForm({ name: '', phone: '' });
      setCustomers((await api.listCustomers(businessId)) as any[]);
      refreshAll();
    } catch (e) {
      Alert.alert('Customer', e instanceof Error ? e.message : 'Could not add customer');
    } finally {
      setBusy(false);
    }
  }

  async function addSupplier() {
    if (!supplierForm.name.trim()) return;
    setBusy(true);
    try {
      await api.createSupplier(businessId, {
        name: supplierForm.name.trim(),
        phone: supplierForm.phone.trim() || undefined,
      });
      setSupplierForm({ name: '', phone: '' });
      setSuppliers((await api.listSuppliers(businessId)) as any[]);
    } catch (e) {
      Alert.alert('Supplier', e instanceof Error ? e.message : 'Could not add supplier');
    } finally {
      setBusy(false);
    }
  }

  async function addExpense() {
    if (!expenseForm.description.trim() || !expenseForm.amount) return;
    setBusy(true);
    try {
      await api.createExpense(businessId, {
        description: expenseForm.description.trim(),
        amount: Number(expenseForm.amount),
        category: 'other',
        method: 'CASH',
      });
      setExpenseForm({ description: '', amount: '' });
      setExpenses((await api.listExpenses(businessId)) as any[]);
    } catch (e) {
      Alert.alert('Expense', e instanceof Error ? e.message : 'Could not add expense');
    } finally {
      setBusy(false);
    }
  }

  if (sub) {
    const titles: Record<string, string> = {
      customers: 'Customers',
      suppliers: 'Suppliers',
      expenses: 'Expenses',
      debts: 'Debts',
      notifications: 'Notifications',
      reports: 'Reports',
      settings: 'Sync & Settings',
    };
    return (
      <View style={{ flex: 1 }}>
        <View style={styles.subBar}>
          <TouchableOpacity style={styles.subBack} onPress={() => setSub(null)}>
            <Text style={styles.subBackText}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.subTitle}>{titles[sub]}</Text>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {loading && <ActivityIndicator color="#1f4fe6" />}

          {sub === 'customers' && !loading && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Add customer</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Name"
                  placeholderTextColor="#94a3b8"
                  value={customerForm.name}
                  onChangeText={(v) => setCustomerForm({ ...customerForm, name: v })}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Phone"
                  placeholderTextColor="#94a3b8"
                  keyboardType="phone-pad"
                  value={customerForm.phone}
                  onChangeText={(v) => setCustomerForm({ ...customerForm, phone: v })}
                />
                <TouchableOpacity style={styles.primaryBtn} onPress={() => void addCustomer()} disabled={busy}>
                  <Text style={styles.primaryBtnText}>{busy ? 'Saving…' : 'Add customer'}</Text>
                </TouchableOpacity>
              </View>
              {customers.map((c: any) => (
                <View key={c.id} style={styles.card}>
                  <Text style={styles.itemName}>{c.name}</Text>
                  <Text style={styles.muted}>{c.phone ?? c.email ?? 'No contact'}</Text>
                  <Row label="Outstanding" value={money(c.outstandingBalance, currency)} danger={Number(c.outstandingBalance) > 0} />
                </View>
              ))}
              {customers.length === 0 && <Text style={styles.muted}>No customers yet.</Text>}
            </>
          )}

          {sub === 'suppliers' && !loading && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Add supplier</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Name"
                  placeholderTextColor="#94a3b8"
                  value={supplierForm.name}
                  onChangeText={(v) => setSupplierForm({ ...supplierForm, name: v })}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Phone"
                  placeholderTextColor="#94a3b8"
                  keyboardType="phone-pad"
                  value={supplierForm.phone}
                  onChangeText={(v) => setSupplierForm({ ...supplierForm, phone: v })}
                />
                <TouchableOpacity style={styles.primaryBtn} onPress={() => void addSupplier()} disabled={busy}>
                  <Text style={styles.primaryBtnText}>{busy ? 'Saving…' : 'Add supplier'}</Text>
                </TouchableOpacity>
              </View>
              {suppliers.map((s: any) => (
                <View key={s.id} style={styles.card}>
                  <Text style={styles.itemName}>{s.name}</Text>
                  <Text style={styles.muted}>{s.phone ?? s.email ?? 'No contact'}</Text>
                  <Row label="Balance" value={money(s.balance, currency)} />
                </View>
              ))}
              {suppliers.length === 0 && <Text style={styles.muted}>No suppliers yet.</Text>}
            </>
          )}

          {sub === 'expenses' && !loading && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Add expense</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Description"
                  placeholderTextColor="#94a3b8"
                  value={expenseForm.description}
                  onChangeText={(v) => setExpenseForm({ ...expenseForm, description: v })}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Amount"
                  placeholderTextColor="#94a3b8"
                  keyboardType="decimal-pad"
                  value={expenseForm.amount}
                  onChangeText={(v) => setExpenseForm({ ...expenseForm, amount: v })}
                />
                <TouchableOpacity style={styles.primaryBtn} onPress={() => void addExpense()} disabled={busy}>
                  <Text style={styles.primaryBtnText}>{busy ? 'Saving…' : 'Add expense'}</Text>
                </TouchableOpacity>
              </View>
              {expenses.map((e: any) => (
                <View key={e.id} style={styles.card}>
                  <View style={styles.row}>
                    <Text style={styles.itemName}>{e.description}</Text>
                    <Text style={styles.price}>{money(e.amount, currency)}</Text>
                  </View>
                  <Text style={styles.muted}>
                    {e.category} · {shortDate(e.date)} · {e.method}
                  </Text>
                </View>
              ))}
              {expenses.length === 0 && <Text style={styles.muted}>No expenses yet.</Text>}
            </>
          )}

          {sub === 'debts' && !loading && (
            <>
              <Text style={styles.sectionTitle}>Customer debts</Text>
              {(debts?.customerDebts ?? []).length === 0 && <Text style={styles.muted}>No customer debts.</Text>}
              {(debts?.customerDebts ?? []).map((d: any) => (
                <View key={d.customerId ?? d.id ?? d.name} style={styles.card}>
                  <Text style={styles.itemName}>{d.customerName ?? d.name}</Text>
                  <Text style={styles.muted}>{d.phone ?? ''}</Text>
                  <Row label="Outstanding" value={money(d.outstandingBalance ?? d.balance, currency)} danger />
                </View>
              ))}
              <Text style={styles.sectionTitle}>Supplier balances</Text>
              {(debts?.supplierBalances ?? []).length === 0 && <Text style={styles.muted}>No supplier balances.</Text>}
              {(debts?.supplierBalances ?? []).map((d: any) => (
                <View key={d.supplierId ?? d.id ?? d.name} style={styles.card}>
                  <Text style={styles.itemName}>{d.supplierName ?? d.name}</Text>
                  <Row label="Balance" value={money(d.balance, currency)} />
                </View>
              ))}
            </>
          )}

          {sub === 'notifications' && !loading && (
            <>
              {notifications.some((n: any) => !n.readAt) && (
                <TouchableOpacity
                  style={styles.secondaryBtnWide}
                  onPress={() => {
                    onMarkAllRead?.();
                    setNotifications((prev) => prev.map((n: any) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
                  }}
                >
                  <Text style={styles.secondaryBtnText}>Mark all as read</Text>
                </TouchableOpacity>
              )}
              {notifications.map((n: any) => (
                <View key={n.id} style={[styles.card, { borderLeftWidth: n.readAt ? 0 : 3, borderLeftColor: '#dc2626' }]}>
                  <Text style={styles.itemName}>
                    {!n.readAt ? '● ' : ''}{n.title ?? n.type ?? 'Notification'}
                  </Text>
                  <Text style={styles.muted}>{n.message ?? n.body ?? ''}</Text>
                  <Text style={styles.muted}>{shortDate(n.createdAt)}{n.readAt ? '' : ' · unread'}</Text>
                </View>
              ))}
              {notifications.length === 0 && <Text style={styles.muted}>No notifications yet.</Text>}
            </>
          )}

          {sub === 'reports' && !loading && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Today</Text>
                <Row label="Sales (recorded)" value={money(dashboard?.today?.sales, currency)} />
                <Row label="Confirmed gross profit" value={money(dashboard?.today?.confirmedGrossProfit, currency)} />
                <Row label="Estimated gross profit (not confirmed)" value={money(dashboard?.today?.estimatedGrossProfit, currency)} />
                <Row label="Unknown-cost revenue" value={money(dashboard?.today?.unknownCostRevenue, currency)} />
                <Row label="Expenses" value={money(dashboard?.today?.expenses, currency)} />
                <Row label="Confirmed net profit" value={money(dashboard?.today?.confirmedNetProfit, currency)} />
                <Row label="Profit completeness" value={dashboard?.today?.profitCompleteness ?? 'complete'} />
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>This month</Text>
                <Row label="Revenue (recorded)" value={money(dashboard?.month?.revenue, currency)} />
                <Row label="Revenue with confirmed costs" value={money(dashboard?.month?.confirmedRevenue, currency)} />
                <Row label="Revenue with unknown costs" value={money(dashboard?.month?.unknownCostRevenue, currency)} />
                <Row label="Confirmed COGS" value={money(dashboard?.month?.confirmedCogs, currency)} />
                <Row label="Confirmed gross profit" value={money(dashboard?.month?.confirmedGrossProfit, currency)} />
                <Row label="Estimated gross profit (not confirmed)" value={money(dashboard?.month?.estimatedGrossProfit, currency)} />
                <Row label="Expenses" value={money(dashboard?.month?.expenses, currency)} />
                <Row label="Confirmed net profit" value={money(dashboard?.month?.confirmedNetProfit, currency)} />
                <Row label="Profit completeness" value={dashboard?.month?.profitCompleteness ?? 'complete'} />
                <Row label="Purchases" value={money(dashboard?.month?.purchases, currency)} />
                <Row label="Inventory value (reliable)" value={money(dashboard?.inventoryValue, currency)} />
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Top products this month</Text>
                {(dashboard?.topProducts ?? []).length === 0 ? (
                  <Text style={styles.muted}>No sales this month yet.</Text>
                ) : (
                  (dashboard?.topProducts ?? []).map((p: any) => (
                    <Row
                      key={p.productId ?? p.name}
                      label={p.productName ?? p.name}
                      value={`${Number(p.quantity ?? p.qty ?? 0)} sold · ${money(p.revenue ?? 0, currency)}`}
                    />
                  ))
                )}
              </View>
            </>
          )}

          {sub === 'settings' && !loading && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{businessName}</Text>
                <Row label="Currency" value={currency} />
                <Row label="Pending changes" value={String(pending)} />
              </View>
              <TouchableOpacity style={styles.primaryBtn} onPress={onSync} disabled={syncing}>
                <Text style={styles.primaryBtnText}>{syncing ? 'Syncing…' : 'Sync now'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.secondaryBtnWide, { marginTop: 8 }]} onPress={onLogout}>
                <Text style={[styles.secondaryBtnText, { color: '#dc2626' }]}>Logout</Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{businessName}</Text>
        <Text style={styles.muted}>{pending > 0 ? `${pending} pending change(s)` : 'All changes synced'}</Text>
      </View>
      <MenuRow icon="👥" title="Customers" subtitle="View and add customers" onPress={() => openSub('customers')} />
      <MenuRow icon="🚚" title="Suppliers" subtitle="View and add suppliers" onPress={() => openSub('suppliers')} />
      <MenuRow icon="💸" title="Expenses" subtitle="View and record expenses" onPress={() => openSub('expenses')} />
      <MenuRow icon="🤝" title="Debts" subtitle="Customer debts and supplier balances" onPress={() => openSub('debts')} />
      <MenuRow
        icon="🔔"
        title="Notifications"
        subtitle="Business alerts and items to review"
        badge={appNotifications.filter((n: any) => !n.readAt).length}
        onPress={() => openSub('notifications')}
      />
      <MenuRow icon="📊" title="Reports" subtitle="Daily and monthly performance" onPress={() => openSub('reports')} />
      <MenuRow icon="⚙️" title="Sync & Settings" subtitle="Sync status and logout" onPress={() => openSub('settings')} />
      <TouchableOpacity style={[styles.secondaryBtnWide, { marginTop: 4 }]} onPress={onSync} disabled={syncing}>
        <Text style={styles.secondaryBtnText}>{syncing ? 'Syncing…' : 'Sync now'}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}
