import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  Users,
  Package,
  History,
  ShoppingCart,
  Truck,
  Wallet,
  MapPin,
  Languages,
  FileSpreadsheet,
  Settings,
  LogOut,
  Menu,
  X,
  Store,
} from 'lucide-react';
import type {
  AppTab,
  BootstrapData,
  Customer,
  Sale,
} from './types';
import {
  authFetch,
  getWorkspaceAccessToken,
  initAuth,
  logOut,
  signInWithGoogle,
} from './lib/firebase';
import { formatINR } from './lib/exportUtils';
import SignedOutLanding from './components/SignedOutLanding';
import DashboardView from './components/DashboardView';
import PosBillView from './components/PosBillView';
import CustomersView from './components/CustomersView';
import ProductsView from './components/ProductsView';
import SalesHistoryView from './components/SalesHistoryView';
import PurchasesView from './components/PurchasesView';
import StaffLoadView from './components/StaffLoadView';
import PaymentsView from './components/PaymentsView';
import DeliveryMapView from './components/DeliveryMapView';
import LiveTranslateView from './components/LiveTranslateView';
import WorkspaceSyncView from './components/WorkspaceSyncView';
import AdminView from './components/AdminView';
import ShopCatalogView from './components/ShopCatalogView';
import PrintModal from './components/PrintModal';
import ConfirmModal from './components/ConfirmModal';

const NAV_ITEMS: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'pos', label: 'Quick Bill', icon: Receipt },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'sales', label: 'Sale History', icon: History },
  { id: 'purchases', label: 'Purchases', icon: ShoppingCart },
  { id: 'staff', label: 'Staff Load', icon: Truck },
  { id: 'payments', label: 'Payments', icon: Wallet },
  { id: 'map', label: 'Route Map', icon: MapPin },
  { id: 'translate', label: 'Live Translate', icon: Languages },
  { id: 'workspace', label: 'Google Sync', icon: FileSpreadsheet },
  { id: 'admin', label: 'Admin', icon: Settings },
  { id: 'shops', label: 'Shop Orders', icon: Store },
];

interface WorkspaceConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  action: () => Promise<void>;
}

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [printSale, setPrintSale] = useState<Sale | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [workspaceConfirm, setWorkspaceConfirm] = useState<WorkspaceConfirm | null>(null);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);

  // Listen for Google Maps Demo Key quota / auth events
  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const res = await authFetch('/api/bootstrap');
      if (res.status === 401) {
        setNeedsAuth(true);
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to load POS data.');
      setNeedsAuth(false);
      setData(json);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load POS data.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth((user) => {
      if (user) {
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void loadWorkspaceData();
      } else {
        setData(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    });
    return unsubscribe;
  }, [loadWorkspaceData]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      await signInWithGoogle();
      setNeedsAuth(false);
      await loadWorkspaceData();
    } catch (err) {
      console.error('Login failed:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logOut();
    setData(null);
    setActiveTab('dashboard');
    setNeedsAuth(true);
  };

  const sendRawGmail = async (to: string, subject: string, body: string) => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setWorkspaceNotice('Reconnect Google Account in Google Sync to send emails.');
      return;
    }
    setWorkspaceBusy(true);
    setWorkspaceNotice(null);
    try {
      const rawLines = [
        `To: ${to}`,
        `Subject: =?utf-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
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
      if (!res.ok) throw new Error('Gmail send failed.');
      setWorkspaceNotice(`Email sent to ${to}.`);
    } catch (err) {
      setWorkspaceNotice(err instanceof Error ? err.message : 'Unable to send email.');
    } finally {
      setWorkspaceBusy(false);
    }
  };

  const handleSendCustomerReminder = (customer: Customer) => {
    if (!customer.email || !data) return;
    const subject = `Payment Reminder — ${data.settings.businessName}`;
    const body = `Vanakkam ${customer.name},\n\nThis is a gentle reminder regarding your pending balance of ${formatINR(customer.creditBalance)} with ${data.settings.businessName}.\n\nThank you for your business.\n${data.settings.phone ? `Phone: ${data.settings.phone}` : ''}`;
    setWorkspaceConfirm({
      title: 'Send Payment Reminder Email?',
      description: `Send reminder for ${formatINR(customer.creditBalance)} to ${customer.name} (${customer.email}) via Gmail?`,
      confirmLabel: 'Send Email',
      action: () => sendRawGmail(customer.email, subject, body),
    });
  };

  const handleEmailInvoice = (sale: Sale) => {
    if (!data) return;
    const cust = data.customers.find((c) => c.id === sale.customerId);
    const to = cust?.email;
    if (!to) {
      setWorkspaceNotice('This customer does not have an email address saved.');
      return;
    }
    const itemsText = sale.itemsJson
      .map((i) => `- ${i.name}: ${i.qty} ${i.unitType} x ${formatINR(i.rate)} = ${formatINR(i.amount)}`)
      .join('\n');
    const body = `Invoice: ${sale.invoiceNo}\nDate: ${new Date(sale.soldAt).toLocaleString('en-IN')}\nCustomer: ${sale.customerName}\n\n${itemsText}\n\nTotal: ${formatINR(sale.totalAmount)}\nPaid: ${formatINR(sale.paidAmount)}\nPending: ${formatINR(sale.pendingAmount)}\n\nThank you,\n${data.settings.businessName}`;
    setWorkspaceConfirm({
      title: 'Email Invoice via Gmail?',
      description: `Send invoice ${sale.invoiceNo} (${formatINR(sale.totalAmount)}) to ${to}?`,
      confirmLabel: 'Send Invoice',
      action: () => sendRawGmail(to, `Invoice ${sale.invoiceNo} — ${data.settings.businessName}`, body),
    });
  };

  const handleExportInvoiceDoc = (sale: Sale) => {
    if (!data) return;
    setWorkspaceConfirm({
      title: 'Create Google Doc for Invoice?',
      description: `Save invoice ${sale.invoiceNo} as a new document in Google Docs?`,
      confirmLabel: 'Create Doc',
      action: async () => {
        const token = getWorkspaceAccessToken();
        if (!token) {
          setWorkspaceNotice('Reconnect Google Account in Google Sync to create Google Docs.');
          return;
        }
        setWorkspaceBusy(true);
        try {
          const createRes = await fetch('https://docs.googleapis.com/v1/documents', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ title: `${sale.invoiceNo} — ${sale.customerName}` }),
          });
          const doc = await createRes.json();
          if (!createRes.ok) throw new Error(doc.error?.message || 'Could not create doc.');
          const text = `${data.settings.businessName}\nInvoice: ${sale.invoiceNo}\nDate: ${new Date(sale.soldAt).toLocaleString('en-IN')}\nCustomer: ${sale.customerName}\nMode: ${sale.paymentMode}\n\n${sale.itemsJson
            .map((i) => `${i.name} — ${i.qty} ${i.unitType} x ${formatINR(i.rate)} = ${formatINR(i.amount)}`)
            .join('\n')}\n\nTotal: ${formatINR(sale.totalAmount)}\nPaid: ${formatINR(sale.paidAmount)}\nPending: ${formatINR(sale.pendingAmount)}\n`;
          await fetch(`https://docs.googleapis.com/v1/documents/${doc.documentId}:batchUpdate`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              requests: [{ insertText: { location: { index: 1 }, text } }],
            }),
          });
          setWorkspaceNotice(`Saved invoice ${sale.invoiceNo} to Google Docs.`);
        } catch (err) {
          setWorkspaceNotice(err instanceof Error ? err.message : 'Google Docs error.');
        } finally {
          setWorkspaceBusy(false);
        }
      },
    });
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-nellai-blue border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-3 text-sm text-slate-600">Loading Nellai Fresh Dairy...</p>
        </div>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <SignedOutLanding
        onSignIn={handleLogin}
        onPhoneAuthenticated={async () => {
          setNeedsAuth(false);
          setActiveTab('dashboard');
          await loadWorkspaceData();
        }}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  const isAdmin = data?.user.role === 'admin';
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => (item.id !== 'admin' && item.id !== 'workspace') || isAdmin,
  );
  const currentTab: AppTab =
    !isAdmin && (activeTab === 'admin' || activeTab === 'workspace') ? 'dashboard' : activeTab;
  const activeNavLabel = visibleNavItems.find((n) => n.id === currentTab)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Google Maps Demo Key Quota Banner */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-white border-r border-slate-200 no-print">
          <div className="h-16 px-4 flex items-center gap-2.5 bg-nellai-blue border-b-2 border-nellai-gold">
            <img
              src={
                data?.settings.logoDataUrl || '/assets/aistudio/image_67dba9b6.png'
              }
              alt="Nellai Fresh Dairy"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover bg-white border-2 border-nellai-gold shrink-0"
            />
            <div className="min-w-0 leading-tight">
              <span className="font-display text-sm font-bold tracking-wide text-nellai-gold block truncate">
                NELLAI FRESH
              </span>
              <span className="text-[10px] font-semibold tracking-wider text-blue-100 block truncate">
                DAIRY · POS
              </span>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-nellai-blue text-white shadow-sm'
                      : 'text-slate-600 hover:bg-blue-50 hover:text-nellai-blue'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-3 border-t border-slate-200">
            <p className="px-2 text-xs text-slate-700 font-medium truncate">
              {data?.user.phone || data?.user.email}
            </p>
            <p className="px-2 text-[10px] font-semibold tracking-wider uppercase text-nellai-blue mt-0.5">
              {isAdmin ? 'Admin · Full Access' : 'Staff Account'}
            </p>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-1.5 w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex no-print">
            <div
              className="fixed inset-0 bg-slate-900/50"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative w-64 max-w-[82vw] bg-white h-full flex flex-col border-r border-slate-200 shadow-xl">
              <div className="h-14 px-4 flex items-center justify-between bg-nellai-blue border-b-2 border-nellai-gold">
                <div className="flex items-center gap-2 min-w-0">
                  <img
                    src={data?.settings.logoDataUrl || '/assets/aistudio/image_67dba9b6.png'}
                    alt="Nellai Fresh Dairy"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover bg-white border-2 border-nellai-gold shrink-0"
                  />
                  <span className="font-display text-sm font-bold tracking-wide text-nellai-gold truncate">
                    NELLAI FRESH DAIRY
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-blue-100 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = currentTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md whitespace-nowrap ${
                        active ? 'bg-nellai-blue text-white' : 'text-slate-700'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-slate-200">
                <p className="px-2 text-xs text-slate-700 font-medium truncate">
                  {data?.user.phone || data?.user.email}
                </p>
                <p className="px-2 text-[10px] font-semibold tracking-wider uppercase text-nellai-blue mt-0.5 mb-1.5">
                  {isAdmin ? 'Admin · Full Access' : 'Staff Account'}
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 lg:h-16 px-4 lg:px-8 bg-white border-b border-slate-200 flex items-center justify-between gap-4 no-print sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-display font-semibold text-slate-500 hidden sm:inline truncate">
                  {data?.settings.businessName || 'Nellai Fresh Dairy'}
                </span>
                <span className="text-slate-300 hidden sm:inline">/</span>
                <span className="font-display font-semibold text-slate-900 truncate">
                  {activeNavLabel}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('pos')}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark whitespace-nowrap border-b-2 border-nellai-gold"
              >
                Quick Bill
              </button>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
            {workspaceNotice && (
              <div className="mb-4 p-3 rounded-md bg-slate-100 border border-slate-200 text-xs text-slate-800 flex items-center justify-between gap-3 no-print">
                <span>{workspaceNotice}</span>
                <button
                  type="button"
                  onClick={() => setWorkspaceNotice(null)}
                  className="text-slate-500 hover:text-slate-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {dataError && (
              <div className="mb-4 p-4 rounded-md bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-3">
                <span>{dataError}</span>
                <button
                  type="button"
                  onClick={() => void loadWorkspaceData()}
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-red-300 rounded hover:bg-red-50"
                >
                  Retry
                </button>
              </div>
            )}

            {loadingData && !data ? (
              <div className="space-y-4">
                <div className="h-8 w-48 bg-slate-200 rounded animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-28 bg-slate-200 rounded-lg animate-pulse" />
                  ))}
                </div>
              </div>
            ) : data ? (
              <>
                {currentTab === 'dashboard' && (
                  <DashboardView
                    products={data.products}
                    customers={data.customers}
                    sales={data.sales}
                    settings={data.settings}
                    onNavigate={setActiveTab}
                  />
                )}
                {currentTab === 'pos' && (
                  <PosBillView
                    products={data.products}
                    customers={data.customers}
                    settings={data.settings}
                    onSaleCreated={() => {
                      void loadWorkspaceData();
                    }}
                    onOpenPrint={(sale) => setPrintSale(sale)}
                  />
                )}
                {currentTab === 'customers' && (
                  <CustomersView
                    customers={data.customers}
                    settings={data.settings}
                    isAdmin={isAdmin}
                    onRefresh={loadWorkspaceData}
                    onSendReminder={handleSendCustomerReminder}
                  />
                )}
                {currentTab === 'products' && (
                  <ProductsView
                    products={data.products}
                    settings={data.settings}
                    isAdmin={isAdmin}
                    onRefresh={loadWorkspaceData}
                  />
                )}
                {currentTab === 'sales' && (
                  <SalesHistoryView
                    sales={data.sales}
                    settings={data.settings}
                    isAdmin={isAdmin}
                    onRefresh={loadWorkspaceData}
                    onOpenPrint={(sale) => setPrintSale(sale)}
                  />
                )}
                {currentTab === 'purchases' && (
                  <PurchasesView
                    products={data.products}
                    purchases={data.purchases}
                    settings={data.settings}
                    isAdmin={isAdmin}
                    onRefresh={loadWorkspaceData}
                  />
                )}
                {currentTab === 'staff' && (
                  <StaffLoadView
                    products={data.products}
                    staffLoads={data.staffLoads}
                    settings={data.settings}
                    isAdmin={isAdmin}
                    onRefresh={loadWorkspaceData}
                  />
                )}
                {currentTab === 'payments' && (
                  <PaymentsView
                    customers={data.customers}
                    payments={data.payments}
                    settings={data.settings}
                    onRefresh={loadWorkspaceData}
                    onSendReminder={handleSendCustomerReminder}
                  />
                )}
                {currentTab === 'map' && (
                  <DeliveryMapView
                    customers={data.customers}
                    staffLoads={data.staffLoads}
                    sales={data.sales}
                    settings={data.settings}
                    onRefresh={loadWorkspaceData}
                  />
                )}
                {currentTab === 'translate' && <LiveTranslateView />}
                {currentTab === 'workspace' && isAdmin && (
                  <WorkspaceSyncView
                    settings={data.settings}
                    products={data.products}
                    customers={data.customers}
                    sales={data.sales}
                    purchases={data.purchases}
                    payments={data.payments}
                    staffLoads={data.staffLoads}
                    onRefresh={loadWorkspaceData}
                    onReconnectGoogle={handleLogin}
                  />
                )}
                {currentTab === 'admin' && isAdmin && (
                  <AdminView
                    user={data.user}
                    settings={data.settings}
                    products={data.products}
                    customers={data.customers}
                    sales={data.sales}
                    payments={data.payments}
                    purchases={data.purchases}
                    staffLoads={data.staffLoads}
                    onRefresh={loadWorkspaceData}
                  />
                )}
                {currentTab === 'shops' && (
                  <ShopCatalogView
                    products={data.products}
                    customers={data.customers}
                    shopProfiles={data.shopProfiles ?? []}
                    shopOrders={data.shopOrders ?? []}
                    settings={data.settings}
                    isAdmin={isAdmin}
                    onRefresh={loadWorkspaceData}
                  />
                )}
              </>
            ) : null}
          </main>
        </div>
      </div>

      {data && (
        <PrintModal
          sale={printSale}
          settings={data.settings}
          onClose={() => setPrintSale(null)}
          onEmailInvoice={handleEmailInvoice}
          onExportGoogleDoc={handleExportInvoiceDoc}
        />
      )}

      <ConfirmModal
        open={Boolean(workspaceConfirm)}
        title={workspaceConfirm?.title ?? ''}
        description={workspaceConfirm?.description ?? ''}
        confirmLabel={workspaceConfirm?.confirmLabel ?? 'Confirm'}
        busy={workspaceBusy}
        onConfirm={async () => {
          const fn = workspaceConfirm?.action;
          setWorkspaceConfirm(null);
          if (fn) await fn();
        }}
        onCancel={() => setWorkspaceConfirm(null)}
      />
    </div>
  );
}
