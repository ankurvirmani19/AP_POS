export const COMPANY = 'Levy Events & Venues';
export const ABN = '82 674 764 688';

export type ActiveRoute =
  | 'sales'
  | 'stock-transfer'
  | 'clerks'
  | 'products'
  | 'locations'
  | 'transfer-report'
  | 'sales-report';

export const VALIDATION_LIMITS = {
  MAX_ID_LENGTH: 128,
  CLERK_ID_PATTERN: /^[0-9]{5,6}$/,
  MAX_CLERK_NAME: 80,
  MAX_PLU: 40,
  MAX_PRODUCT_NAME: 100,
  MAX_PRODUCT_DESC: 240,
  MAX_LOCATION_NAME: 80,
  MAX_TASK_LOC_ID: 40,
  MAX_VENUE_NAME: 80,
  MAX_VENUE_ID: 40,
  MAX_COST_CENTER: 40,
  MAX_SERVICE_TYPE: 60,
  MAX_MEMBER: 60,
  MAX_REFUND_REASON: 120,
  MAX_LINE_ITEMS: 50,
  MAX_PRICE: 1000000,
} as const;

export interface StoreCounter {
  ownerId: string;
  nextPid: number;
  nextLid: number;
  nextSaleNo: number;
  nextXferNo: number;
  nextRefundNo?: number;
  seededDemo: boolean;
}

export type ClerkRole = 'Admin' | 'Cashier';

export interface Clerk {
  docId: string;
  ownerId: string;
  loginId: string;
  name: string;
  role: ClerkRole;
}

export interface Product {
  docId: string;
  ownerId: string;
  productId: number;
  plu: string;
  name: string;
  desc: string;
  cost: number | null;
  price: number;
  tax: number; // Percentage, e.g. 10 for 10%
}

export interface LocationItem {
  docId: string;
  ownerId: string;
  locationId: number;
  name: string;
  taskLocId: string;
  venueName: string;
  venueId: string;
  costCenter: string;
  serviceType: string;
}

export interface SaleLine {
  productId: number;
  name: string;
  plu: string;
  price: number;
  taxRate: number; // Decimal, e.g. 0.10
  qty: number;
}

export interface SaleTransaction {
  docId: string;
  ownerId: string;
  receiptNo: number;
  time: number;
  lines: SaleLine[];
  units: number;
  total: number;
  tax: number;
  loc: string;
  locId: number;
  clerk: string;
  member: string;
}

export interface RefundTransaction {
  docId: string;
  ownerId: string;
  refundNo: number;
  ref: string;
  saleDocId: string;
  receiptNo: number;
  time: number;
  lines: SaleLine[];
  units: number;
  total: number;
  tax: number;
  loc: string;
  locId: number;
  clerk: string;
  reason: string;
}

export interface TransferLine {
  productId: number;
  name: string;
  plu: string;
  qty: number;
}

export interface StockTransfer {
  docId: string;
  ownerId: string;
  ref: string;
  time: number;
  from: string;
  fromId: number;
  to: string;
  toId: number;
  lines: TransferLine[];
  units: number;
}
