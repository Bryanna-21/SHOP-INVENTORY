export interface Product {
  barcode: string;
  name: string;
  price: number;
  updatedAt?: string;
}

export interface CartItem extends Product {
  qty: number;
}

export interface SaleRecord {
  id: string;
  timestamp: string;
  total: number;
  method: 'CASH' | 'MPESA_STK' | 'MPESA_TILL';
  reference?: string;
  items: CartItem[];
  synced: boolean;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  apiUrl: string;
  shopName: string;
}

export type TabKey = 'scan' | 'sales' | 'settings';
