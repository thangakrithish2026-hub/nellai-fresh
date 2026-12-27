import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { AlertCircle, ArrowRight, FileDown, FileSpreadsheet, Printer, Send } from 'lucide-react';
import type { AppTab, Customer, Product, Sale, ShopSettings } from '../types';
import { exportToDoc, exportToExcel, formatINR } from '../lib/exportUtils';
import { authFetch } from '../lib/firebase';

interface DashboardViewProps {
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  settings: ShopSettings;
  onNavigate: (tab: AppTab) => void;
}

export default function DashboardView({
  products,
  customers,
  sales,
  settings,
  onNavigate,
}: DashboardViewProps) {
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const metrics = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const todaySales = sales.filter((s) => s.soldAt.slice(0, 10) === todayStr);
    const totalSales = sales.reduce((a, s) => a + s.totalAmount, 0);
    const todayTotal = todaySales.reduce((a, s) => a + s.totalAmount, 0);
    const collected = sales.reduce((a, s) => a + s.paidAmount, 0);
    const pendingTotal = customers.reduce((a, c) => a + c.creditBalance, 0);
    const overdueCustomers = customers
      .filter((c) => c.creditBalance >= (c.creditLimit || settings.creditLimit || 5000))
      .sort((a, b) => b.creditBalance - a.creditBalance);

    const byDate: Record<string, { date: string; sales: number; collected: number }> = {};
    for (const s of sales) {
      const d = s.soldAt.slice(0, 10);
      if (!byDate[d]) byDate[d] = { date: d.slice(5), sales: 0, collected: 0 };
      byDate[d].sales += s.totalAmount;
      byDate[d].collected += s.paidAmount;
    }
    const chartData = Object.values(byDate).slice(-7);

    const cashTotal = sales
      .filter((s) => s.paymentMode === 'cash')
      .reduce((a, s) => a + s.paidAmount, 0);
    const upiTotal = sales
      .filter((s) => s.paymentMode === 'upi')
      .reduce((a, s) => a + s.paidAmount, 0);
    const creditBillsTotal = sales.reduce((a, s) => a + s.pendingAmount, 0);

    return {
      totalSales,
      todayTotal,
      todayCount: todaySales.length,
      collected,
      pendingTotal,
      overdueCustomers,
      chartData,
      cashTotal,
      upiTotal,
      creditBillsTotal,
    };
  }, [customers, sales, settings.creditLimit]);

  const handleAskInsight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim()) return;
    setAiLoading(true);
    setAiError(null);
    setAiAnswer(null);
    try {
      const res = await authFetch('/api/ai/insight', {
        method: 'POST',
        body: JSON.stringify({ prompt: aiQuestion.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate insight.');
      setAiAnswer(data.text);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Insight request failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleExportSummary = (kind: 'excel' | 'doc') => {
    const rows = sales.map((s) => ({
      Invoice: s.invoiceNo,
      Date: s.soldAt.slice(0, 10),
      Customer: s.customerName,
      Mode: s.paymentMode,
      Total: s.totalAmount,
      Paid: s.paidAmount,
      Pending: s.pendingAmount,
    }));
    if (kind === 'excel') {
      exportToExcel(rows, 'nellai-pos-summary.xlsx', 'Summary');
    } else {
      exportToDoc(
        `${settings.businessName} — Sales Summary`,
        ['Invoice', 'Date', 'Customer', 'Mode', 'Total (INR)', 'Paid (INR)', 'Pending (INR)'],
        rows.map((r) => [r.Invoice, r.Date, r.Customer, r.Mode, r.Total, r.Paid, r.Pending]),
        'nellai-pos-summary.doc',
        `Total Sales: ${formatINR(metrics.totalSales)} | Pending Credit: ${formatINR(metrics.pendingTotal)}`,
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {customers.length} customers · {products.length} products · {sales.length} invoices
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExportSummary('excel')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => handleExportSummary('doc')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Word (.doc)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark whitespace-nowrap"
          >
            New Bill
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Sales</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(metrics.todayTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.todayCount} bill(s) today
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Total Revenue</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatINR(metrics.totalSales)}
          </p>
          <p className="mt-1 text-xs text-emerald-700 tabular-nums">
            Collected: {formatINR(metrics.collected)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Pending Credit</p>
          <p className="mt-2 font-mono text-2xl font-bold text-red-700 tabular-nums">
            {formatINR(metrics.pendingTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.overdueCustomers.length} at or above limit
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Payment Split</p>
          <div className="mt-2 space-y-1 text-xs font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-600 font-sans">Cash</span>
              <span className="font-semibold text-slate-900">{formatINR(metrics.cashTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 font-sans">UPI</span>
              <span className="font-semibold text-slate-900">{formatINR(metrics.upiTotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600 font-sans">Credit Due</span>
              <span className="font-semibold text-red-700">{formatINR(metrics.creditBillsTotal)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Chart + Overdue Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Recent Daily Sales
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">Total billed vs collected (last 7 active days)</p>
          <div className="mt-4 h-64">
            {metrics.chartData.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-md px-4">
                <p className="text-sm font-medium text-slate-700">No sales recorded yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Create your first bill in Quick Bill to see live daily revenue charts.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('pos')}
                  className="mt-3 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark"
                >
                  Open Quick Bill
                </button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(val: unknown) => formatINR(Number(val))}
                    contentStyle={{
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="sales" name="Billed" fill="#0b4a8f" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="collected" name="Collected" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Credit Limit Alerts
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="text-xs font-medium text-nellai-blue hover:underline whitespace-nowrap"
            >
              View All
            </button>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Default limit: {formatINR(settings.creditLimit || 5000)}
          </p>
          <div className="mt-4 divide-y divide-slate-100 flex-1 overflow-y-auto max-h-64">
            {metrics.overdueCustomers.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No customers have crossed their credit limit.
              </p>
            ) : (
              metrics.overdueCustomers.slice(0, 6).map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      <span className="truncate">{c.name}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {c.routeName} · Limit {formatINR(c.creditLimit || 5000)}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-red-700 tabular-nums shrink-0">
                    {formatINR(c.creditBalance)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Quick Business Insight (gemini-helium) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Business Summary Question (Tamil / English)
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Ask about pending credit collection priorities, sales trends, or daily reorder suggestions.
        </p>
        <form onSubmit={handleAskInsight} className="mt-3 flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={aiQuestion}
            onChange={(e) => setAiQuestion(e.target.value)}
            placeholder="e.g., எந்த வாடிக்கையாளரிடம் முதலில் நிலுவை வசூலிக்க வேண்டும்?"
            className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
          />
          <button
            type="submit"
            disabled={aiLoading || !aiQuestion.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {aiLoading ? 'Analyzing...' : 'Ask'}
          </button>
        </form>
        {aiError && (
          <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
            {aiError}
          </p>
        )}
        {aiAnswer && (
          <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-md text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
            {aiAnswer}
          </div>
        )}
      </div>
    </div>
  );
}
