import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, Printer, Trash2 } from 'lucide-react';
import type { Sale, ShopSettings } from '../types';
import { exportToCSV, exportToDoc, exportToExcel, formatINR } from '../lib/exportUtils';
import { authFetch } from '../lib/firebase';
import ConfirmModal from './ConfirmModal';

interface SalesHistoryViewProps {
  sales: Sale[];
  settings: ShopSettings;
  isAdmin?: boolean;
  onRefresh: () => Promise<void>;
  onOpenPrint: (sale: Sale) => void;
}

export default function SalesHistoryView({
  sales,
  settings,
  isAdmin = true,
  onRefresh,
  onOpenPrint,
}: SalesHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'cash' | 'upi' | 'credit' | 'mixed'>('all');
  const [deleteTarget, setDeleteTarget] = useState<Sale | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter(
      (s) =>
        (modeFilter === 'all' || s.paymentMode === modeFilter) &&
        (!q ||
          s.invoiceNo.toLowerCase().includes(q) ||
          s.customerName.toLowerCase().includes(q) ||
          s.customerPhone.toLowerCase().includes(q)),
    );
  }, [sales, search, modeFilter]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await authFetch(`/api/sales/${deleteTarget.id}`, { method: 'DELETE' });
      await onRefresh();
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = (kind: 'csv' | 'xlsx' | 'doc') => {
    const rows = filtered.map((s) => ({
      InvoiceNo: s.invoiceNo,
      Date: new Date(s.soldAt).toLocaleDateString('en-IN'),
      Customer: s.customerName,
      Phone: s.customerPhone,
      Tier: s.priceTier,
      Mode: s.paymentMode,
      Total: s.totalAmount,
      Paid: s.paidAmount,
      Pending: s.pendingAmount,
    }));
    if (kind === 'csv') exportToCSV(rows, 'nellai-sales-history.csv');
    else if (kind === 'xlsx') exportToExcel(rows, 'nellai-sales-history.xlsx', 'Sales');
    else
      exportToDoc(
        `${settings.businessName} — Sale History`,
        ['Invoice', 'Date', 'Customer', 'Mode', 'Total', 'Paid', 'Pending'],
        rows.map((r) => [r.InvoiceNo, r.Date, r.Customer, r.Mode, r.Total, r.Paid, r.Pending]),
        'nellai-sales-history.doc',
      );
  };

  const totalBilled = filtered.reduce((a, s) => a + s.totalAmount, 0);
  const totalPending = filtered.reduce((a, s) => a + s.pendingAmount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Sale History</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {filtered.length} bills · Total: {formatINR(totalBilled)} · Pending: {formatINR(totalPending)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            CSV
          </button>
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
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice number or customer..."
            className="flex-1 min-w-[200px] px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(['all', 'cash', 'upi', 'credit', 'mixed'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded capitalize whitespace-nowrap ${
                  modeFilter === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Invoice</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Tier / Mode</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4 text-right">Pending</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                    No matching sales bills found.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900">{s.invoiceNo}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 tabular-nums">
                      {new Date(s.soldAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{s.customerName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 capitalize">
                      {s.priceTier} · {s.paymentMode}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatINR(s.totalAmount)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatINR(s.paidAmount)}
                    </td>
                    <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${s.pendingAmount > 0 ? 'text-red-700' : 'text-slate-400'}`}>
                      {formatINR(s.pendingAmount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenPrint(s)}
                          title="Print / Email"
                          className="p-1.5 text-slate-500 hover:text-nellai-blue rounded"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete invoice?"
        description={`Delete invoice ${deleteTarget?.invoiceNo} (${formatINR(deleteTarget?.totalAmount ?? 0)})?`}
        confirmLabel="Delete"
        danger
        busy={busy}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
