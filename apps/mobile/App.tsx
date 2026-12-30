import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { api, loadTokens, saveTokens } from './src/api';
import {
  createMobileSyncEngine,
  enqueueOperation,
  getLocalEntities,
  pendingCount,
} from './src/db';
import { styles } from './src/styles';
import { money, TabBar } from './src/ui';
import { CustomerPickerModal, ProductModal, SaleEditModal } from './src/Modals';
import { HomeView, InventoryView, PosView, SalesView } from './src/TabViews';
import { MoreView } from './src/MoreView';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const TABS = [
  { key: 'home', label: 'Home', icon: '🏠' },
  { key: 'pos', label: 'Sell', icon: '🛒' },
  { key: 'inventory', label: 'Stock', icon: '📦' },
  { key: 'sales', label: 'Sales', icon: '🧾' },
  { key: 'more', label: 'More', icon: '☰' },
];

interface CartLine {
  productId: string;
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  stock: number;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggedIn, setLoggedIn] = useState(false);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [currency, setCurrency] = useState('RWF');
  const [tab, setTab] = useState('home');
  const [products, setProducts] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [dashboard, setDashboard] = useState<any>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [incomplete, setIncomplete] = useState<any>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // POS
  const [cart, setCart] = useState<CartLine[]>([]);
  const [posSearch, setPosSearch] = useState('');
  const [posCustomerId, setPosCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [amountPaid, setAmountPaid] = useState('');
  const [discount, setDiscount] = useState('');
  const [customerPicker, setCustomerPicker] = useState(false);

  // Inventory / product modal
  const [invSearch, setInvSearch] = useState('');
  const [productModal, setProductModal] = useState(false);
  const [productSaving, setProductSaving] = useState(false);
  const [productForm, setProductForm] = useState({
    id: '',
    name: '',
    category: '',
    unit: 'pcs',
    purchasePrice: '0',
    costStatus: 'unknown' as 'confirmed' | 'estimated' | 'unknown',
    sellingPrice: '0',
    minStockLevel: '0',
    stockStatus: 'not_counted' as 'known' | 'not_counted' | 'out_of_stock',
    quantityOnHand: '0',
    sku: '',
    barcode: '',
  });

  // Sale edit modal
  const [saleEdit, setSaleEdit] = useState<any | null>(null);
  const [saleSaving, setSaleSaving] = useState(false);
  const [saleForm, setSaleForm] = useState({
    customerId: '',
    paymentMethod: 'CASH',
    discount: '0',
    amountPaid: '0',
    items: [] as any[],
  });

  const refreshPending = useCallback(async () => setPending(await pendingCount()), []);

  const syncNow = useCallback(
    async (bizId: string) => {
      setSyncing(true);
      try {
        const engine = createMobileSyncEngine(bizId);
        const summary = await engine.sync();
        await refreshPending();
        setMessage(
          `Synced: ${summary.applied} applied, ${summary.duplicates} duplicate, ${summary.conflicts} conflict${
            summary.error ? ` — ${summary.error}` : ''
          }`,
        );
        return summary;
      } catch (e) {
        setMessage(`Sync failed: ${e instanceof Error ? e.message : 'error'}`);
        return null;
      } finally {
        setSyncing(false);
      }
    },
    [refreshPending],
  );

  const loadAll = useCallback(async (bizId: string) => {
    setRefreshing(true);
    try {
      const [dash, prods, custs, saleList, cats, notes, inc] = await Promise.all([
        api.dashboard(bizId).catch(() => null),
        api.listProducts(bizId).catch(async () => {
          try {
            return (await getLocalEntities('product')) as any[];
          } catch {
            return [];
          }
        }),
        api.listCustomers(bizId).catch(() => []),
        api.listSales(bizId, { take: 50 }).catch(() => []),
        api.listCategories(bizId).catch(() => []),
        api.listNotifications(bizId).catch(() => []),
        api.incompleteRecords(bizId).catch(() => null),
      ]);
      setDashboard(dash);
      setProducts(prods as any[]);
      setCustomers(custs as any[]);
      setSales(saleList as any[]);
      setCategories((cats as any[]).map((c: any) => String(c.name)));
      setNotifications(notes as any[]);
      setIncomplete(inc);
    } catch {
      // Never crash or freeze the shell because one background refresh failed.
    } finally {
      setRefreshing(false);
    }
  }, []);

  const enterApp = useCallback(async () => {
    const me: any = await api.me();
    const membership = (me.memberships ?? [])[0];
    if (!membership) {
      Alert.alert('No business', 'Create a business in the web app first.');
      return false;
    }
    setBusinessId(membership.businessId);
    setBusinessName(membership.businessName);
    const biz: any = await api.getBusiness(membership.businessId).catch(() => null);
    if (biz?.currency) setCurrency(biz.currency);
    setLoggedIn(true);
    setTab('home');
    // Render the app shell immediately; never block navigation on SQLite or sync.
    void refreshPending().catch(() => undefined);
    void loadAll(membership.businessId);
    void syncNow(membership.businessId)
      .then(() => loadAll(membership.businessId))
      .catch(() => undefined);
    return true;
  }, [loadAll, refreshPending, syncNow]);

  useEffect(() => {
    (async () => {
      try {
        await loadTokens();
        const me: any = await api.me().catch(() => null);
        if (me) await enterApp();
      } catch (e) {
        setLoginError(e instanceof Error ? e.message : 'Could not restore session');
      } finally {
        setBooting(false);
      }
    })();
  }, [enterApp]);

  async function login() {
    setLoginError('');
    setLoading(true);
    try {
      await api.login({ email: email.trim(), password });
      const entered = await enterApp();
      if (!entered) setLoginError('Your account has no business yet. Create one in the web app first.');
    } catch (e) {
      setLoginError(e instanceof Error ? e.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => undefined);
    await saveTokens(null);
    setLoggedIn(false);
    setProducts([]);
    setCustomers([]);
    setSales([]);
    setBusinessId(null);
    setTab('home');
  }

  async function refreshAll() {
    if (businessId) await loadAll(businessId);
  }

  // POS
  const filteredPosProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p: any) =>
      `${p.name ?? ''} ${p.sku ?? ''} ${p.barcode ?? ''} ${p.category?.name ?? ''}`.toLowerCase().includes(q),
    );
  }, [products, posSearch]);

  const cartSubtotal = useMemo(
    () => cart.reduce((a, l) => a + Math.max(0, l.unitPrice * l.quantity), 0),
    [cart],
  );
  const cartTotal = Math.max(0, cartSubtotal - Number(discount || 0));

  function addToCart(product: any) {
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) => (l.productId === product.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          unit: product.unit ?? 'pcs',
          unitPrice: Number(product.sellingPrice ?? 0),
          quantity: 1,
          stock: Number(product.quantityOnHand ?? 0),
        },
      ];
    });
  }

  const updateCart = (productId: string, patch: Partial<CartLine>) =>
    setCart((prev) => prev.map((l) => (l.productId === productId ? { ...l, ...patch } : l)));
  const removeFromCart = (productId: string) =>
    setCart((prev) => prev.filter((x) => x.productId !== productId));

  async function completeSale() {
    if (!businessId || cart.length === 0) return;
    const saleId = uid();
    const paid =
      paymentMethod === 'CREDIT'
        ? Number(amountPaid || 0)
        : amountPaid !== ''
          ? Number(amountPaid)
          : undefined;
    try {
      await enqueueOperation({
        clientId: saleId,
        entity: 'sale',
        op: 'create',
        entityId: saleId,
        createdAt: new Date().toISOString(),
        payload: {
          customerId: posCustomerId || null,
          items: cart.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            unit: l.unit,
            unitPrice: l.unitPrice,
          })),
          discount: Number(discount || 0),
          paymentMethod,
          amountPaid: paid,
        },
      });
      await refreshPending();
      setCart([]);
      setDiscount('');
      setAmountPaid('');
      setPosCustomerId('');
      setMessage(`Sale saved: ${money(cartTotal, currency)}`);
      const summary = await syncNow(businessId);
      if (summary?.conflicts) setMessage('Sale saved locally — it could not sync yet (check stock/connection).');
      await refreshAll();
    } catch (e) {
      Alert.alert('Sale failed', e instanceof Error ? e.message : 'Unable to save sale');
    }
  }

  const selectedCustomer = customers.find((c: any) => c.id === posCustomerId);

  // Inventory
  const filteredInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p: any) =>
      `${p.name ?? ''} ${p.sku ?? ''} ${p.barcode ?? ''} ${p.category?.name ?? ''}`.toLowerCase().includes(q),
    );
  }, [products, invSearch]);

  function openProductModal(product?: any) {
    setProductForm(
      product
        ? {
            id: product.id,
            name: product.name ?? '',
            category: product.category?.name ?? '',
            unit: product.unit ?? 'pcs',
            purchasePrice: product.costStatus === 'unknown' ? '' : String(Number(product.purchasePrice ?? 0)),
            costStatus:
              product.costStatus === 'confirmed' || product.costStatus === 'estimated'
                ? product.costStatus
                : 'unknown',
            sellingPrice: String(Number(product.sellingPrice ?? 0)),
            minStockLevel: String(Number(product.minStockLevel ?? 0)),
            stockStatus:
              product.stockStatus === 'known' || product.stockStatus === 'out_of_stock'
                ? product.stockStatus
                : 'not_counted',
            quantityOnHand: String(Number(product.quantityOnHand ?? 0)),
            sku: product.sku ?? '',
            barcode: product.barcode ?? '',
          }
        : {
            id: '',
            name: '',
            category: '',
            unit: 'pcs',
            purchasePrice: '',
            costStatus: 'unknown',
            sellingPrice: '0',
            minStockLevel: '0',
            stockStatus: 'not_counted',
            quantityOnHand: '0',
            sku: '',
            barcode: '',
          },
    );
    setProductModal(true);
  }

  async function saveProduct() {
    if (!businessId || !productForm.name.trim()) return;
    setProductSaving(true);
    try {
      const hasCost = productForm.costStatus !== 'unknown' && productForm.purchasePrice !== '';
      const payload = {
        name: productForm.name.trim(),
        categoryName: productForm.category.trim() || undefined,
        unit: productForm.unit.trim() || 'pcs',
        ...(hasCost ? { purchasePrice: Number(productForm.purchasePrice || 0) } : {}),
        costStatus: productForm.costStatus,
        sellingPrice: Number(productForm.sellingPrice || 0),
        minStockLevel: Number(productForm.minStockLevel || 0),
        stockStatus: productForm.stockStatus,
        ...(productForm.stockStatus === 'known'
          ? { quantityOnHand: Number(productForm.quantityOnHand || 0) }
          : {}),
        sku: productForm.sku.trim() || undefined,
        barcode: productForm.barcode.trim() || undefined,
      };
      if (productForm.id) await api.updateProduct(businessId, productForm.id, payload);
      else await api.createProduct(businessId, payload);
      setProductModal(false);
      await refreshAll();
      setMessage(productForm.id ? 'Product updated' : 'Product added');
    } catch (e) {
      Alert.alert('Product', e instanceof Error ? e.message : 'Could not save product');
    } finally {
      setProductSaving(false);
    }
  }

  // Sale edit
  function openSaleEdit(sale: any) {
    setSaleEdit(sale);
    setSaleForm({
      customerId: sale.customerId ?? sale.customer?.id ?? '',
      paymentMethod: sale.paymentMethod ?? 'CASH',
      discount: String(Number(sale.discount ?? 0)),
      amountPaid: String(Number(sale.amountPaid ?? 0)),
      items: (sale.items ?? []).map((it: any) => ({
        productId: it.productId,
        productName: it.productName,
        quantity: String(Number(it.enteredQuantity ?? it.quantity)),
        unit: it.unit ?? 'pcs',
        unitPrice: String(Number(it.unitPrice)),
        discount: String(Number(it.discount ?? 0)),
      })),
    });
  }

  async function saveSaleEdit() {
    if (!businessId || !saleEdit) return;
    setSaleSaving(true);
    try {
      await api.updateSale(businessId, saleEdit.id, {
        customerId: saleForm.customerId || null,
        items: saleForm.items.map((it: any) => ({
          productId: it.productId,
          quantity: Number(it.quantity),
          unit: it.unit,
          unitPrice: Number(it.unitPrice),
          discount: Number(it.discount || 0),
        })),
        discount: Number(saleForm.discount || 0),
        paymentMethod: saleForm.paymentMethod,
        amountPaid: Number(saleForm.amountPaid || 0),
      });
      setSaleEdit(null);
      await refreshAll();
      setMessage('Sale updated');
    } catch (e) {
      Alert.alert('Edit sale', e instanceof Error ? e.message : 'Could not update sale');
    } finally {
      setSaleSaving(false);
    }
  }

  if (booting) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color="#1f4fe6" />
      </SafeAreaView>
    );
  }

  if (!loggedIn) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="dark" />
        <View style={styles.loginBox}>
          <View style={styles.logoRow}>
            <View style={styles.logoBadge}>
              <Text style={styles.logoLetter}>B</Text>
            </View>
            <Text style={styles.title}>BenixMS</Text>
          </View>
          <Text style={styles.loginSubtitle}>Sign in to your business</Text>
          {!!loginError && <Text style={styles.errorBanner}>{loginError}</Text>}
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="#94a3b8"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={styles.input}
            placeholder="Password"
            placeholderTextColor="#94a3b8"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
          <TouchableOpacity style={styles.primaryBtn} onPress={() => void login()} disabled={loading}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Sign in</Text>}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.logoBadgeSmall}>
            <Text style={styles.logoLetterSmall}>B</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.business} numberOfLines={1}>
              {businessName}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {pending > 0 ? `${pending} pending change(s)` : 'All changes synced'}
            </Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.syncBtn}
          onPress={() => businessId && void syncNow(businessId).then(refreshAll)}
          disabled={syncing}
        >
          <Text style={styles.syncBtnText}>{syncing ? 'Syncing…' : 'Sync'}</Text>
        </TouchableOpacity>
      </View>

      {!!message && (
        <TouchableOpacity style={styles.messageBar} onPress={() => setMessage('')}>
          <Text style={styles.message}>{message}</Text>
        </TouchableOpacity>
      )}

      <View style={styles.body}>
        {tab === 'home' && (
          <HomeView
            dashboard={dashboard}
            currency={currency}
            refreshing={refreshing}
            onRefresh={() => void refreshAll()}
          />
        )}
        {tab === 'pos' && (
          <PosView
            currency={currency}
            filteredProducts={filteredPosProducts}
            cart={cart}
            cartSubtotal={cartSubtotal}
            cartTotal={cartTotal}
            posSearch={posSearch}
            setPosSearch={setPosSearch}
            paymentMethod={paymentMethod}
            setPaymentMethod={setPaymentMethod}
            amountPaid={amountPaid}
            setAmountPaid={setAmountPaid}
            discount={discount}
            setDiscount={setDiscount}
            selectedCustomer={selectedCustomer}
            onOpenCustomers={() => setCustomerPicker(true)}
            onAdd={addToCart}
            onUpdate={updateCart}
            onRemove={removeFromCart}
            onComplete={() => void completeSale()}
          />
        )}
        {tab === 'inventory' && (
          <InventoryView
            filteredInventory={filteredInventory}
            currency={currency}
            invSearch={invSearch}
            setInvSearch={setInvSearch}
            onAdd={() => openProductModal()}
            onEdit={openProductModal}
          />
        )}
        {tab === 'sales' && <SalesView sales={sales} currency={currency} onEdit={openSaleEdit} />}
        {tab === 'more' && businessId && (
          <MoreView
            businessId={businessId}
            businessName={businessName}
            currency={currency}
            pending={pending}
            syncing={syncing}
            onSync={() => void syncNow(businessId).then(refreshAll)}
            onLogout={() => void logout()}
            refreshAll={() => void refreshAll()}
            notifications={notifications}
            onMarkAllRead={async () => {
              await api.markAllNotificationsRead(businessId).catch(() => undefined);
              setNotifications((prev) => prev.map((n: any) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
            }}
          />
        )}
      </View>

      <TabBar
        tab={tab}
        setTab={setTab}
        tabs={TABS}
        badges={{
          inventory: (incomplete?.products ?? []).length,
          sales: (incomplete?.unknownCostSales ?? []).length,
          more: notifications.filter((n: any) => !n.readAt).length,
        }}
      />

      <ProductModal
        visible={productModal}
        form={productForm}
        setForm={setProductForm}
        categories={categories}
        saving={productSaving}
        onClose={() => setProductModal(false)}
        onSave={() => void saveProduct()}
      />
      <SaleEditModal
        sale={saleEdit}
        form={saleForm}
        setForm={setSaleForm}
        customers={customers}
        saving={saleSaving}
        onClose={() => setSaleEdit(null)}
        onSave={() => void saveSaleEdit()}
      />
      <CustomerPickerModal
        visible={customerPicker}
        customers={customers}
        onSelect={setPosCustomerId}
        onClose={() => setCustomerPicker(false)}
      />
    </SafeAreaView>
  );
}
