import React, { useState } from 'react';
import { Printer, X, FileText, Mail } from 'lucide-react';
import type { Sale, ShopSettings } from '../types';
import { formatINR } from '../lib/exportUtils';
import {
  OFFICIAL_BANK_DETAILS,
  OFFICIAL_BILL_HEADER_URL,
  getProductImageUrl,
} from '../lib/defaultRateSheet';

interface PrintModalProps {
  sale: Sale | null;
  settings: ShopSettings;
  onClose: () => void;
  onEmailInvoice?: (sale: Sale) => void;
  onExportGoogleDoc?: (sale: Sale) => void;
}

export default function PrintModal({
  sale,
  settings,
  onClose,
  onEmailInvoice,
  onExportGoogleDoc,
}: PrintModalProps) {
  const [mode, setMode] = useState<'thermal' | 'a4'>('thermal');

  if (!sale) return null;

  const formattedDate = new Date(sale.soldAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50 border-b border-slate-200">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setMode('thermal')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                mode === 'thermal'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              3-Inch Thermal
            </button>
            <button
              type="button"
              onClick={() => setMode('a4')}
              className={`px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                mode === 'a4'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              A4 Invoice
            </button>
          </div>
          <div className="flex items-center gap-2">
            {onExportGoogleDoc && (
              <button
                type="button"
                onClick={() => onExportGoogleDoc(sale)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5" />
                Save Doc
              </button>
            )}
            {onEmailInvoice && (
              <button
                type="button"
                onClick={() => onEmailInvoice(sale)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" />
                Email
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Preview Area */}
        <div className="flex-1 overflow-y-auto bg-slate-100 p-6 flex justify-center">
          {mode === 'thermal' ? (
            <div className="print-area print-thermal w-[302px] bg-white border border-nellai-blue/30 font-mono text-[11px] text-slate-900 leading-snug overflow-hidden rounded-sm">
              {/* Official Royal Blue & Gold Bill Heading Banner */}
              <img
                src={OFFICIAL_BILL_HEADER_URL}
                alt="Nellai Fresh Dairy — Pure & Natural"
                referrerPolicy="no-referrer"
                className="w-full h-auto block"
              />
              <div className="bg-nellai-blue text-white text-center px-3 py-1.5 border-b-2 border-nellai-gold">
                <div className="font-display font-bold text-xs tracking-wide text-nellai-gold">
                  {settings.businessName.toUpperCase()}
                </div>
                {settings.address && (
                  <div className="text-[9px] text-blue-50 mt-0.5">{settings.address}</div>
                )}
                <div className="text-[9px] text-blue-50">
                  {settings.phone ? `Ph: ${settings.phone}` : ''}
                  {settings.phone && settings.gstin ? ' · ' : ''}
                  {settings.gstin ? `GSTIN: ${settings.gstin}` : ''}
                </div>
              </div>

              <div className="p-3.5">
                <div className="space-y-0.5 text-[10px] border-b border-dashed border-nellai-blue/40 pb-2 mb-2">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Bill:</span>
                    <span className="font-bold text-nellai-blue">{sale.invoiceNo}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Date:</span>
                    <span>{formattedDate}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Customer:</span>
                    <span className="truncate max-w-[160px] font-semibold">{sale.customerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Tier / Mode:</span>
                    <span className="capitalize">
                      {sale.priceTier} · {sale.paymentMode}
                    </span>
                  </div>
                </div>

                <table className="w-full text-[10px] border-b border-dashed border-nellai-blue/40 mb-2">
                  <thead>
                    <tr className="border-b border-nellai-blue/40 text-nellai-blue">
                      <th className="text-left py-1 font-bold">Item</th>
                      <th className="text-right py-1 font-bold">Qty</th>
                      <th className="text-right py-1 font-bold">Rate</th>
                      <th className="text-right py-1 font-bold">Amt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sale.itemsJson.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1 pr-1">{item.name}</td>
                        <td className="text-right tabular-nums py-1">
                          {item.qty}
                          {item.unitType === 'crates' ? 'C' : 'P'}
                        </td>
                        <td className="text-right tabular-nums py-1">{item.rate.toFixed(0)}</td>
                        <td className="text-right tabular-nums py-1 font-medium">{item.amount.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="space-y-0.5 text-[11px]">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatINR(sale.subtotal)}</span>
                  </div>
                  {sale.discount > 0 && (
                    <div className="flex justify-between">
                      <span>Discount</span>
                      <span className="tabular-nums">-{formatINR(sale.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-xs bg-nellai-blue text-white px-2 py-1.5 rounded-sm border-b-2 border-nellai-gold mt-1.5">
                    <span className="text-nellai-gold">TOTAL</span>
                    <span className="tabular-nums">{formatINR(sale.totalAmount)}</span>
                  </div>
                  <div className="flex justify-between text-[10px] pt-1">
                    <span>Paid</span>
                    <span className="tabular-nums">{formatINR(sale.paidAmount)}</span>
                  </div>
                  {sale.pendingAmount > 0 && (
                    <div className="flex justify-between text-[10px] font-bold text-red-700">
                      <span>Pending Balance</span>
                      <span className="tabular-nums">{formatINR(sale.pendingAmount)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2 border-t border-dashed border-nellai-blue/40 text-center space-y-1.5">
                  <div className="text-[9px] font-bold text-nellai-blue uppercase tracking-wide">
                    Bank &amp; UPI Payment Details
                  </div>
                  <img
                    src={settings.upiQrUrl || OFFICIAL_BANK_DETAILS.upiQrUrl}
                    alt="Kotak 811 UPI QR Code"
                    referrerPolicy="no-referrer"
                    className="w-28 h-auto mx-auto rounded border border-slate-200"
                  />
                  <div className="text-[9px] text-slate-800 leading-tight">
                    <div className="font-semibold">
                      {settings.bankAccountHolder || OFFICIAL_BANK_DETAILS.bankAccountHolder}
                    </div>
                    <div>
                      A/c: <span className="font-bold">{settings.bankAccountNo || OFFICIAL_BANK_DETAILS.bankAccountNo}</span>
                    </div>
                    <div>
                      IFSC: <span className="font-bold">{settings.bankIfsc || OFFICIAL_BANK_DETAILS.bankIfsc}</span>
                    </div>
                    <div>{settings.bankBranch || OFFICIAL_BANK_DETAILS.bankBranch}</div>
                    <div className="font-semibold text-nellai-blue mt-0.5">
                      UPI: {settings.upiId || OFFICIAL_BANK_DETAILS.upiId}
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-dashed border-nellai-blue/40 text-center text-[10px] text-nellai-blue font-semibold">
                  Pure &amp; Natural · Thank you for your business!
                </div>
              </div>
            </div>
          ) : (
            <div className="print-area print-a4 w-full max-w-[680px] bg-white border-2 border-nellai-blue text-slate-900 overflow-hidden rounded-sm">
              {/* Official Royal Blue & Gold Bill Heading Banner */}
              <img
                src={OFFICIAL_BILL_HEADER_URL}
                alt="Nellai Fresh Dairy — Pure & Natural"
                referrerPolicy="no-referrer"
                className="w-full h-auto block"
              />
              <div className="bg-nellai-blue text-white px-7 py-3 flex flex-wrap items-center justify-between gap-3 border-b-4 border-nellai-gold">
                <div>
                  <h2 className="font-display text-lg font-bold tracking-wide text-nellai-gold">
                    {settings.businessName.toUpperCase()}
                  </h2>
                  <p className="text-xs text-blue-50 mt-0.5">{settings.address}</p>
                  <p className="text-xs text-blue-50">
                    {settings.phone ? `Phone: ${settings.phone}` : ''}
                    {settings.phone && settings.gstin ? ' · ' : ''}
                    {settings.gstin ? `GSTIN: ${settings.gstin}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-sm font-bold tracking-wider uppercase text-nellai-gold">
                    Invoice
                  </p>
                  <p className="font-mono text-sm font-semibold text-white mt-0.5">
                    {sale.invoiceNo}
                  </p>
                  <p className="text-[11px] text-blue-100 mt-0.5">{formattedDate}</p>
                </div>
              </div>

              <div className="p-7">
                <div className="grid grid-cols-2 gap-4 pb-4 text-xs border-b border-nellai-blue/20">
                  <div>
                    <p className="font-semibold uppercase tracking-wider text-[10px] text-nellai-blue">
                      Bill To
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-1">{sale.customerName}</p>
                    {sale.customerPhone && (
                      <p className="text-slate-600 mt-0.5">{sale.customerPhone}</p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-semibold uppercase tracking-wider text-[10px] text-nellai-blue">
                      Billing Details
                    </p>
                    <p className="text-slate-900 font-medium mt-1 capitalize">
                      Rate Tier: {sale.priceTier}
                    </p>
                    <p className="text-slate-600 capitalize">
                      Payment Mode: {sale.paymentMode}
                    </p>
                  </div>
                </div>

                <table className="w-full mt-5 text-xs border-collapse">
                  <thead>
                    <tr className="bg-nellai-blue text-white">
                      <th className="py-2.5 px-2 text-left font-semibold rounded-tl-sm">#</th>
                      <th className="py-2.5 px-2 text-left font-semibold">Product</th>
                      <th className="py-2.5 px-2 text-right font-semibold">Qty</th>
                      <th className="py-2.5 px-2 text-right font-semibold">Total Pcs</th>
                      <th className="py-2.5 px-2 text-right font-semibold">Rate</th>
                      <th className="py-2.5 px-2 text-right font-semibold rounded-tr-sm">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sale.itemsJson.map((item, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-200 odd:bg-white even:bg-blue-50/40"
                      >
                        <td className="py-2.5 px-2 tabular-nums text-slate-500">{idx + 1}</td>
                        <td className="py-2 px-2">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={getProductImageUrl({ name: item.name })}
                              alt={item.name}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 object-contain bg-white border border-slate-200 rounded p-0.5 shrink-0"
                            />
                            <div>
                              <p className="font-semibold text-slate-900">{item.name}</p>
                              {item.tamilName && (
                                <p className="text-[10px] text-slate-500">{item.tamilName}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {item.qty} {item.unitType}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-slate-600">
                          {item.totalPieces}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {formatINR(item.rate)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-slate-900">
                          {formatINR(item.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="mt-6 flex flex-wrap items-start justify-between gap-5">
                  {/* Bank Account & UPI QR Card */}
                  <div className="flex items-center gap-3.5 p-3 rounded-md border border-nellai-blue/25 bg-blue-50/40 max-w-sm">
                    <img
                      src={settings.upiQrUrl || OFFICIAL_BANK_DETAILS.upiQrUrl}
                      alt="Kotak 811 UPI QR Code"
                      referrerPolicy="no-referrer"
                      className="w-24 h-auto rounded border border-slate-200 bg-white shrink-0"
                    />
                    <div className="text-[11px] leading-relaxed text-slate-800">
                      <p className="font-display text-[11px] font-bold uppercase tracking-wide text-nellai-blue">
                        Bank &amp; UPI Details
                      </p>
                      <p className="font-semibold text-slate-900 mt-0.5">
                        {settings.bankAccountHolder || OFFICIAL_BANK_DETAILS.bankAccountHolder}
                      </p>
                      <p className="text-slate-600">{settings.bankName || OFFICIAL_BANK_DETAILS.bankName}</p>
                      <p className="font-mono">
                        A/c: <span className="font-bold">{settings.bankAccountNo || OFFICIAL_BANK_DETAILS.bankAccountNo}</span>
                      </p>
                      <p className="font-mono">
                        IFSC: <span className="font-bold">{settings.bankIfsc || OFFICIAL_BANK_DETAILS.bankIfsc}</span>
                      </p>
                      <p className="text-[10px] text-slate-600">
                        Branch: {settings.bankBranch || OFFICIAL_BANK_DETAILS.bankBranch}
                      </p>
                      <p className="font-mono font-semibold text-nellai-blue text-[10px]">
                        UPI: {settings.upiId || OFFICIAL_BANK_DETAILS.upiId}
                      </p>
                    </div>
                  </div>

                  <div className="w-64 space-y-1.5 text-xs ml-auto">
                    <div className="flex justify-between px-2">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-mono tabular-nums">{formatINR(sale.subtotal)}</span>
                    </div>
                    {sale.discount > 0 && (
                      <div className="flex justify-between px-2">
                        <span className="text-slate-600">Discount</span>
                        <span className="font-mono tabular-nums">-{formatINR(sale.discount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-bold bg-nellai-blue text-white px-3 py-2 rounded-sm border-b-2 border-nellai-gold">
                      <span className="text-nellai-gold">Grand Total</span>
                      <span className="font-mono tabular-nums">{formatINR(sale.totalAmount)}</span>
                    </div>
                    <div className="flex justify-between px-2 text-emerald-700 font-medium pt-0.5">
                      <span>Paid Amount</span>
                      <span className="font-mono tabular-nums">{formatINR(sale.paidAmount)}</span>
                    </div>
                    {sale.pendingAmount > 0 && (
                      <div className="flex justify-between px-2 text-red-700 font-semibold">
                        <span>Pending Balance</span>
                        <span className="font-mono tabular-nums">{formatINR(sale.pendingAmount)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {sale.notes && (
                  <div className="mt-5 pt-3 border-t border-slate-200 text-xs text-slate-600">
                    Notes: {sale.notes}
                  </div>
                )}

                <div className="mt-9 pt-4 border-t border-nellai-blue/25 flex justify-between text-xs text-slate-600">
                  <span>Receiver Signature</span>
                  <span className="font-semibold text-nellai-blue">
                    Authorized Signatory — {settings.businessName}
                  </span>
                </div>
              </div>
              <div className="bg-nellai-blue h-2 border-t-2 border-nellai-gold" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
