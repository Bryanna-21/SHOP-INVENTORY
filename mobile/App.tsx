import React, { useState, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  SafeAreaView,
  Alert,
} from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import { LOCAL_CATALOG } from './src/catalog';
import { CartItem, Product, ThemeMode } from './src/types';

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [torch, setTorch] = useState(false);
  const [showQuickScan, setShowQuickScan] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [permission, requestPermission] = useCameraPermissions();
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  // Payment modals
  const [cashModalVisible, setCashModalVisible] = useState(false);
  const [cashTendered, setCashTendered] = useState('');
  const [mpesaModalVisible, setMpesaModalVisible] = useState(false);
  const [mpesaMode, setMpesaMode] = useState<'STK' | 'TILL'>('STK');
  const [mpesaPhone, setMpesaPhone] = useState('07');
  const [mpesaRef, setMpesaRef] = useState('');

  const isDark = theme === 'dark';
  const colors = useMemo(
    () =>
      isDark
        ? {
            bg: '#0d1117',
            card: '#161b22',
            border: '#30363d',
            text: '#f0f6fc',
            muted: '#8b949e',
            accent: '#2ea043',
            danger: '#f85149',
            cashBtn: '#238636',
            mpesaBtn: '#16a34a',
          }
        : {
            bg: '#f4f6f8',
            card: '#ffffff',
            border: '#d0d7de',
            text: '#1f2328',
            muted: '#57606a',
            accent: '#1a7f37',
            danger: '#cf222e',
            cashBtn: '#1f2328',
            mpesaBtn: '#16a34a',
          },
    [isDark]
  );

  const total = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  );

  const addProduct = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.barcode === product.barcode);
      if (existing) {
        return prev.map((i) =>
          i.barcode === product.barcode ? { ...i, qty: i.qty + 1 } : i
        );
      }
      return [{ ...product, qty: 1 }, ...prev];
    });
  };

  const handleBarCodeScanned = (result: BarcodeScanningResult) => {
    const now = Date.now();
    // 1.5s debounce per barcode so a single hold doesn't double-scan
    if (
      lastScanRef.current.code === result.data &&
      now - lastScanRef.current.time < 1500
    ) {
      return;
    }
    lastScanRef.current = { code: result.data, time: now };

    const found = LOCAL_CATALOG.find((p) => p.barcode === result.data);
    if (found) {
      addProduct(found);
    } else {
      addProduct({
        barcode: result.data,
        name: `Item ${result.data.slice(-4)}`,
        price: 100,
      });
    }
  };

  const updateQty = (barcode: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.barcode === barcode ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const removeItem = (barcode: string) => {
    setCart((prev) => prev.filter((i) => i.barcode !== barcode));
  };

  const completeSale = (method: string) => {
    Alert.alert('Sale Recorded', `Paid KES ${total.toLocaleString()} via ${method}.`);
    setCart([]);
    setCashTendered('');
    setMpesaRef('');
    setCashModalVisible(false);
    setMpesaModalVisible(false);
  };

  const tenderedNum = parseFloat(cashTendered) || 0;
  const change = tenderedNum - total;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>Scan + Pay</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={() => setTheme(isDark ? 'light' : 'dark')}
            style={[styles.pillBtn, { borderColor: colors.border, backgroundColor: colors.card }]}
          >
            <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600' }}>
              {isDark ? 'Light' : 'Dark'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setTorch((t) => !t)}
            style={[styles.pillBtn, { borderColor: colors.border, backgroundColor: torch ? colors.accent : colors.card }]}
          >
            <Text style={{ color: torch ? '#fff' : colors.text, fontSize: 12, fontWeight: '600' }}>
              {torch ? 'Torch ON' : 'Torch'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Top Scanner Viewport */}
      <View style={[styles.scannerBox, { borderColor: colors.border }]}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFillObject}
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'code128', 'qr'] }}
            onBarcodeScanned={handleBarCodeScanned}
          />
        ) : (
          <TouchableOpacity style={styles.permBox} onPress={requestPermission}>
            <Text style={[styles.permText, { color: colors.text }]}>
              Tap to enable camera scanner
            </Text>
          </TouchableOpacity>
        )}
        <View style={styles.scanFrame} />
      </View>

      {/* Expandable Vertical Quick Scan Drawer */}
      <TouchableOpacity
        onPress={() => setShowQuickScan((v) => !v)}
        style={[styles.quickToggle, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>
          {showQuickScan ? 'Hide Quick Test Scan ▲' : 'Quick Test Scan (No Camera) ▼'}
        </Text>
      </TouchableOpacity>

      {showQuickScan && (
        <ScrollView style={[styles.quickList, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {LOCAL_CATALOG.map((p) => (
            <TouchableOpacity
              key={p.barcode}
              onPress={() => addProduct(p)}
              style={[styles.quickRow, { borderBottomColor: colors.border }]}
            >
              <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{p.name}</Text>
              <Text style={{ color: colors.accent, fontWeight: '700', fontSize: 13 }}>
                + KES {p.price}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Strictly Vertical Scanned Items List */}
      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {cart.length === 0 ? (
          <Text style={[styles.emptyText, { color: colors.muted }]}>
            No items scanned yet. Point camera at a barcode or use Quick Test Scan.
          </Text>
        ) : (
          cart.map((item) => (
            <View
              key={item.barcode}
              style={[styles.itemCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Text style={[styles.itemName, { color: colors.text }]}>{item.name}</Text>
              <Text style={[styles.itemUnit, { color: colors.muted }]}>
                Unit: KES {item.price.toLocaleString()}
              </Text>
              <View style={styles.itemControls}>
                <View style={styles.qtyGroup}>
                  <TouchableOpacity
                    onPress={() => updateQty(item.barcode, -1)}
                    style={[styles.qtyBtn, { borderColor: colors.border }]}
                  >
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>−</Text>
                  </TouchableOpacity>
                  <Text style={[styles.qtyText, { color: colors.text }]}>{item.qty}</Text>
                  <TouchableOpacity
                    onPress={() => updateQty(item.barcode, 1)}
                    style={[styles.qtyBtn, { borderColor: colors.border }]}
                  >
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>+</Text>
                  </TouchableOpacity>
                </View>

                <Text style={[styles.lineTotal, { color: colors.text }]}>
                  KES {(item.price * item.qty).toLocaleString()}
                </Text>

                <TouchableOpacity onPress={() => removeItem(item.barcode)}>
                  <Text style={{ color: colors.danger, fontWeight: '600', fontSize: 13 }}>
                    Remove
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Pinned Bottom Total + Stacked Vertical Payment Buttons */}
      <View style={[styles.footer, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
        <View style={styles.totalRow}>
          <Text style={[styles.totalLabel, { color: colors.muted }]}>TOTAL</Text>
          <Text style={[styles.totalValue, { color: colors.text }]}>
            KES {total.toLocaleString()}
          </Text>
        </View>

        <TouchableOpacity
          disabled={total === 0}
          onPress={() => setCashModalVisible(true)}
          style={[styles.payBtn, { backgroundColor: colors.cashBtn, opacity: total === 0 ? 0.4 : 1 }]}
        >
          <Text style={styles.payBtnText}>CASH</Text>
        </TouchableOpacity>

        <TouchableOpacity
          disabled={total === 0}
          onPress={() => setMpesaModalVisible(true)}
          style={[styles.payBtn, { backgroundColor: colors.mpesaBtn, opacity: total === 0 ? 0.4 : 1 }]}
        >
          <Text style={styles.payBtnText}>M-PESA</Text>
        </TouchableOpacity>
      </View>

      {/* Cash Modal */}
      <Modal visible={cashModalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Cash Payment</Text>
            <Text style={[styles.modalSub, { color: colors.muted }]}>
              Total Due: KES {total.toLocaleString()}
            </Text>
            <TextInput
              keyboardType="numeric"
              placeholder="Amount Received (KES)"
              placeholderTextColor={colors.muted}
              value={cashTendered}
              onChangeText={setCashTendered}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            {tenderedNum > 0 && (
              <Text
                style={{
                  color: change >= 0 ? colors.accent : colors.danger,
                  fontWeight: '700',
                  marginBottom: 12,
                }}
              >
                {change >= 0
                  ? `Change Due: KES ${change.toLocaleString()}`
                  : `Short by: KES ${Math.abs(change).toLocaleString()}`}
              </Text>
            )}
            <TouchableOpacity
              disabled={tenderedNum < total}
              onPress={() => completeSale('CASH')}
              style={[styles.payBtn, { backgroundColor: colors.cashBtn, opacity: tenderedNum < total ? 0.4 : 1 }]}
            >
              <Text style={styles.payBtnText}>Confirm Cash</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setCashModalVisible(false)} style={styles.cancelBtn}>
              <Text style={{ color: colors.muted, fontWeight: '600' }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* M-Pesa Modal */}
      <Modal visible={mpesaModalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>M-Pesa Payment</Text>
            <Text style={[styles.modalSub, { color: colors.muted }]}>
              Total Due: KES {total.toLocaleString()}
            </Text>

            <TouchableOpacity
              onPress={() => setMpesaMode(mpesaMode === 'STK' ? 'TILL' : 'STK')}
              style={[styles.pillBtn, { borderColor: colors.border, marginBottom: 12, alignSelf: 'stretch', alignItems: 'center' }]}
            >
              <Text style={{ color: colors.text, fontWeight: '600' }}>
                {mpesaMode === 'STK' ? 'Mode: STK Push (Tap to switch to Till)' : 'Mode: Till Fallback (Tap for STK)'}
              </Text>
            </TouchableOpacity>

            {mpesaMode === 'STK' ? (
              <TextInput
                keyboardType="phone-pad"
                placeholder="Customer Phone (07XXXXXXXX)"
                placeholderTextColor={colors.muted}
                value={mpesaPhone}
                onChangeText={setMpesaPhone}
                style={[styles.input, { color: colors.text, borderColor: colors.border }]}
              />
            ) : (
              <TextInput
                autoCapitalize="characters"
                placeholder="M-Pesa Receipt Code (e.g. SLK...)"
                placeholderTextColor={colors.muted}
                value={mpesaRef}
                onChangeText={setMpesaRef}
                style={[styles.input, { color: colors.text, borderColor: colors.border }]}
              />
            )}

            <TouchableOpacity
              onPress={() =>
                completeSale(mpesaMode === 'STK' ? `M-PESA STK (${mpesaPhone})` : `M-PESA TILL (${mpesaRef})`)
              }
              style={[styles.payBtn, { backgroundColor: colors.mpesaBtn }]}
            >
              <Text style={styles.payBtnText}>
                {mpesaMode === 'STK' ? 'Send STK Prompt' : 'Confirm Till Code'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMpesaModalVisible(false)} style={styles.cancelBtn}>
              <Text style={{ color: colors.muted, fontWeight: '600' }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  title: { fontSize: 18, fontWeight: '800' },
  headerActions: { flexDirection: 'row', gap: 8 },
  pillBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  scannerBox: {
    height: 170,
    margin: 12,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  scanFrame: {
    width: '72%',
    height: 90,
    borderWidth: 2,
    borderColor: '#2ea043',
    borderRadius: 8,
  },
  permBox: { padding: 16 },
  permText: { fontSize: 14, fontWeight: '600' },
  quickToggle: {
    marginHorizontal: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  quickList: {
    maxHeight: 140,
    marginHorizontal: 12,
    marginTop: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  quickRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
  },
  list: { flex: 1, marginTop: 8 },
  listContent: { paddingHorizontal: 12, paddingBottom: 12, gap: 8 },
  emptyText: { textAlign: 'center', marginTop: 28, fontSize: 14, paddingHorizontal: 20 },
  itemCard: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4,
  },
  itemName: { fontSize: 15, fontWeight: '700' },
  itemUnit: { fontSize: 12 },
  itemControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  qtyGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  qtyBtn: {
    width: 30,
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  qtyText: { fontSize: 15, fontWeight: '700', minWidth: 20, textAlign: 'center' },
  lineTotal: { fontSize: 15, fontWeight: '800' },
  footer: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 16,
    borderTopWidth: 1,
    gap: 8,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 13, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '900' },
  payBtn: {
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    width: '100%',
  },
  payBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800', letterSpacing: 0.5 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    padding: 18,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  modalSub: { fontSize: 14, marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 12,
  },
  cancelBtn: { alignItems: 'center', paddingVertical: 12 },
});
