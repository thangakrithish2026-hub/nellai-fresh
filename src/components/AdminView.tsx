import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Save, Shield, Trash2, Upload, Users } from 'lucide-react';
import type {
  Customer,
  Payment,
  Product,
  Purchase,
  Sale,
  ShopSettings,
  StaffLoad,
  UserProfile,
} from '../types';
import { authFetch } from '../lib/firebase';
import {
  MYSQL_SCHEMA_SQL,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  OFFICIAL_BANK_DETAILS,
  OFFICIAL_LOGO_URL,
  OFFICIAL_BILL_HEADER_URL,
} from '../lib/defaultRateSheet';
import { downloadTextFile } from '../lib/exportUtils';
import ConfirmModal from './ConfirmModal';

interface AdminViewProps {
  user: UserProfile;
  settings: ShopSettings;
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  payments: Payment[];
  purchases: Purchase[];
  staffLoads: StaffLoad[];
  onRefresh: () => Promise<void>;
}

export default function AdminView({
  user,
  settings,
  products,
  customers,
  sales,
  payments,
  purchases,
  staffLoads,
  onRefresh,
}: AdminViewProps) {
  const [form, setForm] = useState<ShopSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserProfile | null>(null);
  const restoreRef = useRef<HTMLInputElement | null>(null);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const res = await authFetch('/api/admin/users');
      const data = await res.json();
      if (res.ok && Array.isArray(data.users)) {
        setUsersList(data.users);
      }
    } catch {
      // handled silently if offline
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleToggleRole = async (target: UserProfile) => {
    const nextRole = target.role === 'admin' ? 'staff' : 'admin';
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch(`/api/admin/users/${target.id}/role`, {
        method: 'PUT',
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update role.');
      await loadUsers();
      setMsg(`${target.displayName || target.phone || target.email} set to ${nextRole.toUpperCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUserTarget) return;
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch(`/api/admin/users/${deleteUserTarget.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove user.');
      setDeleteUserTarget(null);
      await loadUsers();
      setMsg('User account removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remove failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setError('Logo image must be under 1 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logoDataUrl: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error('Could not save settings.');
      await onRefresh();
      setMsg('Shop settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPriceList = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/products/reset-rate-sheet', {
        method: 'POST',
        body: JSON.stringify({ replaceAll: true }),
      });
      if (!res.ok) throw new Error('Reset failed.');
      await onRefresh();
      setResetOpen(false);
      setMsg('Price list reset to the official 10 Nellai Fresh Dairy products.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleJsonBackup = () => {
    const payload = JSON.stringify(
      { settings, products, customers, sales, payments, purchases, staffLoads },
      null,
      2,
    );
    downloadTextFile(
      payload,
      `nellai-pos-backup-${new Date().toISOString().slice(0, 10)}.json`,
      'application/json',
    );
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await authFetch('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Restore failed.');
      await onRefresh();
      setMsg(
        `Restored ${data.importedProducts} product(s) and ${data.importedCustomers} customer(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Admin &amp; Settings</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Signed in as {user.email} · Role: {user.role}
        </p>
      </div>

      {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {msg && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{msg}</div>}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900">Shop Profile &amp; Credit Rules</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-xs font-medium text-slate-700">
            Business Name
            <input
              type="text"
              value={form.businessName}
              onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Phone Number
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </label>
          <label className="text-xs font-medium text-slate-700 sm:col-span-2">
            Address
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            GSTIN
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value })}
              className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Default Credit Limit Alert (₹)
            <input
              type="number"
              min="0"
              value={form.creditLimit}
              onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) || 0 })}
              className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </label>
        </div>

        <div className="pt-2 flex flex-wrap items-center gap-4">
          <img
            src={form.logoDataUrl || OFFICIAL_LOGO_URL}
            alt="Nellai Fresh Dairy logo preview"
            referrerPolicy="no-referrer"
            className="w-16 h-16 object-cover border border-slate-200 rounded-full bg-white shrink-0"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload Logo
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
              {form.logoDataUrl !== OFFICIAL_LOGO_URL && (
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, logoDataUrl: OFFICIAL_LOGO_URL }))}
                  className="px-3 py-2 text-xs font-medium text-nellai-blue bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
                >
                  Use Official Logo
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Shown on thermal receipts, A4 invoices, and the sidebar (max 1 MB).</p>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-700 mb-2">
            Official Bill Heading Banner (printed at the top of 3-inch &amp; A4 bills)
          </p>
          <img
            src={OFFICIAL_BILL_HEADER_URL}
            alt="Nellai Fresh Dairy official bill header banner"
            referrerPolicy="no-referrer"
            className="w-full max-w-md h-auto rounded-md border-2 border-nellai-blue/30 shadow-sm"
          />
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-3">
          <h3 className="font-display text-sm font-semibold text-nellai-blue">
            Bank Account &amp; UPI Details (Printed on Bills &amp; Shown on Payments)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="text-xs font-medium text-slate-700">
              Account Holder Name
              <input
                type="text"
                value={form.bankAccountHolder || OFFICIAL_BANK_DETAILS.bankAccountHolder}
                onChange={(e) => setForm({ ...form, bankAccountHolder: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Bank Name
              <input
                type="text"
                value={form.bankName || OFFICIAL_BANK_DETAILS.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Account Number
              <input
                type="text"
                value={form.bankAccountNo || OFFICIAL_BANK_DETAILS.bankAccountNo}
                onChange={(e) => setForm({ ...form, bankAccountNo: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              IFSC Code
              <input
                type="text"
                value={form.bankIfsc || OFFICIAL_BANK_DETAILS.bankIfsc}
                onChange={(e) => setForm({ ...form, bankIfsc: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Home Branch
              <input
                type="text"
                value={form.bankBranch || OFFICIAL_BANK_DETAILS.bankBranch}
                onChange={(e) => setForm({ ...form, bankBranch: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              UPI ID
              <input
                type="text"
                value={form.upiId || OFFICIAL_BANK_DETAILS.upiId}
                onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <img
              src={form.upiQrUrl || OFFICIAL_BANK_DETAILS.upiQrUrl}
              alt="Kotak 811 UPI QR Code"
              referrerPolicy="no-referrer"
              className="w-24 h-auto rounded border border-slate-200 bg-white"
            />
            <p className="text-xs text-slate-500 max-w-md">
              Kotak 811 UPI QR code is linked automatically to your 3-inch thermal receipts, A4 invoices, and Payments screen.
            </p>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Admin-Only Staff & Access Management */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 bg-nellai-blue text-white flex items-center justify-between border-b-2 border-nellai-gold">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-nellai-gold" />
            <h2 className="font-display text-sm font-bold text-nellai-gold">
              Admin-Only Access &amp; Staff Accounts
            </h2>
          </div>
          <span className="text-[11px] text-blue-100 tabular-nums">
            {usersList.length} user(s)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Name</th>
                <th className="py-2.5 px-4">Phone / Email</th>
                <th className="py-2.5 px-4">Access Role</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingUsers && usersList.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                    Loading user accounts...
                  </td>
                </tr>
              ) : (
                usersList.map((u) => {
                  const isSelf = u.id === user.id;
                  const isAdminRole = u.role === 'admin';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {u.displayName || 'User'}
                        {isSelf && <span className="ml-1.5 text-[10px] text-slate-500">(You)</span>}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono text-slate-600">
                        {u.phone || u.email}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                            isAdminRole
                              ? 'bg-nellai-blue text-nellai-gold'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <Shield className="w-3 h-3" />
                          {isAdminRole ? 'ADMIN (All Access)' : 'STAFF'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-400">Primary Session</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleRole(u)}
                              className="px-2.5 py-1 text-xs font-medium text-nellai-blue bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                            >
                              {isAdminRole ? 'Set Staff' : 'Make Admin'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteUserTarget(u)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                              title="Remove user"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">Rate Sheet &amp; Backups</h2>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Price List (10)
            </button>
            <button
              type="button"
              onClick={handleJsonBackup}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON Backup
            </button>
            <button
              type="button"
              onClick={() => restoreRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Restore JSON
            </button>
            <input ref={restoreRef} type="file" accept=".json" onChange={handleRestore} className="hidden" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">Database &amp; Export Templates</h2>
          <p className="text-xs text-slate-600">
            Live cloud storage runs on managed Cloud SQL PostgreSQL. Download the MySQL 8.0 reference schema or Apps Script template anytime.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadTextFile(MYSQL_SCHEMA_SQL, 'schema.sql', 'text/sql')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download MySQL schema.sql
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(GOOGLE_APPS_SCRIPT_TEMPLATE, 'Code.gs', 'text/plain')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download Code.gs
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={resetOpen}
        title="Replace Catalog with Official 10 Products?"
        description="This replaces your current product list with the official 10-product Nellai Fresh Dairy rate sheet (TC Curd, FCM Milk, SM Milk, DTM Milk). Download a JSON backup first if you want to keep custom items."
        confirmLabel="Reset Price List"
        danger
        busy={saving}
        onConfirm={handleResetPriceList}
        onCancel={() => setResetOpen(false)}
      />
      <ConfirmModal
        open={Boolean(deleteUserTarget)}
        title="Remove User Account?"
        description={`Remove "${deleteUserTarget?.displayName || deleteUserTarget?.phone || deleteUserTarget?.email}" from Nellai Fresh Dairy?`}
        confirmLabel="Remove"
        danger
        busy={saving}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteUserTarget(null)}
      />
    </div>
  );
}
