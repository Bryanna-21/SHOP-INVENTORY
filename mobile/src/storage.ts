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
  sales: SaleRecord[],
  catalog: Product[]
): Promise<{ syncedSales: SaleRecord[]; updatedCatalog: Product[]; message: string }> {
  const base = apiUrl.trim().replace(/\/$/, '');
  if (!base) {
    return {
      syncedSales: sales,
      updatedCatalog: catalog,
      message: 'Offline mode: set a Backend API URL in Settings to sync online.',
    };
  }

  const pending = sales.filter((s) => !s.synced);
  let nextSales = [...sales];
  let nextCatalog = [...catalog];

  // 1. Push pending sales
  if (pending.length > 0) {
    const pushRes = await fetch(`${base}/api/sync/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sales: pending }),
    });
    if (!pushRes.ok) throw new Error(`Sales push failed (${pushRes.status})`);
    const pendingIds = new Set(pending.map((p) => p.id));
    nextSales = nextSales.map((s) => (pendingIds.has(s.id) ? { ...s, synced: true } : s));
    await saveSales(nextSales);
  }

  // 2. Pull latest price changes / catalog
  const pullRes = await fetch(`${base}/api/catalog`);
  if (pullRes.ok) {
    const remoteCatalog: Product[] = await pullRes.json();
    if (Array.isArray(remoteCatalog) && remoteCatalog.length > 0) {
      nextCatalog = remoteCatalog;
      await saveCatalog(nextCatalog);
    }
  }

  return {
    syncedSales: nextSales,
    updatedCatalog: nextCatalog,
    message: `Synced ${pending.length} sale(s) and updated catalog.`,
  };
}
