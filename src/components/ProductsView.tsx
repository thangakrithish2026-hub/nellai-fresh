import React, { useMemo, useState } from 'react';
import { Edit3, FileDown, FileSpreadsheet, Image as ImageIcon, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { Product, ShopSettings } from '../types';
import { authFetch } from '../lib/firebase';
import { OFFICIAL_RATE_SHEET_URL, getProductImageUrl } from '../lib/defaultRateSheet';
import { exportToDoc, exportToExcel, formatINR } from '../lib/exportUtils';
import ConfirmModal from './ConfirmModal';

interface ProductsViewProps {
  products: Product[];
  settings: ShopSettings;
  isAdmin?: boolean;
  onRefresh: () => Promise<void>;
}

const EMPTY_FORM = {
  id: 0,
  sku: '',
  name: '',
  tamilName: '',
  category: 'Milk',
  piecesPerCrate: '12',
  wholesalePrice: '0',
  retailPrice: '0',
  purchasePrice: '0',
  stockPieces: '0',
  unitLabel: 'Pkt',
};

export default function ProductsView({ products, settings, isAdmin = true, onRefresh }: ProductsViewProps) {
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [showRateSheet, setShowRateSheet] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.tamilName.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }, [products, search]);

  const totalStockValue = products.reduce(
    (sum, p) => sum + p.stockPieces * p.purchasePrice,
    0,
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const endpoint = form.id ? `/api/products/${form.id}` : '/api/products';
      const method = form.id ? 'PUT' : 'POST';
      const res = await authFetch(endpoint, {
        method,
        body: JSON.stringify({
          ...form,
          piecesPerCrate: Number(form.piecesPerCrate) || 1,
          wholesalePrice: Number(form.wholesalePrice) || 0,
          retailPrice: Number(form.retailPrice) || 0,
          purchasePrice: Number(form.purchasePrice) || 0,
          stockPieces: Number(form.stockPieces) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save product.');
      await onRefresh();
      setFormOpen(false);
      setForm(EMPTY_FORM);
      setMsg(form.id ? 'Product updated.' : 'Product added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetRateSheet = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/products/reset-rate-sheet', {
        method: 'POST',
        body: JSON.stringify({ replaceAll: false }),
      });
      if (!res.ok) throw new Error('Could not load rate sheet.');
      await onRefresh();
      setResetOpen(false);
      setMsg('Official 10 Nellai Fresh Dairy rate-sheet products loaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await authFetch(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      await onRefresh();
      setDeleteTarget(null);
      setMsg('Product deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = (kind: 'xlsx' | 'doc') => {
    const rows = filtered.map((p) => ({
      SKU: p.sku,
      Name: p.name,
      TamilName: p.tamilName,
      Category: p.category,
      PcsPerCrate: p.piecesPerCrate,
      Wholesale: p.wholesalePrice,
      Retail: p.retailPrice,
      Purchase: p.purchasePrice,
      StockPcs: p.stockPieces,
    }));
    if (kind === 'xlsx') exportToExcel(rows, 'nellai-products.xlsx', 'Products');
    else
      exportToDoc(
        `${settings.businessName} — Products & Rate Sheet`,
        ['SKU', 'Name', 'Category', 'Pcs/Crate', 'Wholesale', 'Retail', 'Stock Pcs'],
        rows.map((r) => [r.SKU, r.Name, r.Category, r.PcsPerCrate, r.Wholesale, r.Retail, r.StockPcs]),
        'nellai-products.doc',
      );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Products &amp; Stock Totals</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {products.length} products · Inventory cost value: {formatINR(totalStockValue)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRateSheet((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            {showRateSheet ? 'Hide Rate Sheet' : 'Rate Sheet'}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Price List (10)
            </button>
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
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setForm(EMPTY_FORM);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Product
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {msg && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{msg}</div>}

      {showRateSheet && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Official Rate Sheet — Milk and Curd Branch, Coimbatore
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">9025202976</span>
          </div>
          <img
            src={OFFICIAL_RATE_SHEET_URL}
            alt="Nellai Fresh Dairy official 10-product rate sheet banner"
            referrerPolicy="no-referrer"
            className="w-full max-w-2xl rounded-md border border-slate-200 mx-auto"
          />
        </div>
      )}

      {isAdmin && formOpen && (
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            {form.id ? 'Edit Product' : 'Add Product'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              placeholder="SKU (e.g. NL-11)"
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              required
              placeholder="Product Name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Tamil Name (optional)"
              value={form.tamilName}
              onChange={(e) => setForm({ ...form, tamilName: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <input
              type="text"
              placeholder="Category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
            <label className="text-xs text-slate-600">
              Pieces per Crate
              <input
                type="number"
                min="1"
                value={form.piecesPerCrate}
                onChange={(e) => setForm({ ...form, piecesPerCrate: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Wholesale Rate (₹/pc)
              <input
                type="number"
                step="0.5"
                value={form.wholesalePrice}
                onChange={(e) => setForm({ ...form, wholesalePrice: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Retail Rate (₹/pc)
              <input
                type="number"
                step="0.5"
                value={form.retailPrice}
                onChange={(e) => setForm({ ...form, retailPrice: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Purchase Cost (₹/pc)
              <input
                type="number"
                step="0.5"
                value={form.purchasePrice}
                onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Current Stock (pcs)
              <input
                type="number"
                value={form.stockPieces}
                onChange={(e) => setForm({ ...form, stockPieces: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Unit Label
              <input
                type="text"
                value={form.unitLabel}
                onChange={(e) => setForm({ ...form, unitLabel: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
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
              {saving ? 'Saving...' : 'Save Product'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products..."
            className="w-full sm:max-w-md px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">SKU</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Pcs/Crate</th>
                <th className="py-3 px-4 text-right">Wholesale</th>
                <th className="py-3 px-4 text-right">Retail</th>
                <th className="py-3 px-4 text-right">Stock</th>
                {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="py-12 text-center text-sm text-slate-500">
                    No products added yet.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const crates = Math.floor(p.stockPieces / Math.max(1, p.piecesPerCrate));
                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{p.sku || '—'}</td>
                      <td className="py-2 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={getProductImageUrl(p)}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 object-contain bg-white border border-slate-200 rounded-md p-0.5 shrink-0"
                          />
                          <div>
                            <p className="font-semibold text-slate-900">{p.name}</p>
                            {p.tamilName && <p className="text-xs text-slate-500">{p.tamilName}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{p.category}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">{p.piecesPerCrate}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">{formatINR(p.wholesalePrice)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">{formatINR(p.retailPrice)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        <span className="font-semibold text-slate-900">{p.stockPieces}</span>
                        <span className="block text-[10px] text-slate-500">{crates} crate(s)</span>
                      </td>
                      {isAdmin && (
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setForm({
                                  id: p.id,
                                  sku: p.sku,
                                  name: p.name,
                                  tamilName: p.tamilName,
                                  category: p.category,
                                  piecesPerCrate: String(p.piecesPerCrate),
                                  wholesalePrice: String(p.wholesalePrice),
                                  retailPrice: String(p.retailPrice),
                                  purchasePrice: String(p.purchasePrice),
                                  stockPieces: String(p.stockPieces),
                                  unitLabel: p.unitLabel,
                                });
                                setFormOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={resetOpen}
        title="Load 10 Official Rate-Sheet Products?"
        description="This adds any missing items from your official Nellai Fresh Dairy rate sheet (TC Curd 120ML/450ML/1000ML, FCM Milk 500ML/1000ML, SM Milk 450ML/1000ML, and DTM Milk 130ML/450ML/1000ML) without deleting existing products."
        confirmLabel="Load Products"
        busy={saving}
        onConfirm={handleResetRateSheet}
        onCancel={() => setResetOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete product?"
        description={`Remove "${deleteTarget?.name}" from your catalog?`}
        confirmLabel="Delete"
        danger
        busy={saving}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
