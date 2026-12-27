import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Droplets,
  FileSpreadsheet,
  MapPin,
  Minus,
  Phone,
  Plus,
  Save,
  Search,
  Store,
  Trash2,
} from 'lucide-react';
import type {
  Customer,
  Product,
  ShopOrder,
  ShopProfile,
  ShopSettings,
} from '../types';
import { authFetch } from '../lib/firebase';
import {
  formatLiters,
  getProductImageUrl,
  parseProductVolumeMl,
} from '../lib/defaultRateSheet';
import { exportToExcel, formatINR } from '../lib/exportUtils';
import ConfirmModal from './ConfirmModal';

interface ShopCatalogViewProps {
  products: Product[];
  customers: Customer[];
  shopProfiles: ShopProfile[];
  shopOrders: ShopOrder[];
  settings: ShopSettings;
  isAdmin?: boolean;
  onRefresh: () => Promise<void>;
}

/** Compress uploaded/camera storefront photo in-browser for fast Cloud SQL storage. */
function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxWidth = 1000;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function ShopCatalogView({
  products,
  customers,
  shopProfiles,
  shopOrders,
  settings,
  isAdmin = true,
  onRefresh,
}: ShopCatalogViewProps) {
  const [activeShopId, setActiveShopId] = useState<number | null>(
    shopProfiles[0]?.id ?? null,
  );
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [tickedOnly, setTickedOnly] = useState(false);
  const [priceTier, setPriceTier] = useState<'wholesale' | 'retail'>('wholesale');
  const [orderDate, setOrderDate] = useState(getTodayDateString());
  const [notes, setNotes] = useState('');

  // Per-shop working selections (ticked products & today's quantities)
  const [tickedIds, setTickedIds] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    (shopProfiles[0]?.selectedProductIds ?? []).forEach((id) => {
      initial[id] = true;
    });
    return initial;
  });
  const [qtyMap, setQtyMap] = useState<Record<number, number>>({});

  // Add / Edit Shop Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingShop, setEditingShop] = useState<ShopProfile | null>(null);
  const [shopForm, setShopForm] = useState({
    customerId: '',
    shopName: '',
    phone: '',
    routeName: 'Town Route',
    openHours: '6 AM - 9 PM',
    address: '',
    dailyGoalLiters: '',
    photoDataUrl: '',
  });

  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteShopTarget, setDeleteShopTarget] = useState<ShopProfile | null>(null);
  const [deleteOrderTarget, setDeleteOrderTarget] = useState<ShopOrder | null>(null);

  const heroFileRef = useRef<HTMLInputElement | null>(null);
  const modalFileRef = useRef<HTMLInputElement | null>(null);

  const activeShop = useMemo(
    () => shopProfiles.find((s) => s.id === activeShopId) ?? null,
    [shopProfiles, activeShopId],
  );

  const selectShop = (shop: ShopProfile) => {
    setActiveShopId(shop.id);
    const nextTicked: Record<number, boolean> = {};
    (shop.selectedProductIds ?? []).forEach((id) => {
      nextTicked[id] = true;
    });
    setTickedIds(nextTicked);
    setQtyMap({});
    setTickedOnly(false);
    setCategoryFilter('All');
    setMsg(null);
    setError(null);
  };

  // All-shops daily & cumulative liters summary
  const allShopsSummary = useMemo(() => {
    const today = getTodayDateString();
    const todayLitersAll = shopOrders
      .filter((o) => o.orderDate === today)
      .reduce((a, o) => a + o.totalLiters, 0);
    const totalLitersAll = shopProfiles.reduce((a, s) => a + s.totalLiters, 0);
    return { todayLitersAll, totalLitersAll };
  }, [shopOrders, shopProfiles]);

  // Orders for active shop
  const activeShopOrders = useMemo(
    () =>
      activeShop
        ? shopOrders.filter((o) => o.shopProfileId === activeShop.id)
        : [],
    [shopOrders, activeShop],
  );

  const savedTodayLiters = useMemo(
    () =>
      activeShopOrders
        .filter((o) => o.orderDate === orderDate)
        .reduce((a, o) => a + o.totalLiters, 0),
    [activeShopOrders, orderDate],
  );

  // Categories derived from actual product catalog
  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.category || 'Dairy')));
    return ['All', ...unique];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && (p.category || 'Dairy') !== categoryFilter) {
        return false;
      }
      if (tickedOnly && !tickedIds[p.id]) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.tamilName.toLowerCase().includes(q) &&
        !p.sku.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [products, categoryFilter, tickedOnly, tickedIds, search]);

  // Live selection counters
  const selectionTotals = useMemo(() => {
    let tickedCount = 0;
    let packets = 0;
    let liters = 0;
    let amount = 0;
    products.forEach((p) => {
      if (!tickedIds[p.id]) return;
      tickedCount += 1;
      const qty = Math.max(0, qtyMap[p.id] ?? 0);
      if (qty > 0) {
        const volMl = parseProductVolumeMl(p);
        const rate = priceTier === 'wholesale' ? p.wholesalePrice : p.retailPrice;
        packets += qty;
        liters += (qty * volMl) / 1000;
        amount += qty * rate;
      }
    });
    return {
      tickedCount,
      packets,
      liters: Number(liters.toFixed(3)),
      amount: Number(amount.toFixed(2)),
    };
  }, [products, tickedIds, qtyMap, priceTier]);

  const toggleProductTick = (product: Product) => {
    setTickedIds((prev) => {
      const nextChecked = !prev[product.id];
      if (nextChecked && (qtyMap[product.id] ?? 0) === 0) {
        setQtyMap((qPrev) => ({ ...qPrev, [product.id]: 1 }));
      }
      return { ...prev, [product.id]: nextChecked };
    });
  };

  const adjustQty = (product: Product, delta: number) => {
    setQtyMap((prev) => {
      const current = prev[product.id] ?? 0;
      const next = Math.max(0, current + delta);
      if (next > 0 && !tickedIds[product.id]) {
        setTickedIds((tPrev) => ({ ...tPrev, [product.id]: true }));
      }
      return { ...prev, [product.id]: next };
    });
  };

  const setExactQty = (product: Product, value: number) => {
    const clean = Math.max(0, Math.round(value) || 0);
    setQtyMap((prev) => ({ ...prev, [product.id]: clean }));
    if (clean > 0 && !tickedIds[product.id]) {
      setTickedIds((tPrev) => ({ ...tPrev, [product.id]: true }));
    }
  };

  const openCreateModal = () => {
    setEditingShop(null);
    setShopForm({
      customerId: '',
      shopName: '',
      phone: '',
      routeName: 'Town Route',
      openHours: '6 AM - 9 PM',
      address: '',
      dailyGoalLiters: '',
      photoDataUrl: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (shop: ShopProfile) => {
    setEditingShop(shop);
    setShopForm({
      customerId: shop.customerId ? String(shop.customerId) : '',
      shopName: shop.shopName,
      phone: shop.phone,
      routeName: shop.routeName,
      openHours: shop.openHours,
      address: shop.address,
      dailyGoalLiters: shop.dailyGoalLiters > 0 ? String(shop.dailyGoalLiters) : '',
      photoDataUrl: shop.photoDataUrl,
    });
    setModalOpen(true);
  };

  const handleModalPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    setError(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setShopForm((prev) => ({ ...prev, photoDataUrl: dataUrl }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleQuickHeroPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeShop) return;
    setUploadingPhoto(true);
    setError(null);
    setMsg(null);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      const res = await authFetch(`/api/shop-profiles/${activeShop.id}`, {
        method: 'PUT',
        body: JSON.stringify({ photoDataUrl: dataUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not update photo.');
      await onRefresh();
      setMsg('Shop photo updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload shop photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveShopForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopForm.shopName.trim()) return;
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const endpoint = editingShop
        ? `/api/shop-profiles/${editingShop.id}`
        : '/api/shop-profiles';
      const method = editingShop ? 'PUT' : 'POST';
      const res = await authFetch(endpoint, {
        method,
        body: JSON.stringify({
          customerId: shopForm.customerId ? Number(shopForm.customerId) : null,
          shopName: shopForm.shopName.trim(),
          phone: shopForm.phone.trim(),
          routeName: shopForm.routeName.trim() || 'Town Route',
          openHours: shopForm.openHours.trim() || '6 AM - 9 PM',
          address: shopForm.address.trim(),
          dailyGoalLiters: Number(shopForm.dailyGoalLiters) || 0,
          photoDataUrl: shopForm.photoDataUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save shop.');
      await onRefresh();
      setModalOpen(false);
      if (json?.id) {
        selectShop(json as ShopProfile);
      }
      setMsg(editingShop ? 'Shop profile updated.' : 'New shop profile added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTickedOnly = async () => {
    if (!activeShop) return;
    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const selectedProductIds = Object.keys(tickedIds)
        .filter((k) => tickedIds[Number(k)])
        .map(Number);
      const res = await authFetch(`/api/shop-profiles/${activeShop.id}`, {
        method: 'PUT',
        body: JSON.stringify({ selectedProductIds }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save ticks.');
      await onRefresh();
      setMsg(`Saved ${selectedProductIds.length} requested product(s) for ${activeShop.shopName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save ticks.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTodayOrder = async () => {
    if (!activeShop) return;
    const selectedProductIds = Object.keys(tickedIds)
      .filter((k) => tickedIds[Number(k)])
      .map(Number);
    const items = products
      .filter((p) => tickedIds[p.id] && (qtyMap[p.id] ?? 0) > 0)
      .map((p) => {
        const qty = qtyMap[p.id] ?? 0;
        const volumeMl = parseProductVolumeMl(p);
        const rate = priceTier === 'wholesale' ? p.wholesalePrice : p.retailPrice;
        return {
          productId: p.id,
          name: p.name,
          volumeMl,
          qty,
          rate,
        };
      });

    if (items.length === 0) {
      setError('Tick at least one product and enter quantity greater than 0.');
      return;
    }

    setSaving(true);
    setError(null);
    setMsg(null);
    try {
      const res = await authFetch('/api/shop-orders', {
        method: 'POST',
        body: JSON.stringify({
          shopProfileId: activeShop.id,
          orderDate,
          items,
          notes: notes.trim(),
          selectedProductIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save order.');
      await onRefresh();
      setQtyMap({});
      setNotes('');
      setMsg(
        `Saved ${formatLiters(selectionTotals.liters)} (${selectionTotals.packets} pkt) for ${activeShop.shopName}!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save order.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteShop = async () => {
    if (!deleteShopTarget) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/shop-profiles/${deleteShopTarget.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed.');
      await onRefresh();
      if (activeShopId === deleteShopTarget.id) setActiveShopId(null);
      setDeleteShopTarget(null);
      setMsg('Shop profile removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deleteOrderTarget) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/shop-orders/${deleteOrderTarget.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed.');
      await onRefresh();
      setDeleteOrderTarget(null);
      setMsg('Order removed and total liters adjusted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportHistory = () => {
    if (!activeShop) return;
    const rows = activeShopOrders.map((o) => ({
      Shop: activeShop.shopName,
      Date: o.orderDate,
      Items: o.itemsJson.map((i) => `${i.name} x${i.qty} (${i.liters}L)`).join(', '),
      Packets: o.totalPackets,
      Liters: o.totalLiters,
      Amount: o.totalAmount,
      Notes: o.notes,
    }));
    exportToExcel(
      rows,
      `${activeShop.shopName.replace(/\s+/g, '-').toLowerCase()}-liters.xlsx`,
      'ShopOrders',
    );
  };

  return (
    <div className="space-y-5 pb-28">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Shop Orders &amp; Liters Count
          </h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {shopProfiles.length} shops · Today: {formatLiters(allShopsSummary.todayLitersAll)} · Total Overall: {formatLiters(allShopsSummary.totalLitersAll)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeShop && (
            <button
              type="button"
              onClick={() => setActiveShopId(null)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Shops
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark border-b-2 border-nellai-gold whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Shop Photo
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      {msg && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      {/* SHOP SWITCHER GRID (when no shop selected) */}
      {!activeShop ? (
        <div className="space-y-4">
          {shopProfiles.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center">
              <div className="w-14 h-14 rounded-full bg-blue-50 flex items-center justify-center mx-auto mb-3">
                <Store className="w-7 h-7 text-nellai-blue" />
              </div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Add Your First Customer Shop
              </h2>
              <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                Insert a shop&apos;s storefront photo, tick the milk &amp; curd items they ask for from your stock, and count today&apos;s liters and cumulative total liters automatically.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-nellai-blue rounded-lg hover:bg-nellai-blue-dark border-b-2 border-nellai-gold"
              >
                <Camera className="w-4 h-4" />
                Insert Shop Photo &amp; Start
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {shopProfiles.map((shop) => {
                const today = getTodayDateString();
                const shopTodayL = shopOrders
                  .filter((o) => o.shopProfileId === shop.id && o.orderDate === today)
                  .reduce((a, o) => a + o.totalLiters, 0);
                return (
                  <button
                    key={shop.id}
                    type="button"
                    onClick={() => selectShop(shop)}
                    className="group bg-white border border-slate-200 rounded-xl overflow-hidden text-left hover:border-nellai-blue hover:shadow-md transition-all flex flex-col"
                  >
                    <div className="relative h-40 bg-slate-100 overflow-hidden">
                      {shop.photoDataUrl ? (
                        <img
                          src={shop.photoDataUrl}
                          alt={shop.shopName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-nellai-blue to-nellai-blue-dark text-blue-100">
                          <Store className="w-9 h-9 opacity-80" />
                          <span className="text-xs mt-1 opacity-80">Tap to add shop photo</span>
                        </div>
                      )}
                      <div className="absolute bottom-2 left-2 px-2.5 py-1 rounded-md bg-slate-900/75 text-white text-[11px] font-mono font-semibold backdrop-blur-sm tabular-nums">
                        {shop.selectedProductIds.length} ticked item(s)
                      </div>
                    </div>
                    <div className="p-4 flex-1 flex flex-col">
                      <h3 className="font-display text-base font-bold text-slate-900 truncate">
                        {shop.shopName}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {shop.routeName}
                        {shop.phone ? ` · ${shop.phone}` : ''}
                      </p>
                      <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-slate-500 block">Today</span>
                          <span className="font-mono font-bold text-nellai-blue tabular-nums">
                            {formatLiters(shopTodayL)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500 block">Total Overall</span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatLiters(shop.totalLiters)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ACTIVE SHOP PROFILE VIEW (Matches attached mobile storefront design) */
        <div className="space-y-5">
          {/* Quick Shop Switcher Pills */}
          {shopProfiles.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {shopProfiles.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => selectShop(s)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-colors ${
                    s.id === activeShop.id
                      ? 'bg-nellai-blue text-white border-nellai-blue'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {s.shopName}
                </button>
              ))}
            </div>
          )}

          {/* Storefront Hero Card */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="relative h-52 sm:h-64 bg-slate-900 overflow-hidden">
              {activeShop.photoDataUrl ? (
                <img
                  src={activeShop.photoDataUrl}
                  alt={activeShop.shopName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-nellai-blue to-nellai-blue-dark text-white px-4 text-center">
                  <Store className="w-12 h-12 text-nellai-gold mb-2" />
                  <p className="font-display text-lg font-bold">{activeShop.shopName}</p>
                  <p className="text-xs text-blue-100 mt-1">
                    Tap &quot;Insert Shop Photo&quot; to upload the storefront picture
                  </p>
                </div>
              )}

              {/* Subtle bottom gradient for readability */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/30 pointer-events-none" />

              {/* Top Overlay Actions */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setActiveShopId(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/55 text-white text-xs font-semibold backdrop-blur-sm hover:bg-black/75"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Shops
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => heroFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-slate-900 text-xs font-semibold shadow hover:bg-blue-50"
                  >
                    <Camera className="w-3.5 h-3.5 text-nellai-blue" />
                    {uploadingPhoto ? 'Uploading...' : activeShop.photoDataUrl ? 'Change Photo' : 'Insert Shop Photo'}
                  </button>
                  <input
                    ref={heroFileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleQuickHeroPhoto}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => openEditModal(activeShop)}
                    className="px-3 py-1.5 rounded-full bg-black/55 text-white text-xs font-semibold backdrop-blur-sm hover:bg-black/75"
                  >
                    Edit
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => setDeleteShopTarget(activeShop)}
                      className="p-1.5 rounded-full bg-red-600/85 text-white hover:bg-red-700"
                      title="Delete shop profile"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Shop Title + 4-Item Info Strip (matching attached reference layout) */}
            <div className="p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                    {activeShop.shopName}
                  </h2>
                  {activeShop.address && (
                    <p className="text-xs text-slate-500 mt-0.5">{activeShop.address}</p>
                  )}
                </div>
                <img
                  src={settings.logoDataUrl || '/assets/aistudio/image_67dba9b6.png'}
                  alt="Nellai Fresh Dairy"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border-2 border-nellai-gold bg-white shrink-0"
                />
              </div>

              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {activeShop.routeName || 'Town Route'}
                    </p>
                    <p className="text-[10px] text-slate-500">Route</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4 text-nellai-blue" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate font-mono tabular-nums">
                      {activeShop.phone || '—'}
                    </p>
                    <p className="text-[10px] text-slate-500">Phone</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-amber-50 flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {activeShop.openHours || '6 AM - 9 PM'}
                    </p>
                    <p className="text-[10px] text-slate-500">Time</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-cyan-50 flex items-center justify-center shrink-0">
                    <Droplets className="w-4 h-4 text-cyan-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-nellai-blue font-mono tabular-nums truncate">
                      {formatLiters(activeShop.totalLiters + selectionTotals.liters)}
                    </p>
                    <p className="text-[10px] text-slate-500">Total Liters</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Horizontal Category Filter Strip (Matches reference circular thumbnail chips) */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {categories.map((cat) => {
                const sample = products.find((p) => (p.category || 'Dairy') === cat);
                const count =
                  cat === 'All'
                    ? products.length
                    : products.filter((p) => (p.category || 'Dairy') === cat).length;
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-nellai-blue text-white border-nellai-blue shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                    }`}
                  >
                    {sample ? (
                      <img
                        src={getProductImageUrl(sample)}
                        alt={cat}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-contain bg-white border border-slate-200 p-0.5 shrink-0"
                      />
                    ) : (
                      <Store className="w-4 h-4 shrink-0" />
                    )}
                    <div className="leading-tight">
                      <span className="text-xs font-bold block">{cat}</span>
                      <span className={`text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                        {count} item(s)
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Search, Ticked-Only toggle, Rate tier & Order Date */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search milk, curd..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-nellai-blue/30 focus:border-nellai-blue"
                />
              </div>
              <button
                type="button"
                onClick={() => setTickedOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap ${
                  tickedOnly
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                Ticked Only ({selectionTotals.tickedCount})
              </button>
              <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setPriceTier('wholesale')}
                  className={`px-2.5 py-1.5 rounded-md ${
                    priceTier === 'wholesale' ? 'bg-white text-nellai-blue shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Wholesale
                </button>
                <button
                  type="button"
                  onClick={() => setPriceTier('retail')}
                  className={`px-2.5 py-1.5 rounded-md ${
                    priceTier === 'retail' ? 'bg-white text-nellai-blue shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Retail
                </button>
              </div>
              <input
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveTickedOnly}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-nellai-blue bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Save Ticks
              </button>
            </div>
          </div>

          {/* Product Cards Grid (Matches 2-col mobile storefront grid from screenshot) */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {filteredProducts.map((p) => {
              const isTicked = Boolean(tickedIds[p.id]);
              const qty = qtyMap[p.id] ?? 0;
              const volMl = parseProductVolumeMl(p);
              const volLabel = volMl >= 1000 ? `${volMl / 1000} L` : volMl > 0 ? `${volMl} ML` : p.unitLabel;
              const itemLiters = (qty * volMl) / 1000;
              const rate = priceTier === 'wholesale' ? p.wholesalePrice : p.retailPrice;
              const outOfStock = p.stockPieces <= 0;

              return (
                <div
                  key={p.id}
                  className={`relative bg-white rounded-2xl border p-3 flex flex-col transition-all ${
                    isTicked
                      ? 'border-nellai-blue ring-2 ring-nellai-blue/20 shadow-md'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* Top-left Blue Volume Badge (matching reference card badge) */}
                  <span className="absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded bg-nellai-blue text-white text-[10px] font-bold font-mono tracking-wide shadow-sm">
                    {volLabel}
                  </span>

                  {/* Top-right Tick Checkbox Button */}
                  <button
                    type="button"
                    onClick={() => toggleProductTick(p)}
                    aria-label={isTicked ? `Untick ${p.name}` : `Tick ${p.name}`}
                    className={`absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors shadow-sm ${
                      isTicked
                        ? 'bg-nellai-blue border-nellai-blue text-white'
                        : 'bg-white border-slate-300 text-transparent hover:border-nellai-blue'
                    }`}
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                  </button>

                  {/* Product Photo */}
                  <button
                    type="button"
                    onClick={() => toggleProductTick(p)}
                    className="mt-4 h-28 sm:h-36 w-full flex items-center justify-center"
                  >
                    <img
                      src={getProductImageUrl(p)}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
                  </button>

                  {/* Product Info */}
                  <div className="mt-2.5 flex-1">
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                      {p.name}
                    </h3>
                    {p.tamilName && (
                      <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">
                        {p.tamilName}
                      </p>
                    )}
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatINR(rate)}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                          outOfStock
                            ? 'text-red-600 border-red-200 bg-red-50'
                            : 'text-emerald-700 border-emerald-200 bg-emerald-50'
                        }`}
                      >
                        {outOfStock ? 'Out of stock' : `Stock: ${p.stockPieces}`}
                      </span>
                    </div>
                  </div>

                  {/* Tick / Quantity Stepper */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100">
                    {!isTicked ? (
                      <button
                        type="button"
                        onClick={() => toggleProductTick(p)}
                        className="w-full py-1.5 text-xs font-bold text-nellai-blue border border-nellai-blue/40 rounded-lg hover:bg-blue-50 transition-colors"
                      >
                        + Tick Item
                      </button>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => adjustQty(p, -1)}
                            className="w-7 h-7 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={qty}
                            onChange={(e) => setExactQty(p, Number(e.target.value))}
                            className="w-12 text-center font-mono text-sm font-bold text-slate-900 border border-slate-300 rounded-md py-0.5 tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => adjustQty(p, 1)}
                            className="w-7 h-7 rounded-md bg-nellai-blue hover:bg-nellai-blue-dark text-white flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                          <span className="text-nellai-blue font-bold">
                            {volMl > 0 ? `${formatLiters(itemLiters)}` : `${qty} ${p.unitLabel}`}
                          </span>
                          <span className="text-slate-600 font-semibold">
                            {formatINR(qty * rate)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Order History Table for Active Shop */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {activeShop.shopName} — Daily Liters History
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {activeShopOrders.length} saved order(s) · Saved on {orderDate}:{' '}
                  <strong>{formatLiters(savedTodayLiters)}</strong> · All-time total:{' '}
                  <strong>{formatLiters(activeShop.totalLiters)}</strong>
                </p>
              </div>
              {activeShopOrders.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportHistory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Items Ticked</th>
                    <th className="py-2.5 px-4 text-right">Packets</th>
                    <th className="py-2.5 px-4 text-right">Liters</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    {isAdmin && <th className="py-2.5 px-4 text-right">Del</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeShopOrders.length === 0 ? (
                    <tr>
                      <td
                        colSpan={isAdmin ? 6 : 5}
                        className="py-8 text-center text-xs text-slate-500"
                      >
                        No saved daily orders yet. Tick items above, set quantities, and click &quot;Save Today&apos;s Order&quot;.
                      </td>
                    </tr>
                  ) : (
                    activeShopOrders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {ord.orderDate}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700">
                          {ord.itemsJson
                            .map((i) => `${i.name} × ${i.qty}`)
                            .join(', ')}
                          {ord.notes && (
                            <span className="block text-[11px] text-slate-400 mt-0.5">
                              {ord.notes}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">
                          {ord.totalPackets}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs font-bold text-nellai-blue tabular-nums">
                          {formatLiters(ord.totalLiters)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatINR(ord.totalAmount)}
                        </td>
                        {isAdmin && (
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setDeleteOrderTarget(ord)}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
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

          {/* Sticky Bottom Liters Counter & Save Order Bar */}
          <div className="fixed bottom-0 left-0 right-0 lg:left-60 z-30 bg-white/95 backdrop-blur-md border-t-2 border-nellai-gold shadow-2xl px-4 py-3 no-print">
            <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs">
                <div>
                  <span className="text-slate-500 block text-[10px]">Today Selected</span>
                  <span className="font-mono text-base font-bold text-nellai-blue tabular-nums">
                    {formatLiters(selectionTotals.liters)}
                  </span>
                  <span className="text-[10px] text-slate-500 ml-1 tabular-nums">
                    ({selectionTotals.packets} pkt)
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Saved Today</span>
                  <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                    {formatLiters(savedTodayLiters)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Total Overall</span>
                  <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                    {formatLiters(activeShop.totalLiters + selectionTotals.liters)}
                  </span>
                </div>
                <div className="hidden sm:block">
                  <span className="text-slate-500 block text-[10px]">Est. Value</span>
                  <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatINR(selectionTotals.amount)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional note..."
                  className="hidden md:block w-40 px-2.5 py-2 text-xs border border-slate-300 rounded-md"
                />
                <button
                  type="button"
                  disabled={saving || selectionTotals.packets === 0}
                  onClick={handleSaveTodayOrder}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-nellai-blue rounded-lg hover:bg-nellai-blue-dark disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : "Save Today's Order"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Shop Profile Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSaveShopForm}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {editingShop ? 'Edit Shop Profile' : 'Add New Shop Profile'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-semibold"
              >
                Close
              </button>
            </div>

            {/* Shop Photo Picker */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700">
                Shop Photo (கடையின் போட்டோ)
              </p>
              <button
                type="button"
                onClick={() => modalFileRef.current?.click()}
                className="w-full h-40 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-nellai-blue overflow-hidden flex flex-col items-center justify-center text-slate-500 transition-colors"
              >
                {shopForm.photoDataUrl ? (
                  <img
                    src={shopForm.photoDataUrl}
                    alt="Preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <Camera className="w-8 h-8 text-nellai-blue mb-1.5" />
                    <span className="text-xs font-semibold text-slate-700">
                      {uploadingPhoto ? 'Processing photo...' : 'Tap to insert storefront photo'}
                    </span>
                    <span className="text-[11px] text-slate-400 mt-0.5">
                      JPG / PNG / Phone Camera supported
                    </span>
                  </>
                )}
              </button>
              <input
                ref={modalFileRef}
                type="file"
                accept="image/*"
                onChange={handleModalPhotoChange}
                className="hidden"
              />
            </div>

            {/* Link Existing Customer (optional) */}
            {!editingShop && customers.length > 0 && (
              <label className="block text-xs font-medium text-slate-600">
                Link Existing Customer (Optional)
                <select
                  value={shopForm.customerId}
                  onChange={(e) => {
                    const found = customers.find((c) => String(c.id) === e.target.value);
                    setShopForm((prev) => ({
                      ...prev,
                      customerId: e.target.value,
                      ...(found
                        ? {
                            shopName: found.name,
                            phone: found.phone || prev.phone,
                            routeName: found.routeName || prev.routeName,
                            address: found.address || prev.address,
                          }
                        : {}),
                    }));
                  }}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="">Create standalone shop...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name} ({c.routeName})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-medium text-slate-600 sm:col-span-2">
                Shop Name *
                <input
                  type="text"
                  required
                  value={shopForm.shopName}
                  onChange={(e) => setShopForm({ ...shopForm, shopName: e.target.value })}
                  placeholder="e.g., Sri Murugan Store"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Phone Number
                <input
                  type="text"
                  value={shopForm.phone}
                  onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
                  placeholder="9876543210"
                  className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Route Name
                <input
                  type="text"
                  value={shopForm.routeName}
                  onChange={(e) => setShopForm({ ...shopForm, routeName: e.target.value })}
                  placeholder="Selvapuram"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Opening Time
                <input
                  type="text"
                  value={shopForm.openHours}
                  onChange={(e) => setShopForm({ ...shopForm, openHours: e.target.value })}
                  placeholder="6 AM - 9 PM"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                Daily Target (Liters)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={shopForm.dailyGoalLiters}
                  onChange={(e) => setShopForm({ ...shopForm, dailyGoalLiters: e.target.value })}
                  placeholder="e.g., 25"
                  className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md"
                />
              </label>
              <label className="text-xs font-medium text-slate-600 sm:col-span-2">
                Address
                <input
                  type="text"
                  value={shopForm.address}
                  onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
                  placeholder="Street, area"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingPhoto}
                className="px-5 py-2 text-xs font-semibold text-white bg-nellai-blue rounded-md hover:bg-nellai-blue-dark disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingShop ? 'Update Shop' : 'Create Shop'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteShopTarget)}
        title="Delete shop profile?"
        description={`Delete "${deleteShopTarget?.shopName}" and all saved daily liter records?`}
        confirmLabel="Delete"
        danger
        busy={saving}
        onConfirm={handleDeleteShop}
        onCancel={() => setDeleteShopTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteOrderTarget)}
        title="Delete saved order?"
        description={`Remove ${formatLiters(deleteOrderTarget?.totalLiters ?? 0)} saved on ${deleteOrderTarget?.orderDate}? Total liters will be subtracted.`}
        confirmLabel="Delete"
        danger
        busy={saving}
        onConfirm={handleDeleteOrder}
        onCancel={() => setDeleteOrderTarget(null)}
      />
    </div>
  );
}
