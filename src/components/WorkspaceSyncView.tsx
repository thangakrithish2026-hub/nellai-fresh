import React, { useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  HardDrive,
  Mail,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import type {
  Customer,
  Payment,
  Product,
  Purchase,
  Sale,
  ShopSettings,
  StaffLoad,
} from '../types';
import { authFetch, getWorkspaceAccessToken } from '../lib/firebase';
import { GOOGLE_APPS_SCRIPT_TEMPLATE } from '../lib/defaultRateSheet';
import { formatINR } from '../lib/exportUtils';
import ConfirmModal from './ConfirmModal';

interface WorkspaceSyncViewProps {
  settings: ShopSettings;
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  purchases: Purchase[];
  payments: Payment[];
  staffLoads: StaffLoad[];
  onRefresh: () => Promise<void>;
  onReconnectGoogle: () => Promise<void>;
}

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  action: () => Promise<void>;
}

interface DriveFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export default function WorkspaceSyncView({
  settings,
  products,
  customers,
  sales,
  purchases,
  payments,
  staffLoads,
  onRefresh,
  onReconnectGoogle,
}: WorkspaceSyncViewProps) {
  const [execUrl, setExecUrl] = useState(settings.sheetsExecUrl || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFile[]>([]);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState(`${settings.businessName} — Daily Report`);
  const [emailBody, setEmailBody] = useState('');

  const ensureToken = async (): Promise<string | null> => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setError('Click "Reconnect Google Account" below to refresh Google Workspace access.');
      return null;
    }
    return token;
  };

  const handleSaveExecUrl = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ ...settings, sheetsExecUrl: execUrl.trim() }),
      });
      if (!res.ok) throw new Error('Unable to save Apps Script URL.');
      await onRefresh();
      setMsg('Apps Script /exec URL saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePushAppsScript = async () => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch('/api/sync-apps-script', {
        method: 'POST',
        body: JSON.stringify({ execUrl: execUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed.');
      setMsg(`Apps Script sync succeeded (HTTP ${data.status}). Check your Sheet tabs now.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const createAndPushGoogleSheet = async () => {
    const token = await ensureToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          properties: { title: `${settings.businessName} — Nellai POS Sync` },
          sheets: [
            { properties: { title: 'Sales' } },
            { properties: { title: 'Customers' } },
            { properties: { title: 'Products' } },
            { properties: { title: 'Purchases' } },
            { properties: { title: 'Payments' } },
            { properties: { title: 'StaffLoads' } },
          ],
        }),
      });
      if (createRes.status === 401) throw new Error('Session expired. Please reconnect Google.');
      const sheet = await createRes.json();
      if (!createRes.ok) throw new Error(sheet.error?.message || 'Could not create spreadsheet.');

      const dataRanges = [
        {
          range: 'Sales!A1',
          values: [
            ['Invoice', 'Date', 'Customer', 'Mode', 'Total', 'Paid', 'Pending'],
            ...sales.map((s) => [s.invoiceNo, s.soldAt.slice(0, 10), s.customerName, s.paymentMode, s.totalAmount, s.paidAmount, s.pendingAmount]),
          ],
        },
        {
          range: 'Customers!A1',
          values: [
            ['Code', 'Name', 'Phone', 'Email', 'Route', 'Balance', 'Limit'],
            ...customers.map((c) => [c.code, c.name, c.phone, c.email, c.routeName, c.creditBalance, c.creditLimit]),
          ],
        },
        {
          range: 'Products!A1',
          values: [
            ['SKU', 'Name', 'TamilName', 'Category', 'PcsPerCrate', 'Wholesale', 'Retail', 'StockPcs'],
            ...products.map((p) => [p.sku, p.name, p.tamilName, p.category, p.piecesPerCrate, p.wholesalePrice, p.retailPrice, p.stockPieces]),
          ],
        },
        {
          range: 'Purchases!A1',
          values: [
            ['Date', 'BillNo', 'Supplier', 'Product', 'Qty', 'Unit', 'TotalCost'],
            ...purchases.map((p) => [p.purchasedAt.slice(0, 10), p.billNo, p.supplierName, p.productName, p.qty, p.unitType, p.totalCost]),
          ],
        },
        {
          range: 'Payments!A1',
          values: [
            ['Date', 'Customer', 'Mode', 'Reference', 'Amount'],
            ...payments.map((p) => [p.paidAt.slice(0, 10), p.customerName, p.paymentMode, p.referenceNo, p.amount]),
          ],
        },
        {
          range: 'StaffLoads!A1',
          values: [
            ['Date', 'Driver', 'Van', 'Route', 'Product', 'LoadQty', 'ReturnQty', 'NetSold', 'NetAmount'],
            ...staffLoads.map((r) => [r.loadDate, r.driverName, r.vanNumber, r.routeName, r.productName, r.loadQty, r.returnQty, r.netSoldQty, r.netAmount]),
          ],
        },
      ];

      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${sheet.spreadsheetId}/values:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: dataRanges }),
        },
      );

      await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...settings,
          defaultSheetId: sheet.spreadsheetId,
          defaultSheetName: sheet.properties?.title || 'Nellai POS Sync',
        }),
      });
      await onRefresh();
      setMsg(`Created Google Sheet "${sheet.properties?.title}" with all 6 tabs populated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sheets error.');
    } finally {
      setBusy(false);
    }
  };

  const createGoogleDocReport = async () => {
    const token = await ensureToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const totalSales = sales.reduce((a, s) => a + s.totalAmount, 0);
      const totalPending = customers.reduce((a, c) => a + c.creditBalance, 0);
      const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: `${settings.businessName} Report (${new Date().toISOString().slice(0, 10)})`,
        }),
      });
      if (createRes.status === 401) throw new Error('Session expired. Please reconnect Google.');
      const doc = await createRes.json();
      if (!createRes.ok) throw new Error(doc.error?.message || 'Could not create Google Doc.');

      const textBody = `${settings.businessName} — Summary Report\nDate: ${new Date().toLocaleString('en-IN')}\n\nProducts: ${products.length}\nCustomers: ${customers.length}\nTotal Invoices: ${sales.length}\nTotal Revenue: ${formatINR(totalSales)}\nTotal Pending Credit: ${formatINR(totalPending)}\n\nTop Pending Balances:\n${customers
        .filter((c) => c.creditBalance > 0)
        .sort((a, b) => b.creditBalance - a.creditBalance)
        .slice(0, 10)
        .map((c) => `- ${c.name} (${c.routeName}): ${formatINR(c.creditBalance)}`)
        .join('\n') || 'None'}\n`;

      await fetch(`https://docs.googleapis.com/v1/documents/${doc.documentId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [{ insertText: { location: { index: 1 }, text: textBody } }],
        }),
      });
      setMsg(`Created Google Doc report "${doc.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Docs error.');
    } finally {
      setBusy(false);
    }
  };

  const backupToDrive = async () => {
    const token = await ensureToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const metadata = {
        name: `nellai-pos-backup-${new Date().toISOString().slice(0, 10)}.json`,
        mimeType: 'application/json',
      };
      const payload = JSON.stringify({ settings, products, customers, sales, purchases, payments, staffLoads }, null, 2);
      const boundary = 'nellai_pos_boundary';
      const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
      const res = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body,
        },
      );
      if (res.status === 401) throw new Error('Session expired. Please reconnect Google.');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || 'Drive upload failed.');
      setMsg(`Uploaded backup "${data.name}" to Google Drive.`);
      await listDriveFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive error.');
    } finally {
      setBusy(false);
    }
  };

  const listDriveFiles = async () => {
    const token = await ensureToken();
    if (!token) return;
    const res = await fetch(
      "https://www.googleapis.com/drive/v3/files?q=name+contains+'nellai-pos-backup'&fields=files(id,name,modifiedTime,webViewLink)",
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (res.ok) {
      const data = await res.json();
      setDriveFiles(data.files ?? []);
    }
  };

  const sendGmailMessage = async () => {
    const token = await ensureToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const rawLines = [
        `To: ${emailTo.trim()}`,
        `Subject: =?utf-8?B?${btoa(unescape(encodeURIComponent(emailSubject)))}?=`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        emailBody,
      ];
      const raw = btoa(unescape(encodeURIComponent(rawLines.join('\r\n'))))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw }),
      });
      if (res.status === 401) throw new Error('Session expired. Please reconnect Google.');
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error?.message || 'Failed to send email.');
      }
      setMsg(`Email sent to ${emailTo.trim()}.`);
      setEmailTo('');
      setEmailBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gmail error.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Google Workspace Sync</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Direct integration for Google Sheets, Google Docs, Google Drive, Gmail, and Apps Script /exec sync.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onReconnectGoogle()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Reconnect Google Account
        </button>
      </div>

      {error && <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">{error}</div>}
      {msg && <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Google Sheets */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-nellai-blue" />
            <h2 className="font-display text-base font-semibold text-slate-900">Google Sheets Sync</h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Create a live Google Sheet containing all 6 tabs (Sales, Customers, Products, Purchases, Payments, StaffLoads).
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setConfirmState({
                title: 'Create & Push Google Sheet?',
                description:
                  'This will create a new spreadsheet in your Google Drive and populate Sales, Customers, Products, Purchases, Payments, and StaffLoads tabs.',
                confirmLabel: 'Create Sheet',
                action: createAndPushGoogleSheet,
              })
            }
            className="px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
          >
            Create &amp; Push All Tabs
          </button>

          {settings.defaultSheetId && (
            <p className="text-xs text-slate-600">
              Latest sheet:{' '}
              <a
                href={`https://docs.google.com/spreadsheets/d/${settings.defaultSheetId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-nellai-blue underline inline-flex items-center gap-1"
              >
                {settings.defaultSheetName || settings.defaultSheetId}
                <ExternalLink className="w-3 h-3" />
              </a>
            </p>
          )}

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Apps Script Web App URL (/exec)
              <input
                type="url"
                value={execUrl}
                onChange={(e) => setExecUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="mt-1 w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveExecUrl()}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Save URL
              </button>
              <button
                type="button"
                disabled={busy || !execUrl.trim()}
                onClick={() =>
                  setConfirmState({
                    title: 'Push All Data to Apps Script URL?',
                    description: `Send all ${sales.length} sales, ${customers.length} customers, and ${products.length} products to your configured /exec endpoint?`,
                    confirmLabel: 'Push All Now',
                    action: handlePushAppsScript,
                  })
                }
                className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
              >
                Push All Now
              </button>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Troubleshooting: Set Who has access to <strong>Anyone</strong>, create a <strong>New version</strong> deployment after editing Code.gs, and remember empty tabs only populate once a row exists.
            </p>
            <details className="text-[11px] text-slate-600">
              <summary className="cursor-pointer font-medium text-nellai-blue">View Code.gs snippet</summary>
              <pre className="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded overflow-x-auto text-[10px] font-mono">
                {GOOGLE_APPS_SCRIPT_TEMPLATE}
              </pre>
            </details>
          </div>
        </div>

        {/* Google Docs + Drive */}
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <FileText className="w-5 h-5 text-nellai-blue" />
              <h2 className="font-display text-base font-semibold text-slate-900">Google Docs Report</h2>
            </div>
            <p className="text-xs text-slate-600">
              Generate a shareable daily business summary and top overdue balances directly in Google Docs.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setConfirmState({
                  title: 'Create Google Doc Report?',
                  description: 'A new summary document will be created in your Google Docs account.',
                  confirmLabel: 'Create Doc',
                  action: createGoogleDocReport,
                })
              }
              className="px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
            >
              Create Summary Doc
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <HardDrive className="w-5 h-5 text-nellai-blue" />
              <h2 className="font-display text-base font-semibold text-slate-900">Google Drive Backups</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setConfirmState({
                    title: 'Upload Backup to Google Drive?',
                    description: 'This saves a JSON backup of your settings, products, customers, sales, purchases, payments, and van loads to Drive.',
                    confirmLabel: 'Save Backup',
                    action: backupToDrive,
                  })
                }
                className="px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
              >
                Save JSON Backup
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void listDriveFiles()}
                className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Refresh List
              </button>
            </div>
            {driveFiles.length > 0 && (
              <div className="divide-y divide-slate-100 text-xs pt-2">
                {driveFiles.map((f) => (
                  <div key={f.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="truncate font-mono">{f.name}</span>
                    {f.webViewLink && (
                      <a
                        href={f.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-nellai-blue underline shrink-0"
                      >
                        Open
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Gmail Sender */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <Mail className="w-5 h-5 text-nellai-blue" />
          <h2 className="font-display text-base font-semibold text-slate-900">Send Email via Gmail</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            type="email"
            placeholder="Recipient email"
            value={emailTo}
            onChange={(e) => setEmailTo(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <input
            type="text"
            placeholder="Subject"
            value={emailSubject}
            onChange={(e) => setEmailSubject(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <textarea
          rows={3}
          placeholder="Message body (invoice details or credit balance reminder)..."
          value={emailBody}
          onChange={(e) => setEmailBody(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
        />
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy || !emailTo.trim() || !emailBody.trim()}
            onClick={() =>
              setConfirmState({
                title: 'Send Gmail Message?',
                description: `Send email "${emailSubject}" to ${emailTo.trim()}?`,
                confirmLabel: 'Send Email',
                action: sendGmailMessage,
              })
            }
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
          >
            Send via Gmail
          </button>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Confirm'}
        busy={busy}
        onConfirm={async () => {
          const fn = confirmState?.action;
          setConfirmState(null);
          if (fn) await fn();
        }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}
