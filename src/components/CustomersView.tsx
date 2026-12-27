import React, { useMemo, useRef, useState } from 'react';
import { Download, FileDown, FileSpreadsheet, Mail, Plus, Trash2, Upload, Edit3 } from 'lucide-react';
import type { Customer, ShopSettings } from '../types';
import { authFetch } from '../lib/firebase';
import { exportToCSV, exportToDoc, exportToExcel, formatINR, parseSpreadsheetFile } from '../lib/exportUtils';
import ConfirmModal from './ConfirmModal';

interface CustomersViewProps {
  customers: Customer[];
  settings: ShopSettings;
  isAdmin?: boolean;
  onRefresh: () => Promise<void>;
  onSendReminder: (customer: Customer) => void;
}

const EMPTY_FORM = {
  id: 0,
  code: '',
  name: '',
  phone: '',
  email: '',
  routeName: 'Town Route',
  address: '',
  creditBalance: '0',
  creditLimit: '5000',
  lat: '',
  lng: '',
};

export default function CustomersView({
  customers,
  settings,
  isAdmin = true,
  onRefresh,
  onSendReminder,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('all');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const routes = useMemo(
    () => Array.from(new Set(customers.map((c) => c.routeName).filter(Boolean))).sort(),
    [customers],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter(
      (c) =>
        (routeFilter === 'all' || c.routeName === routeFilter) &&
        (!q ||
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          c.routeName.toLowerCase().includes(q)),
    );
  }, [customers, search, routeFilter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const endpoint = form.id ? `/api/customers/${form.id}` : '/api/customers';
      const method = form.id ? 'PUT' : 'POST';
      const res = await authFetch(endpoint, {
        method,
        body: JSON.stringify({
          code: form.code,
          name: form.name,
          phone: form.phone,
          email: form.email,
          routeName: form.routeName,
          address: form.address,
          creditBalance: Number(form.creditBalance) || 0,
          creditLimit: Number(form.creditLimit) || settings.creditLimit || 5000,
          lat: form.lat === '' ? null : Number(form.lat),
          lng: form.lng === '' ? null : Number(form.lng),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save customer.');
      await onRefresh();
      setFormOpen(false);
      setForm(EMPTY_FORM);
      setMsg(form.id ? 'Customer updated.' : 'Customer added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await authFetch(`/api/customers/${deleteTarget.id}`, { method: 'DELETE' });
      await onRefresh();
      setDeleteTarget(null);
      setMsg('Customer deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setMsg(null);
    try {
      const rows = await parseSpreadsheetFile(file);
      const res = await authFetch('/api/customers/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      await onRefresh();
      setMsg(`Imported ${data.count} customer(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleExport = (kind: 'xlsx' | 'csv' | 'doc' | 'template') => {
    if (kind === 'template') {
      exportToCSV(
        [
          {
            Code: 'C-001',
            Name: 'Shop Name',
            Phone: '9876543210',
            Email: '',
            Route: 'Town Route',
            Address: 'Main Road, Tirunelveli',
            Balance: 0,
            Limit: 5000,
          },
        ],
        'nellai-customers-template.csv',
      );
      return;
    }
    const rows = filtered.map((c) => ({
      Code: c.code,
      Name: c.name,
      Phone: c.phone,
      Email: c.email,
      Route: c.routeName,
      Address: c.address,
      Balance: c.creditBalance,
      Limit: c.creditLimit,
    }));
    if (kind === 'xlsx') exportToExcel(rows, 'nellai-customers.xlsx', 'Customers');
    else if (kind === 'csv') exportToCSV(rows, 'nellai-customers.csv');
    else
      exportToDoc(
        `${settings.businessName} — Customer Ledger`,
        ['Code', 'Name', 'Phone', 'Route', 'Balance (INR)', 'Limit (INR)'],
        rows.map((r) => [r.Code, r.Name, r.Phone, r.Route, r.Balance, r.Limit]),
        'nellai-customers.doc',
      );
  };

  const totalDue = filtered.reduce((sum, c) => sum + c.creditBalance, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Customers</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {customers.length} records · Total pending: {formatINR(totalDue)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('template')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Template
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Excel/CSV
              </button>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleImport} className="hidden" />
            </>
          )}
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('doc')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            .doc
          </button>
          <button
            type="button"
            onClick={() => {
              setForm({ ...EMPTY_FORM, creditLimit: String(settings.creditLimit || 5000) });
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Customer
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {msg && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{msg}</div>}

      {formOpen && (
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {form.id ? 'Edit Customer' : 'Add New Customer'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              placeholder="Code (e.g. C-001)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              required
              placeholder="Customer / Shop Name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="email"
              placeholder="Email (for receipts)"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Route Name"
              value={form.routeName}
              onChange={(e) => setForm({ ...form, routeName: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="number"
              placeholder="Opening Balance (₹)"
              value={form.creditBalance}
              onChange={(e) => setForm({ ...form, creditBalance: e.target.value })}
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
            <input
              type="number"
              placeholder="Credit Limit (₹)"
              value={form.creditLimit}
              onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, phone, code, or route..."
            className="flex-1 min-w-[200px] px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <select
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
          >
            <option value="all">All Routes</option>
            {routes.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Route</th>
                <th className="py-3 px-4">Phone / Email</th>
                <th className="py-3 px-4 text-right">Balance</th>
                <th className="py-3 px-4 text-right">Limit</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-500">
                    No customers yet. Add your first customer or import up to 100+ rows from Excel/CSV.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const over = c.creditBalance >= (c.creditLimit || 5000);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{c.code || '—'}</td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-900">{c.name}</p>
                        {c.address && <p className="text-xs text-slate-500 truncate max-w-[220px]">{c.address}</p>}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">{c.routeName}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        <div>{c.phone || '—'}</div>
                        {c.email && <div className="text-slate-500">{c.email}</div>}
                      </td>
                      <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold ${over ? 'text-red-700' : 'text-slate-900'}`}>
                        {formatINR(c.creditBalance)}
                        {over && <span className="block text-[10px] font-sans">Over Limit</span>}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                        {formatINR(c.creditLimit)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {c.email && c.creditBalance > 0 && (
                            <button
                              type="button"
                              onClick={() => onSendReminder(c)}
                              title="Send email reminder"
                              className="p-1.5 text-slate-500 hover:text-nellai-blue rounded"
                            >
                              <Mail className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setForm({
                                id: c.id,
                                code: c.code,
                                name: c.name,
                                phone: c.phone,
                                email: c.email,
                                routeName: c.routeName,
                                address: c.address,
                                creditBalance: String(c.creditBalance),
                                creditLimit: String(c.creditLimit),
                                lat: c.lat != null ? String(c.lat) : '',
                                lng: c.lng != null ? String(c.lng) : '',
                              });
                              setFormOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(c)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete customer?"
        description={`Remove "${deleteTarget?.name}" from your customer ledger?`}
        confirmLabel="Delete"
        danger
        busy={saving}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
