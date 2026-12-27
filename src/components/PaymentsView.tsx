import React, { useState } from 'react';
import { Check, Copy, FileDown, FileSpreadsheet, Landmark, Mail, Plus } from 'lucide-react';
import type { Customer, Payment, ShopSettings } from '../types';
import { authFetch } from '../lib/firebase';
import { OFFICIAL_BANK_DETAILS } from '../lib/defaultRateSheet';
import { exportToDoc, exportToExcel, formatINR } from '../lib/exportUtils';

interface PaymentsViewProps {
  customers: Customer[];
  payments: Payment[];
  settings: ShopSettings;
  onRefresh: () => Promise<void>;
  onSendReminder: (customer: Customer) => void;
}

export default function PaymentsView({
  customers,
  payments,
  settings,
  onRefresh,
  onSendReminder,
}: PaymentsViewProps) {
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'bank'>('cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const selectedCustomer = customers.find((c) => String(c.id) === customerId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomer ? selectedCustomer.id : null,
          customerName: selectedCustomer?.name || customerName.trim() || 'Customer',
          amount: Number(amount) || 0,
          paymentMode,
          referenceNo,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not record payment.');
      await onRefresh();
      setAmount('');
      setReferenceNo('');
      setNotes('');
      setMsg(`Payment of ${formatINR(data.amount)} recorded.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = (kind: 'xlsx' | 'doc') => {
    const rows = payments.map((p) => ({
      Date: new Date(p.paidAt).toLocaleDateString('en-IN'),
      Customer: p.customerName,
      Mode: p.paymentMode,
      Reference: p.referenceNo,
      Amount: p.amount,
      Notes: p.notes,
    }));
    if (kind === 'xlsx') exportToExcel(rows, 'nellai-payments.xlsx', 'Payments');
    else
      exportToDoc(
        `${settings.businessName} — Payment Collection Ledger`,
        ['Date', 'Customer', 'Mode', 'Reference', 'Amount (INR)'],
        rows.map((r) => [r.Date, r.Customer, r.Mode, r.Reference, r.Amount]),
        'nellai-payments.doc',
      );
  };

  const pendingCustomers = customers
    .filter((c) => c.creditBalance > 0)
    .sort((a, b) => b.creditBalance - a.creditBalance);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Payments</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {payments.length} receipts · {pendingCustomers.length} customers with due balance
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

      {/* Official Bank Account & Kotak 811 UPI QR Card */}
      <div className="bg-white border-2 border-nellai-blue/25 rounded-lg overflow-hidden">
        <div className="bg-nellai-blue text-white px-5 py-2.5 flex items-center gap-2 border-b-2 border-nellai-gold">
          <Landmark className="w-4 h-4 text-nellai-gold" />
          <h2 className="font-display text-sm font-bold text-nellai-gold">
            Bank Account &amp; UPI Payment Details — {settings.bankName || OFFICIAL_BANK_DETAILS.bankName}
          </h2>
        </div>
        <div className="p-5 flex flex-wrap items-center gap-6">
          <img
            src={settings.upiQrUrl || OFFICIAL_BANK_DETAILS.upiQrUrl}
            alt="Kotak 811 UPI QR Code — S Thangapalan Sanmugadurai"
            referrerPolicy="no-referrer"
            className="w-36 h-auto rounded-md border border-slate-200 bg-white shadow-sm shrink-0"
          />
          <div className="flex-1 min-w-[240px] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Account Holder</p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">
                {settings.bankAccountHolder || OFFICIAL_BANK_DETAILS.bankAccountHolder}
              </p>
            </div>
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">A/c No.</p>
                <p className="text-sm font-mono font-bold text-nellai-blue tabular-nums mt-0.5">
                  {settings.bankAccountNo || OFFICIAL_BANK_DETAILS.bankAccountNo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('ac', settings.bankAccountNo || OFFICIAL_BANK_DETAILS.bankAccountNo)}
                className="p-1.5 text-slate-500 hover:text-nellai-blue rounded"
                title="Copy account number"
              >
                {copiedField === 'ac' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">IFSC Code</p>
                <p className="text-sm font-mono font-bold text-slate-900 mt-0.5">
                  {settings.bankIfsc || OFFICIAL_BANK_DETAILS.bankIfsc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('ifsc', settings.bankIfsc || OFFICIAL_BANK_DETAILS.bankIfsc)}
                className="p-1.5 text-slate-500 hover:text-nellai-blue rounded"
                title="Copy IFSC code"
              >
                {copiedField === 'ifsc' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <div className="p-3 rounded-md bg-slate-50 border border-slate-200">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Home Branch</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {settings.bankBranch || OFFICIAL_BANK_DETAILS.bankBranch}
              </p>
            </div>
            <div className="p-3 rounded-md bg-blue-50/70 border border-blue-200 sm:col-span-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-nellai-blue">UPI ID (PhonePe / GPay / Paytm / BHIM)</p>
                <p className="text-sm font-mono font-bold text-nellai-blue mt-0.5">
                  {settings.upiId || OFFICIAL_BANK_DETAILS.upiId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('upi', settings.upiId || OFFICIAL_BANK_DETAILS.upiId)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-nellai-blue bg-white border border-blue-200 rounded hover:bg-blue-50"
              >
                {copiedField === 'upi' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedField === 'upi' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">Receive Payment</h2>
          <label className="block text-xs text-slate-600">
            Customer
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="">Custom name...</option>
              {customers.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name} (Due {formatINR(c.creditBalance)})
                </option>
              ))}
            </select>
          </label>
          {!customerId && (
            <input
              type="text"
              required
              placeholder="Customer Name *"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              required
              min="1"
              step="0.5"
              placeholder="Amount (₹) *"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
            />
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as 'cash' | 'upi' | 'bank')}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank">Bank Transfer</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="UPI / Cheque Reference No"
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <input
            type="text"
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Recording...' : 'Record Payment'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">Outstanding Balances</h2>
          <div className="mt-3 divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {pendingCustomers.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No pending customer balances.</p>
            ) : (
              pendingCustomers.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{c.name}</p>
                    <p className="text-xs text-slate-500">
                      {c.routeName} {c.phone ? `· ${c.phone}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono text-sm font-semibold text-red-700 tabular-nums">
                      {formatINR(c.creditBalance)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerId(String(c.id));
                        setAmount(String(c.creditBalance));
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-nellai-blue bg-blue-50 border border-blue-200 rounded hover:bg-blue-100"
                    >
                      Settle
                    </button>
                    {c.email && (
                      <button
                        type="button"
                        onClick={() => onSendReminder(c)}
                        title="Send email reminder"
                        className="p-1.5 text-slate-500 hover:text-nellai-blue rounded"
                      >
                        <Mail className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-xs text-slate-600 tabular-nums">
                      {new Date(p.paidAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{p.customerName}</td>
                    <td className="py-2.5 px-4 text-xs uppercase text-slate-600">{p.paymentMode}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{p.referenceNo || '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {formatINR(p.amount)}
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
