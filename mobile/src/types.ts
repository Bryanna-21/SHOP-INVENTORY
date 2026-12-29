export interface Product {
  barcode: string;
  name: string;
  price: number;
  updatedAt?: string;
  localOverride?: boolean;
}

export interface CartItem extends Product {
  qty: number;
}

export type PaymentMethod = 'CASH' | 'MPESA_STK' | 'MPESA_TILL';

export type SettlementStatus =
  | 'CONFIRMED_LOCAL'
  | 'UNVERIFIED_HOLD'
  | 'PENDING_SYNC'
  | 'SYNCED';

export interface SaleRecord {
  id: string;
  idempotencyKey: string;
  timestamp: string;
  total: number;
  method: PaymentMethod;
  status: SettlementStatus;
  reference?: string;
  items: CartItem[];
  synced: boolean;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  apiUrl: string;
  shopName: string;
  deviceId: string;
}

export type TabKey = 'scan' | 'sales' | 'settings';
