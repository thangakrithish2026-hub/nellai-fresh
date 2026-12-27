import React, { useState } from 'react';
import { FileDown, FileSpreadsheet, Plus } from 'lucide-react';
import type { Product, Purchase, ShopSettings } from '../types';
import { authFetch } from '../lib/firebase';
import { exportToDoc, exportToExcel, formatINR } from '../lib/exportUtils';

interface PurchasesViewProps {
  products: Product[];
  purchases: Purchase[];
  settings: ShopSettings;
  isAdmin?: boolean;
  onRefresh: () => Promise<void>;
}

export default function PurchasesView({
  products,
  purchases,
  settings,
  isAdmin = true,
  onRefresh,
}: PurchasesViewProps) {
  const [billNo, setBillNo] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [productId, setProductId] = useState('');
  const [productName, setProductName] = useState('');
  const [unitType, setUnitType] = useState<'crates' | 'pieces'>('crates');
  const [qty, setQty] = useState('1');
  const [unitCost, setUnitCost] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedProduct = products.find((p) => String(p.id) === productId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          billNo,
          supplierName: supplierName.trim() || 'Supplier',
          productId: selectedProduct ? selectedProduct.id : null,
          productName: selectedProduct ? selectedProduct.name : productName.trim() || 'Item',
          unitType,
          qty: Number(qty) || 0,
          piecesPerCrate: selectedProduct?.piecesPerCrate || 1,
          unitCost: Number(unitCost) || 0,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not log purchase.');
      await onRefresh();
      setBillNo('');
      setQty('1');
      setUnitCost('');
      setNotes('');
      setMsg('Stock inward entry saved and inventory updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = (kind: 'xlsx' | 'doc') => {
    const rows = purchases.map((p) => ({
      Date: new Date(p.purchasedAt).toLocaleDateString('en-IN'),
      BillNo: p.billNo,
      Supplier: p.supplierName,
      Product: p.productName,
      Unit: p.unitType,
      Qty: p.qty,
      TotalPcs: p.piecesTotal,
      UnitCost: p.unitCost,
      TotalCost: p.totalCost,
    }));
    if (kind === 'xlsx') exportToExcel(rows, 'nellai-purchases.xlsx', 'Purchases');
    else
      exportToDoc(
        `${settings.businessName} — Purchase History`,
        ['Date', 'Bill No', 'Supplier', 'Product', 'Qty', 'Total Pcs', 'Total Cost'],
        rows.map((r) => [r.Date, r.BillNo, r.Supplier, r.Product, `${r.Qty} ${r.Unit}`, r.TotalPcs, r.TotalCost]),
        'nellai-purchases.doc',
      );
  };

  const totalCost = purchases.reduce((s, p) => s + p.totalCost, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Purchase History</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {purchases.length} inward logs · Total value: {formatINR(totalCost)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => handleExport('doc')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            .doc
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {msg && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{msg}</div>}

      {isAdmin && (
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">Log Stock Inward</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            placeholder="Supplier Bill No"
            value={billNo}
            onChange={(e) => setBillNo(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <input
            type="text"
            required
            placeholder="Supplier Name *"
            value={supplierName}
            onChange={(e) => setSupplierName(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <select
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              const found = products.find((p) => String(p.id) === e.target.value);
              if (found) {
                setUnitCost(
                  String(
                    unitType === 'crates'
                      ? found.purchasePrice * found.piecesPerCrate
                      : found.purchasePrice,
                  ),
                );
              }
            }}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
          >
            <option value="">Custom item...</option>
            {products.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
          {!productId && (
            <input
              type="text"
              required
              placeholder="Item Name *"
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          )}
          <select
            value={unitType}
            onChange={(e) => setUnitType(e.target.value === 'pieces' ? 'pieces' : 'crates')}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
          >
            <option value="crates">Crates</option>
            <option value="pieces">Pieces</option>
          </select>
          <input
            type="number"
            min="0.5"
            step="0.5"
            required
            placeholder="Qty"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
          />
          <input
            type="number"
            min="0"
            step="0.5"
            required
            placeholder="Unit Cost (₹)"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
          />
          <input
            type="text"
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Stock Inward'}
          </button>
        </div>
      </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Bill No</th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4 text-right">Qty</th>
                <th className="py-3 px-4 text-right">Total Pcs</th>
                <th className="py-3 px-4 text-right">Total Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-500">
                    No purchase logs yet.
                  </td>
                </tr>
              ) : (
                purchases.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-xs text-slate-600 tabular-nums">
                      {new Date(p.purchasedAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{p.billNo || '—'}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{p.supplierName}</td>
                    <td className="py-2.5 px-4 text-slate-700">{p.productName}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                      {p.qty} {p.unitType}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs text-slate-600">
                      {p.piecesTotal}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatINR(p.totalCost)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
