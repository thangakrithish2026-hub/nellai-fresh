export interface SaleLineItem {
  productId: number | null;
  name: string;
  tamilName?: string;
  unitType: 'pieces' | 'crates';
  piecesPerCrate: number;
  qty: number;
  totalPieces: number;
  rate: number;
  amount: number;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  phone?: string | null;
  displayName: string;
  role: 'admin' | 'staff';
  ownerId?: number | null;
  createdAt?: string;
}

export interface ShopSettings {
  id?: number;
  businessName: string;
  phone: string;
  address: string;
  gstin: string;
  creditLimit: number;
  logoDataUrl: string;
  bankAccountHolder: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  bankBranch: string;
  upiId: string;
  upiQrUrl: string;
  sheetsExecUrl: string;
  defaultSheetId: string;
  defaultSheetName: string;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  tamilName: string;
  category: string;
  piecesPerCrate: number;
  wholesalePrice: number;
  retailPrice: number;
  purchasePrice: number;
  stockPieces: number;
  unitLabel: string;
  active: boolean;
  createdAt?: string;
}

export interface Customer {
  id: number;
  code: string;
  name: string;
  phone: string;
  email: string;
  routeName: string;
  address: string;
  creditBalance: number;
  creditLimit: number;
  lat: number | null;
  lng: number | null;
  placeId: string;
  createdAt?: string;
}

export interface Sale {
  id: number;
  invoiceNo: string;
  customerId: number | null;
  customerName: string;
  customerPhone: string;
  priceTier: 'wholesale' | 'retail';
  paymentMode: 'cash' | 'upi' | 'credit' | 'mixed';
  subtotal: number;
  discount: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  itemsJson: SaleLineItem[];
  notes: string;
  soldAt: string;
}

export interface Payment {
  id: number;
  customerId: number | null;
  customerName: string;
  amount: number;
  paymentMode: 'cash' | 'upi' | 'bank';
  referenceNo: string;
  notes: string;
  paidAt: string;
}

export interface Purchase {
  id: number;
  billNo: string;
  supplierName: string;
  productId: number | null;
  productName: string;
  unitType: 'pieces' | 'crates';
  qty: number;
  piecesTotal: number;
  unitCost: number;
  totalCost: number;
  notes: string;
  purchasedAt: string;
}

export interface StaffLoad {
  id: number;
  loadDate: string;
  driverName: string;
  vanNumber: string;
  routeName: string;
  productId: number | null;
  productName: string;
  unitType: 'pieces' | 'crates';
  loadQty: number;
  returnQty: number;
  netSoldQty: number;
  unitRate: number;
  netAmount: number;
  notes: string;
  createdAt?: string;
}

export interface ShopOrderItem {
  productId: number | null;
  name: string;
  volumeMl: number;
  qty: number;
  liters: number;
  rate: number;
  amount: number;
}

export interface ShopProfile {
  id: number;
  customerId: number | null;
  shopName: string;
  phone: string;
  routeName: string;
  openHours: string;
  address: string;
  photoDataUrl: string;
  selectedProductIds: number[];
  dailyGoalLiters: number;
  totalLiters: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface ShopOrder {
  id: number;
  shopProfileId: number;
  orderDate: string;
  itemsJson: ShopOrderItem[];
  totalPackets: number;
  totalLiters: number;
  totalAmount: number;
  notes: string;
  createdAt?: string;
}

export interface BootstrapData {
  user: UserProfile;
  settings: ShopSettings;
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  payments: Payment[];
  purchases: Purchase[];
  staffLoads: StaffLoad[];
  shopProfiles: ShopProfile[];
  shopOrders: ShopOrder[];
}

export type AppTab =
  | 'dashboard'
  | 'pos'
  | 'customers'
  | 'products'
  | 'sales'
  | 'purchases'
  | 'staff'
  | 'payments'
  | 'map'
  | 'translate'
  | 'workspace'
  | 'admin'
  | 'shops';
