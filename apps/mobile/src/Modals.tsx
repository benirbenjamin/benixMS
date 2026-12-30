import { useState, type ReactNode } from 'react';
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { styles } from './styles';

function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <View style={styles.modalTitleRow}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.modalClose}>✕</Text>
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={{ gap: 8, paddingBottom: 10 }}>{children}</View>
          </ScrollView>
          <View style={styles.modalFooter}>{footer}</View>
        </View>
      </View>
    </Modal>
  );
}

function InputRow({
  label,
  value,
  onChangeText,
  keyboardType,
  placeholder,
  editable = true,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  keyboardType?: any;
  placeholder?: string;
  editable?: boolean;
}) {
  return (
    <View>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[styles.input, editable ? null : { opacity: 0.55 }]}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        placeholder={placeholder}
        placeholderTextColor="#94a3b8"
        editable={editable}
      />
    </View>
  );
}

export function ProductModal({
  visible,
  form,
  setForm,
  categories,
  saving,
  onClose,
  onSave,
}: {
  visible: boolean;
  form: any;
  setForm: (f: any) => void;
  categories: string[];
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  if (!visible) return null;
  return (
    <Sheet
      title={form.id ? 'Edit product' : 'Add product'}
      onClose={onClose}
      footer={
        <>
          <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSecondary]} onPress={onClose}>
            <Text style={styles.modalBtnText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.modalBtn} onPress={onSave} disabled={saving || !form.name.trim()}>
            <Text style={styles.modalBtnTextPrimary}>{saving ? 'Saving…' : 'Save'}</Text>
          </TouchableOpacity>
        </>
      }
    >
      <InputRow label="Product name *" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />
      <InputRow label="Category" value={form.category} onChangeText={(v) => setForm({ ...form, category: v })} placeholder="e.g. Food" />
      {categories.length > 0 && (
        <View style={styles.chipRow}>
          {categories.map((cat) => (
            <TouchableOpacity
              key={cat}
              style={[styles.chip, form.category === cat && styles.chipActive]}
              onPress={() => setForm({ ...form, category: cat })}
            >
              <Text style={[styles.chipText, form.category === cat && styles.chipTextActive]}>{cat}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <View style={styles.formRow}>
        <View style={{ flex: 1 }}>
          <InputRow label="Unit" value={form.unit} onChangeText={(v) => setForm({ ...form, unit: v })} placeholder="pcs" />
        </View>
        <View style={{ flex: 1 }}>
          <InputRow
            label="Min stock"
            value={form.minStockLevel}
            keyboardType="decimal-pad"
            onChangeText={(v) => setForm({ ...form, minStockLevel: v })}
          />
        </View>
      </View>
      <Text style={styles.fieldLabel}>Purchase cost status</Text>
      <View style={styles.chipRow}>
        {(['unknown', 'confirmed', 'estimated'] as const).map((status) => (
          <TouchableOpacity
            key={status}
            style={[styles.chip, form.costStatus === status && styles.chipActive]}
            onPress={() =>
              setForm({
                ...form,
                costStatus: status,
                purchasePrice: status === 'unknown' ? '' : form.purchasePrice,
              })
            }
          >
            <Text style={[styles.chipText, form.costStatus === status && styles.chipTextActive]}>{status}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.formRow}>
        <View style={{ flex: 1 }}>
          <InputRow
            label={form.costStatus === 'unknown' ? 'Purchase price (unknown)' : 'Purchase price'}
            value={form.purchasePrice}
            keyboardType="decimal-pad"
            editable={form.costStatus !== 'unknown'}
            placeholder={form.costStatus === 'unknown' ? 'Unknown' : '0'}
            onChangeText={(v) => setForm({ ...form, purchasePrice: v })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <InputRow
            label="Selling price"
            value={form.sellingPrice}
            keyboardType="decimal-pad"
            onChangeText={(v) => setForm({ ...form, sellingPrice: v })}
          />
        </View>
      </View>
      <Text style={styles.fieldLabel}>Current stock status</Text>
      <View style={styles.chipRow}>
        {(['not_counted', 'known', 'out_of_stock'] as const).map((status) => (
          <TouchableOpacity
            key={status}
            style={[styles.chip, form.stockStatus === status && styles.chipActive]}
            onPress={() => setForm({ ...form, stockStatus: status })}
          >
            <Text style={[styles.chipText, form.stockStatus === status && styles.chipTextActive]}>
              {status === 'not_counted' ? 'Unknown' : status === 'known' ? 'Counted' : 'Out of stock'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {form.stockStatus === 'known' && (
        <InputRow
          label={`Confirmed quantity (${form.unit || 'unit'})`}
          value={form.quantityOnHand}
          keyboardType="decimal-pad"
          onChangeText={(v) => setForm({ ...form, quantityOnHand: v })}
        />
      )}
      <InputRow label="SKU" value={form.sku} onChangeText={(v) => setForm({ ...form, sku: v })} />
      <InputRow label="Barcode" value={form.barcode} onChangeText={(v) => setForm({ ...form, barcode: v })} />
    </Sheet>
  );
}

export function SaleEditModal({
  sale,
  form,
  setForm,
  customers,
  saving,
  onClose,
  onSave,
}: {
  sale: any;
  form: any;
  setForm: (f: any) => void;
  customers: any[];
  saving: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  if (!sale) return null;
  function updateItem(index: number, patch: any) {
    const items = [...form.items];
    items[index] = { ...items[index], ...patch };
    setForm({ ...form, items });
  }
  return (
    <Sheet
      title={`Edit sale — ${sale.number ?? ''}`}
      onClose={onClose}
      footer={
        <>
          <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSecondary]} onPress={onClose}>
            <Text style={styles.modalBtnText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.modalBtn} onPress={onSave} disabled={saving || form.items.length === 0}>
            <Text style={styles.modalBtnTextPrimary}>{saving ? 'Saving…' : 'Save changes'}</Text>
          </TouchableOpacity>
        </>
      }
    >
      {form.items.map((it: any, index: number) => (
        <View key={it.productId} style={styles.card}>
          <Text style={styles.itemName}>
            {it.productName} ({it.unit})
          </Text>
          <View style={styles.formRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Quantity</Text>
              <TextInput
                style={styles.smallInput}
                keyboardType="decimal-pad"
                value={it.quantity}
                onChangeText={(v) => updateItem(index, { quantity: v })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Unit price</Text>
              <TextInput
                style={styles.smallInput}
                keyboardType="decimal-pad"
                value={it.unitPrice}
                onChangeText={(v) => updateItem(index, { unitPrice: v })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Discount</Text>
              <TextInput
                style={styles.smallInput}
                keyboardType="decimal-pad"
                value={it.discount}
                onChangeText={(v) => updateItem(index, { discount: v })}
              />
            </View>
          </View>
          <TouchableOpacity
            onPress={() => setForm({ ...form, items: form.items.filter((_: any, i: number) => i !== index) })}
          >
            <Text style={{ color: '#dc2626', fontWeight: '700', fontSize: 12 }}>Remove item</Text>
          </TouchableOpacity>
        </View>
      ))}
      {form.items.length === 0 && <Text style={styles.muted}>Add at least one item.</Text>}
      <View>
        <Text style={styles.fieldLabel}>Customer</Text>
        <View style={styles.chipRow}>
          <TouchableOpacity
            style={[styles.chip, !form.customerId && styles.chipActive]}
            onPress={() => setForm({ ...form, customerId: '' })}
          >
            <Text style={[styles.chipText, !form.customerId && styles.chipTextActive]}>Walk-in</Text>
          </TouchableOpacity>
          {customers.map((c: any) => (
            <TouchableOpacity
              key={c.id}
              style={[styles.chip, form.customerId === c.id && styles.chipActive]}
              onPress={() => setForm({ ...form, customerId: c.id })}
            >
              <Text style={[styles.chipText, form.customerId === c.id && styles.chipTextActive]}>{c.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <View>
        <Text style={styles.fieldLabel}>Payment method</Text>
        <View style={styles.chipRow}>
          {['CASH', 'MOBILE_MONEY', 'BANK', 'CREDIT', 'SPLIT'].map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.chip, form.paymentMethod === m && styles.chipActive]}
              onPress={() => setForm({ ...form, paymentMethod: m })}
            >
              <Text style={[styles.chipText, form.paymentMethod === m && styles.chipTextActive]}>
                {m.replace('_', ' ')}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <View style={styles.formRow}>
        <View style={{ flex: 1 }}>
          <InputRow
            label="Order discount"
            value={form.discount}
            keyboardType="decimal-pad"
            onChangeText={(v) => setForm({ ...form, discount: v })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <InputRow
            label="Amount paid"
            value={form.amountPaid}
            keyboardType="decimal-pad"
            onChangeText={(v) => setForm({ ...form, amountPaid: v })}
          />
        </View>
      </View>
    </Sheet>
  );
}

export function CustomerPickerModal({
  visible,
  customers,
  onSelect,
  onClose,
}: {
  visible: boolean;
  customers: any[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  if (!visible) return null;
  const filtered = customers.filter((c: any) =>
    `${c.name ?? ''} ${c.phone ?? ''} ${c.email ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Sheet
      title="Select customer"
      onClose={onClose}
      footer={
        <TouchableOpacity style={[styles.modalBtn, styles.modalBtnSecondary]} onPress={onClose}>
          <Text style={styles.modalBtnText}>Close</Text>
        </TouchableOpacity>
      }
    >
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder="Search customers…"
        placeholderTextColor="#94a3b8"
        autoFocus
      />
      <TouchableOpacity
        style={styles.menuRow}
        onPress={() => {
          onSelect('');
          onClose();
        }}
      >
        <Text style={styles.menuTitle}>Walk-in customer</Text>
      </TouchableOpacity>
      {filtered.map((c: any) => (
        <TouchableOpacity
          key={c.id}
          style={styles.menuRow}
          onPress={() => {
            onSelect(c.id);
            onClose();
          }}
        >
          <View style={styles.menuTextWrap}>
            <Text style={styles.menuTitle}>{c.name}</Text>
            <Text style={styles.menuSub}>{c.phone ?? c.email ?? ''}</Text>
          </View>
        </TouchableOpacity>
      ))}
      {filtered.length === 0 && <Text style={styles.muted}>No customers found.</Text>}
    </Sheet>
  );
}
