export type ReceiptPaperWidth = '58mm' | '80mm';

export interface ReceiptLineItem {
  name: string;
  barcode?: string;
  qty: number;
  unitPrice: number;
}

export interface ReceiptSaleInput {
  id: string;
  idempotencyKey: string;
  createdAt: string;
  currency?: string;
  method: 'CASH' | 'PROMPT' | 'MANUAL_REF' | string;
  status: string;
  reference?: string;
  items: ReceiptLineItem[];
  total: number;
}

export interface ReceiptShopSettings {
  shopName: string;
  phone?: string;
  location?: string;
  paperWidth?: ReceiptPaperWidth;
  autoPrintReceipt?: boolean;
}

export interface ReceiptPayload {
  receiptNumber: string;
  idempotencyKey: string;
  shopName: string;
  phone: string;
  location: string;
  issuedAt: string;
  currency: string;
  method: string;
  status: string;
  reference?: string;
  items: ReceiptLineItem[];
  subtotal: number;
  total: number;
  paperWidth: ReceiptPaperWidth;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReceipt(
  sale: ReceiptSaleInput,
  settings: ReceiptShopSettings
): ReceiptPayload {
  const currency = sale.currency || 'KES';
  const subtotal = sale.items.reduce(
    (sum, item) => sum + item.qty * item.unitPrice,
    0
  );
  const total = Number.isFinite(sale.total) ? sale.total : subtotal;
  const shortRef = sale.idempotencyKey.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();

  return {
    receiptNumber: `RCP-${shortRef || sale.id.slice(-6).toUpperCase()}`,
    idempotencyKey: sale.idempotencyKey,
    shopName: settings.shopName || 'Local Shop',
    phone: settings.phone || '',
    location: settings.location || '',
    issuedAt: sale.createdAt || new Date().toISOString(),
    currency,
    method: sale.method,
    status: sale.status,
    reference: sale.reference,
    items: sale.items,
    subtotal,
    total,
    paperWidth: settings.paperWidth || '80mm',
  };
}

export function formatReceiptText(receipt: ReceiptPayload): string {
  const lines: string[] = [
    receipt.shopName.toUpperCase(),
    ...(receipt.location ? [receipt.location] : []),
    ...(receipt.phone ? [`Tel: ${receipt.phone}`] : []),
    '--------------------------------',
    `Receipt: ${receipt.receiptNumber}`,
    `Date:    ${new Date(receipt.issuedAt).toLocaleString()}`,
    `Method:  ${receipt.method} (${receipt.status})`,
    ...(receipt.reference ? [`Ref:     ${receipt.reference}`] : []),
    '--------------------------------',
  ];

  for (const item of receipt.items) {
    const lineTotal = (item.qty * item.unitPrice).toFixed(2);
    lines.push(`${item.name}`);
    lines.push(`  ${item.qty} x ${item.unitPrice.toFixed(2)} = ${receipt.currency} ${lineTotal}`);
  }

  lines.push('--------------------------------');
  lines.push(`TOTAL: ${receipt.currency} ${receipt.total.toFixed(2)}`);
  lines.push(`Key: ${receipt.idempotencyKey}`);
  lines.push('Thank you for shopping with us.');
  return lines.join('\n');
}

export function buildReceiptHtml(receipt: ReceiptPayload): string {
  const widthMm = receipt.paperWidth === '58mm' ? 58 : 80;
  const rows = receipt.items
    .map(
      (item) => `
        <tr>
          <td colspan="2" class="item-name">${escapeHtml(item.name)}</td>
        </tr>
        <tr>
          <td class="muted">${item.qty} x ${item.unitPrice.toFixed(2)}</td>
          <td class="right">${(item.qty * item.unitPrice).toFixed(2)}</td>
        </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${widthMm}mm auto; margin: 4mm; }
    body {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      width: ${widthMm - 8}mm;
      margin: 0 auto;
      font-size: 11px;
      color: #111;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .muted { color: #555; }
    .bold { font-weight: 700; }
    .hr { border-top: 1px dashed #333; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    .item-name { padding-top: 3px; }
  </style>
</head>
<body>
  <div class="center bold">${escapeHtml(receipt.shopName)}</div>
  ${receipt.location ? `<div class="center muted">${escapeHtml(receipt.location)}</div>` : ''}
  ${receipt.phone ? `<div class="center muted">Tel: ${escapeHtml(receipt.phone)}</div>` : ''}
  <div class="hr"></div>
  <div>Receipt: ${escapeHtml(receipt.receiptNumber)}</div>
  <div>Date: ${escapeHtml(new Date(receipt.issuedAt).toLocaleString())}</div>
  <div>Pay: ${escapeHtml(receipt.method)} (${escapeHtml(receipt.status)})</div>
  ${receipt.reference ? `<div>Ref: ${escapeHtml(receipt.reference)}</div>` : ''}
  <div class="hr"></div>
  <table>${rows}</table>
  <div class="hr"></div>
  <table>
    <tr class="bold">
      <td>TOTAL</td>
      <td class="right">${escapeHtml(receipt.currency)} ${receipt.total.toFixed(2)}</td>
    </tr>
  </table>
  <div class="muted" style="margin-top:6px;font-size:9px;">Key: ${escapeHtml(receipt.idempotencyKey)}</div>
  <div class="center" style="margin-top:8px;">Thank you!</div>
</body>
</html>`;
}

export function triggerWebAutoPrint(receipt: ReceiptPayload): void {
  const g = globalThis as unknown as {
    window?: {
      open?: (url?: string, target?: string, features?: string) => {
        document?: {
          write: (html: string) => void;
          close: () => void;
        };
        focus?: () => void;
        print?: () => void;
        close?: () => void;
      } | null;
    };
  };

  if (!g.window?.open) return;
  const popup = g.window.open('', '_blank', 'width=360,height=600');
  if (!popup?.document) return;
  popup.document.write(buildReceiptHtml(receipt));
  popup.document.close();
  popup.focus?.();
  popup.print?.();
}
