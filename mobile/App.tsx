import React, { useState, useEffect, useMemo, useRef } from 'react';
import { buildReceipt, formatReceiptText, triggerWebAutoPrint, type ReceiptPayload } from './src/receipt';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  SafeAreaView,
  Platform,
  Alert,
} from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { StatusBar } from 'expo-status-bar';
import {
  CartItem,
  Product,
  SaleRecord,
  AppSettings,
  TabKey,
  PaymentMethod,
  SettlementStatus,
} from './src/types';
import {
  DEFAULT_SETTINGS,
  loadCatalog,
  saveCatalog,
  loadSales,
  saveSales,
  loadSettings,
  saveSettings,
  syncWithServer,
} from './src/storage';
import { Animated } from 'react-native';
import { usePressScale, useReducedMotion, useTabEntrance } from './src/motion';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('scan');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);

  const [torch, setTorch] = useState(false);
  const [showQuickScan, setShowQuickScan] = useState(false);
  const [manualBarcode, setManualBarcode] = useState('');
  const [syncStatus, setSyncStatus] = useState('Offline Ready');
  const [permission, requestPermission] = useCameraPermissions();
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  const [cashModalVisible, setCashModalVisible] = useState(false);
  const [cashTendered, setCashTendered] = useState('');
  const [mpesaModalVisible, setMpesaModalVisible] = useState(false);
  const [mpesaMode, setMpesaMode] = useState<'STK' | 'TILL'>('STK');
  const [mpesaPhone, setMpesaPhone] = useState('07');
  const [mpesaRef, setMpesaRef] = useState('');

  const [newBarcode, setNewBarcode] = useState('');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');

  const isWeb = Platform.OS === 'web';
  const isDark = settings.theme === 'dark';
  const reducedMotion = useReducedMotion();
  const tabMotion = useTabEntrance(activeTab, reducedMotion);
  const cashPress = usePressScale(reducedMotion);
  const promptPress = usePressScale(reducedMotion);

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
            warn: '#d29922',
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
            warn: '#9a6700',
            danger: '#cf222e',
            cashBtn: '#1f2328',
            mpesaBtn: '#16a34a',
          },
    [isDark]
  );

  useEffect(() => {
    (async () => {
      const [c, s, cfg] = await Promise.all([loadCatalog(), loadSales(), loadSettings()]);
      setCatalog(c);
      setSales(s);
      setSettings(cfg);
    })();
  }, []);

  const updateSettings = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await saveSettings(next);
  };

  const handleSync = async () => {
    setSyncStatus('Syncing...');
    try {
      const res = await syncWithServer(settings.apiUrl, settings.deviceId, sales, catalog);
      setSales(res.syncedSales);
      setCatalog(res.updatedCatalog);
      setSyncStatus(res.message);
    } catch {
      setSyncStatus('Offline — queued locally');
    }
  };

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

  const lookupAndAdd = (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    const found = catalog.find((p) => p.barcode === clean);
    addProduct(
      found ?? {
        barcode: clean,
        name: `Item ${clean.slice(-4)}`,
        price: 100,
      }
    );
    setManualBarcode('');
  };

  const handleBarCodeScanned = (result: BarcodeScanningResult) => {
    const now = Date.now();
    if (
      lastScanRef.current.code === result.data &&
      now - lastScanRef.current.time < 1500
    ) {
      return;
    }
    lastScanRef.current = { code: result.data, time: now };
    lookupAndAdd(result.data);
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

  const total = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart]
  );

  const completeSale = async (method: PaymentMethod, reference?: string) => {
    const now = Date.now();
    const id = `S-${now}`;
    const status: SettlementStatus =
      method === 'CASH'
        ? 'CONFIRMED_LOCAL'
        : method === 'MANUAL_REF'
        ? 'UNVERIFIED_HOLD'
        : 'PENDING_SYNC';

    const record: SaleRecord = {
      id,
      idempotencyKey: `${settings.deviceId}-${id}`,
      timestamp: new Date(now).toISOString(),
      total,
      method,
      status,
      reference: reference?.trim() || undefined,
      items: cart,
      synced: false,
    };

    const nextSales = [record, ...sales];
    setSales(nextSales);
    await saveSales(nextSales);

    setCart([]);
    setCashTendered('');
    setMpesaRef('');
    setCashModalVisible(false);
    setMpesaModalVisible(false);

    const statusMsg =
      status === 'UNVERIFIED_HOLD'
        ? 'Saved as UNVERIFIED HOLD until backend confirms Till payment.'
        : status === 'PENDING_SYNC'
        ? 'Queued for backend STK verification.'
        : 'Confirmed locally (Cash).';

    Alert.alert('Sale Recorded', `KES ${record.total.toLocaleString()} — ${statusMsg}`);

    if (settings.apiUrl.trim()) {
      handleSync();
    }
  };

  const handleSaveCatalogItem = async () => {
    const priceNum = parseFloat(newPrice);
    if (!newBarcode.trim() || !newName.trim() || isNaN(priceNum) || priceNum <= 0) {
      Alert.alert('Invalid Item', 'Enter a valid barcode, name, and positive price.');
      return;
    }
    const existingIdx = catalog.findIndex((p) => p.barcode === newBarcode.trim());
    const entry: Product = {
      barcode: newBarcode.trim(),
      name: newName.trim(),
      price: priceNum,
      updatedAt: new Date().toISOString(),
      localOverride: true,
    };
    const nextCatalog =
      existingIdx >= 0
        ? catalog.map((p, idx) => (idx === existingIdx ? entry : p))
        : [entry, ...catalog];
    setCatalog(nextCatalog);
    await saveCatalog(nextCatalog);
    setNewBarcode('');
    setNewName('');
    setNewPrice('');
  };

  const handleUpdatePrice = async (barcode: string, rawPrice: string) => {
    const p = parseFloat(rawPrice);
    if (isNaN(p) || p <= 0) return;
    const nextCatalog = catalog.map((item) =>
      item.barcode === barcode
        ? { ...item, price: p, updatedAt: new Date().toISOString(), localOverride: true }
        : item
    );
    setCatalog(nextCatalog);
    await saveCatalog(nextCatalog);
  };

  const analytics = useMemo(() => {
    const totalRevenue = sales.reduce((sum, s) => sum + s.total, 0);
    const cashTotal = sales.filter((s) => s.method === 'CASH').reduce((sum, s) => sum + s.total, 0);
    const mpesaTotal = totalRevenue - cashTotal;
    const pendingSyncCount = sales.filter((s) => !s.synced).length;
    const unverifiedCount = sales.filter((s) => s.status === 'UNVERIFIED_HOLD').length;
    const totalUnits = sales.reduce(
      (sum, s) => sum + s.items.reduce((isum, i) => isum + i.qty, 0),
      0
    );
    const avgBasket = sales.length > 0 ? Math.round(totalRevenue / sales.length) : 0;

    const itemCounts: Record<string, { name: string; qty: number }> = {};
    sales.forEach((s) =>
      s.items.forEach((i) => {
        if (!itemCounts[i.barcode]) itemCounts[i.barcode] = { name: i.name, qty: 0 };
        itemCounts[i.barcode].qty += i.qty;
      })
    );
    const topItem = Object.values(itemCounts).sort((a, b) => b.qty - a.qty)[0] || null;

    return {
      totalRevenue,
      cashTotal,
      mpesaTotal,
      pendingSyncCount,
      unverifiedCount,
      totalUnits,
      avgBasket,
      topItem,
    };
  }, [sales]);

  const tenderedNum = parseFloat(cashTendered) || 0;
  const change = tenderedNum - total;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View>
          <Text style={[styles.title, { color: colors.text }]}>{settings.shopName}</Text>
          <Text style={{ color: colors.muted, fontSize: 11 }}>
            {analytics.pendingSyncCount > 0
              ? `${analytics.pendingSyncCount} pending sync • ${syncStatus}`
              : syncStatus}
          </Text>
        </View>
        {activeTab === 'scan' && !isWeb && (
          <TouchableOpacity
            onPress={() => setTorch((t) => !t)}
            style={[
              styles.pillBtn,
              { borderColor: colors.border, backgroundColor: torch ? colors.accent : colors.card },
            ]}
          >
            <Text style={{ color: torch ? '#fff' : colors.text, fontSize: 12, fontWeight: '600' }}>
              {torch ? 'Torch ON' : 'Torch'}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* TAB 1: SCAN & PAY */}
      {activeTab === 'scan' && (
        <Animated.View style={[styles.flexOne, tabMotion]}>
          {isWeb ? (
            <View style={[styles.webScannerBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={{ color: colors.muted, fontSize: 12, marginBottom: 6 }}>
                PC Barcode / USB Scanner Input (Press Enter to Add)
              </Text>
              <View style={styles.rowGap}>
                <TextInput
                  placeholder="Scan or type barcode..."
                  placeholderTextColor={colors.muted}
                  value={manualBarcode}
                  onChangeText={setManualBarcode}
                  onSubmitEditing={() => lookupAndAdd(manualBarcode)}
                  style={[styles.inputInline, { color: colors.text, borderColor: colors.border }]}
                />
                <TouchableOpacity
                  onPress={() => lookupAndAdd(manualBarcode)}
                  style={[styles.pillBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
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
          )}

          <TouchableOpacity
            onPress={() => setShowQuickScan((v) => !v)}
            style={[styles.quickToggle, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>
              {showQuickScan ? 'Hide Quick Catalog ▲' : 'Quick Catalog / Test Scan ▼'}
            </Text>
          </TouchableOpacity>

          {showQuickScan && (
            <ScrollView style={[styles.quickList, { backgroundColor: colors.card, borderColor: colors.border }]}>
              {catalog.map((p) => (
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

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {cart.length === 0 ? (
              <Text style={[styles.emptyText, { color: colors.muted }]}>
                No items scanned yet. Works offline and online.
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
              <Text style={styles.payBtnText}>PROMPT</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      )}

      {/* TAB 2: TOTAL SALES */}
      {activeTab === 'sales' && (
        <ScrollView style={styles.flexOne} contentContainerStyle={styles.pageContent}>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.statLabel, { color: colors.muted }]}>TOTAL SALES SO FAR</Text>
            <Text style={[styles.statBig, { color: colors.text }]}>
              KES {analytics.totalRevenue.toLocaleString()}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
              Cash: KES {analytics.cashTotal.toLocaleString()}  •  Prompt / Bank: KES {analytics.mpesaTotal.toLocaleString()}
            </Text>
            {analytics.unverifiedCount > 0 && (
              <Text style={{ color: colors.warn, fontSize: 12, fontWeight: '700' }}>
                {analytics.unverifiedCount} Prompt / Bank Till payment(s) awaiting backend verification
              </Text>
            )}
            <TouchableOpacity
              onPress={handleSync}
              style={[styles.payBtn, { backgroundColor: colors.accent, marginTop: 10 }]}
            >
              <Text style={styles.payBtnText}>
                Sync Now ({analytics.pendingSyncCount} Pending)
              </Text>
            </TouchableOpacity>
          </View>

          {sales.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.muted }]}>
              No sales recorded yet.
            </Text>
          ) : (
            sales.map((s) => {
              const badgeColor =
                s.status === 'SYNCED'
                  ? colors.accent
                  : s.status === 'UNVERIFIED_HOLD'
                  ? colors.warn
                  : colors.muted;
              return (
                <View
                  key={s.id}
                  style={[styles.itemCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={[styles.itemName, { color: colors.text }]}>
                      KES {s.total.toLocaleString()}
                    </Text>
                    <Text style={{ color: badgeColor, fontSize: 11, fontWeight: '700' }}>
                      {s.status.replace('_', ' ')}
                    </Text>
                  </View>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>
                    {s.method} {s.reference ? `(${s.reference})` : ''} •{' '}
                    {new Date(s.timestamp).toLocaleString()}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 11 }}>
                    Key: {s.idempotencyKey} • {s.items.reduce((sum, i) => sum + i.qty, 0)} item(s)
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* TAB 3: SETTINGS & ANALYTICS */}
      {activeTab === 'settings' && (
        <ScrollView style={styles.flexOne} contentContainerStyle={styles.pageContent}>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Appearance</Text>
            <TouchableOpacity
              onPress={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
              style={[styles.pillBtn, { borderColor: colors.border, alignItems: 'center', paddingVertical: 10 }]}
            >
              <Text style={{ color: colors.text, fontWeight: '700' }}>
                Switch to {isDark ? 'Light Mode' : 'Dark Mode'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Analytics</Text>
            <Text style={{ color: colors.text, fontSize: 13 }}>Total Transactions: {sales.length}</Text>
            <Text style={{ color: colors.text, fontSize: 13 }}>Total Units Sold: {analytics.totalUnits}</Text>
            <Text style={{ color: colors.text, fontSize: 13 }}>
              Average Basket: KES {analytics.avgBasket.toLocaleString()}
            </Text>
            <Text style={{ color: colors.text, fontSize: 13 }}>
              Top Item: {analytics.topItem ? `${analytics.topItem.name} (${analytics.topItem.qty} sold)` : '—'}
            </Text>
          </View>

          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Shop & Online Sync</Text>
            <Text style={{ color: colors.muted, fontSize: 11 }}>
              Device ID: {settings.deviceId} (No API keys stored on device)
            </Text>
            <TextInput
              placeholder="Shop Name"
              placeholderTextColor={colors.muted}
              value={settings.shopName}
              onChangeText={(v) => updateSettings({ shopName: v })}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <TextInput
              placeholder="Backend API URL (e.g. https://your-api.onrender.com)"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              value={settings.apiUrl}
              onChangeText={(v) => updateSettings({ apiUrl: v })}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <TouchableOpacity
              onPress={handleSync}
              style={[styles.payBtn, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.payBtnText}>Sync Prices & Sales Now</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Add Product / Price Change</Text>
            <TextInput
              placeholder="Barcode"
              placeholderTextColor={colors.muted}
              value={newBarcode}
              onChangeText={setNewBarcode}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <TextInput
              placeholder="Product Name"
              placeholderTextColor={colors.muted}
              value={newName}
              onChangeText={setNewName}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <TextInput
              keyboardType="numeric"
              placeholder="Price (KES)"
              placeholderTextColor={colors.muted}
              value={newPrice}
              onChangeText={setNewPrice}
              style={[styles.input, { color: colors.text, borderColor: colors.border }]}
            />
            <TouchableOpacity
              onPress={handleSaveCatalogItem}
              style={[styles.payBtn, { backgroundColor: colors.cashBtn }]}
            >
              <Text style={styles.payBtnText}>Save Product</Text>
            </TouchableOpacity>

            <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 14 }]}>
              Quick Price Editor
            </Text>
            {catalog.map((p) => (
              <View key={p.barcode} style={[styles.priceRow, { borderBottomColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontSize: 13 }}>{p.name}</Text>
                  {p.localOverride && (
                    <Text style={{ color: colors.warn, fontSize: 10 }}>Local override</Text>
                  )}
                </View>
                <TextInput
                  keyboardType="numeric"
                  defaultValue={String(p.price)}
                  onEndEditing={(e) => handleUpdatePrice(p.barcode, e.nativeEvent.text)}
                  style={[styles.priceInput, { color: colors.text, borderColor: colors.border }]}
                />
              </View>
            ))}
          </View>
        </ScrollView>
      )}


      {/* 3-TAB BOTTOM NAV */}
      <View style={[styles.bottomNav, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
        {(['scan', 'sales', 'settings'] as TabKey[]).map((tab) => {
          const active = activeTab === tab;
          const label = tab === 'scan' ? 'Scan & Pay' : tab === 'sales' ? 'Sales' : 'Settings';
          return (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[styles.navBtn, active && { borderTopWidth: 2, borderTopColor: colors.accent }]}
            >
              <Text
                style={{
                  color: active ? colors.accent : colors.muted,
                  fontWeight: active ? '800' : '600',
                  fontSize: 13,
                }}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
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

      {/* Prompt / Bank Modal */}
      <Modal visible={mpesaModalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Send Payment Prompt</Text>
            <Text style={[styles.modalSub, { color: colors.muted }]}>
              Total Due: KES {total.toLocaleString()}
            </Text>
            <TouchableOpacity
              onPress={() => setMpesaMode(mpesaMode === 'STK' ? 'TILL' : 'STK')}
              style={[styles.pillBtn, { borderColor: colors.border, marginBottom: 12, alignItems: 'center' }]}
            >
              <Text style={{ color: colors.text, fontWeight: '600' }}>
                {mpesaMode === 'STK' ? 'Mode: Auto Prompt (Tap for Ref)' : 'Mode: Manual Ref (Tap for Prompt)'}
              </Text>
            </TouchableOpacity>
            {mpesaMode === 'STK' ? (
              <TextInput
                keyboardType="phone-pad"
                placeholder="Phone (Safaricom / Airtel) or Ref"
                placeholderTextColor={colors.muted}
                value={mpesaPhone}
                onChangeText={setMpesaPhone}
                style={[styles.input, { color: colors.text, borderColor: colors.border }]}
              />
            ) : (
              <TextInput
                autoCapitalize="characters"
                placeholder="Prompt / Bank Receipt Code"
                placeholderTextColor={colors.muted}
                value={mpesaRef}
                onChangeText={setMpesaRef}
                style={[styles.input, { color: colors.text, borderColor: colors.border }]}
              />
            )}
            <TouchableOpacity
              onPress={() =>
                completeSale(
                  mpesaMode === 'STK' ? 'PROMPT' : 'MANUAL_REF',
                  mpesaMode === 'STK' ? mpesaPhone : mpesaRef
                )
              }
              style={[styles.payBtn, { backgroundColor: colors.mpesaBtn }]}
            >
              <Text style={styles.payBtnText}>
                {mpesaMode === 'STK' ? 'Send Prompt' : 'Save Reference Hold'}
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
  flexOne: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  title: { fontSize: 18, fontWeight: '800' },
  pillBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  scannerBox: {
    height: 155,
    margin: 12,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  webScannerBox: { margin: 12, padding: 12, borderRadius: 12, borderWidth: 1 },
  rowGap: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  inputInline: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  scanFrame: {
    width: '72%',
    height: 85,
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
    maxHeight: 130,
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
  pageContent: { padding: 12, gap: 12, paddingBottom: 24 },
  emptyText: { textAlign: 'center', marginTop: 28, fontSize: 14, paddingHorizontal: 20 },
  itemCard: { padding: 12, borderRadius: 10, borderWidth: 1, gap: 4 },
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
    paddingBottom: 10,
    borderTopWidth: 1,
    gap: 8,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 13, fontWeight: '700' },
  totalValue: { fontSize: 22, fontWeight: '900' },
  payBtn: { paddingVertical: 12, borderRadius: 10, alignItems: 'center', width: '100%' },
  payBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '800', letterSpacing: 0.4 },
  statCard: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 6 },
  statLabel: { fontSize: 12, fontWeight: '700' },
  statBig: { fontSize: 26, fontWeight: '900' },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginBottom: 4 },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  priceInput: {
    borderWidth: 1,
    borderRadius: 6,
    width: 80,
    paddingHorizontal: 8,
    paddingVertical: 4,
    textAlign: 'right',
    fontSize: 13,
  },
  bottomNav: { flexDirection: 'row', borderTopWidth: 1, height: 52 },
  navBtn: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalCard: { padding: 18, borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1 },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 4 },
  modalSub: { fontSize: 14, marginBottom: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 8,
  },
  cancelBtn: { alignItems: 'center', paddingVertical: 12 },
});
