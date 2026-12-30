import { Text, View, TouchableOpacity } from 'react-native';
import { styles } from './styles';

export const money = (n: unknown, currency: string) => `${Number(n || 0).toLocaleString()} ${currency}`;

export const shortDate = (d: unknown) => {
  if (!d) return '';
  try {
    return new Date(String(d)).toLocaleDateString();
  } catch {
    return '';
  }
};

export function StatCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <View style={styles.statCard}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, tone ? { color: tone } : null]}>{value}</Text>
      {!!hint && <Text style={styles.statHint}>{hint}</Text>}
    </View>
  );
}

export function Row({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, danger ? styles.rowValueDanger : null]}>{value}</Text>
    </View>
  );
}

export function TabBar({
  tab,
  setTab,
  tabs,
  badges,
}: {
  tab: string;
  setTab: (key: any) => void;
  tabs: { key: string; label: string; icon: string }[];
  badges?: Record<string, number>;
}) {
  return (
    <View style={styles.tabBar}>
      {tabs.map((t) => {
        const active = tab === t.key;
        const badge = badges?.[t.key] ?? 0;
        return (
          <TouchableOpacity
            key={t.key}
            style={[styles.tabItem, active ? styles.tabItemActive : null]}
            onPress={() => setTab(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <View>
              <Text style={styles.tabIcon}>{t.icon}</Text>
              {badge > 0 && (
                <View style={{ position: 'absolute', top: -2, right: -10, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: '#dc2626', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 }}>
                  <Text style={{ color: '#fff', fontSize: 9, fontWeight: '700' }}>{badge > 99 ? '99+' : badge}</Text>
                </View>
              )}
            </View>
            <Text style={[styles.tabLabel, active ? styles.tabLabelActive : null]}>{t.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function MenuRow({
  icon,
  title,
  subtitle,
  badge,
  onPress,
}: {
  icon: string;
  title: string;
  subtitle?: string;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.menuRow} onPress={onPress}>
      <Text style={styles.menuIcon}>{icon}</Text>
      <View style={styles.menuTextWrap}>
        <Text style={styles.menuTitle}>{title}</Text>
        {!!subtitle && <Text style={styles.menuSub}>{subtitle}</Text>}
      </View>
      {!!badge && badge > 0 && (
        <View style={{ minWidth: 20, borderRadius: 10, backgroundColor: '#dc2626', paddingHorizontal: 6, paddingVertical: 2, marginRight: 6 }}>
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', textAlign: 'center' }}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      )}
      <Text style={styles.menuChevron}>›</Text>
    </TouchableOpacity>
  );
}
