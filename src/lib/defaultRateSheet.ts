export const OFFICIAL_LOGO_URL = '/assets/aistudio/image_67dba9b6.png';
export const OFFICIAL_BILL_HEADER_URL = '/assets/aistudio/image_35ea3b03.png';
export const OFFICIAL_RATE_SHEET_URL = '/assets/aistudio/image_d329cbed.png';
export const OFFICIAL_UPI_QR_URL = '/assets/kotak_qr_card.png';
export const OFFICIAL_BUSINESS_INFO = {
  businessName: 'Nellai Fresh Dairy',
  phone: '9025202976',
  address: 'Milk and Curd Branch - Coimbatore',
};
export const OFFICIAL_BANK_DETAILS = {
  bankAccountHolder: 'S Thangapalan Sanmugadurai',
  bankName: 'Kotak Mahindra Bank',
  bankAccountNo: '6154974914',
  bankIfsc: 'KKBK0008668',
  bankBranch: 'COIMBATORE - KALAPATTI',
  upiId: '9025202976@kotakbank',
  upiQrUrl: OFFICIAL_UPI_QR_URL,
};

export const PRODUCT_IMAGE_BY_SKU: Record<string, string> = {
  'NFD-01': '/assets/products/curd_120ml.jpg',
  'NFD-02': '/assets/products/curd_450ml.jpg',
  'NFD-03': '/assets/products/curd_1000ml.jpg',
  'NFD-04': '/assets/products/fcm_1000ml.jpg',
  'NFD-05': '/assets/products/fcm_500ml.jpg',
  'NFD-06': '/assets/products/sm_1000ml.jpg',
  'NFD-07': '/assets/products/sm_450ml.jpg',
  'NFD-08': '/assets/products/dtm_1000ml.jpg',
  'NFD-09': '/assets/products/dtm_450ml.jpg',
  'NFD-10': '/assets/products/dtm_130ml.jpg',
};

export function getProductImageUrl(product: { sku?: string | null; name?: string | null }): string {
  const sku = (product.sku ?? '').trim().toUpperCase();
  if (sku && PRODUCT_IMAGE_BY_SKU[sku]) {
    return PRODUCT_IMAGE_BY_SKU[sku];
  }
  const name = (product.name ?? '').toLowerCase();
  if (name.includes('paneer')) return '/assets/products/paneer_200g.jpg';
  if (name.includes('butter milk') || name.includes('buttermilk')) {
    return '/assets/products/buttermilk_200ml.jpg';
  }
  if (name.includes('chapathi') || name.includes('chapati')) return '/assets/products/chapathi.jpg';
  if (name.includes('ghee')) return '/assets/products/ghee_5ml.jpg';
  if (name.includes('curd')) {
    if (name.includes('1000') || name.includes('1l') || name.includes('1 l')) {
      return '/assets/products/curd_1000ml.jpg';
    }
    if (name.includes('120') || name.includes('140')) return '/assets/products/curd_120ml.jpg';
    return '/assets/products/curd_450ml.jpg';
  }
  if (name.includes('fcm') || name.includes('full cream') || name.includes('tea milk')) {
    if (name.includes('1000') || name.includes('1l') || name.includes('1 l')) {
      return '/assets/products/fcm_1000ml.jpg';
    }
    if (name.includes('130')) return '/assets/products/dtm_130ml.jpg';
    return '/assets/products/fcm_500ml.jpg';
  }
  if (name.includes('sm ') || name.includes('standardized')) {
    if (name.includes('1000') || name.includes('1l') || name.includes('1 l')) {
      return '/assets/products/sm_1000ml.jpg';
    }
    if (name.includes('140')) return '/assets/products/sm_140ml.jpg';
    return '/assets/products/sm_450ml.jpg';
  }
  if (name.includes('dtm') || name.includes('toned') || name.includes('juice milk')) {
    if (name.includes('1000') || name.includes('1l') || name.includes('1 l')) {
      return '/assets/products/dtm_1000ml.jpg';
    }
    if (name.includes('130')) return '/assets/products/dtm_130ml.jpg';
    return '/assets/products/dtm_450ml.jpg';
  }
  return OFFICIAL_LOGO_URL;
}

export function parseProductVolumeMl(product: { name?: string | null; category?: string | null }): number {
  const name = (product.name ?? '').trim();
  // Skip solid/weight items like paneer or chapathi when summing liquid liters
  if (/paneer|chapathi|chapati/i.test(name)) return 0;
  const match = name.match(/(\d+(?:\.\d+)?)\s*(ml|l|ltr|litre|liters)\b/i);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  const unit = match[2].toLowerCase();
  if (unit === 'ml') return Math.round(val);
  return Math.round(val * 1000);
}

export function formatLiters(liters: number): string {
  const safe = Number.isFinite(liters) ? liters : 0;
  return `${safe.toFixed(safe % 1 === 0 ? 1 : 2)} L`;
}

export interface RateSheetProduct {
  sku: string;
  name: string;
  tamilName: string;
  category: string;
  piecesPerCrate: number;
  wholesalePrice: number;
  retailPrice: number;
  purchasePrice: number;
  unitLabel: string;
}

// Official 10 products from the Nellai Fresh Dairy rate sheet banner
export const CORE_RATE_SHEET: RateSheetProduct[] = [
  {
    sku: 'NFD-01',
    name: 'TC Curd 120ML',
    tamilName: 'FAT 3% / SNF 9.2% · MRP ₹10.00',
    category: 'Curd',
    piecesPerCrate: 40,
    wholesalePrice: 7.5,
    retailPrice: 8.5,
    purchasePrice: 6.5,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-02',
    name: 'TC Curd 450ML',
    tamilName: 'FAT 3% / SNF 9.2% · MRP ₹37.00',
    category: 'Curd',
    piecesPerCrate: 20,
    wholesalePrice: 29,
    retailPrice: 32,
    purchasePrice: 26,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-03',
    name: 'TC Curd 1000ML',
    tamilName: 'FAT 3% / SNF 9.2% · MRP ₹72.00',
    category: 'Curd',
    piecesPerCrate: 12,
    wholesalePrice: 60,
    retailPrice: 64,
    purchasePrice: 54,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-04',
    name: 'FCM Milk 1000ML',
    tamilName: 'FAT 6% / SNF 9% · MRP ₹78.00',
    category: 'FCM Milk',
    piecesPerCrate: 12,
    wholesalePrice: 68,
    retailPrice: 71,
    purchasePrice: 62,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-05',
    name: 'FCM Milk 500ML',
    tamilName: 'FAT 6% / SNF 9% · MRP ₹40.00',
    category: 'FCM Milk',
    piecesPerCrate: 24,
    wholesalePrice: 35,
    retailPrice: 37,
    purchasePrice: 32,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-06',
    name: 'SM Milk 1000ML',
    tamilName: 'FAT 4.5% / SNF 8.5% · MRP ₹68.00',
    category: 'SM Milk',
    piecesPerCrate: 12,
    wholesalePrice: 58,
    retailPrice: 63,
    purchasePrice: 53,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-07',
    name: 'SM Milk 450ML',
    tamilName: 'FAT 4.5% / SNF 8.5% · MRP ₹35.00',
    category: 'SM Milk',
    piecesPerCrate: 24,
    wholesalePrice: 29,
    retailPrice: 31,
    purchasePrice: 26,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-08',
    name: 'DTM Milk 1000ML',
    tamilName: 'FAT 1.5% / SNF 8.5% · MRP ₹56.00',
    category: 'DTM Milk',
    piecesPerCrate: 12,
    wholesalePrice: 50,
    retailPrice: 53,
    purchasePrice: 45,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-09',
    name: 'DTM Milk 450ML',
    tamilName: 'FAT 1.5% / SNF 8.5% · MRP ₹27.00',
    category: 'DTM Milk',
    piecesPerCrate: 24,
    wholesalePrice: 24.5,
    retailPrice: 26,
    purchasePrice: 22,
    unitLabel: 'Pkt',
  },
  {
    sku: 'NFD-10',
    name: 'DTM Milk 130ML',
    tamilName: 'FAT 1.5% / SNF 8.5% · MRP ₹10.00',
    category: 'DTM Milk',
    piecesPerCrate: 40,
    wholesalePrice: 7.5,
    retailPrice: 8.5,
    purchasePrice: 6.5,
    unitLabel: 'Pkt',
  },
];

export const MYSQL_SCHEMA_SQL = `-- Nellai POS MySQL 8.0 Reference Schema
-- Exported from Nellai POS Admin for self-hosted deployments

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uid VARCHAR(128) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) DEFAULT '',
  role ENUM('admin', 'staff') DEFAULT 'admin',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  business_name VARCHAR(255) DEFAULT 'Nellai Dairy & Agencies',
  phone VARCHAR(64) DEFAULT '',
  address TEXT,
  gstin VARCHAR(64) DEFAULT '',
  credit_limit DECIMAL(12,2) DEFAULT 5000.00,
  logo_data_url LONGTEXT,
  sheets_exec_url TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  sku VARCHAR(64) DEFAULT '',
  name VARCHAR(255) NOT NULL,
  tamil_name VARCHAR(255) DEFAULT '',
  category VARCHAR(100) DEFAULT 'Dairy',
  pieces_per_crate INT DEFAULT 12,
  wholesale_price DECIMAL(10,2) DEFAULT 0,
  retail_price DECIMAL(10,2) DEFAULT 0,
  purchase_price DECIMAL(10,2) DEFAULT 0,
  stock_pieces INT DEFAULT 0,
  unit_label VARCHAR(32) DEFAULT 'Pkt',
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  code VARCHAR(64) DEFAULT '',
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(64) DEFAULT '',
  email VARCHAR(255) DEFAULT '',
  route_name VARCHAR(128) DEFAULT 'Town Route',
  address TEXT,
  credit_balance DECIMAL(12,2) DEFAULT 0,
  credit_limit DECIMAL(12,2) DEFAULT 5000,
  lat DOUBLE NULL,
  lng DOUBLE NULL,
  place_id VARCHAR(255) DEFAULT '',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sales (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  invoice_no VARCHAR(64) NOT NULL,
  customer_id INT NULL,
  customer_name VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(64) DEFAULT '',
  price_tier ENUM('wholesale', 'retail') DEFAULT 'wholesale',
  payment_mode ENUM('cash', 'upi', 'credit', 'mixed') DEFAULT 'cash',
  subtotal DECIMAL(12,2) DEFAULT 0,
  discount DECIMAL(12,2) DEFAULT 0,
  total_amount DECIMAL(12,2) DEFAULT 0,
  paid_amount DECIMAL(12,2) DEFAULT 0,
  pending_amount DECIMAL(12,2) DEFAULT 0,
  items_json JSON NOT NULL,
  notes TEXT,
  sold_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  customer_id INT NULL,
  customer_name VARCHAR(255) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_mode ENUM('cash', 'upi', 'bank') DEFAULT 'cash',
  reference_no VARCHAR(128) DEFAULT '',
  notes TEXT,
  paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  bill_no VARCHAR(64) DEFAULT '',
  supplier_name VARCHAR(255) NOT NULL,
  product_id INT NULL,
  product_name VARCHAR(255) NOT NULL,
  unit_type ENUM('pieces', 'crates') DEFAULT 'crates',
  qty DECIMAL(10,2) DEFAULT 0,
  pieces_total INT DEFAULT 0,
  unit_cost DECIMAL(10,2) DEFAULT 0,
  total_cost DECIMAL(12,2) DEFAULT 0,
  notes TEXT,
  purchased_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS staff_loads (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  load_date DATE NOT NULL,
  driver_name VARCHAR(255) NOT NULL,
  van_number VARCHAR(64) DEFAULT '',
  route_name VARCHAR(128) DEFAULT '',
  product_id INT NULL,
  product_name VARCHAR(255) NOT NULL,
  unit_type ENUM('pieces', 'crates') DEFAULT 'crates',
  load_qty DECIMAL(10,2) DEFAULT 0,
  return_qty DECIMAL(10,2) DEFAULT 0,
  net_sold_qty DECIMAL(10,2) DEFAULT 0,
  unit_rate DECIMAL(10,2) DEFAULT 0,
  net_amount DECIMAL(12,2) DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);
`;

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `// Paste into Google Sheets -> Extensions -> Apps Script
// Deploy as Web App -> Execute as: Me -> Who has access: Anyone
function doPost(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var payload = JSON.parse(e.postData.contents);
  var tabs = ['Sales', 'Customers', 'Products', 'Purchases', 'Payments', 'StaffLoads'];
  tabs.forEach(function(name) {
    var rows = payload[name];
    if (!rows || !rows.length) return;
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    sheet.clearContents();
    var headers = Object.keys(rows[0]);
    sheet.appendRow(headers);
    rows.forEach(function(row) {
      sheet.appendRow(headers.map(function(h) { return row[h] === undefined ? '' : row[h]; }));
    });
  });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
`;
