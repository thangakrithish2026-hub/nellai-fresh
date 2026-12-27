/// <reference types="google.maps" />
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
  useMapsLibrary,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Route as RouteIcon,
  Truck,
  X,
} from 'lucide-react';
import type { Customer, Sale, ShopSettings, StaffLoad } from '../types';
import { authFetch } from '../lib/firebase';
import { formatINR } from '../lib/exportUtils';

interface DeliveryMapViewProps {
  customers: Customer[];
  staffLoads: StaffLoad[];
  sales: Sale[];
  settings: ShopSettings;
  onRefresh: () => Promise<void>;
}

interface RoutePalette {
  key: string;
  label: string;
  stroke: string;
  glow: string;
  bgSoft: string;
  text: string;
  ring: string;
}

const ROUTE_PALETTE: RoutePalette[] = [
  {
    key: 'emerald',
    label: 'Green',
    stroke: '#10b981',
    glow: '#34d399',
    bgSoft: 'rgba(16, 185, 129, 0.16)',
    text: '#34d399',
    ring: 'rgba(16, 185, 129, 0.45)',
  },
  {
    key: 'amber',
    label: 'Orange',
    stroke: '#f59e0b',
    glow: '#fbbf24',
    bgSoft: 'rgba(245, 158, 11, 0.16)',
    text: '#fbbf24',
    ring: 'rgba(245, 158, 11, 0.45)',
  },
  {
    key: 'violet',
    label: 'Purple',
    stroke: '#a855f7',
    glow: '#c084fc',
    bgSoft: 'rgba(168, 85, 247, 0.16)',
    text: '#c084fc',
    ring: 'rgba(168, 85, 247, 0.45)',
  },
  {
    key: 'cyan',
    label: 'Cyan',
    stroke: '#06b6d4',
    glow: '#22d3ee',
    bgSoft: 'rgba(6, 182, 212, 0.16)',
    text: '#22d3ee',
    ring: 'rgba(6, 182, 212, 0.45)',
  },
];

// Default map center: Coimbatore branch region
const COIMBATORE_CENTER = { lat: 11.0168, lng: 76.9558 };
const TIRUNELVELI_CENTER = { lat: 8.7139, lng: 77.7567 };

interface FleetRouteGroup {
  routeName: string;
  driverName: string;
  vanNumber: string;
  palette: RoutePalette;
  customers: Customer[];
  pinnedStops: Customer[];
  loadQty: number;
  netSoldQty: number;
  returnQty: number;
  netAmount: number;
  pendingDue: number;
  overdueCount: number;
  progressPct: number;
}

interface RouteMetricSummary {
  distanceMeters: number;
  durationMillis: number;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function serializeCoords(stops: Customer[]): string {
  return stops
    .map((s) => `${Number(s.lat).toFixed(5)},${Number(s.lng).toFixed(5)}`)
    .join('|');
}

function RadialGauge({
  value,
  color,
  size = 56,
  strokeWidth = 6,
  label,
  sublabel,
}: {
  value: number;
  color: string;
  size?: number;
  strokeWidth?: number;
  label: string;
  sublabel?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#232f42"
          strokeWidth={strokeWidth}
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          fill="none"
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-mono text-[11px] font-bold text-white tabular-nums">{label}</span>
        {sublabel && <span className="text-[8px] text-slate-400 mt-0.5">{sublabel}</span>}
      </div>
    </div>
  );
}

/**
 * Renders color-coded glowing road polylines using the modern Routes API
 * (`useMapsLibrary('routes').Route.computeRoutes`). Uses primitive request keys
 * and ref-based deduplication so it never triggers retry loops or quota spikes.
 */
function RoutePolylineLayer({
  routes,
  activeRouteName,
  showRoadPaths,
  onSummariesChange,
}: {
  routes: FleetRouteGroup[];
  activeRouteName: string | null;
  showRoadPaths: boolean;
  onSummariesChange: (summaries: Record<string, RouteMetricSummary>) => void;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const overlaysRef = useRef<Record<string, google.maps.Polyline[]>>({});
  const fetchedKeysRef = useRef<Record<string, string>>({});
  const inFlightRef = useRef<Record<string, { key: string; promise: ComputeRoutesPromise }>>({});
  const summariesRef = useRef<Record<string, RouteMetricSummary>>({});
  const onSummariesRef = useRef(onSummariesChange);
  const routesDataRef = useRef(routes);

  useEffect(() => {
    onSummariesRef.current = onSummariesChange;
    routesDataRef.current = routes;
  });

  // Cap auto-computed routes at 4 multi-stop routes to keep usage efficient
  const requestSignature = routes
    .slice(0, 4)
    .filter((r) => r.pinnedStops.length >= 2)
    .map((r) => `${r.routeName}::${serializeCoords(r.pinnedStops)}`)
    .join('||');

  useEffect(() => {
    if (!map) return;

    const currentRoutes = routesDataRef.current;
    const validNames = new Set(currentRoutes.map((r) => r.routeName));

    // Remove overlays for routes no longer present
    Object.keys(overlaysRef.current).forEach((name) => {
      if (!validNames.has(name)) {
        overlaysRef.current[name].forEach((pl) => pl.setMap(null));
        delete overlaysRef.current[name];
      }
    });

    // Update opacity/visibility based on selected route
    const applyOpacity = (name: string, plList: google.maps.Polyline[]) => {
      const dim = activeRouteName !== null && activeRouteName !== name;
      plList.forEach((pl, idx) => {
        // idx 0 = outer glow line, idx 1 = crisp inner core
        const isGlow = idx % 2 === 0;
        pl.setOptions({
          strokeOpacity: dim ? (isGlow ? 0.08 : 0.25) : isGlow ? 0.34 : 0.96,
          zIndex: dim ? 1 : isGlow ? 4 : 10,
        });
        if (pl.getMap() !== map) pl.setMap(map);
      });
    };

    const drawGlowPath = (
      route: FleetRouteGroup,
      path: google.maps.LatLngLiteral[],
      dashed = false,
    ) => {
      const prev = overlaysRef.current[route.routeName];
      if (prev) prev.forEach((p) => p.setMap(null));

      const glowLine = new google.maps.Polyline({
        path,
        strokeColor: route.palette.glow,
        strokeOpacity: 0.34,
        strokeWeight: 10,
        geodesic: true,
        zIndex: 4,
        map,
      });

      const coreOptions: google.maps.PolylineOptions = {
        path,
        strokeColor: route.palette.stroke,
        strokeOpacity: 0.96,
        strokeWeight: 4,
        geodesic: true,
        zIndex: 10,
        map,
      };
      if (dashed) {
        coreOptions.strokeOpacity = 0;
        coreOptions.icons = [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 0.95,
              strokeColor: route.palette.stroke,
              scale: 3.5,
            },
            offset: '0',
            repeat: '16px',
          },
        ];
      }
      const coreLine = new google.maps.Polyline(coreOptions);
      overlaysRef.current[route.routeName] = [glowLine, coreLine];
      applyOpacity(route.routeName, overlaysRef.current[route.routeName]);
    };

    let cancelled = false;

    currentRoutes.slice(0, 4).forEach((group) => {
      if (group.pinnedStops.length < 2) {
        if (overlaysRef.current[group.routeName]) {
          overlaysRef.current[group.routeName].forEach((p) => p.setMap(null));
          delete overlaysRef.current[group.routeName];
        }
        return;
      }

      const stopsKey = `${group.routeName}::${serializeCoords(group.pinnedStops)}::${showRoadPaths ? 'road' : 'line'}`;

      if (fetchedKeysRef.current[group.routeName] === stopsKey && overlaysRef.current[group.routeName]) {
        applyOpacity(group.routeName, overlaysRef.current[group.routeName]);
        return;
      }

      const directPath: google.maps.LatLngLiteral[] = group.pinnedStops.map((s) => ({
        lat: s.lat as number,
        lng: s.lng as number,
      }));

      if (!showRoadPaths || !routesLib) {
        drawGlowPath(group, directPath, true);
        fetchedKeysRef.current[group.routeName] = stopsKey;
        return;
      }

      // Draw instant fallback dashed line while real driving route loads
      if (!overlaysRef.current[group.routeName]) {
        drawGlowPath(group, directPath, true);
      }

      const origin = directPath[0];
      const destination = directPath[directPath.length - 1];
      const intermediates = directPath.slice(1, -1).slice(0, 20).map((loc) => ({ location: loc }));

      const existingFlight = inFlightRef.current[group.routeName];
      let promise: ComputeRoutesPromise;
      if (existingFlight && existingFlight.key === stopsKey) {
        promise = existingFlight.promise;
      } else {
        promise = routesLib.Route.computeRoutes({
          origin,
          destination,
          ...(intermediates.length > 0 ? { intermediates } : {}),
          travelMode: 'DRIVING',
          fields: ['path', 'distanceMeters', 'durationMillis'],
        });
        inFlightRef.current[group.routeName] = { key: stopsKey, promise };
      }

      promise
        .then(({ routes: apiRoutes }) => {
          if (cancelled) return;
          if (inFlightRef.current[group.routeName]?.key === stopsKey) {
            delete inFlightRef.current[group.routeName];
          }
          fetchedKeysRef.current[group.routeName] = stopsKey;
          const primary = apiRoutes?.[0];
          if (!primary) return;

          // Use native createPolylines() from the Routes library to extract path cleanly
          const nativePolylines = primary.createPolylines();
          const extractedPath: google.maps.LatLngLiteral[] = [];
          nativePolylines.forEach((p) => {
            const pArr = p.getPath();
            for (let i = 0; i < pArr.getLength(); i += 1) {
              const pt = pArr.getAt(i);
              extractedPath.push({ lat: pt.lat(), lng: pt.lng() });
            }
            p.setMap(null);
          });

          if (extractedPath.length >= 2) {
            drawGlowPath(group, extractedPath, false);
          }

          summariesRef.current = {
            ...summariesRef.current,
            [group.routeName]: {
              distanceMeters: primary.distanceMeters ?? 0,
              durationMillis: primary.durationMillis ?? 0,
            },
          };
          onSummariesRef.current(summariesRef.current);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          if (inFlightRef.current[group.routeName]?.key === stopsKey) {
            delete inFlightRef.current[group.routeName];
          }
          // Latch key so failed requests never auto-retry in a loop
          fetchedKeysRef.current[group.routeName] = stopsKey;
          const msg = err instanceof Error ? err.message : String(err);
          if (
            msg.includes('429') ||
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('Quota')
          ) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          // Keep clean dashed route line as graceful fallback
          drawGlowPath(group, directPath, true);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, requestSignature, activeRouteName, showRoadPaths]);

  useEffect(() => {
    const store = overlaysRef.current;
    return () => {
      Object.values(store).forEach((list) => list.forEach((p) => p.setMap(null)));
    };
  }, []);

  return null;
}

/** Handles smooth map zoom / fit-bounds controls inside APIProvider context. */
function MapCameraBridge({
  bridgeRef,
}: {
  bridgeRef: React.MutableRefObject<{
    zoomIn: () => void;
    zoomOut: () => void;
    panTo: (pos: google.maps.LatLngLiteral, zoom?: number) => void;
    fitStops: (stops: Customer[]) => void;
  } | null>;
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');

  useEffect(() => {
    if (!map) return;
    bridgeRef.current = {
      zoomIn: () => map.setZoom((map.getZoom() ?? 12) + 1),
      zoomOut: () => map.setZoom(Math.max(4, (map.getZoom() ?? 12) - 1)),
      panTo: (pos, zoom) => {
        map.panTo(pos);
        if (zoom != null) map.setZoom(zoom);
      },
      fitStops: (stops) => {
        if (stops.length === 0) {
          map.panTo(COIMBATORE_CENTER);
          map.setZoom(12);
          return;
        }
        if (stops.length === 1) {
          map.panTo({ lat: stops[0].lat as number, lng: stops[0].lng as number });
          map.setZoom(14);
          return;
        }
        if (coreLib?.LatLngBounds) {
          const bounds = new coreLib.LatLngBounds();
          stops.forEach((s) => bounds.extend({ lat: s.lat as number, lng: s.lng as number }));
          map.fitBounds(bounds, 64);
        }
      },
    };
  }, [map, coreLib, bridgeRef]);

  return null;
}

export default function DeliveryMapView({
  customers,
  staffLoads,
  sales,
  settings,
  onRefresh,
}: DeliveryMapViewProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const [selectedRouteName, setSelectedRouteName] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<number | null>(null);
  const [pinningCustomerId, setPinningCustomerId] = useState<string>('');
  const [savingPin, setSavingPin] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showRoadPaths, setShowRoadPaths] = useState(true);
  const [deliveredIds, setDeliveredIds] = useState<Record<number, boolean>>({});
  const [routeSummaries, setRouteSummaries] = useState<Record<string, RouteMetricSummary>>({});
  const [cityCenterLabel, setCityCenterLabel] = useState<'Coimbatore' | 'Tirunelveli'>('Coimbatore');

  const cameraRef = useRef<{
    zoomIn: () => void;
    zoomOut: () => void;
    panTo: (pos: google.maps.LatLngLiteral, zoom?: number) => void;
    fitStops: (stops: Customer[]) => void;
  } | null>(null);

  const pinnedCustomers = useMemo(
    () => customers.filter((c) => typeof c.lat === 'number' && typeof c.lng === 'number'),
    [customers],
  );

  // Group real customers + staffLoads by routeName into color-coded fleet routes
  const fleetRoutes = useMemo<FleetRouteGroup[]>(() => {
    const loadsByRoute: Record<string, StaffLoad[]> = {};
    staffLoads.forEach((sl) => {
      const key = (sl.routeName || 'Town Route').trim();
      if (!loadsByRoute[key]) loadsByRoute[key] = [];
      loadsByRoute[key].push(sl);
    });

    const customersByRoute: Record<string, Customer[]> = {};
    customers.forEach((c) => {
      const key = (c.routeName || 'Town Route').trim();
      if (!customersByRoute[key]) customersByRoute[key] = [];
      customersByRoute[key].push(c);
    });

    const allRouteNames = Array.from(
      new Set([...Object.keys(customersByRoute), ...Object.keys(loadsByRoute)]),
    ).sort();

    return allRouteNames.map((routeName, idx) => {
      const palette = ROUTE_PALETTE[idx % ROUTE_PALETTE.length];
      const routeCustomers = customersByRoute[routeName] ?? [];
      const routeLoads = loadsByRoute[routeName] ?? [];
      const pinnedStops = routeCustomers.filter(
        (c) => typeof c.lat === 'number' && typeof c.lng === 'number',
      );
      const loadQty = routeLoads.reduce((a, r) => a + r.loadQty, 0);
      const netSoldQty = routeLoads.reduce((a, r) => a + r.netSoldQty, 0);
      const returnQty = routeLoads.reduce((a, r) => a + r.returnQty, 0);
      const netAmount = routeLoads.reduce((a, r) => a + r.netAmount, 0);
      const pendingDue = routeCustomers.reduce((a, c) => a + c.creditBalance, 0);
      const overdueCount = routeCustomers.filter(
        (c) => c.creditBalance >= (c.creditLimit || settings.creditLimit || 5000),
      ).length;

      const deliveredInRoute = routeCustomers.filter((c) => deliveredIds[c.id]).length;
      const progressPct =
        loadQty > 0
          ? Math.min(100, Math.round((netSoldQty / loadQty) * 100))
          : routeCustomers.length > 0
            ? Math.round((deliveredInRoute / routeCustomers.length) * 100)
            : 0;

      const latestLoad = routeLoads[0];
      return {
        routeName,
        driverName: latestLoad?.driverName || `${routeName} Van`,
        vanNumber: latestLoad?.vanNumber || 'Assign Van',
        palette,
        customers: routeCustomers,
        pinnedStops,
        loadQty,
        netSoldQty,
        returnQty,
        netAmount,
        pendingDue,
        overdueCount,
        progressPct,
      };
    });
  }, [customers, staffLoads, settings.creditLimit, deliveredIds]);

  const displayedRoutes = useMemo(
    () =>
      selectedRouteName
        ? fleetRoutes.filter((r) => r.routeName === selectedRouteName)
        : fleetRoutes,
    [fleetRoutes, selectedRouteName],
  );

  // Aggregate real metrics for top KPI strip & right sidebar
  const metrics = useMemo(() => {
    const totalCustomers = customers.length;
    const pinnedCount = pinnedCustomers.length;
    const unpinnedCount = Math.max(0, totalCustomers - pinnedCount);
    const deliveredCount = customers.filter((c) => deliveredIds[c.id]).length;
    const overdueCustomers = customers
      .filter((c) => c.creditBalance >= (c.creditLimit || settings.creditLimit || 5000))
      .sort((a, b) => b.creditBalance - a.creditBalance);

    const totalBilled = sales.reduce((a, s) => a + s.totalAmount, 0);
    const totalPaid = sales.reduce((a, s) => a + s.paidAmount, 0);
    const collectionRate = totalBilled > 0 ? Math.round((totalPaid / totalBilled) * 100) : 0;

    const totalLoaded = staffLoads.reduce((a, r) => a + r.loadQty, 0);
    const totalNetSold = staffLoads.reduce((a, r) => a + r.netSoldQty, 0);
    const vanDispatchPct = totalLoaded > 0 ? Math.round((totalNetSold / totalLoaded) * 100) : 0;

    const deliveryPct =
      totalCustomers > 0
        ? Math.round((deliveredCount / totalCustomers) * 100)
        : 0;

    return {
      totalCustomers,
      pinnedCount,
      unpinnedCount,
      deliveredCount,
      activeRoutesCount: fleetRoutes.length,
      overdueCustomers,
      collectionRate,
      vanDispatchPct,
      deliveryPct,
      totalLoaded,
      totalNetSold,
      pendingTotal: customers.reduce((a, c) => a + c.creditBalance, 0),
    };
  }, [customers, pinnedCustomers.length, deliveredIds, settings.creditLimit, sales, staffLoads, fleetRoutes.length]);

  const selectedCustomer = useMemo(
    () => pinnedCustomers.find((c) => c.id === selectedPinId) ?? null,
    [pinnedCustomers, selectedPinId],
  );

  const selectedCustomerRoute = useMemo(
    () =>
      selectedCustomer
        ? fleetRoutes.find((r) => r.routeName === (selectedCustomer.routeName || 'Town Route').trim()) ?? null
        : null,
    [selectedCustomer, fleetRoutes],
  );

  const handleMapClick = async (ev: MapMouseEvent) => {
    if (!pinningCustomerId || !ev.detail?.latLng) return;
    const target = customers.find((c) => String(c.id) === pinningCustomerId);
    if (!target) return;
    setSavingPin(true);
    setStatusMsg(null);
    try {
      const res = await authFetch(`/api/customers/${target.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...target,
          lat: ev.detail.latLng.lat,
          lng: ev.detail.latLng.lng,
        }),
      });
      if (!res.ok) throw new Error('Unable to save location pin.');
      await onRefresh();
      setStatusMsg(`Pinned "${target.name}" on ${target.routeName || 'Town Route'}.`);
      setPinningCustomerId('');
      setSelectedPinId(target.id);
    } catch {
      setStatusMsg('Could not save location pin. Please try again.');
    } finally {
      setSavingPin(false);
    }
  };

  const handleFocusRoute = useCallback((group: FleetRouteGroup) => {
    setSelectedRouteName((prev) => (prev === group.routeName ? null : group.routeName));
    if (group.pinnedStops.length > 0) {
      cameraRef.current?.fitStops(group.pinnedStops);
    }
  }, []);

  const toggleDelivered = (customerId: number) => {
    setDeliveredIds((prev) => ({ ...prev, [customerId]: !prev[customerId] }));
  };

  const toggleCityCenter = () => {
    const next = cityCenterLabel === 'Coimbatore' ? 'Tirunelveli' : 'Coimbatore';
    setCityCenterLabel(next);
    cameraRef.current?.panTo(next === 'Coimbatore' ? COIMBATORE_CENTER : TIRUNELVELI_CENTER, 12);
  };

  if (!apiKey) {
    return (
      <div className="bg-[#0f1621] border border-[#232f42] rounded-xl p-10 text-center text-slate-200">
        <MapPin className="w-9 h-9 text-cyan-400 mx-auto mb-3" />
        <h2 className="font-display text-lg font-semibold text-white">
          Google Maps key not configured
        </h2>
        <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
          Set <span className="font-mono text-slate-200">VITE_GOOGLE_MAPS_API_KEY</span> in your Secrets panel to launch the live dark delivery route command center.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-[#0b1018] border border-[#1d2738] p-3 sm:p-4 text-slate-100 space-y-3 shadow-xl">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#152236] border border-[#263854] flex items-center justify-center shrink-0">
            <Navigation className="w-4.5 h-4.5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-white truncate">
              Fleet &amp; Delivery Route Map
            </h1>
            <p className="text-xs text-slate-400 truncate">
              {metrics.activeRoutesCount} routes · {metrics.pinnedCount}/{metrics.totalCustomers} shops pinned · {settings.address || 'Coimbatore Branch'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={pinningCustomerId}
            onChange={(e) => setPinningCustomerId(e.target.value)}
            disabled={savingPin}
            aria-label="Choose customer to pin on map"
            className="px-3 py-1.5 text-xs font-medium bg-[#141c28] border border-[#28354a] text-slate-100 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          >
            <option value="">+ Pin customer shop...</option>
            {customers.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {typeof c.lat === 'number' ? '● ' : '○ '}
                {c.name} ({c.routeName || 'Town Route'})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowRoadPaths((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
              showRoadPaths
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                : 'bg-[#141c28] border-[#28354a] text-slate-300 hover:text-white'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5" />
            {showRoadPaths ? 'Road Routes: On' : 'Direct Lines'}
          </button>

          <button
            type="button"
            onClick={toggleCityCenter}
            className="px-3 py-1.5 text-xs font-medium bg-[#141c28] border border-[#28354a] text-slate-200 hover:bg-[#1b2535] rounded-md whitespace-nowrap"
          >
            {cityCenterLabel === 'Coimbatore' ? 'View Tirunelveli' : 'View Coimbatore'}
          </button>
        </div>
      </div>

      {pinningCustomerId && (
        <div className="px-3 py-2 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-xs text-emerald-200 flex items-center justify-between gap-2">
          <span>Pinning active: Tap anywhere on the map to save this shop&apos;s delivery location.</span>
          <button
            type="button"
            onClick={() => setPinningCustomerId('')}
            className="text-emerald-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="px-3 py-2 rounded-md bg-[#162133] border border-[#2b3b55] text-xs text-slate-200 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-slate-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TOP 3 KPI CARDS (Matches Dark Command Layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Card 1: Fleet status */}
        <div className="lg:col-span-4 bg-[#121924] border border-[#202c40] rounded-lg p-3.5 flex items-center gap-4">
          <RadialGauge
            value={metrics.totalCustomers > 0 ? (metrics.pinnedCount / metrics.totalCustomers) * 100 : 0}
            color="#10b981"
            size={68}
            strokeWidth={7}
            label={String(metrics.totalCustomers)}
            sublabel="SHOPS"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-slate-200 mb-1.5">Fleet status</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 text-slate-400 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  Routes
                </span>
                <span className="font-mono text-white tabular-nums">{metrics.activeRoutesCount}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 text-slate-400 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                  Pinned
                </span>
                <span className="font-mono text-white tabular-nums">{metrics.pinnedCount}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 text-slate-400 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                  Unpinned
                </span>
                <span className="font-mono text-white tabular-nums">{metrics.unpinnedCount}</span>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 text-slate-400 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-400 shrink-0" />
                  Done
                </span>
                <span className="font-mono text-white tabular-nums">{metrics.deliveredCount}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Route progress bars */}
        <div className="lg:col-span-5 bg-[#121924] border border-[#202c40] rounded-lg p-3.5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-slate-200">Route progress</p>
            {selectedRouteName && (
              <button
                type="button"
                onClick={() => {
                  setSelectedRouteName(null);
                  cameraRef.current?.fitStops(pinnedCustomers);
                }}
                className="text-[10px] font-semibold text-cyan-400 hover:underline"
              >
                Show all
              </button>
            )}
          </div>
          <div className="space-y-2">
            {fleetRoutes.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-2">
                Add customers or van loads to view route progress bars.
              </p>
            ) : (
              fleetRoutes.slice(0, 3).map((group) => (
                <button
                  key={group.routeName}
                  type="button"
                  onClick={() => handleFocusRoute(group)}
                  className="w-full flex items-center gap-2.5 text-left group"
                >
                  <span className="w-20 text-[11px] font-medium truncate flex items-center gap-1.5 text-slate-300 group-hover:text-white">
                    <Truck className="w-3 h-3 shrink-0" style={{ color: group.palette.stroke }} />
                    <span className="truncate">{group.routeName}</span>
                  </span>
                  <div className="flex-1 h-2 bg-[#1e2838] rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(4, group.progressPct)}%`,
                        backgroundColor: group.palette.stroke,
                        boxShadow: `0 0 10px ${group.palette.ring}`,
                      }}
                    />
                  </div>
                  <span className="w-8 text-right font-mono text-[11px] text-slate-200 tabular-nums">
                    {group.progressPct}%
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Card 3: Delivery metrics */}
        <div className="lg:col-span-3 bg-[#121924] border border-[#202c40] rounded-lg p-3.5 space-y-2">
          <p className="text-xs font-semibold text-slate-200">Delivery metrics</p>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-400">Collection Rate</span>
              <span className="font-mono text-emerald-400 tabular-nums">{metrics.collectionRate}%</span>
            </div>
            <div className="h-1.5 bg-[#1e2838] rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 rounded-full transition-all"
                style={{ width: `${metrics.collectionRate}%` }}
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-400">Stops Delivered</span>
              <span className="font-mono text-purple-300 tabular-nums">
                {metrics.deliveredCount}/{metrics.totalCustomers}
              </span>
            </div>
            <div className="h-1.5 bg-[#1e2838] rounded-full overflow-hidden">
              <div
                className="h-full bg-purple-400 rounded-full transition-all"
                style={{ width: `${metrics.deliveryPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* MAIN GRID: DARK MAP + RIGHT SIDEBAR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Map Canvas */}
        <div className="lg:col-span-8 xl:col-span-9 relative h-[560px] bg-[#0e1520] border border-[#202c40] rounded-lg overflow-hidden">
          <APIProvider apiKey={apiKey} language="en" region="IN">
            <GoogleMap
              defaultCenter={pinnedCustomers.length > 0 ? { lat: pinnedCustomers[0].lat as number, lng: pinnedCustomers[0].lng as number } : COIMBATORE_CENTER}
              defaultZoom={12}
              mapId="DEMO_MAP_ID"
              colorScheme="DARK"
              gestureHandling="greedy"
              disableDefaultUI
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onClick={handleMapClick}
              style={{ width: '100%', height: '100%' }}
            >
              <MapCameraBridge bridgeRef={cameraRef} />
              <RoutePolylineLayer
                routes={fleetRoutes}
                activeRouteName={selectedRouteName}
                showRoadPaths={showRoadPaths}
                onSummariesChange={setRouteSummaries}
              />

              {/* Numbered Stop Markers & Glowing Driver Van Markers */}
              {displayedRoutes.map((group) =>
                group.pinnedStops.map((stop, stopIdx) => {
                  const isDriverHead = stopIdx === 0;
                  const isDone = Boolean(deliveredIds[stop.id]);
                  const isOverLimit = stop.creditBalance >= (stop.creditLimit || settings.creditLimit || 5000);
                  const markerColor = isOverLimit ? '#ef4444' : group.palette.stroke;

                  if (isDriverHead) {
                    return (
                      <AdvancedMarker
                        key={`driver-${stop.id}`}
                        position={{ lat: stop.lat as number, lng: stop.lng as number }}
                        title={`${group.driverName} — ${group.routeName}`}
                        zIndex={40}
                        onClick={() => setSelectedPinId(stop.id)}
                      >
                        <div className="relative flex items-center gap-2 cursor-pointer group">
                          {/* Pulsing concentric halo matching screenshot */}
                          <div className="relative w-12 h-12 flex items-center justify-center shrink-0">
                            <span
                              className="absolute inset-0 rounded-full driver-ring-pulse"
                              style={{ border: `2px solid ${group.palette.glow}` }}
                            />
                            <span
                              className="absolute inset-1 rounded-full"
                              style={{ backgroundColor: group.palette.bgSoft, border: `1.5px solid ${group.palette.stroke}` }}
                            />
                            <span
                              className="relative w-8 h-8 rounded-full flex items-center justify-center shadow-lg border-2 border-white/90"
                              style={{ backgroundColor: group.palette.stroke }}
                            >
                              <Truck className="w-4 h-4 text-slate-950" />
                            </span>
                            <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#0b1018] border border-white/80 text-[9px] font-mono font-bold text-white flex items-center justify-center">
                              {stopIdx + 1}
                            </span>
                          </div>
                          {/* Compact Driver Tag */}
                          <div className="hidden sm:block px-2 py-1 rounded bg-[#0d1420]/90 border border-[#2c3b54] shadow-lg backdrop-blur-sm whitespace-nowrap">
                            <p className="text-[10px] font-bold text-white leading-tight">{group.driverName}</p>
                            <p className="text-[9px] font-mono tabular-nums" style={{ color: group.palette.text }}>
                              {group.pinnedStops.length} stops · {group.vanNumber}
                            </p>
                          </div>
                        </div>
                      </AdvancedMarker>
                    );
                  }

                  return (
                    <AdvancedMarker
                      key={`stop-${stop.id}`}
                      position={{ lat: stop.lat as number, lng: stop.lng as number }}
                      title={`${stopIdx + 1}. ${stop.name}`}
                      zIndex={isDone ? 15 : 25}
                      onClick={() => setSelectedPinId(stop.id)}
                    >
                      <button
                        type="button"
                        className="relative w-7 h-7 rounded-full flex items-center justify-center font-mono text-[11px] font-bold text-slate-950 border-2 border-white shadow-lg transition-transform hover:scale-110 cursor-pointer"
                        style={{
                          backgroundColor: isDone ? '#64748b' : markerColor,
                          boxShadow: `0 0 12px ${isDone ? 'rgba(100,116,139,0.5)' : group.palette.ring}`,
                        }}
                      >
                        {isDone ? '✓' : stopIdx + 1}
                      </button>
                    </AdvancedMarker>
                  );
                }),
              )}

              {/* InfoWindow for selected customer stop */}
              {selectedCustomer &&
                typeof selectedCustomer.lat === 'number' &&
                typeof selectedCustomer.lng === 'number' && (
                  <InfoWindow
                    position={{ lat: selectedCustomer.lat, lng: selectedCustomer.lng }}
                    onCloseClick={() => setSelectedPinId(null)}
                  >
                    <div className="p-1 min-w-[205px] text-slate-900">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: selectedCustomerRoute?.palette.stroke || '#10b981' }}
                        />
                        <p className="font-semibold text-sm flex-1 truncate">{selectedCustomer.name}</p>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {selectedCustomer.routeName || 'Town Route'}
                        {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
                      </p>
                      {selectedCustomer.address && (
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {selectedCustomer.address}
                        </p>
                      )}
                      <p className="text-xs font-mono font-bold mt-1.5 text-red-700">
                        Due: {formatINR(selectedCustomer.creditBalance)}
                      </p>
                      <div className="mt-2 pt-2 border-t border-slate-200 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleDelivered(selectedCustomer.id)}
                          className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold rounded ${
                            deliveredIds[selectedCustomer.id]
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-900 text-white hover:bg-slate-800'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {deliveredIds[selectedCustomer.id] ? 'Delivered' : 'Mark Done'}
                        </button>
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${selectedCustomer.lat},${selectedCustomer.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-blue-50 text-blue-700 hover:bg-blue-100"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Go
                        </a>
                      </div>
                    </div>
                  </InfoWindow>
                )}
            </GoogleMap>
          </APIProvider>

          {/* Bottom-left Floating Route Progress Card (matches screenshot) */}
          <div className="hidden sm:block absolute left-3 bottom-3 w-56 bg-[#111824]/92 backdrop-blur-md border border-[#243248] rounded-lg p-3 shadow-2xl z-10">
            <p className="text-[11px] font-semibold text-slate-200 mb-2">Route progress</p>
            <div className="space-y-2 text-[10px]">
              <div>
                <div className="flex justify-between mb-0.5">
                  <span className="text-slate-400">Completed</span>
                  <span className="font-mono text-emerald-400 tabular-nums">{metrics.deliveryPct}%</span>
                </div>
                <div className="h-1.5 bg-[#1d2738] rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${metrics.deliveryPct}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-0.5">
                  <span className="text-slate-400">Van Dispatch</span>
                  <span className="font-mono text-amber-400 tabular-nums">{metrics.vanDispatchPct}%</span>
                </div>
                <div className="h-1.5 bg-[#1d2738] rounded-full overflow-hidden">
                  <div className="h-full bg-amber-400 rounded-full" style={{ width: `${metrics.vanDispatchPct}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-0.5">
                  <span className="text-slate-400">Shops Pinned</span>
                  <span className="font-mono text-cyan-400 tabular-nums">
                    {metrics.totalCustomers > 0 ? Math.round((metrics.pinnedCount / metrics.totalCustomers) * 100) : 0}%
                  </span>
                </div>
                <div className="h-1.5 bg-[#1d2738] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 rounded-full"
                    style={{
                      width: `${metrics.totalCustomers > 0 ? Math.round((metrics.pinnedCount / metrics.totalCustomers) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Empty Pinning Hint Overlay */}
          {pinnedCustomers.length === 0 && !pinningCustomerId && (
            <div className="absolute top-3 left-3 right-14 sm:right-auto max-w-sm bg-[#111824]/92 backdrop-blur-md border border-cyan-500/40 rounded-lg p-3 shadow-xl z-10">
              <p className="text-xs font-semibold text-white">No shops pinned yet</p>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Pick a customer from <strong className="text-emerald-300">+ Pin customer shop...</strong> above and tap the map to plot numbered stops and glowing delivery routes.
              </p>
            </div>
          )}

          {/* Right-bottom Custom Map Controls */}
          <div className="absolute right-3 bottom-3 flex flex-col gap-1.5 z-10">
            <button
              type="button"
              onClick={() => cameraRef.current?.fitStops(selectedRouteName ? displayedRoutes.flatMap((r) => r.pinnedStops) : pinnedCustomers)}
              title="Fit all pinned stops"
              className="w-8 h-8 rounded-md bg-[#111824]/92 border border-[#243248] text-slate-200 hover:bg-[#1b273b] flex items-center justify-center shadow-lg"
            >
              <Crosshair className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => cameraRef.current?.zoomIn()}
              title="Zoom in"
              className="w-8 h-8 rounded-md bg-[#111824]/92 border border-[#243248] text-slate-200 hover:bg-[#1b273b] flex items-center justify-center shadow-lg"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => cameraRef.current?.zoomOut()}
              title="Zoom out"
              className="w-8 h-8 rounded-md bg-[#111824]/92 border border-[#243248] text-slate-200 hover:bg-[#1b273b] flex items-center justify-center shadow-lg"
            >
              <Minus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right Panel Stack: Active Routes, Metrics Rings, Notifications */}
        <div className="lg:col-span-4 xl:col-span-3 flex flex-col gap-3 max-h-[560px]">
          {/* Active routes list */}
          <div className="flex-1 min-h-0 bg-[#121924] border border-[#202c40] rounded-lg flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#1d2738] flex items-center justify-between">
              <p className="text-xs font-semibold text-white">Active routes</p>
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                {fleetRoutes.length} route(s)
              </span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[#1a2333]">
              {fleetRoutes.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">
                  No routes yet. Add customers or van load entries to list active delivery drivers.
                </p>
              ) : (
                fleetRoutes.map((group) => {
                  const selected = selectedRouteName === group.routeName;
                  const summary = routeSummaries[group.routeName];
                  return (
                    <button
                      key={group.routeName}
                      type="button"
                      onClick={() => handleFocusRoute(group)}
                      className={`w-full px-3 py-2.5 text-left flex items-center gap-2.5 transition-colors border-l-2 ${
                        selected ? 'bg-[#1a2436]' : 'hover:bg-[#172030]'
                      }`}
                      style={{ borderLeftColor: group.palette.stroke }}
                    >
                      <div
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 border border-white/20"
                        style={{ backgroundColor: group.palette.bgSoft }}
                      >
                        <Truck className="w-3.5 h-3.5" style={{ color: group.palette.stroke }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{group.driverName}</p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {group.routeName} · {group.pinnedStops.length}/{group.customers.length} pinned
                        </p>
                        {summary && summary.distanceMeters > 0 && (
                          <p className="text-[10px] font-mono tabular-nums" style={{ color: group.palette.text }}>
                            {(summary.distanceMeters / 1000).toFixed(1)} km · {Math.max(1, Math.round(summary.durationMillis / 60000))} min
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-[10px] font-semibold text-slate-200 tabular-nums">
                          {group.progressPct}%
                        </p>
                        <p className="font-mono text-[9px] text-slate-500 tabular-nums">
                          {group.customers.length} stops
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Delivery metrics mini-gauges */}
          <div className="bg-[#121924] border border-[#202c40] rounded-lg p-3 shrink-0">
            <p className="text-xs font-semibold text-white mb-2.5">Delivery metrics</p>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="bg-[#0e141e] border border-[#1d2738] rounded-md p-2 flex items-center gap-2">
                <RadialGauge
                  value={metrics.collectionRate}
                  color="#10b981"
                  size={40}
                  strokeWidth={4}
                  label={`${metrics.collectionRate}%`}
                />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-400 truncate">Paid</p>
                  <p className="text-[11px] font-semibold text-white">On-time</p>
                </div>
              </div>
              <div className="bg-[#0e141e] border border-[#1d2738] rounded-md p-2 flex items-center gap-2">
                <RadialGauge
                  value={metrics.vanDispatchPct}
                  color="#f59e0b"
                  size={40}
                  strokeWidth={4}
                  label={`${metrics.vanDispatchPct}%`}
                />
                <div className="min-w-0">
                  <p className="text-[10px] text-slate-400 truncate">Net Sold</p>
                  <p className="text-[11px] font-semibold text-white tabular-nums">{metrics.totalNetSold}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Notifications (real credit limit alerts) */}
          <div className="bg-[#1c1620] border border-red-500/35 rounded-lg p-3 shrink-0 max-h-36 overflow-y-auto">
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-xs font-semibold text-red-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
                Notifications
              </p>
              <span className="font-mono text-[10px] text-red-300 tabular-nums">
                {metrics.overdueCustomers.length}
              </span>
            </div>
            {metrics.overdueCustomers.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                All delivery shops are within credit limits.
              </p>
            ) : (
              <div className="space-y-1.5">
                {metrics.overdueCustomers.slice(0, 3).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (typeof c.lat === 'number' && typeof c.lng === 'number') {
                        setSelectedPinId(c.id);
                        cameraRef.current?.panTo({ lat: c.lat, lng: c.lng }, 15);
                      }
                    }}
                    className="w-full text-left text-[11px] rounded px-1.5 py-1 hover:bg-red-500/10 transition-colors"
                  >
                    <p className="font-medium text-red-100 truncate">{c.name}</p>
                    <p className="text-[10px] text-red-300/80 font-mono tabular-nums">
                      Credit due {formatINR(c.creditBalance)} · {c.routeName || 'Town Route'}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
