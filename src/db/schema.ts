import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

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

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  phone: text('phone'),
  passwordHash: text('password_hash').notNull().default(''),
  displayName: text('display_name').default(''),
  role: text('role').notNull().default('staff'), // 'admin' | 'staff'
  ownerId: integer('owner_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const otpCodes = pgTable('otp_codes', {
  id: serial('id').primaryKey(),
  phone: text('phone').notNull(),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  attempts: integer('attempts').notNull().default(0),
  used: boolean('used').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const settings = pgTable('settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  businessName: text('business_name').notNull().default('Nellai Fresh Dairy'),
  phone: text('phone').notNull().default('9025202976'),
  address: text('address').notNull().default('Milk and Curd Branch - Coimbatore'),
  gstin: text('gstin').notNull().default(''),
  creditLimit: doublePrecision('credit_limit').notNull().default(5000),
  logoDataUrl: text('logo_data_url').notNull().default('/assets/aistudio/image_67dba9b6.png'),
  bankAccountHolder: text('bank_account_holder').notNull().default('S Thangapalan Sanmugadurai'),
  bankName: text('bank_name').notNull().default('Kotak Mahindra Bank'),
  bankAccountNo: text('bank_account_no').notNull().default('6154974914'),
  bankIfsc: text('bank_ifsc').notNull().default('KKBK0008668'),
  bankBranch: text('bank_branch').notNull().default('COIMBATORE - KALAPATTI'),
  upiId: text('upi_id').notNull().default('9025202976@kotakbank'),
  upiQrUrl: text('upi_qr_url').notNull().default('/assets/kotak_qr_card.png'),
  sheetsExecUrl: text('sheets_exec_url').notNull().default(''),
  defaultSheetId: text('default_sheet_id').notNull().default(''),
  defaultSheetName: text('default_sheet_name').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sku: text('sku').notNull().default(''),
  name: text('name').notNull(),
  tamilName: text('tamil_name').notNull().default(''),
  category: text('category').notNull().default('Dairy'),
  piecesPerCrate: integer('pieces_per_crate').notNull().default(12),
  wholesalePrice: doublePrecision('wholesale_price').notNull().default(0),
  retailPrice: doublePrecision('retail_price').notNull().default(0),
  purchasePrice: doublePrecision('purchase_price').notNull().default(0),
  stockPieces: integer('stock_pieces').notNull().default(0),
  unitLabel: text('unit_label').notNull().default('Pkt'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  code: text('code').notNull().default(''),
  name: text('name').notNull(),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  routeName: text('route_name').notNull().default('Town Route'),
  address: text('address').notNull().default(''),
  creditBalance: doublePrecision('credit_balance').notNull().default(0),
  creditLimit: doublePrecision('credit_limit').notNull().default(5000),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  placeId: text('place_id').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sales = pgTable('sales', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceNo: text('invoice_no').notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull().default(''),
  priceTier: text('price_tier').notNull().default('wholesale'), // 'wholesale' | 'retail'
  paymentMode: text('payment_mode').notNull().default('cash'), // 'cash' | 'upi' | 'credit' | 'mixed'
  subtotal: doublePrecision('subtotal').notNull().default(0),
  discount: doublePrecision('discount').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  paidAmount: doublePrecision('paid_amount').notNull().default(0),
  pendingAmount: doublePrecision('pending_amount').notNull().default(0),
  itemsJson: jsonb('items_json').$type<SaleLineItem[]>().notNull().default([]),
  notes: text('notes').notNull().default(''),
  soldAt: timestamp('sold_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  customerName: text('customer_name').notNull(),
  amount: doublePrecision('amount').notNull().default(0),
  paymentMode: text('payment_mode').notNull().default('cash'), // 'cash' | 'upi' | 'bank'
  referenceNo: text('reference_no').notNull().default(''),
  notes: text('notes').notNull().default(''),
  paidAt: timestamp('paid_at').defaultNow().notNull(),
});

export const purchases = pgTable('purchases', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  billNo: text('bill_no').notNull().default(''),
  supplierName: text('supplier_name').notNull(),
  productId: integer('product_id').references(() => products.id, {
    onDelete: 'set null',
  }),
  productName: text('product_name').notNull(),
  unitType: text('unit_type').notNull().default('crates'),
  qty: doublePrecision('qty').notNull().default(0),
  piecesTotal: integer('pieces_total').notNull().default(0),
  unitCost: doublePrecision('unit_cost').notNull().default(0),
  totalCost: doublePrecision('total_cost').notNull().default(0),
  notes: text('notes').notNull().default(''),
  purchasedAt: timestamp('purchased_at').defaultNow().notNull(),
});

export const staffLoads = pgTable('staff_loads', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  loadDate: text('load_date').notNull(),
  driverName: text('driver_name').notNull(),
  vanNumber: text('van_number').notNull().default(''),
  routeName: text('route_name').notNull().default(''),
  productId: integer('product_id').references(() => products.id, {
    onDelete: 'set null',
  }),
  productName: text('product_name').notNull(),
  unitType: text('unit_type').notNull().default('crates'),
  loadQty: doublePrecision('load_qty').notNull().default(0),
  returnQty: doublePrecision('return_qty').notNull().default(0),
  netSoldQty: doublePrecision('net_sold_qty').notNull().default(0),
  unitRate: doublePrecision('unit_rate').notNull().default(0),
  netAmount: doublePrecision('net_amount').notNull().default(0),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface ShopOrderItem {
  productId: number | null;
  name: string;
  volumeMl: number;
  qty: number;
  liters: number;
  rate: number;
  amount: number;
}

export const shopProfiles = pgTable('shop_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  customerId: integer('customer_id').references(() => customers.id, {
    onDelete: 'set null',
  }),
  shopName: text('shop_name').notNull(),
  phone: text('phone').notNull().default(''),
  routeName: text('route_name').notNull().default('Town Route'),
  openHours: text('open_hours').notNull().default('6 AM - 9 PM'),
  address: text('address').notNull().default(''),
  photoDataUrl: text('photo_data_url').notNull().default(''),
  selectedProductIds: jsonb('selected_product_ids').$type<number[]>().notNull().default([]),
  dailyGoalLiters: doublePrecision('daily_goal_liters').notNull().default(0),
  totalLiters: doublePrecision('total_liters').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const shopOrders = pgTable('shop_orders', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  shopProfileId: integer('shop_profile_id')
    .references(() => shopProfiles.id, { onDelete: 'cascade' })
    .notNull(),
  orderDate: text('order_date').notNull(), // YYYY-MM-DD
  itemsJson: jsonb('items_json').$type<ShopOrderItem[]>().notNull().default([]),
  totalPackets: integer('total_packets').notNull().default(0),
  totalLiters: doublePrecision('total_liters').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

