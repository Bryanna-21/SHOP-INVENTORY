import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings, Product, SaleRecord } from './types';
import { LOCAL_CATALOG } from './catalog';

const KEYS = {
  CATALOG: '@shop_catalog_v1',
  SALES: '@shop_sales_v1',
  SETTINGS: '@shop_settings_v1',
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  apiUrl: '',
  shopName: 'Local Shop POS',
  deviceId: `dev-${Math.random().toString(36).slice(2, 8)}`,
};

export async function loadCatalog(): Promise<Product[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.CATALOG);
    return raw ? JSON.parse(raw) : LOCAL_CATALOG;
  } catch {
    return LOCAL_CATALOG;
  }
}

export async function saveCatalog(catalog: Product[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.CATALOG, JSON.stringify(catalog));
}

export async function loadSales(): Promise<SaleRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.SALES);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveSales(sales: SaleRecord[]): Promise<void> {
  await AsyncStorage.setItem(KEYS.SALES, JSON.stringify(sales));
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(KEYS.SETTINGS);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
}

export async function syncWithServer(
  apiUrl: string,
  deviceId: string,
  sales: SaleRecord[],
  catalog: Product[]
): Promise<{ syncedSales: SaleRecord[]; updatedCatalog: Product[]; message: string }> {
  const base = apiUrl.trim().replace(/\/$/, '');
  if (!base) {
    return {
      syncedSales: sales,
      updatedCatalog: catalog,
      message: 'Offline mode: set a Backend API URL in Settings to sync.',
    };
  }

  const pending = sales.filter((s) => !s.synced);
  let nextSales = [...sales];
  let nextCatalog = [...catalog];

  // 1. Push pending sales using idempotencyKey (backend deduplicates safely)
  if (pending.length > 0) {
    const pushRes = await fetch(`${base}/api/sync/sales`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Id': deviceId,
      },
      body: JSON.stringify({ sales: pending }),
    });
    if (!pushRes.ok) throw new Error(`Sales push failed (${pushRes.status})`);

    const pendingIds = new Set(pending.map((p) => p.id));
    nextSales = nextSales.map((s) =>
      pendingIds.has(s.id) ? { ...s, synced: true, status: 'SYNCED' } : s
    );
    await saveSales(nextSales);
  }

  // 2. Conflict-safe catalog pull: preserve localOverride items until cleared
  const pullRes = await fetch(`${base}/api/catalog`, {
    headers: { 'X-Device-Id': deviceId },
  });
  if (pullRes.ok) {
    const remoteCatalog: Product[] = await pullRes.json();
    if (Array.isArray(remoteCatalog) && remoteCatalog.length > 0) {
      const localOverrides = new Map(
        nextCatalog.filter((p) => p.localOverride).map((p) => [p.barcode, p])
      );
      nextCatalog = remoteCatalog.map((item) =>
        localOverrides.has(item.barcode) ? localOverrides.get(item.barcode)! : item
      );
      await saveCatalog(nextCatalog);
    }
  }

  return {
    syncedSales: nextSales,
    updatedCatalog: nextCatalog,
    message: `Synced ${pending.length} sale(s) & refreshed catalog.`,
  };
}
