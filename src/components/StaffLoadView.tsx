import React, { useRef, useState } from 'react';
import { Download, FileDown, FileSpreadsheet, Plus, Trash2, Upload } from 'lucide-react';
import type { Product, ShopSettings, StaffLoad } from '../types';
import { authFetch } from '../lib/firebase';
import { exportToCSV, exportToDoc, exportToExcel, formatINR, parseSpreadsheetFile } from '../lib/exportUtils';

interface StaffLoadViewProps {
  products: Product[];
  staffLoads: StaffLoad[];
  settings: ShopSettings;
  isAdmin?: boolean;
  onRefresh: () => Promise<void>;
}

export default function StaffLoadView({
  products,
  staffLoads,
  settings,
  isAdmin = true,
  onRefresh,
}: StaffLoadViewProps) {
  const [loadDate, setLoadDate] = useState(new Date().toISOString().slice(0, 10));
  const [driverName, setDriverName] = useState('');
  const [vanNumber, setVanNumber] = useState('');
  const [routeName, setRouteName] = useState('');
  const [productId, setProductId] = useState('');
  const [productName, setProductName] = useState('');
  const [unitType, setUnitType] = useState<'crates' | 'pieces'>('crates');
  const [loadQty, setLoadQty] = useState('0');
  const [returnQty, setReturnQty] = useState('0');
  const [unitRate, setUnitRate] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const selectedProduct = products.find((p) => String(p.id) === productId);
  const netSoldPreview = Math.max(0, (Number(loadQty) || 0) - (Number(returnQty) || 0));
  const netAmountPreview = netSoldPreview * (Number(unitRate) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch('/api/staff-loads', {
        method: 'POST',
        body: JSON.stringify({
          loadDate,
          driverName: driverName.trim() || 'Driver',
          vanNumber,
          routeName,
          productId: selectedProduct ? selectedProduct.id : null,
          productName: selectedProduct ? selectedProduct.name : productName.trim() || 'Item',
          unitType,
          loadQty: Number(loadQty) || 0,
          returnQty: Number(returnQty) || 0,
          unitRate: Number(unitRate) || 0,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save van load.');
      await onRefresh();
      setLoadQty('0');
      setReturnQty('0');
      setNotes('');
      setMsg('Van stock entry saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    await authFetch(`/api/staff-loads/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleReturnUpdate = async (row: StaffLoad, newReturn: number) => {
    await authFetch(`/api/staff-loads/${row.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        loadQty: row.loadQty,
        returnQty: Math.max(0, Math.min(row.loadQty, newReturn)),
        unitRate: row.unitRate,
        notes: row.notes,
      }),
    });
    await onRefresh();
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setMsg(null);
    try {
      const rows = await parseSpreadsheetFile(file);
      const res = await authFetch('/api/staff-loads/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Import failed.');
      await onRefresh();
      setMsg(`Imported ${data.count} van load row(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleExport = (kind: 'template' | 'csv' | 'xlsx' | 'doc') => {
    if (kind === 'template') {
      exportToCSV(
        [
          {
            Date: new Date().toISOString().slice(0, 10),
            Driver: 'Murugan',
            Van: 'TN-72-AB-1234',
            Route: 'Palayamkottai',
            Product: 'Toned Milk 500ml',
            Unit: 'crates',
            LoadQty: 20,
            ReturnQty: 2,
            Rate: 528,
            Notes: '',
          },
        ],
        'nellai-staff-load-template.csv',
      );
      return;
    }
    const rows = staffLoads.map((r) => ({
      Date: r.loadDate,
      Driver: r.driverName,
      Van: r.vanNumber,
      Route: r.routeName,
      Product: r.productName,
      Unit: r.unitType,
      LoadQty: r.loadQty,
      ReturnQty: r.returnQty,
      NetSold: r.netSoldQty,
      Rate: r.unitRate,
      NetAmount: r.netAmount,
      Notes: r.notes,
    }));
    if (kind === 'csv') exportToCSV(rows, 'nellai-staff-loads.csv');
    else if (kind === 'xlsx') exportToExcel(rows, 'nellai-staff-loads.xlsx', 'StaffLoads');
    else
      exportToDoc(
        `${settings.businessName} — Van Stock Sheet`,
        ['Date', 'Driver', 'Product', 'Load', 'Return', 'Net Sold', 'Net Amt'],
        rows.map((r) => [r.Date, r.Driver, r.Product, r.LoadQty, r.ReturnQty, r.NetSold, r.NetAmount]),
        'nellai-staff-loads.doc',
      );
  };

  const totalNet = staffLoads.reduce((a, r) => a + r.netAmount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Staff Load &amp; Excel</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            Load Qty − Return Qty = Net Sold · Total value: {formatINR(totalNet)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('template')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            CSV Template
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Import CSV/Excel
              </button>
              <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" onChange={handleImport} className="hidden" />
            </>
          )}
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('doc')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            .doc
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {msg && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            New Driver / Van Load Entry
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            <label className="text-xs text-slate-600">
              Date
              <input
                type="date"
                value={loadDate}
                onChange={(e) => setLoadDate(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Driver Name *
              <input
                type="text"
                required
                placeholder="Driver name"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Van Number
              <input
                type="text"
                placeholder="TN-72-..."
                value={vanNumber}
                onChange={(e) => setVanNumber(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Route
              <input
                type="text"
                placeholder="Route name"
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Product
              <select
                value={productId}
                onChange={(e) => {
                  setProductId(e.target.value);
                  const found = products.find((p) => String(p.id) === e.target.value);
                  if (found) {
                    setUnitRate(
                      String(
                        unitType === 'crates'
                          ? found.wholesalePrice * found.piecesPerCrate
                          : found.wholesalePrice,
                      ),
                    );
                  }
                }}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="">Custom item...</option>
                {products.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {!productId ? (
              <label className="text-xs text-slate-600">
                Item Name *
                <input
                  type="text"
                  required
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </label>
            ) : (
              <label className="text-xs text-slate-600">
                Unit
                <select
                  value={unitType}
                  onChange={(e) => {
                    const u = e.target.value === 'pieces' ? 'pieces' : 'crates';
                    setUnitType(u);
                    if (selectedProduct) {
                      setUnitRate(
                        String(
                          u === 'crates'
                            ? selectedProduct.wholesalePrice * selectedProduct.piecesPerCrate
                            : selectedProduct.wholesalePrice,
                        ),
                      );
                    }
                  }}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="crates">Crates</option>
                  <option value="pieces">Pieces</option>
                </select>
              </label>
            )}
            <label className="text-xs text-slate-600">
              Load Qty
              <input
                type="number"
                min="0"
                step="0.5"
                value={loadQty}
                onChange={(e) => setLoadQty(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Return Qty
              <input
                type="number"
                min="0"
                step="0.5"
                value={returnQty}
                onChange={(e) => setReturnQty(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
            <label className="text-xs text-slate-600">
              Rate (₹ / {unitType === 'crates' ? 'crate' : 'pc'})
              <input
                type="number"
                min="0"
                step="0.5"
                value={unitRate}
                onChange={(e) => setUnitRate(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="text-sm text-slate-700 font-mono tabular-nums">
              Net Sold: <strong className="text-nellai-blue">{netSoldPreview} {unitType}</strong> ·{' '}
              Net Value: <strong className="text-slate-900">{formatINR(netAmountPreview)}</strong>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Van Load'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <img
            src="/src/assets/images/nellai_delivery_van_1798198453192.jpg"
            alt="Nellai POS refrigerated delivery van"
            referrerPolicy="no-referrer"
            className="w-full h-48 lg:h-52 object-cover"
          />
          <div className="p-4 flex-1 flex flex-col justify-center">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Daily Route Reconciliation
            </h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
              Enter morning van loads, update evening return quantities directly inside the table below, and export ready-to-share CSV/Excel sheets.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Driver / Van</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4 text-right">Load</th>
                <th className="py-3 px-4 text-right">Return</th>
                <th className="py-3 px-4 text-right">Net Sold</th>
                <th className="py-3 px-4 text-right">Net Amount</th>
                {isAdmin && <th className="py-3 px-4 text-right">Del</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffLoads.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="py-12 text-center text-sm text-slate-500">
                    No van load entries yet. Add one above or import your CSV template.
                  </td>
                </tr>
              ) : (
                staffLoads.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">{r.loadDate}</td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{r.driverName}</p>
                      <p className="text-xs text-slate-500">
                        {[r.vanNumber, r.routeName].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{r.productName}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.loadQty}</td>
                    <td className="py-2.5 px-4 text-right">
                      <input
                        type="number"
                        min="0"
                        max={r.loadQty}
                        step="0.5"
                        defaultValue={r.returnQty}
                        onBlur={(e) => {
                          const v = Number(e.target.value) || 0;
                          if (v !== r.returnQty) void handleReturnUpdate(r, v);
                        }}
                        className="w-16 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded tabular-nums"
                      />
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-nellai-blue">
                      {r.netSoldQty} {r.unitType === 'crates' ? 'C' : 'P'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatINR(r.netAmount)}
                    </td>
                    {isAdmin && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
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
