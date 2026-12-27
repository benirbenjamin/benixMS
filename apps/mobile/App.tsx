import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  SafeAreaView,
  ScrollView,
  StyleSheet,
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

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export default function App() {
  const [booting, setBooting] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loggedIn, setLoggedIn] = useState(false);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [currency, setCurrency] = useState('RWF');
  const [products, setProducts] = useState<any[]>([]);
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const refreshPending = useCallback(async () => setPending(await pendingCount()), []);

  const loadProducts = useCallback(async (bizId: string) => {
    try {
      const list = await api.listProducts(bizId);
      setProducts(list as any[]);
    } catch {
      const local = await getLocalEntities('product');
      if (local.length) setProducts(local as any[]);
    }
  }, []);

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

  const enterApp = useCallback(async () => {
    const me: any = await api.me();
    const membership = (me.memberships ?? [])[0];
    if (!membership) {
      Alert.alert('No business', 'Create a business in the web app first.');
      return;
    }
    setBusinessId(membership.businessId);
    setBusinessName(membership.businessName);
    const biz: any = await api.getBusiness(membership.businessId).catch(() => null);
    if (biz?.currency) setCurrency(biz.currency);
    setLoggedIn(true);
    await refreshPending();
    await loadProducts(membership.businessId);
    await syncNow(membership.businessId);
    await loadProducts(membership.businessId);
  }, [loadProducts, refreshPending, syncNow]);

  useEffect(() => {
    (async () => {
      await loadTokens();
      const me: any = await api.me().catch(() => null);
      if (me) await enterApp();
      setBooting(false);
    })();
  }, [enterApp]);

  async function login() {
    setLoading(true);
    try {
      await api.login({ email, password });
      await enterApp();
    } catch (e) {
      Alert.alert('Login failed', e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => undefined);
    await saveTokens(null);
    setLoggedIn(false);
    setProducts([]);
    setBusinessId(null);
  }

  async function sell(product: any) {
    if (!businessId) return;
    const saleId = uid();
    await enqueueOperation({
      clientId: saleId,
      entity: 'sale',
      op: 'create',
      entityId: saleId,
      createdAt: new Date().toISOString(),
      payload: {
        items: [{ productId: product.id, quantity: 1, unitPrice: Number(product.sellingPrice) }],
        paymentMethod: 'CASH',
      },
    });
    await refreshPending();
    setMessage(`Sale saved locally: 1 × ${product.name} (${Number(product.sellingPrice).toLocaleString()} ${currency})`);
    const summary = await syncNow(businessId);
    if (summary?.conflicts) setMessage('Sale could not sync — insufficient stock on the server.');
    await loadProducts(businessId);
  }

  if (booting) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  if (!loggedIn) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="auto" />
        <View style={styles.loginBox}>
          <Text style={styles.title}>BenixMS</Text>
          <Text style={styles.subtitle}>Sign in to your business</Text>
          <TextInput style={styles.input} placeholder="Email" autoCapitalize="none" value={email} onChangeText={setEmail} />
          <TextInput style={styles.input} placeholder="Password" secureTextEntry value={password} onChangeText={setPassword} />
          <TouchableOpacity style={styles.primaryBtn} onPress={() => void login()} disabled={loading}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Sign in</Text>}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="auto" />
      <View style={styles.header}>
        <View>
          <Text style={styles.business}>{businessName}</Text>
          <Text style={styles.subtitle}>
            {pending > 0 ? `${pending} pending change(s)` : 'All changes synced'}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => void syncNow(businessId!)} disabled={syncing}>
            <Text style={styles.secondaryBtnText}>{syncing ? 'Syncing...' : 'Sync'}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondaryBtn} onPress={() => void logout()}>
            <Text style={styles.secondaryBtnText}>Logout</Text>
          </TouchableOpacity>
        </View>
      </View>
      {!!message && <Text style={styles.message}>{message}</Text>}
      <ScrollView contentContainerStyle={styles.list}>
        <Text style={styles.sectionTitle}>Products — tap to sell 1</Text>
        {products.length === 0 && <Text style={styles.subtitle}>No products yet.</Text>}
        {products.map((p: any) => (
          <TouchableOpacity key={p.id} style={styles.productRow} onPress={() => void sell(p)}>
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>{p.name}</Text>
              <Text style={styles.subtitle}>
                {Number(p.quantityOnHand)} {p.unit} in stock
              </Text>
            </View>
            <Text style={styles.price}>
              {Number(p.sellingPrice).toLocaleString()} {currency}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loginBox: { flex: 1, justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 28, fontWeight: '800', color: '#0f172a', textAlign: 'center' },
  subtitle: { fontSize: 12, color: '#64748b' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  primaryBtn: { backgroundColor: '#1f4fe6', borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontWeight: '700' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerActions: { flexDirection: 'row', gap: 8 },
  business: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  secondaryBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#e2e8f0' },
  secondaryBtnText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  message: {
    margin: 12,
    padding: 10,
    backgroundColor: '#e0e7ff',
    borderRadius: 8,
    color: '#1e3a8a',
    fontSize: 12,
  },
  list: { padding: 12 },
  sectionTitle: { fontWeight: '700', marginBottom: 8, color: '#0f172a' },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  productName: { fontSize: 15, fontWeight: '600', color: '#0f172a' },
  price: { fontSize: 14, fontWeight: '700', color: '#1f4fe6' },
});