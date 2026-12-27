import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { and, desc, eq, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  customers,
  otpCodes,
  payments,
  products,
  purchases,
  sales,
  settings,
  shopOrders,
  shopProfiles,
  staffLoads,
  users,
  type SaleLineItem,
  type ShopOrderItem,
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  CORE_RATE_SHEET,
  OFFICIAL_BANK_DETAILS,
  OFFICIAL_BUSINESS_INFO,
  OFFICIAL_LOGO_URL,
} from './src/lib/defaultRateSheet.ts';
import {
  generateOtpCode,
  hashOtp,
  hashPassword,
  isValidIndianPhone,
  normalizePhone,
  signSessionToken,
  verifyOtpHash,
  verifyPassword,
  verifySessionToken,
} from './src/lib/auth-tokens.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env['PORT'] || 3000);

// Standard Gemini client for text insights (gemini-helium)
const ai = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for Gemini Live API (gemini-4-live-translate)
const liveAi = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '5mb' }));

const PRIMARY_ADMIN_EMAIL = 'thangakrithish2026@gmail.com';

async function getPrimaryOwnerId(): Promise<number | null> {
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'admin'))
    .orderBy(users.id)
    .limit(1);
  return admins.length > 0 ? admins[0].id : null;
}

async function resolveAuthUser(req: AuthRequest) {
  if (!req.user) return null;
  if (req.user.authType === 'phone' && req.user.dbUserId) {
    const found = await db
      .select()
      .from(users)
      .where(eq(users.id, req.user.dbUserId))
      .limit(1);
    return found[0] ?? null;
  }

  // Firebase Google login: preserve existing user's role or assign admin only for primary owner / first user
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.uid, req.user.uid))
    .limit(1);
  if (existing.length > 0) {
    const row = existing[0];
    if (req.user.email && (req.user.email !== row.email || (req.user.name && req.user.name !== row.displayName))) {
      const updated = await db
        .update(users)
        .set({
          email: req.user.email,
          ...(req.user.name ? { displayName: req.user.name } : {}),
        })
        .where(eq(users.id, row.id))
        .returning();
      return updated[0];
    }
    return row;
  }

  const primaryOwner = await getPrimaryOwnerId();
  const isOwnerEmail =
    (req.user.email ?? '').toLowerCase() === PRIMARY_ADMIN_EMAIL;
  const role: 'admin' | 'staff' =
    primaryOwner === null || isOwnerEmail ? 'admin' : 'staff';

  const inserted = await db
    .insert(users)
    .values({
      uid: req.user.uid,
      email: req.user.email ?? '',
      displayName: req.user.name ?? '',
      role,
      ownerId: role === 'staff' ? primaryOwner : primaryOwner ?? null,
    })
    .returning();
  return inserted[0];
}

// Legacy helper returning a view object scoped to the shop's shared workspace ownerId
async function getOrCreateUser(
  uid: string,
  _email: string,
  _displayName = '',
  req?: AuthRequest,
) {
  let row = req ? await resolveAuthUser(req) : null;
  if (!row) {
    const found = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    row = found[0] ?? null;
  }
  if (!row) {
    throw new Error('User account not found.');
  }
  const workspaceOwnerId = row.ownerId || row.id;
  return { ...row, id: workspaceOwnerId, actualUserId: row.id };
}

const requireAdmin = async (
  req: AuthRequest,
  res: express.Response,
  next: express.NextFunction,
): Promise<void> => {
  try {
    const row = await resolveAuthUser(req);
    if (!row) {
      res.status(401).json({ error: 'Unauthorized: Account not found.' });
      return;
    }
    if (row.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required for this action.' });
      return;
    }
    next();
  } catch (error) {
    console.error('Admin check failed:', error);
    res.status(500).json({ error: 'Unable to verify permissions.' });
  }
};

async function getOrCreateSettings(userId: number) {
  const existing = await db
    .select()
    .from(settings)
    .where(eq(settings.userId, userId));
  if (existing.length > 0) return { row: existing[0], created: false };
  const inserted = await db
    .insert(settings)
    .values({
      userId,
      businessName: OFFICIAL_BUSINESS_INFO.businessName,
      phone: OFFICIAL_BUSINESS_INFO.phone,
      address: OFFICIAL_BUSINESS_INFO.address,
      logoDataUrl: OFFICIAL_LOGO_URL,
      ...OFFICIAL_BANK_DETAILS,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted.length > 0) return { row: inserted[0], created: true };
  const refetch = await db
    .select()
    .from(settings)
    .where(eq(settings.userId, userId));
  return { row: refetch[0], created: false };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Phone + OTP + Password Auth Routes (Public)
app.post('/api/auth/request-otp', async (req, res) => {
  try {
    const phone = normalizePhone(String(req.body?.phone ?? ''));
    if (!isValidIndianPhone(phone)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.phone, phone))
      .limit(1);
    if (existingUser.length > 0) {
      res.status(409).json({ error: 'This phone number is already registered. Please log in.' });
      return;
    }

    // 30-second cooldown per phone
    const recent = await db
      .select()
      .from(otpCodes)
      .where(eq(otpCodes.phone, phone))
      .orderBy(desc(otpCodes.createdAt))
      .limit(1);
    if (recent.length > 0) {
      const elapsedMs = Date.now() - new Date(recent[0].createdAt).getTime();
      if (elapsedMs < 30_000) {
        const waitSec = Math.ceil((30_000 - elapsedMs) / 1000);
        res.status(429).json({ error: `Please wait ${waitSec}s before requesting another OTP.` });
        return;
      }
    }

    const otp = generateOtpCode();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await db.insert(otpCodes).values({
      phone,
      codeHash: hashOtp(otp, phone),
      expiresAt,
      attempts: 0,
      used: false,
    });

    const smsWebhook = process.env['SMS_WEBHOOK_URL'];
    if (smsWebhook) {
      try {
        await fetch(smsWebhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: `+91${phone}`,
            message: `Your Nellai Fresh Dairy verification OTP is ${otp}. Valid for 5 minutes.`,
          }),
        });
        res.json({ ok: true, smsConfigured: true, expiresInSec: 300 });
        return;
      } catch (err) {
        console.error('SMS webhook send failed:', err);
      }
    }

    // No external SMS gateway configured yet — return previewOtp clearly for immediate verification
    res.json({
      ok: true,
      smsConfigured: false,
      previewOtp: otp,
      expiresInSec: 300,
    });
  } catch (error) {
    console.error('Request OTP error:', error);
    res.status(500).json({ error: 'Unable to generate OTP. Please try again.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const name = String(req.body?.name ?? '').trim().slice(0, 120);
    const phone = normalizePhone(String(req.body?.phone ?? ''));
    const otp = String(req.body?.otp ?? '').trim();
    const password = String(req.body?.password ?? '');

    if (!name) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!isValidIndianPhone(phone)) {
      res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: 'Enter the 6-digit OTP code.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.phone, phone))
      .limit(1);
    if (existingUser.length > 0) {
      res.status(409).json({ error: 'This phone number is already registered. Please log in.' });
      return;
    }

    const latestOtpRows = await db
      .select()
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), eq(otpCodes.used, false)))
      .orderBy(desc(otpCodes.createdAt))
      .limit(1);
    const otpRecord = latestOtpRows[0];
    if (!otpRecord) {
      res.status(400).json({ error: 'Please request an OTP first.' });
      return;
    }
    if (new Date(otpRecord.expiresAt).getTime() < Date.now()) {
      res.status(400).json({ error: 'OTP has expired. Please request a new code.' });
      return;
    }
    if (otpRecord.attempts >= 5) {
      res.status(429).json({ error: 'Too many invalid attempts. Please request a new OTP.' });
      return;
    }

    const valid = verifyOtpHash(otp, phone, otpRecord.codeHash);
    if (!valid) {
      await db
        .update(otpCodes)
        .set({ attempts: otpRecord.attempts + 1 })
        .where(eq(otpCodes.id, otpRecord.id));
      res.status(400).json({ error: 'Invalid OTP code. Please check and try again.' });
      return;
    }

    await db.update(otpCodes).set({ used: true }).where(eq(otpCodes.id, otpRecord.id));

    const primaryOwner = await getPrimaryOwnerId();
    const role: 'admin' | 'staff' = primaryOwner === null ? 'admin' : 'staff';
    const uid = `phone:${phone}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: `${phone}@phone.nellaifresh.local`,
        phone,
        passwordHash: hashPassword(password),
        displayName: name,
        role,
        ownerId: role === 'staff' ? primaryOwner : null,
      })
      .returning();

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      phone,
      email: created.email,
      name: created.displayName ?? name,
      role,
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        uid: created.uid,
        email: created.email,
        phone: created.phone,
        displayName: created.displayName ?? name,
        role: created.role,
      },
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Unable to register account.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const phone = normalizePhone(String(req.body?.phone ?? ''));
    const password = String(req.body?.password ?? '');
    if (!isValidIndianPhone(phone) || !password) {
      res.status(400).json({ error: 'Enter a valid 10-digit phone number and password.' });
      return;
    }
    const found = await db
      .select()
      .from(users)
      .where(eq(users.phone, phone))
      .limit(1);
    const userRow = found[0];
    if (!userRow || !userRow.passwordHash || !verifyPassword(password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Invalid phone number or password.' });
      return;
    }
    const role: 'admin' | 'staff' = userRow.role === 'admin' ? 'admin' : 'staff';
    const token = signSessionToken({
      userId: userRow.id,
      uid: userRow.uid,
      phone,
      email: userRow.email,
      name: userRow.displayName ?? '',
      role,
    });
    res.json({
      token,
      user: {
        id: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        phone: userRow.phone,
        displayName: userRow.displayName ?? '',
        role,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Unable to sign in.' });
  }
});

// Admin-only User Management
app.get('/api/admin/users', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const allUsers = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        phone: users.phone,
        displayName: users.displayName,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(users.id);
    res.json({ users: allUsers });
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ error: 'Unable to load users.' });
  }
});

app.put('/api/admin/users/:id/role', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const current = await resolveAuthUser(req);
    const targetId = Number(req.params.id);
    const newRole = req.body?.role === 'admin' ? 'admin' : 'staff';
    if (!Number.isInteger(targetId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (current && current.id === targetId && newRole !== 'admin') {
      res.status(400).json({ error: 'You cannot remove your own Admin access.' });
      return;
    }
    const updated = await db
      .update(users)
      .set({ role: newRole })
      .where(eq(users.id, targetId))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        phone: users.phone,
        displayName: users.displayName,
        role: users.role,
      });
    if (updated.length === 0) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: updated[0] });
  } catch (error) {
    console.error('Update role error:', error);
    res.status(500).json({ error: 'Unable to update user role.' });
  }
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const current = await resolveAuthUser(req);
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId)) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (current && current.id === targetId) {
      res.status(400).json({ error: 'You cannot delete your own account.' });
      return;
    }
    await db.delete(users).where(eq(users.id, targetId));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Unable to delete user.' });
  }
});

// Bootstrap all POS records for authenticated user (shared shop workspace)
app.get('/api/bootstrap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actualUser = await resolveAuthUser(req);
    if (!actualUser) {
      res.status(401).json({ error: 'Unauthorized: Account not found.' });
      return;
    }
    const ownerId = actualUser.ownerId || actualUser.id;
    const [
      settingsResult,
      initialProducts,
      customerRows,
      saleRows,
      paymentRows,
      purchaseRows,
      staffLoadRows,
      shopProfileRows,
      shopOrderRows,
    ] = await Promise.all([
      getOrCreateSettings(ownerId),
      db.select().from(products).where(eq(products.userId, ownerId)).orderBy(desc(products.id)),
      db.select().from(customers).where(eq(customers.userId, ownerId)).orderBy(desc(customers.id)),
      db.select().from(sales).where(eq(sales.userId, ownerId)).orderBy(desc(sales.soldAt)),
      db.select().from(payments).where(eq(payments.userId, ownerId)).orderBy(desc(payments.paidAt)),
      db.select().from(purchases).where(eq(purchases.userId, ownerId)).orderBy(desc(purchases.purchasedAt)),
      db.select().from(staffLoads).where(eq(staffLoads.userId, ownerId)).orderBy(desc(staffLoads.createdAt)),
      db.select().from(shopProfiles).where(eq(shopProfiles.userId, ownerId)).orderBy(desc(shopProfiles.updatedAt)),
      db.select().from(shopOrders).where(eq(shopOrders.userId, ownerId)).orderBy(desc(shopOrders.createdAt)),
    ]);

    const userSettings = settingsResult.row;
    let productRows = initialProducts;
    if (settingsResult.created && productRows.length === 0) {
      await db.insert(products).values(
        CORE_RATE_SHEET.map((p) => ({
          userId: ownerId,
          ...p,
          stockPieces: 0,
          active: true,
        })),
      );
      productRows = await db
        .select()
        .from(products)
        .where(eq(products.userId, ownerId))
        .orderBy(desc(products.id));
    }

    res.json({
      user: {
        id: actualUser.id,
        uid: actualUser.uid,
        email: actualUser.email,
        phone: actualUser.phone,
        displayName: actualUser.displayName ?? '',
        role: actualUser.role === 'admin' ? 'admin' : 'staff',
        ownerId: actualUser.ownerId,
      },
      settings: userSettings,
      products: productRows,
      customers: customerRows,
      sales: saleRows,
      payments: paymentRows,
      purchases: purchaseRows,
      staffLoads: staffLoadRows,
      shopProfiles: shopProfileRows,
      shopOrders: shopOrderRows,
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    res.status(500).json({ error: 'Unable to load workspace data. Please try again.' });
  }
});

// Settings (Admin Only)
app.put('/api/settings', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '', req);
    const b = req.body ?? {};
    const creditLimit = Number(b.creditLimit);
    const values = {
      businessName: String(b.businessName ?? OFFICIAL_BUSINESS_INFO.businessName).slice(0, 200),
      phone: String(b.phone ?? OFFICIAL_BUSINESS_INFO.phone).slice(0, 64),
      address: String(b.address ?? OFFICIAL_BUSINESS_INFO.address).slice(0, 500),
      gstin: String(b.gstin ?? '').slice(0, 64),
      creditLimit: Number.isFinite(creditLimit) && creditLimit >= 0 ? creditLimit : 5000,
      logoDataUrl: String(b.logoDataUrl ?? OFFICIAL_LOGO_URL).slice(0, 2_000_000),
      bankAccountHolder: String(b.bankAccountHolder ?? OFFICIAL_BANK_DETAILS.bankAccountHolder).slice(0, 200),
      bankName: String(b.bankName ?? OFFICIAL_BANK_DETAILS.bankName).slice(0, 200),
      bankAccountNo: String(b.bankAccountNo ?? OFFICIAL_BANK_DETAILS.bankAccountNo).slice(0, 64),
      bankIfsc: String(b.bankIfsc ?? OFFICIAL_BANK_DETAILS.bankIfsc).slice(0, 32),
      bankBranch: String(b.bankBranch ?? OFFICIAL_BANK_DETAILS.bankBranch).slice(0, 200),
      upiId: String(b.upiId ?? OFFICIAL_BANK_DETAILS.upiId).slice(0, 128),
      upiQrUrl: String(b.upiQrUrl ?? OFFICIAL_BANK_DETAILS.upiQrUrl).slice(0, 2_000_000),
      sheetsExecUrl: String(b.sheetsExecUrl ?? '').trim().slice(0, 1000),
      defaultSheetId: String(b.defaultSheetId ?? '').slice(0, 200),
      defaultSheetName: String(b.defaultSheetName ?? '').slice(0, 200),
    };
    const updated = await db
      .insert(settings)
      .values({ userId: userRow.id, ...values })
      .onConflictDoUpdate({
        target: settings.userId,
        set: { ...values, updatedAt: new Date() },
      })
      .returning();
    res.json(updated[0]);
  } catch (error) {
    console.error('Settings update error:', error);
    res.status(500).json({ error: 'Unable to save settings.' });
  }
});

// Products CRUD
app.post('/api/products', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }
    const inserted = await db
      .insert(products)
      .values({
        userId: userRow.id,
        sku: String(b.sku ?? '').slice(0, 64),
        name: name.slice(0, 200),
        tamilName: String(b.tamilName ?? '').slice(0, 200),
        category: String(b.category ?? 'Dairy').slice(0, 100),
        piecesPerCrate: Math.max(1, Math.round(Number(b.piecesPerCrate) || 1)),
        wholesalePrice: Math.max(0, Number(b.wholesalePrice) || 0),
        retailPrice: Math.max(0, Number(b.retailPrice) || 0),
        purchasePrice: Math.max(0, Number(b.purchasePrice) || 0),
        stockPieces: Math.round(Number(b.stockPieces) || 0),
        unitLabel: String(b.unitLabel ?? 'Pkt').slice(0, 32),
        active: b.active !== false,
      })
      .returning();
    res.status(201).json(inserted[0]);
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Unable to add product.' });
  }
});

app.put('/api/products/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const b = req.body ?? {};
    const updated = await db
      .update(products)
      .set({
        sku: String(b.sku ?? '').slice(0, 64),
        name: String(b.name ?? '').trim().slice(0, 200),
        tamilName: String(b.tamilName ?? '').slice(0, 200),
        category: String(b.category ?? 'Dairy').slice(0, 100),
        piecesPerCrate: Math.max(1, Math.round(Number(b.piecesPerCrate) || 1)),
        wholesalePrice: Math.max(0, Number(b.wholesalePrice) || 0),
        retailPrice: Math.max(0, Number(b.retailPrice) || 0),
        purchasePrice: Math.max(0, Number(b.purchasePrice) || 0),
        stockPieces: Math.round(Number(b.stockPieces) || 0),
        unitLabel: String(b.unitLabel ?? 'Pkt').slice(0, 32),
        active: b.active !== false,
      })
      .where(and(eq(products.id, id), eq(products.userId, userRow.id)))
      .returning();
    if (updated.length === 0) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json(updated[0]);
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Unable to update product.' });
  }
});

app.delete('/api/products/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    await db.delete(products).where(and(eq(products.id, id), eq(products.userId, userRow.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete product error:', error);
    res.status(500).json({ error: 'Unable to delete product.' });
  }
});

app.post('/api/products/reset-rate-sheet', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const replaceAll = Boolean(req.body?.replaceAll);
    await db.transaction(async (tx) => {
      if (replaceAll) {
        await tx.delete(products).where(eq(products.userId, userRow.id));
      }
      const existing = await tx
        .select({ sku: products.sku })
        .from(products)
        .where(eq(products.userId, userRow.id));
      const existingSkus = new Set(existing.map((p) => p.sku));
      const toInsert = CORE_RATE_SHEET.filter((p) => replaceAll || !existingSkus.has(p.sku)).map(
        (p) => ({
          userId: userRow.id,
          ...p,
          stockPieces: 0,
          active: true,
        }),
      );
      if (toInsert.length > 0) {
        await tx.insert(products).values(toInsert);
      }
    });
    const allProducts = await db
      .select()
      .from(products)
      .where(eq(products.userId, userRow.id))
      .orderBy(desc(products.id));
    res.json({ products: allProducts });
  } catch (error) {
    console.error('Reset rate sheet error:', error);
    res.status(500).json({ error: 'Unable to reset price list.' });
  }
});

// Customers CRUD & Excel Import
app.post('/api/customers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Customer name is required.' });
      return;
    }
    const inserted = await db
      .insert(customers)
      .values({
        userId: userRow.id,
        code: String(b.code ?? '').slice(0, 64),
        name: name.slice(0, 200),
        phone: String(b.phone ?? '').slice(0, 64),
        email: String(b.email ?? '').slice(0, 200),
        routeName: String(b.routeName ?? 'Town Route').slice(0, 128),
        address: String(b.address ?? '').slice(0, 500),
        creditBalance: Math.max(0, Number(b.creditBalance) || 0),
        creditLimit: Math.max(0, Number(b.creditLimit) || 5000),
        lat: b.lat !== null && b.lat !== undefined && b.lat !== '' ? Number(b.lat) : null,
        lng: b.lng !== null && b.lng !== undefined && b.lng !== '' ? Number(b.lng) : null,
        placeId: String(b.placeId ?? '').slice(0, 255),
      })
      .returning();
    res.status(201).json(inserted[0]);
  } catch (error) {
    console.error('Create customer error:', error);
    res.status(500).json({ error: 'Unable to add customer.' });
  }
});

app.put('/api/customers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const updated = await db
      .update(customers)
      .set({
        code: String(b.code ?? '').slice(0, 64),
        name: String(b.name ?? '').trim().slice(0, 200),
        phone: String(b.phone ?? '').slice(0, 64),
        email: String(b.email ?? '').slice(0, 200),
        routeName: String(b.routeName ?? 'Town Route').slice(0, 128),
        address: String(b.address ?? '').slice(0, 500),
        creditBalance: Math.max(0, Number(b.creditBalance) || 0),
        creditLimit: Math.max(0, Number(b.creditLimit) || 5000),
        lat: b.lat !== null && b.lat !== undefined && b.lat !== '' ? Number(b.lat) : null,
        lng: b.lng !== null && b.lng !== undefined && b.lng !== '' ? Number(b.lng) : null,
        placeId: String(b.placeId ?? '').slice(0, 255),
      })
      .where(and(eq(customers.id, id), eq(customers.userId, userRow.id)))
      .returning();
    if (updated.length === 0) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    res.json(updated[0]);
  } catch (error) {
    console.error('Update customer error:', error);
    res.status(500).json({ error: 'Unable to update customer.' });
  }
});

app.delete('/api/customers/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    await db.delete(customers).where(and(eq(customers.id, id), eq(customers.userId, userRow.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete customer error:', error);
    res.status(500).json({ error: 'Unable to delete customer.' });
  }
});

app.post('/api/customers/import', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
    const values = rows
      .filter((r: Record<string, unknown>) => String(r.name ?? r.Name ?? '').trim().length > 0)
      .map((r: Record<string, unknown>) => ({
        userId: userRow.id,
        code: String(r.code ?? r.Code ?? '').slice(0, 64),
        name: String(r.name ?? r.Name ?? '').trim().slice(0, 200),
        phone: String(r.phone ?? r.Phone ?? '').slice(0, 64),
        email: String(r.email ?? r.Email ?? '').slice(0, 200),
        routeName: String(r.routeName ?? r.Route ?? 'Town Route').slice(0, 128),
        address: String(r.address ?? r.Address ?? '').slice(0, 500),
        creditBalance: Math.max(0, Number(r.creditBalance ?? r.Balance ?? 0) || 0),
        creditLimit: Math.max(0, Number(r.creditLimit ?? r.Limit ?? 5000) || 5000),
        lat: r.lat ? Number(r.lat) : null,
        lng: r.lng ? Number(r.lng) : null,
        placeId: '',
      }));
    if (values.length === 0) {
      res.status(400).json({ error: 'No valid customer rows found.' });
      return;
    }
    const inserted = await db.insert(customers).values(values).returning();
    res.status(201).json({ count: inserted.length, customers: inserted });
  } catch (error) {
    console.error('Import customers error:', error);
    res.status(500).json({ error: 'Unable to import customers.' });
  }
});

// Sales / Billing (transactional stock + credit update)
app.post('/api/sales', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const b = req.body ?? {};
    const items: SaleLineItem[] = Array.isArray(b.items) ? b.items : [];
    if (items.length === 0) {
      res.status(400).json({ error: 'Add at least one product to create a bill.' });
      return;
    }
    const subtotal = items.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
    const discount = Math.max(0, Number(b.discount) || 0);
    const totalAmount = Math.max(0, subtotal - discount);
    const paymentMode: 'cash' | 'upi' | 'credit' | 'mixed' = ['cash', 'upi', 'credit', 'mixed'].includes(b.paymentMode)
      ? b.paymentMode
      : 'cash';
    let paidAmount = paymentMode === 'credit' ? 0 : totalAmount;
    if (paymentMode === 'mixed') {
      paidAmount = Math.min(totalAmount, Math.max(0, Number(b.paidAmount) || 0));
    }
    const pendingAmount = Math.max(0, totalAmount - paidAmount);
    const customerId = b.customerId ? Number(b.customerId) : null;

    const result = await db.transaction(async (tx) => {
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(sales)
        .where(eq(sales.userId, userRow.id));
      const year = new Date().getFullYear();
      const invoiceNo = `INV-${year}-${String((count || 0) + 1).padStart(4, '0')}`;

      const [sale] = await tx
        .insert(sales)
        .values({
          userId: userRow.id,
          invoiceNo,
          customerId,
          customerName: String(b.customerName ?? 'Walk-in Customer').trim().slice(0, 200),
          customerPhone: String(b.customerPhone ?? '').slice(0, 64),
          priceTier: b.priceTier === 'retail' ? 'retail' : 'wholesale',
          paymentMode,
          subtotal,
          discount,
          totalAmount,
          paidAmount,
          pendingAmount,
          itemsJson: items,
          notes: String(b.notes ?? '').slice(0, 500),
        })
        .returning();

      for (const item of items) {
        if (item.productId) {
          const deduct = Math.round(Number(item.totalPieces) || 0);
          if (deduct > 0) {
            await tx
              .update(products)
              .set({ stockPieces: sql`GREATEST(0, ${products.stockPieces} - ${deduct})` })
              .where(and(eq(products.id, item.productId), eq(products.userId, userRow.id)));
          }
        }
      }

      if (customerId && pendingAmount > 0) {
        await tx
          .update(customers)
          .set({ creditBalance: sql`${customers.creditBalance} + ${pendingAmount}` })
          .where(and(eq(customers.id, customerId), eq(customers.userId, userRow.id)));
      }

      return sale;
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Create sale error:', error);
    res.status(500).json({ error: 'Unable to save bill.' });
  }
});

app.delete('/api/sales/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    await db.delete(sales).where(and(eq(sales.id, id), eq(sales.userId, userRow.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete sale error:', error);
    res.status(500).json({ error: 'Unable to delete sale.' });
  }
});

// Payments
app.post('/api/payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const b = req.body ?? {};
    const amount = Math.max(0, Number(b.amount) || 0);
    if (amount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero.' });
      return;
    }
    const customerId = b.customerId ? Number(b.customerId) : null;
    const mode = ['cash', 'upi', 'bank'].includes(b.paymentMode) ? b.paymentMode : 'cash';

    const inserted = await db.transaction(async (tx) => {
      const [payment] = await tx
        .insert(payments)
        .values({
          userId: userRow.id,
          customerId,
          customerName: String(b.customerName ?? '').trim().slice(0, 200) || 'Customer',
          amount,
          paymentMode: mode,
          referenceNo: String(b.referenceNo ?? '').slice(0, 128),
          notes: String(b.notes ?? '').slice(0, 500),
        })
        .returning();

      if (customerId) {
        await tx
          .update(customers)
          .set({ creditBalance: sql`GREATEST(0, ${customers.creditBalance} - ${amount})` })
          .where(and(eq(customers.id, customerId), eq(customers.userId, userRow.id)));
      }
      return payment;
    });

    res.status(201).json(inserted);
  } catch (error) {
    console.error('Create payment error:', error);
    res.status(500).json({ error: 'Unable to record payment.' });
  }
});

// Purchases (Stock inward)
app.post('/api/purchases', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const b = req.body ?? {};
    const qty = Math.max(0, Number(b.qty) || 0);
    const unitCost = Math.max(0, Number(b.unitCost) || 0);
    const piecesPerCrate = Math.max(1, Math.round(Number(b.piecesPerCrate) || 1));
    const unitType = b.unitType === 'pieces' ? 'pieces' : 'crates';
    const piecesTotal = unitType === 'crates' ? Math.round(qty * piecesPerCrate) : Math.round(qty);
    const totalCost = qty * unitCost;
    const productId = b.productId ? Number(b.productId) : null;

    const inserted = await db.transaction(async (tx) => {
      const [purchase] = await tx
        .insert(purchases)
        .values({
          userId: userRow.id,
          billNo: String(b.billNo ?? '').slice(0, 64),
          supplierName: String(b.supplierName ?? 'Supplier').trim().slice(0, 200),
          productId,
          productName: String(b.productName ?? 'Product').trim().slice(0, 200),
          unitType,
          qty,
          piecesTotal,
          unitCost,
          totalCost,
          notes: String(b.notes ?? '').slice(0, 500),
        })
        .returning();

      if (productId && piecesTotal > 0) {
        await tx
          .update(products)
          .set({ stockPieces: sql`${products.stockPieces} + ${piecesTotal}` })
          .where(and(eq(products.id, productId), eq(products.userId, userRow.id)));
      }
      return purchase;
    });

    res.status(201).json(inserted);
  } catch (error) {
    console.error('Create purchase error:', error);
    res.status(500).json({ error: 'Unable to log purchase.' });
  }
});

// Staff Load (Van stock: Load Qty - Return Qty = Net Sold)
app.post('/api/staff-loads', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const b = req.body ?? {};
    const loadQty = Math.max(0, Number(b.loadQty) || 0);
    const returnQty = Math.max(0, Number(b.returnQty) || 0);
    const netSoldQty = Math.max(0, loadQty - returnQty);
    const unitRate = Math.max(0, Number(b.unitRate) || 0);
    const netAmount = netSoldQty * unitRate;

    const inserted = await db
      .insert(staffLoads)
      .values({
        userId: userRow.id,
        loadDate: String(b.loadDate ?? new Date().toISOString().slice(0, 10)).slice(0, 20),
        driverName: String(b.driverName ?? '').trim().slice(0, 200) || 'Driver',
        vanNumber: String(b.vanNumber ?? '').slice(0, 64),
        routeName: String(b.routeName ?? '').slice(0, 128),
        productId: b.productId ? Number(b.productId) : null,
        productName: String(b.productName ?? '').trim().slice(0, 200) || 'Item',
        unitType: b.unitType === 'pieces' ? 'pieces' : 'crates',
        loadQty,
        returnQty,
        netSoldQty,
        unitRate,
        netAmount,
        notes: String(b.notes ?? '').slice(0, 500),
      })
      .returning();

    res.status(201).json(inserted[0]);
  } catch (error) {
    console.error('Create staff load error:', error);
    res.status(500).json({ error: 'Unable to save van load entry.' });
  }
});

app.put('/api/staff-loads/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    const b = req.body ?? {};
    const loadQty = Math.max(0, Number(b.loadQty) || 0);
    const returnQty = Math.max(0, Number(b.returnQty) || 0);
    const netSoldQty = Math.max(0, loadQty - returnQty);
    const unitRate = Math.max(0, Number(b.unitRate) || 0);
    const netAmount = netSoldQty * unitRate;

    const updated = await db
      .update(staffLoads)
      .set({
        loadQty,
        returnQty,
        netSoldQty,
        unitRate,
        netAmount,
        notes: String(b.notes ?? '').slice(0, 500),
      })
      .where(and(eq(staffLoads.id, id), eq(staffLoads.userId, userRow.id)))
      .returning();
    if (updated.length === 0) {
      res.status(404).json({ error: 'Entry not found.' });
      return;
    }
    res.json(updated[0]);
  } catch (error) {
    console.error('Update staff load error:', error);
    res.status(500).json({ error: 'Unable to update van load entry.' });
  }
});

app.delete('/api/staff-loads/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const id = Number(req.params.id);
    await db.delete(staffLoads).where(and(eq(staffLoads.id, id), eq(staffLoads.userId, userRow.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete staff load error:', error);
    res.status(500).json({ error: 'Unable to delete entry.' });
  }
});

app.post('/api/staff-loads/import', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
    const values = rows.map((r: Record<string, unknown>) => {
      const loadQty = Math.max(0, Number(r.loadQty ?? r.LoadQty ?? r['Load Qty'] ?? 0) || 0);
      const returnQty = Math.max(0, Number(r.returnQty ?? r.ReturnQty ?? r['Return Qty'] ?? 0) || 0);
      const netSoldQty = Math.max(0, loadQty - returnQty);
      const unitRate = Math.max(0, Number(r.unitRate ?? r.Rate ?? 0) || 0);
      return {
        userId: userRow.id,
        loadDate: String(r.loadDate ?? r.Date ?? new Date().toISOString().slice(0, 10)).slice(0, 20),
        driverName: String(r.driverName ?? r.Driver ?? 'Driver').slice(0, 200),
        vanNumber: String(r.vanNumber ?? r.Van ?? '').slice(0, 64),
        routeName: String(r.routeName ?? r.Route ?? '').slice(0, 128),
        productId: null,
        productName: String(r.productName ?? r.Product ?? 'Item').slice(0, 200),
        unitType: String(r.unitType ?? r.Unit ?? 'crates').toLowerCase() === 'pieces' ? 'pieces' : 'crates',
        loadQty,
        returnQty,
        netSoldQty,
        unitRate,
        netAmount: netSoldQty * unitRate,
        notes: String(r.notes ?? r.Notes ?? '').slice(0, 500),
      };
    });
    if (values.length === 0) {
      res.status(400).json({ error: 'No valid rows found in CSV/Excel.' });
      return;
    }
    const inserted = await db.insert(staffLoads).values(values).returning();
    res.status(201).json({ count: inserted.length, staffLoads: inserted });
  } catch (error) {
    console.error('Import staff loads error:', error);
    res.status(500).json({ error: 'Unable to import van load rows.' });
  }
});

// Shop Profiles & Daily Liters Orders
function sanitizePhotoDataUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.startsWith('/assets/')) return s.slice(0, 300);
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 2_500_000) {
    return s;
  }
  return '';
}

function sanitizeProductIdList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const nums = raw
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  return Array.from(new Set(nums)).slice(0, 300);
}

app.post('/api/shop-profiles', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actualUser = await resolveAuthUser(req);
    if (!actualUser) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const ownerId = actualUser.ownerId || actualUser.id;
    const b = req.body ?? {};
    const shopName = String(b.shopName ?? '').trim().slice(0, 200);
    if (!shopName) {
      res.status(400).json({ error: 'Shop name is required.' });
      return;
    }
    const customerId = b.customerId ? Number(b.customerId) : null;
    const [created] = await db
      .insert(shopProfiles)
      .values({
        userId: ownerId,
        customerId: customerId && Number.isInteger(customerId) ? customerId : null,
        shopName,
        phone: String(b.phone ?? '').trim().slice(0, 64),
        routeName: String(b.routeName ?? 'Town Route').trim().slice(0, 128) || 'Town Route',
        openHours: String(b.openHours ?? '6 AM - 9 PM').trim().slice(0, 64) || '6 AM - 9 PM',
        address: String(b.address ?? '').trim().slice(0, 400),
        photoDataUrl: sanitizePhotoDataUrl(b.photoDataUrl),
        selectedProductIds: sanitizeProductIdList(b.selectedProductIds),
        dailyGoalLiters: Math.max(0, Number(b.dailyGoalLiters) || 0),
        totalLiters: 0,
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    console.error('Create shop profile error:', error);
    res.status(500).json({ error: 'Unable to save shop profile.' });
  }
});

app.put('/api/shop-profiles/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid shop profile ID.' });
      return;
    }
    const actualUser = await resolveAuthUser(req);
    if (!actualUser) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const ownerId = actualUser.ownerId || actualUser.id;
    const existing = await db
      .select()
      .from(shopProfiles)
      .where(and(eq(shopProfiles.id, id), eq(shopProfiles.userId, ownerId)))
      .limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Shop profile not found.' });
      return;
    }
    const b = req.body ?? {};
    const updateData: Partial<typeof shopProfiles.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (b.shopName !== undefined) {
      const nm = String(b.shopName).trim().slice(0, 200);
      if (nm) updateData.shopName = nm;
    }
    if (b.phone !== undefined) updateData.phone = String(b.phone).trim().slice(0, 64);
    if (b.routeName !== undefined) updateData.routeName = String(b.routeName).trim().slice(0, 128);
    if (b.openHours !== undefined) updateData.openHours = String(b.openHours).trim().slice(0, 64);
    if (b.address !== undefined) updateData.address = String(b.address).trim().slice(0, 400);
    if (b.photoDataUrl !== undefined) updateData.photoDataUrl = sanitizePhotoDataUrl(b.photoDataUrl);
    if (b.selectedProductIds !== undefined) {
      updateData.selectedProductIds = sanitizeProductIdList(b.selectedProductIds);
    }
    if (b.dailyGoalLiters !== undefined) {
      updateData.dailyGoalLiters = Math.max(0, Number(b.dailyGoalLiters) || 0);
    }
    const [updated] = await db
      .update(shopProfiles)
      .set(updateData)
      .where(and(eq(shopProfiles.id, id), eq(shopProfiles.userId, ownerId)))
      .returning();
    res.json(updated);
  } catch (error) {
    console.error('Update shop profile error:', error);
    res.status(500).json({ error: 'Unable to update shop profile.' });
  }
});

app.delete('/api/shop-profiles/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid shop profile ID.' });
      return;
    }
    const actualUser = await resolveAuthUser(req);
    if (!actualUser) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const ownerId = actualUser.ownerId || actualUser.id;
    await db
      .delete(shopProfiles)
      .where(and(eq(shopProfiles.id, id), eq(shopProfiles.userId, ownerId)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete shop profile error:', error);
    res.status(500).json({ error: 'Unable to delete shop profile.' });
  }
});

app.post('/api/shop-orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const actualUser = await resolveAuthUser(req);
    if (!actualUser) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const ownerId = actualUser.ownerId || actualUser.id;
    const b = req.body ?? {};
    const shopProfileId = Number(b.shopProfileId);
    if (!Number.isInteger(shopProfileId) || shopProfileId <= 0) {
      res.status(400).json({ error: 'Valid shop profile is required.' });
      return;
    }
    const existingShop = await db
      .select()
      .from(shopProfiles)
      .where(and(eq(shopProfiles.id, shopProfileId), eq(shopProfiles.userId, ownerId)))
      .limit(1);
    if (existingShop.length === 0) {
      res.status(404).json({ error: 'Shop profile not found.' });
      return;
    }

    const rawItems: unknown[] = Array.isArray(b.items) ? b.items : [];
    const items: ShopOrderItem[] = rawItems
      .map((it) => {
        const obj = (it ?? {}) as Record<string, unknown>;
        const qty = Math.max(0, Math.round(Number(obj.qty) || 0));
        const volumeMl = Math.max(0, Math.round(Number(obj.volumeMl) || 0));
        const rate = Math.max(0, Number(obj.rate) || 0);
        const liters = Number(((qty * volumeMl) / 1000).toFixed(3));
        const amount = Number((qty * rate).toFixed(2));
        return {
          productId: obj.productId ? Number(obj.productId) : null,
          name: String(obj.name ?? 'Item').trim().slice(0, 200),
          volumeMl,
          qty,
          liters,
          rate,
          amount,
        };
      })
      .filter((it) => it.qty > 0);

    if (items.length === 0) {
      res.status(400).json({ error: 'Tick at least one product with quantity greater than 0.' });
      return;
    }

    const totalPackets = items.reduce((a, i) => a + i.qty, 0);
    const totalLiters = Number(items.reduce((a, i) => a + i.liters, 0).toFixed(3));
    const totalAmount = Number(items.reduce((a, i) => a + i.amount, 0).toFixed(2));
    const orderDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.orderDate ?? ''))
      ? String(b.orderDate)
      : new Date().toISOString().slice(0, 10);
    const notes = String(b.notes ?? '').trim().slice(0, 500);
    const selectedProductIds =
      b.selectedProductIds !== undefined
        ? sanitizeProductIdList(b.selectedProductIds)
        : existingShop[0].selectedProductIds;

    const result = await db.transaction(async (tx) => {
      const [order] = await tx
        .insert(shopOrders)
        .values({
          userId: ownerId,
          shopProfileId,
          orderDate,
          itemsJson: items,
          totalPackets,
          totalLiters,
          totalAmount,
          notes,
        })
        .returning();

      const [updatedShop] = await tx
        .update(shopProfiles)
        .set({
          selectedProductIds,
          totalLiters: sql`ROUND((${shopProfiles.totalLiters} + ${totalLiters})::numeric, 3)::double precision`,
          updatedAt: new Date(),
        })
        .where(and(eq(shopProfiles.id, shopProfileId), eq(shopProfiles.userId, ownerId)))
        .returning();

      return { order, shopProfile: updatedShop };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Create shop order error:', error);
    res.status(500).json({ error: 'Unable to save today order.' });
  }
});

app.delete('/api/shop-orders/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const actualUser = await resolveAuthUser(req);
    if (!actualUser) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
    const ownerId = actualUser.ownerId || actualUser.id;
    const existing = await db
      .select()
      .from(shopOrders)
      .where(and(eq(shopOrders.id, id), eq(shopOrders.userId, ownerId)))
      .limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const ord = existing[0];
    await db.transaction(async (tx) => {
      await tx
        .delete(shopOrders)
        .where(and(eq(shopOrders.id, id), eq(shopOrders.userId, ownerId)));
      await tx
        .update(shopProfiles)
        .set({
          totalLiters: sql`GREATEST(0, ROUND((${shopProfiles.totalLiters} - ${ord.totalLiters})::numeric, 3)::double precision)`,
          updatedAt: new Date(),
        })
        .where(and(eq(shopProfiles.id, ord.shopProfileId), eq(shopProfiles.userId, ownerId)));
    });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete shop order error:', error);
    res.status(500).json({ error: 'Unable to delete shop order.' });
  }
});

// Apps Script /exec Sync Proxy (avoids blind no-cors so real errors surface)
app.post('/api/sync-apps-script', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const url = String(req.body?.execUrl ?? '').trim();
    if (!url.startsWith('https://script.google.com/macros/s/') || !url.endsWith('/exec')) {
      res.status(400).json({
        error: 'URL must start with https://script.google.com/macros/s/ and end with /exec (no extra spaces).',
      });
      return;
    }
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const [prodRows, custRows, saleRows, purRows, payRows, loadRows] = await Promise.all([
      db.select().from(products).where(eq(products.userId, userRow.id)),
      db.select().from(customers).where(eq(customers.userId, userRow.id)),
      db.select().from(sales).where(eq(sales.userId, userRow.id)),
      db.select().from(purchases).where(eq(purchases.userId, userRow.id)),
      db.select().from(payments).where(eq(payments.userId, userRow.id)),
      db.select().from(staffLoads).where(eq(staffLoads.userId, userRow.id)),
    ]);

    const payload = {
      Products: prodRows,
      Customers: custRows,
      Sales: saleRows.map((s) => ({ ...s, itemsJson: JSON.stringify(s.itemsJson) })),
      Purchases: purRows,
      Payments: payRows,
      StaffLoads: loadRows,
    };

    const upstream = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });

    const text = await upstream.text();
    if (!upstream.ok) {
      res.status(502).json({
        error: `Apps Script returned HTTP ${upstream.status}. Ensure Who has access is set to Anyone and create a New deployment version.`,
      });
      return;
    }
    res.json({ ok: true, status: upstream.status, preview: text.slice(0, 200) });
  } catch (error) {
    console.error('Apps Script sync error:', error);
    res.status(500).json({ error: 'Sync failed. Verify the /exec URL and internet connection.' });
  }
});

// Concise AI business insights using gemini-helium (non-paid-only model)
app.post('/api/ai/insight', requireAuth, async (req: AuthRequest, res) => {
  try {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Question is required.' });
      return;
    }
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const [prodRows, custRows, saleRows] = await Promise.all([
      db.select().from(products).where(eq(products.userId, userRow.id)),
      db.select().from(customers).where(eq(customers.userId, userRow.id)),
      db.select().from(sales).where(eq(sales.userId, userRow.id)).orderBy(desc(sales.soldAt)),
    ]);
    const totalSales = saleRows.reduce((s, r) => s + r.totalAmount, 0);
    const totalPending = custRows.reduce((s, c) => s + c.creditBalance, 0);
    const context = `Shop summary: ${prodRows.length} products, ${custRows.length} customers, ${saleRows.length} bills, total sales INR ${totalSales.toFixed(2)}, total pending credit INR ${totalPending.toFixed(2)}. Top overdue: ${custRows
      .filter((c) => c.creditBalance > 0)
      .sort((a, b) => b.creditBalance - a.creditBalance)
      .slice(0, 5)
      .map((c) => `${c.name} (INR ${c.creditBalance})`)
      .join(', ') || 'None'}.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a concise business analyst for Nellai POS, a South Indian dairy wholesale and retail distributor. Reply clearly in Tamil and/or English matching the user question. Keep advice practical and numeric.',
      input: `${context}\n\nQuestion: ${prompt}`,
      store: false,
    });
    res.json({ text: interaction.output_text ?? '' });
  } catch (error) {
    console.error('AI insight error:', error);
    const message = error instanceof Error ? error.message : 'Unable to generate insight.';
    res.status(500).json({ error: message });
  }
});

// JSON Backup restore
app.post('/api/backup/restore', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const userRow = await getOrCreateUser(req.user!.uid, req.user!.email ?? '');
    const data = req.body ?? {};
    let importedProducts = 0;
    let importedCustomers = 0;
    if (Array.isArray(data.products) && data.products.length > 0) {
      await db.insert(products).values(
        data.products.slice(0, 200).map((p: Record<string, unknown>) => ({
          userId: userRow.id,
          sku: String(p.sku ?? '').slice(0, 64),
          name: String(p.name ?? 'Product').slice(0, 200),
          tamilName: String(p.tamilName ?? '').slice(0, 200),
          category: String(p.category ?? 'Dairy').slice(0, 100),
          piecesPerCrate: Math.max(1, Math.round(Number(p.piecesPerCrate) || 1)),
          wholesalePrice: Math.max(0, Number(p.wholesalePrice) || 0),
          retailPrice: Math.max(0, Number(p.retailPrice) || 0),
          purchasePrice: Math.max(0, Number(p.purchasePrice) || 0),
          stockPieces: Math.round(Number(p.stockPieces) || 0),
          unitLabel: String(p.unitLabel ?? 'Pkt').slice(0, 32),
          active: p.active !== false,
        })),
      );
      importedProducts = Math.min(200, data.products.length);
    }
    if (Array.isArray(data.customers) && data.customers.length > 0) {
      await db.insert(customers).values(
        data.customers.slice(0, 200).map((c: Record<string, unknown>) => ({
          userId: userRow.id,
          code: String(c.code ?? '').slice(0, 64),
          name: String(c.name ?? 'Customer').slice(0, 200),
          phone: String(c.phone ?? '').slice(0, 64),
          email: String(c.email ?? '').slice(0, 200),
          routeName: String(c.routeName ?? 'Town Route').slice(0, 128),
          address: String(c.address ?? '').slice(0, 500),
          creditBalance: Math.max(0, Number(c.creditBalance) || 0),
          creditLimit: Math.max(0, Number(c.creditLimit) || 5000),
          lat: c.lat ? Number(c.lat) : null,
          lng: c.lng ? Number(c.lng) : null,
          placeId: String(c.placeId ?? '').slice(0, 255),
        })),
      );
      importedCustomers = Math.min(200, data.customers.length);
    }
    res.json({ ok: true, importedProducts, importedCustomers });
  } catch (error) {
    console.error('Restore backup error:', error);
    res.status(500).json({ error: 'Unable to restore backup.' });
  }
});

// Setup HTTP + WebSocket Server for Live Speech-to-Speech Translation (gemini-4-live-translate)
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/translate' });

wss.on('connection', async (clientWs: WebSocket, req) => {
  const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const idToken = reqUrl.searchParams.get('token') ?? '';
  const targetLang = reqUrl.searchParams.get('target') === 'ta' ? 'ta' : 'en';

  if (!idToken) {
    clientWs.send(JSON.stringify({ error: 'Authentication required for live translation.' }));
    clientWs.close(1008, 'Unauthorized');
    return;
  }

  try {
    if (idToken.startsWith('nfd.')) {
      const payload = verifySessionToken(idToken);
      if (!payload) throw new Error('Invalid phone session token.');
    } else {
      await adminAuth.verifyIdToken(idToken);
    }
  } catch {
    clientWs.send(JSON.stringify({ error: 'Invalid session token.' }));
    clientWs.close(1008, 'Unauthorized');
    return;
  }

  let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let closed = false;

  try {
    liveSession = await liveAi.live.connect({
      model: 'gemini-4-live-translate',
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        translationConfig: {
          targetLanguageCode: targetLang,
          echoTargetLanguage: false,
        },
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
        },
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          if (closed || clientWs.readyState !== 1) return;
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            clientWs.send(
              JSON.stringify({ inputTranscript: content.inputTranscription.text }),
            );
          }
          if (content?.outputTranscription?.text) {
            clientWs.send(
              JSON.stringify({ outputTranscript: content.outputTranscription.text }),
            );
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
            }
          }
          if (content?.interrupted) {
            clientWs.send(JSON.stringify({ interrupted: true }));
          }
        },
        onerror: (err: ErrorEvent) => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(
              JSON.stringify({ error: err.message || 'Live translation error.' }),
            );
          }
        },
        onclose: () => {
          if (!closed && clientWs.readyState === 1) {
            clientWs.send(JSON.stringify({ status: 'closed' }));
          }
        },
      },
    });

    if (clientWs.readyState === 1) {
      clientWs.send(JSON.stringify({ status: 'ready', targetLang }));
    }
  } catch (err) {
    console.error('Failed to start gemini-4-live-translate session:', err);
    if (clientWs.readyState === 1) {
      clientWs.send(
        JSON.stringify({
          error:
            err instanceof Error
              ? err.message
              : 'Could not connect to live translation service.',
        }),
      );
      clientWs.close();
    }
    return;
  }

  clientWs.on('message', (data) => {
    if (!liveSession || closed) return;
    try {
      const parsed = JSON.parse(data.toString());
      if (parsed.audio) {
        liveSession.sendRealtimeInput({
          audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
        });
      }
    } catch {
      // ignore malformed frame
    }
  });

  clientWs.on('close', () => {
    closed = true;
    try {
      liveSession?.close();
    } catch {
      // already closed
    }
  });
});

// Mount Vite middleware in dev or serve static dist in production
const isProd = process.env['NODE_ENV'] === 'production';

if (!isProd) {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distDir = path.resolve(__dirname, 'dist');
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Nellai POS server listening on http://0.0.0.0:${PORT}`);
});
