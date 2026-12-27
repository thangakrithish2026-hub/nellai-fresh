import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Printer, Trash2 } from 'lucide-react';
import type { Customer, Product, Sale, SaleLineItem, ShopSettings } from '../types';
import { authFetch } from '../lib/firebase';
import { formatINR } from '../lib/exportUtils';
import { getProductImageUrl } from '../lib/defaultRateSheet';

interface PosBillViewProps {
  products: Product[];
  customers: Customer[];
  settings: ShopSettings;
  onSaleCreated: (sale: Sale) => void;
  onOpenPrint: (sale: Sale) => void;
}

export default function PosBillView({
  products,
  customers,
  settings,
  onSaleCreated,
  onOpenPrint,
}: PosBillViewProps) {
  const [priceTier, setPriceTier] = useState<'wholesale' | 'retail'>('wholesale');
  const [unitType, setUnitType] = useState<'pieces' | 'crates'>('crates');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customCustomerName, setCustomCustomerName] = useState('');
  const [customCustomerPhone, setCustomCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'upi' | 'credit' | 'mixed'>('cash');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [discountInput, setDiscountInput] = useState('0');
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<SaleLineItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedCustomer = useMemo(
    () => customers.find((c) => String(c.id) === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        p.active &&
        (!q ||
          p.name.toLowerCase().includes(q) ||
          p.tamilName.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)),
    );
  }, [products, search]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.amount, 0),
    [cart],
  );
  const discount = Math.max(0, Number(discountInput) || 0);
  const totalAmount = Math.max(0, subtotal - discount);
  const paidAmount =
    paymentMode === 'credit'
      ? 0
      : paymentMode === 'mixed'
        ? Math.min(totalAmount, Math.max(0, Number(paidAmountInput) || 0))
        : totalAmount;
  const pendingAmount = Math.max(0, totalAmount - paidAmount);

  const effectiveLimit = selectedCustomer?.creditLimit ?? settings.creditLimit ?? 5000;
  const projectedBalance = (selectedCustomer?.creditBalance ?? 0) + pendingAmount;
  const isOverCreditLimit =
    Boolean(selectedCustomer || pendingAmount > 0) && projectedBalance > effectiveLimit;

  const getRate = (p: Product, tier: 'wholesale' | 'retail', unit: 'pieces' | 'crates') => {
    const perPiece = tier === 'wholesale' ? p.wholesalePrice : p.retailPrice;
    return unit === 'crates' ? perPiece * Math.max(1, p.piecesPerCrate) : perPiece;
  };

  const addToCart = (p: Product) => {
    const rate = getRate(p, priceTier, unitType);
    const piecesPerCrate = Math.max(1, p.piecesPerCrate);
    setCart((prev) => {
      const idx = prev.findIndex(
        (i) => i.productId === p.id && i.unitType === unitType,
      );
      if (idx >= 0) {
        const next = [...prev];
        const qty = next[idx].qty + 1;
        next[idx] = {
          ...next[idx],
          qty,
          rate,
          totalPieces: unitType === 'crates' ? qty * piecesPerCrate : qty,
          amount: qty * rate,
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: p.id,
          name: p.name,
          tamilName: p.tamilName,
          unitType,
          piecesPerCrate,
          qty: 1,
          totalPieces: unitType === 'crates' ? piecesPerCrate : 1,
          rate,
          amount: rate,
        },
      ];
    });
  };

  const updateCartItem = (index: number, patch: Partial<SaleLineItem>) => {
    setCart((prev) => {
      const next = [...prev];
      const item = { ...next[index], ...patch };
      const p = products.find((prod) => prod.id === item.productId);
      if (patch.unitType && p) {
        item.rate = getRate(p, priceTier, patch.unitType);
      }
      item.qty = Math.max(0.5, Number(item.qty) || 0);
      item.rate = Math.max(0, Number(item.rate) || 0);
      item.totalPieces =
        item.unitType === 'crates' ? item.qty * item.piecesPerCrate : item.qty;
      item.amount = item.qty * item.rate;
      next[index] = item;
      return next;
    });
  };

  const handleTierSwitch = (tier: 'wholesale' | 'retail') => {
    setPriceTier(tier);
    setCart((prev) =>
      prev.map((item) => {
        const p = products.find((prod) => prod.id === item.productId);
        if (!p) return item;
        const rate = getRate(p, tier, item.unitType);
        return { ...item, rate, amount: item.qty * rate };
      }),
    );
  };

  const handleSaveBill = async (andPrint: boolean) => {
    if (cart.length === 0) {
      setError('Add at least one product to the bill.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomer ? selectedCustomer.id : null,
          customerName:
            selectedCustomer?.name || customCustomerName.trim() || 'Walk-in Customer',
          customerPhone: selectedCustomer?.phone || customCustomerPhone.trim() || '',
          priceTier,
          paymentMode,
          paidAmount,
          discount,
          notes,
          items: cart,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save bill.');
      onSaleCreated(data);
      setCart([]);
      setDiscountInput('0');
      setPaidAmountInput('');
      setNotes('');
      setSuccessMsg(`Saved ${data.invoiceNo} — ${formatINR(data.totalAmount)}`);
      if (andPrint) onOpenPrint(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bill.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Quick Bill (POS)</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Fast billing with Wholesale/Retail rates, Pieces/Crates toggle, and credit limit alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => handleTierSwitch('wholesale')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                priceTier === 'wholesale'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Wholesale
            </button>
            <button
              type="button"
              onClick={() => handleTierSwitch('retail')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                priceTier === 'retail'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Retail
            </button>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setUnitType('crates')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                unitType === 'crates'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Crates
            </button>
            <button
              type="button"
              onClick={() => setUnitType('pieces')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                unitType === 'pieces'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pieces
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Product Selector */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products (name, Tamil name, SKU)..."
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
            />
          </div>

          {filteredProducts.length === 0 ? (
            <div className="py-14 text-center border border-dashed border-slate-200 rounded-md">
              <p className="text-sm font-medium text-slate-700">No products found</p>
              <p className="text-xs text-slate-500 mt-1">
                Go to Admin → Reset Price List to load the 10 core dairy products, or add products in the Products tab.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 max-h-[600px] overflow-y-auto pr-1">
              {filteredProducts.map((p) => {
                const rate = getRate(p, priceTier, unitType);
                const imgUrl = getProductImageUrl(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addToCart(p)}
                    className="text-left p-3 border border-slate-200 rounded-lg hover:border-nellai-blue hover:bg-blue-50/40 transition-colors flex flex-col justify-between bg-white shadow-sm"
                  >
                    <div className="w-full h-24 bg-white border border-slate-100 rounded-md flex items-center justify-center p-1.5 mb-2.5 overflow-hidden">
                      <img
                        src={imgUrl}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 leading-snug">
                        {p.name}
                      </p>
                      {p.tamilName && (
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">{p.tamilName}</p>
                      )}
                    </div>
                    <div className="mt-2.5 flex items-end justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-bold text-nellai-blue tabular-nums">
                          {formatINR(rate)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          per {unitType === 'crates' ? `crate (${p.piecesPerCrate})` : p.unitLabel}
                        </p>
                      </div>
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded bg-nellai-blue text-white shrink-0">
                        <Plus className="w-4 h-4" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Cart & Checkout */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Select Customer</span>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-nellai-blue/30"
              >
                <option value="">Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} {c.creditBalance > 0 ? `(Due ${formatINR(c.creditBalance)})` : ''}
                  </option>
                ))}
              </select>
            </label>

            {!selectedCustomer && (
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={customCustomerName}
                  onChange={(e) => setCustomCustomerName(e.target.value)}
                  placeholder="Customer name"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <input
                  type="text"
                  value={customCustomerPhone}
                  onChange={(e) => setCustomCustomerPhone(e.target.value)}
                  placeholder="Phone number"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            )}

            {isOverCreditLimit && (
              <div className="flex items-start gap-2.5 p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-900">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Credit Limit Alert ({formatINR(effectiveLimit)})</p>
                  <p className="mt-0.5 tabular-nums">
                    Projected balance: {formatINR(projectedBalance)} (Current due:{' '}
                    {formatINR(selectedCustomer?.creditBalance ?? 0)} + This bill due:{' '}
                    {formatINR(pendingAmount)}).
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="border-t border-b border-slate-200 py-3 max-h-64 overflow-y-auto space-y-2.5">
            {cart.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">
                Tap products on the left to build a bill.
              </p>
            ) : (
              cart.map((item, idx) => (
                <div key={`${item.productId}-${item.unitType}`} className="flex flex-col gap-1.5 pb-2.5 border-b border-slate-100 last:border-b-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={getProductImageUrl({ name: item.name })}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 object-contain bg-white border border-slate-200 rounded p-0.5 shrink-0"
                      />
                      <p className="text-xs font-semibold text-slate-900 truncate">{item.name}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600 p-1 shrink-0"
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={item.qty}
                      onChange={(e) =>
                        updateCartItem(idx, { qty: Number(e.target.value) })
                      }
                      className="col-span-3 px-2 py-1 text-xs font-mono border border-slate-300 rounded tabular-nums"
                    />
                    <select
                      value={item.unitType}
                      onChange={(e) =>
                        updateCartItem(idx, {
                          unitType: e.target.value === 'crates' ? 'crates' : 'pieces',
                        })
                      }
                      className="col-span-3 px-1.5 py-1 text-xs border border-slate-300 rounded bg-white"
                    >
                      <option value="crates">Crate</option>
                      <option value="pieces">Pcs</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={item.rate}
                      onChange={(e) =>
                        updateCartItem(idx, { rate: Number(e.target.value) })
                      }
                      className="col-span-3 px-2 py-1 text-xs font-mono border border-slate-300 rounded tabular-nums"
                    />
                    <span className="col-span-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatINR(item.amount)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Payment Controls */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Discount (₹)</span>
              <input
                type="number"
                min="0"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                className="mt-1 w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Payment Mode</span>
              <select
                value={paymentMode}
                onChange={(e) =>
                  setPaymentMode(
                    e.target.value as 'cash' | 'upi' | 'credit' | 'mixed',
                  )
                }
                className="mt-1 w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="credit">Credit (Pending)</option>
                <option value="mixed">Mixed (Partial)</option>
              </select>
            </label>
          </div>

          {paymentMode === 'mixed' && (
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Paid Now (₹)</span>
              <input
                type="number"
                min="0"
                max={totalAmount}
                value={paidAmountInput}
                onChange={(e) => setPaidAmountInput(e.target.value)}
                placeholder="0"
                className="mt-1 w-full px-3 py-1.5 text-sm font-mono border border-slate-300 rounded-md tabular-nums"
              />
            </label>
          )}

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Bill note (optional)"
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />

          {/* Totals */}
          <div className="space-y-1 text-sm border-t border-slate-200 pt-3">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatINR(subtotal)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatINR(totalAmount)}</span>
            </div>
            <div className="flex justify-between text-xs text-emerald-700">
              <span>Paid</span>
              <span className="font-mono tabular-nums">{formatINR(paidAmount)}</span>
            </div>
            {pendingAmount > 0 && (
              <div className="flex justify-between text-xs font-semibold text-red-700">
                <span>Pending Balance</span>
                <span className="font-mono tabular-nums">{formatINR(pendingAmount)}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={saving || cart.length === 0}
              onClick={() => handleSaveBill(false)}
              className="px-4 py-2.5 text-sm font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Bill'}
            </button>
            <button
              type="button"
              disabled={saving || cart.length === 0}
              onClick={() => handleSaveBill(true)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Save &amp; Print
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
