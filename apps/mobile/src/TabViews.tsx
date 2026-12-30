import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { styles } from './styles';
import { Row, StatCard, money, shortDate } from './ui';

export function HomeView({
  dashboard,
  currency,
  refreshing,
  onRefresh,
}: {
  dashboard: any;
  currency: string;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const lowStock = dashboard?.lowStock ?? [];
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Today</Text>
      {dashboard?.today?.profitCompleteness && dashboard.today.profitCompleteness !== 'complete' && (
        <View style={[styles.card, { borderColor: '#f59e0b' }]}>
          <Text style={[styles.cardTitle, { color: '#b45309' }]}>Profit is {dashboard.today.profitCompleteness}</Text>
          <Text style={styles.muted}>
            {dashboard.today.unknownCostSalesCount > 0
              ? `${dashboard.today.unknownCostSalesCount} sale(s) have unknown purchase costs. Confirmed profit only includes known-cost sales.`
              : 'Some costs are estimated — profit is not confirmed.'}
          </Text>
        </View>
      )}
      <View style={styles.statsGrid}>
        <StatCard
          label="Sales today"
          value={money(dashboard?.today?.sales ?? 0, currency)}
          hint={`${dashboard?.today?.salesCount ?? 0} sale(s)`}
        />
        <StatCard
          label="Confirmed profit today"
          value={money(dashboard?.today?.confirmedNetProfit ?? dashboard?.today?.netProfit ?? 0, currency)}
          tone="#16a34a"
          hint={(dashboard?.today?.unknownCostRevenue ?? 0) > 0 ? 'Incomplete — excludes unknown cost' : undefined}
        />
        <StatCard
          label="Money received"
          value={money(dashboard?.today?.moneyReceived ?? 0, currency)}
        />
        <StatCard label="Expenses today" value={money(dashboard?.today?.expenses ?? 0, currency)} tone="#dc2626" />
        {(dashboard?.today?.estimatedGrossProfit ?? 0) !== 0 && (
          <StatCard label="Estimated gross profit" value={money(dashboard.today.estimatedGrossProfit, currency)} hint="Not confirmed" tone="#d97706" />
        )}
        {(dashboard?.today?.unknownCostRevenue ?? 0) > 0 && (
          <StatCard label="Unknown-cost revenue" value={money(dashboard.today.unknownCostRevenue, currency)} hint="Profit not determined" tone="#d97706" />
        )}
      </View>
      <Text style={styles.sectionTitle}>This month</Text>
      <View style={styles.card}>
        <Row label="Revenue (recorded)" value={money(dashboard?.month?.revenue ?? 0, currency)} />
        <Row label="Revenue with confirmed costs" value={money(dashboard?.month?.confirmedRevenue ?? 0, currency)} />
        <Row label="Revenue with unknown costs" value={money(dashboard?.month?.unknownCostRevenue ?? 0, currency)} />
        <Row label="Confirmed COGS" value={money(dashboard?.month?.confirmedCogs ?? 0, currency)} />
        <Row label="Confirmed gross profit" value={money(dashboard?.month?.confirmedGrossProfit ?? 0, currency)} />
        <Row label="Estimated gross profit (not confirmed)" value={money(dashboard?.month?.estimatedGrossProfit ?? 0, currency)} />
        <Row label="Expenses" value={money(dashboard?.month?.expenses ?? 0, currency)} />
        <Row label="Confirmed net profit" value={money(dashboard?.month?.confirmedNetProfit ?? 0, currency)} />
        <Row label="Profit completeness" value={dashboard?.month?.profitCompleteness ?? 'complete'} />
        <Row label="Inventory value (reliable)" value={money(dashboard?.inventoryValue ?? 0, currency)} />
      </View>
      <Text style={styles.sectionTitle}>Low stock</Text>
      <View style={styles.card}>
        {lowStock.length === 0 ? (
          <Text style={styles.muted}>All products are above their minimum stock.</Text>
        ) : (
          lowStock.slice(0, 8).map((p: any) => (
            <Row
              key={p.id ?? p.name}
              label={p.name}
              value={`${Number(p.quantityOnHand ?? p.quantity ?? 0)} ${p.unit ?? ''}`}
              danger
            />
          ))
        )}
      </View>
      <TouchableOpacity style={styles.secondaryBtnWide} onPress={onRefresh}>
        <Text style={styles.secondaryBtnText}>{refreshing ? 'Refreshing…' : 'Refresh dashboard'}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

export function PosView({
  currency,
  filteredProducts,
  cart,
  cartSubtotal,
  cartTotal,
  posSearch,
  setPosSearch,
  paymentMethod,
  setPaymentMethod,
  amountPaid,
  setAmountPaid,
  discount,
  setDiscount,
  selectedCustomer,
  onOpenCustomers,
  onAdd,
  onUpdate,
  onRemove,
  onComplete,
}: any) {
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextInput
        style={styles.input}
        placeholder="Search products…"
        placeholderTextColor="#94a3b8"
        value={posSearch}
        onChangeText={setPosSearch}
      />

      {cart.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Cart ({cart.reduce((a: number, l: any) => a + l.quantity, 0)})</Text>
          {cart.map((l: any) => (
            <View key={l.productId} style={styles.cartRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {l.name}
                </Text>
                <Text style={styles.muted}>
                  {l.quantity} {l.unit} × {money(l.unitPrice, currency)}
                </Text>
              </View>
              <TouchableOpacity style={styles.qtyBtn} onPress={() => onUpdate(l.productId, { quantity: Math.max(1, l.quantity - 1) })}>
                <Text style={styles.qtyBtnText}>−</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.qtyBtn} onPress={() => onUpdate(l.productId, { quantity: l.quantity + 1 })}>
                <Text style={styles.qtyBtnText}>+</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.removeBtn} onPress={() => onRemove(l.productId)}>
                <Text style={styles.removeBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          ))}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Subtotal</Text>
            <Text style={styles.totalValue}>{money(cartSubtotal, currency)}</Text>
          </View>
          <View style={styles.fieldRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Discount</Text>
              <TextInput
                style={styles.smallInput}
                keyboardType="decimal-pad"
                value={discount}
                onChangeText={setDiscount}
                placeholder="0"
                placeholderTextColor="#94a3b8"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Amount paid</Text>
              <TextInput
                style={styles.smallInput}
                keyboardType="decimal-pad"
                value={amountPaid}
                onChangeText={setAmountPaid}
                placeholder={paymentMethod === 'CREDIT' ? '0' : String(cartTotal)}
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>
          <Text style={styles.fieldLabel}>Customer</Text>
          <TouchableOpacity style={styles.selectBox} onPress={onOpenCustomers}>
            <Text style={styles.selectBoxText}>{selectedCustomer ? selectedCustomer.name : 'Walk-in customer'}</Text>
            <Text style={styles.selectBoxChevron}>▾</Text>
          </TouchableOpacity>
          <Text style={styles.fieldLabel}>Payment method</Text>
          <View style={styles.chipRow}>
            {['CASH', 'MOBILE_MONEY', 'BANK', 'CREDIT'].map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.chip, paymentMethod === m && styles.chipActive]}
                onPress={() => setPaymentMethod(m)}
              >
                <Text style={[styles.chipText, paymentMethod === m && styles.chipTextActive]}>
                  {m.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.grandLabel}>Total</Text>
            <Text style={styles.grandValue}>{money(cartTotal, currency)}</Text>
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={onComplete} disabled={cart.length === 0}>
            <Text style={styles.primaryBtnText}>Complete sale</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.sectionTitle}>Products</Text>
      {filteredProducts.length === 0 && <Text style={styles.muted}>No products found.</Text>}
      {filteredProducts.map((p: any) => (
        <View key={p.id} style={styles.productRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemName}>{p.name}</Text>
            <Text style={styles.muted}>
              {p.stockStatus === 'known' || p.stockStatus === 'out_of_stock'
                ? `${Number(p.quantityOnHand)} ${p.unit} in stock`
                : 'stock unknown — not counted'}{' '}
              · {p.category?.name ?? 'Uncategorised'}
            </Text>
            {p.costStatus && p.costStatus !== 'confirmed' && (
              <Text style={[styles.muted, { color: '#d97706' }]}>
                {p.costStatus === 'estimated' ? 'estimated cost' : 'cost unknown'}
              </Text>
            )}
            {(p.conversions ?? []).map((c: any) => (
              <Text key={c.id ?? c.fromUnit} style={styles.muted}>
                1 {c.fromUnit} = {Number(c.factor)} {p.unit} ·{' '}
                {money(Number(p.sellingPrice) * Number(c.factor), currency)}
              </Text>
            ))}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.price}>{money(p.sellingPrice, currency)}</Text>
            <TouchableOpacity style={styles.addBtn} onPress={() => onAdd(p)}>
              <Text style={styles.addBtnText}>+ Add</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

export function InventoryView({
  filteredInventory,
  currency,
  invSearch,
  setInvSearch,
  onAdd,
  onEdit,
}: any) {
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.toolbarRow}>
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder="Search inventory…"
          placeholderTextColor="#94a3b8"
          value={invSearch}
          onChangeText={setInvSearch}
        />
        <TouchableOpacity style={styles.primarySmallBtn} onPress={onAdd}>
          <Text style={styles.primaryBtnText}>+ Add</Text>
        </TouchableOpacity>
      </View>
      {filteredInventory.length === 0 && <Text style={styles.muted}>No products yet.</Text>}
      {filteredInventory.map((p: any) => {
        const qty = Number(p.quantityOnHand ?? 0);
        const min = Number(p.minStockLevel ?? 0);
        const stockKnown = p.stockStatus === 'known' || p.stockStatus === 'out_of_stock';
        const costKnown = p.costStatus === 'confirmed' || p.costStatus === 'estimated';
        const badge = !stockKnown
          ? p.stockStatus === 'partially_counted'
            ? 'PARTIAL'
            : 'UNKNOWN'
          : p.stockStatus === 'out_of_stock' || qty <= 0
            ? 'OUT'
            : qty <= min
              ? 'LOW'
              : 'OK';
        const badgeColor = !stockKnown ? '#d97706' : badge === 'OUT' ? '#dc2626' : badge === 'LOW' ? '#d97706' : '#16a34a';
        return (
          <View key={p.id} style={styles.productRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemName}>{p.name}</Text>
              <Text style={styles.muted}>
                {stockKnown
                  ? `${qty} ${p.unit} in stock`
                  : p.stockStatus === 'partially_counted'
                    ? `${qty} ${p.unit} received · stock not counted`
                    : 'stock unknown · not counted'}
                {' '}· {p.category?.name ?? 'Uncategorised'}
              </Text>
              <Text style={styles.muted}>
                {costKnown
                  ? `Buy ${money(p.weightedAvgCost ?? p.purchasePrice, currency)}${p.costStatus === 'estimated' ? ' (estimated)' : ''}`
                  : 'Cost unknown'}{' '}
                · Sell {money(p.sellingPrice, currency)} / {p.unit}
              </Text>
              {(p.conversions ?? []).map((c: any) => (
                <Text key={c.id ?? c.fromUnit} style={styles.muted}>
                  1 {c.fromUnit} = {Number(c.factor)} {p.unit} ·{' '}
                  {money(Number(p.sellingPrice) * Number(c.factor), currency)}
                </Text>
              ))}
              <View style={[styles.badge, { backgroundColor: badgeColor }]}>
                <Text style={styles.badgeText}>{badge}</Text>
              </View>
            </View>
            <TouchableOpacity style={styles.chip} onPress={() => onEdit(p)}>
              <Text style={styles.chipText}>✎ Edit</Text>
            </TouchableOpacity>
          </View>
        );
      })}
    </ScrollView>
  );
}

export function SalesView({
  sales,
  currency,
  onEdit,
}: {
  sales: any[];
  currency: string;
  onEdit: (sale: any) => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.sectionTitle}>Recent sales</Text>
      {sales.length === 0 && <Text style={styles.muted}>No sales yet. Create one from the Sell tab.</Text>}
      {sales.map((s: any) => {
        const balance = Number(s.balanceDue ?? 0);
        const paid = Number(s.amountPaid ?? 0);
        const status = balance <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';
        const statusColor = status === 'PAID' ? '#16a34a' : status === 'PARTIAL' ? '#d97706' : '#dc2626';
        return (
          <View key={s.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.itemName}>{s.number}</Text>
              <View style={[styles.badge, { backgroundColor: statusColor, marginTop: 0 }]}>
                <Text style={styles.badgeText}>{status}</Text>
              </View>
            </View>
            <Text style={styles.muted}>
              {shortDate(s.createdAt)} · {s.customer?.name ?? 'Walk-in customer'}
            </Text>
            <Row label="Total" value={money(s.total, currency)} />
            <Row label="Paid" value={money(s.amountPaid, currency)} />
            {s.costStatus === 'confirmed' || s.costStatus === undefined ? (
              <Row label="Confirmed profit" value={money(s.confirmedGrossProfit ?? s.grossProfit ?? 0, currency)} />
            ) : s.costStatus === 'estimated' ? (
              <Row label="Estimated profit" value={money(s.estimatedGrossProfit ?? 0, currency)} />
            ) : (
              <Row label="Profit" value={`Not determined (unknown cost: ${money(s.unknownCostRevenue ?? 0, currency)})`} danger />
            )}
            {s.costStatus === 'unknown' && Number(s.confirmedRevenue ?? 0) > 0 && (
              <Row label="Confirmed profit (partial)" value={money(s.confirmedGrossProfit ?? 0, currency)} />
            )}
            {balance > 0 && <Row label="Balance due" value={money(balance, currency)} danger />}
            <TouchableOpacity style={styles.chip} onPress={() => onEdit(s)}>
              <Text style={styles.chipText}>✎ Edit sale</Text>
            </TouchableOpacity>
          </View>
        );
      })}
    </ScrollView>
  );
}
