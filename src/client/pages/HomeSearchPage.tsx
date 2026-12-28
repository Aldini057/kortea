import { useEffect, useRef, useState, type MouseEvent, type TouchEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  MapPin,
  Crosshair,
  SlidersHorizontal,
  X,
  ArrowUpRight,
  ChevronDown,
  Loader2,
  Scissors,
  CheckCircle2
} from 'lucide-react';
import { apiRequest } from '../api.js';
import { filterDemoCatalogCards } from '../data/demoShops.js';
import { formatDistanceKm } from '../../shared/geo.js';
import { CATEGORY_LABELS, ZMG_ZONES } from '../../shared/zmgZones.js';

export interface ShopCard {
  id: string;
  slug: string;
  name: string;
  category: string;
  planTier: string;
  isVerified: boolean;
  municipality: string;
  neighborhood: string;
  addressLine: string;
  latitude?: number | null;
  longitude?: number | null;
  distanceKm?: number | null;
  logoUrl?: string | null;
  galleryUrls?: string[] | null;
  minPriceMxn: number;
  slotsToday: number;
  closedReason: string;
  todayHours: string | null;
  demoBadge?: string;
}

function getShopInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => w && w !== '&' && w.toLowerCase() !== 'de' && w.toLowerCase() !== 'la');
  if (words.length === 0) return 'K';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function usePrefersReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setPrefersReduced(event.matches);
    setPrefersReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return prefersReduced;
}

export function ShopCatalogCard({
  shop,
  reducedMotion,
  href,
  demoBadge,
  showVerifiedBadge = false,
  showAddressAndHours = false
}: {
  shop: ShopCard;
  reducedMotion: boolean;
  href?: string;
  demoBadge?: string;
  showVerifiedBadge?: boolean;
  showAddressAndHours?: boolean;
}) {
  const photos = Array.isArray(shop.galleryUrls)
    ? shop.galleryUrls.filter((url): url is string => typeof url === 'string' && url.trim().length > 0)
    : [];
  const photosKey = photos.join('|');
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);
  const lastSwipeAtRef = useRef(0);

  useEffect(() => {
    setActiveIdx(0);
  }, [photosKey]);

  useEffect(() => {
    if (photos.length <= 1 || isPaused || reducedMotion) return;
    const timer = window.setTimeout(() => {
      setActiveIdx((prev) => (prev + 1) % photos.length);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [activeIdx, photos.length, isPaused, reducedMotion]);

  function handlePhotoTouchStart(e: TouchEvent<HTMLDivElement>) {
    setIsPaused(true);
    swipedRef.current = false;
    if (e.touches.length === 1) {
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else {
      touchStartRef.current = null;
    }
  }

  function handlePhotoTouchEnd(e: TouchEvent<HTMLDivElement>) {
    setIsPaused(false);
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || photos.length <= 1 || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      lastSwipeAtRef.current = Date.now();
      setActiveIdx((prev) =>
        dx < 0 ? (prev + 1) % photos.length : (prev - 1 + photos.length) % photos.length
      );
    }
  }

  function handlePhotoTouchCancel() {
    touchStartRef.current = null;
    setIsPaused(false);
  }

  function handleCardClick(e: MouseEvent<HTMLAnchorElement>) {
    if (swipedRef.current) {
      swipedRef.current = false;
      if (Date.now() - lastSwipeAtRef.current < 500) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
  }

  const safeIdx = photos.length > 0 ? activeIdx % photos.length : 0;
  const distanceLabel =
    typeof shop.distanceKm === 'number' ? formatDistanceKm(shop.distanceKm) : null;

  return (
    <Link
      to={href ?? `/${shop.slug}`}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setIsPaused(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setIsPaused(false);
      }}
      onTouchStart={() => {
        swipedRef.current = false;
      }}
      onClick={handleCardClick}
      className="group block focus:outline-none"
    >
      <div
        onTouchStart={handlePhotoTouchStart}
        onTouchEnd={handlePhotoTouchEnd}
        onTouchCancel={handlePhotoTouchCancel}
        className={`relative aspect-[16/10] w-full rounded-2xl bg-[#141417] overflow-hidden border border-white/[0.06] ${
          photos.length > 1 ? 'touch-pan-y select-none' : ''
        }`}
      >
        {photos.length > 0 ? (
          <div className="absolute inset-0 group-hover:scale-105 transition-transform duration-500 ease-out motion-reduce:transform-none motion-reduce:transition-none">
            {photos.map((url, idx) => (
              <img
                key={`${url}-${idx}`}
                src={url}
                alt={
                  photos.length > 1
                    ? `${shop.name} — foto ${idx + 1} de ${photos.length}`
                    : `Foto de ${shop.name}`
                }
                aria-hidden={idx !== safeIdx}
                loading="lazy"
                decoding="async"
                draggable={false}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ease-in-out motion-reduce:transition-none ${
                  idx === safeIdx ? 'opacity-100' : 'opacity-0'
                }`}
              />
            ))}
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="w-full h-full bg-gradient-to-br from-[#1C1C21] via-[#141417] to-[#0B0B0D] group-hover:scale-105 transition duration-500 ease-out motion-reduce:transform-none motion-reduce:transition-none flex items-center justify-center"
          >
            <span
              className={`font-display font-extrabold text-5xl tracking-tighter select-none ${
                shop.logoUrl ? 'text-white/[0.06]' : 'text-white/15'
              }`}
            >
              {getShopInitials(shop.name)}
            </span>
          </div>
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/70 via-transparent to-transparent"
        />

        {demoBadge && (
          <span className="absolute top-3 left-3 inline-flex items-center bg-[#0B0B0D]/80 backdrop-blur-md border border-white/[0.12] rounded-full px-2.5 py-1 text-[11px] font-medium text-[#FAFAFA]">
            {demoBadge}
          </span>
        )}

        {distanceLabel && (
          <span className="absolute top-3 right-3 inline-flex items-center gap-1 bg-[#0B0B0D]/75 backdrop-blur-md border border-white/10 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#FAFAFA]">
            <MapPin className="w-3 h-3 text-[#9A9AA3]" />
            {distanceLabel}
          </span>
        )}

        {(shop.logoUrl || photos.length > 0) && (
          <div className="absolute bottom-3 left-3 w-12 h-12 rounded-xl bg-[#0B0B0D]/90 border border-white/15 shadow-lg overflow-hidden flex items-center justify-center backdrop-blur-sm">
            {shop.logoUrl ? (
              <img
                src={shop.logoUrl}
                alt={`Logo de ${shop.name}`}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-display font-extrabold text-sm tracking-tight text-[#FAFAFA]">
                {getShopInitials(shop.name)}
              </span>
            )}
          </div>
        )}

        {photos.length > 1 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-1"
          >
            {photos.map((url, idx) => (
              <span
                key={`${url}-${idx}`}
                className={`h-1 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                  idx === safeIdx ? 'w-5 bg-white' : 'w-2.5 bg-white/30'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="pt-3.5 space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display font-bold text-lg text-[#FAFAFA] leading-snug line-clamp-2 group-hover:text-white transition">
                {shop.name}
              </h3>
              {showVerifiedBadge && shop.isVerified && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/[0.08] px-2 py-0.5 text-[10px] font-medium text-neutral-200 shrink-0">
                  <CheckCircle2 className="w-3 h-3 text-white/80" />
                  Verificado
                </span>
              )}
            </div>
            <p className="text-sm text-[#9A9AA3] truncate">
              {CATEGORY_LABELS[shop.category] || 'Barbería'} · {shop.neighborhood}
            </p>
            {showAddressAndHours && shop.addressLine && (
              <p className="text-xs text-[#9A9AA3]/80 truncate">
                {shop.addressLine}, {shop.municipality}
              </p>
            )}
          </div>
          <span className="text-sm font-semibold text-[#FAFAFA] whitespace-nowrap pt-0.5">
            Desde ${shop.minPriceMxn}
          </span>
        </div>

        <div className="pt-1 flex items-center justify-between gap-2 text-xs">
          {shop.slotsToday > 0 ? (
            <span className="inline-flex items-center gap-2 font-medium text-[#D4D4D8] min-w-0">
              <span
                className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">
                {shop.slotsToday} horario{shop.slotsToday === 1 ? '' : 's'} hoy
                {showAddressAndHours && shop.todayHours ? ` · ${shop.todayHours}` : ''}
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 font-medium text-[#9A9AA3] min-w-0">
              <span
                className="w-2 h-2 rounded-full bg-white/25 shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">
                {shop.closedReason === 'CLOSED_TODAY_OVERRIDE'
                  ? 'Cerrado hoy · Agenda mañana'
                  : shop.closedReason === 'WEEKLY_CLOSED'
                    ? 'Cerrado hoy · Próximos días'
                    : showAddressAndHours && shop.todayHours
                      ? `Sin lugares hoy · ${shop.todayHours}`
                      : 'Sin lugares hoy · Próximos días'}
              </span>
            </span>
          )}

          <span className="inline-flex items-center gap-1 font-medium text-[#9A9AA3] group-hover:text-[#FAFAFA] transition shrink-0">
            Reservar
            <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
          </span>
        </div>
      </div>
    </Link>
  );
}

export function HomeSearchPage({ demoMode = false }: { demoMode?: boolean }) {
  const reducedMotion = usePrefersReducedMotion();
  const [q, setQ] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [category, setCategory] = useState('ALL');
  const [openToday, setOpenToday] = useState(false);
  const [openSunday, setOpenSunday] = useState(false);
  const [hasStore, setHasStore] = useState(false);
  const [hasPromos, setHasPromos] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const [shops, setShops] = useState<ShopCard[]>(() =>
    demoMode
      ? filterDemoCatalogCards({
          q: '',
          municipality: '',
          neighborhood: '',
          category: 'ALL',
          openToday: false,
          openSunday: false,
          hasStore: false,
          hasPromos: false,
          userCoords: null
        })
      : []
  );
  const [loading, setLoading] = useState(!demoMode);
  const [error, setError] = useState('');
  const [heroSrc, setHeroSrc] = useState<string | null>('/images/hero-barber.webp');

  const availableNeighborhoods = municipality
    ? ZMG_ZONES.find((z) => z.municipality === municipality)?.neighborhoods || []
    : ZMG_ZONES.flatMap((z) => z.neighborhoods);

  const activeFiltersCount = [
    Boolean(municipality),
    Boolean(neighborhood),
    category !== 'ALL',
    openToday,
    openSunday,
    hasStore,
    hasPromos
  ].filter(Boolean).length;

  function clearFilters() {
    setMunicipality('');
    setNeighborhood('');
    setCategory('ALL');
    setOpenToday(false);
    setOpenSunday(false);
    setHasStore(false);
    setHasPromos(false);
  }

  const requestIdRef = useRef(0);

  async function loadShops(requestId: number) {
    if (demoMode) return;
    setError('');
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (municipality) params.set('municipality', municipality);
      if (neighborhood) params.set('neighborhood', neighborhood);
      if (category !== 'ALL') params.set('category', category);
      if (openToday) params.set('openToday', 'true');
      if (openSunday) params.set('openSunday', '1');
      if (hasStore) params.set('hasStore', '1');
      if (hasPromos) params.set('hasPromos', '1');
      if (userCoords) {
        params.set('lat', String(userCoords.lat));
        params.set('lng', String(userCoords.lng));
      }

      const res = await apiRequest<{ shops: ShopCard[] }>(`/api/public/shops?${params.toString()}`);
      if (requestId !== requestIdRef.current) return;
      setShops(res.shops);
    } catch {
      if (requestId !== requestIdRef.current) return;
      setError('No pudimos cargar la información en este momento');
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }

  function retryLoadShops() {
    if (demoMode) return;
    const requestId = ++requestIdRef.current;
    setLoading(true);
    void loadShops(requestId);
  }

  useEffect(() => {
    if (demoMode) {
      setError('');
      setLoading(false);
      setShops(
        filterDemoCatalogCards({
          q,
          municipality,
          neighborhood,
          category,
          openToday,
          openSunday,
          hasStore,
          hasPromos,
          userCoords
        })
      );
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    const timer = setTimeout(() => {
      void loadShops(requestId);
    }, 180);
    return () => clearTimeout(timer);
  }, [demoMode, q, municipality, neighborhood, category, openToday, openSunday, hasStore, hasPromos, userCoords]);

  function handleNearMeClick() {
    if (userCoords) {
      setUserCoords(null);
      setGeoMessage('');
      return;
    }
    if (!navigator.geolocation) {
      setGeoMessage('Tu navegador no soporta geolocalización GPS.');
      return;
    }
    setGeoLoading(true);
    setGeoMessage('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6))
        });
        setGeoLoading(false);
      },
      () => {
        setGeoLoading(false);
        setGeoMessage('No se pudo obtener tu ubicación. Revisa los permisos GPS del navegador.');
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 120_000 }
    );
  }

  function handleHeroImageError() {
    setHeroSrc(null);
  }

  return (
    <div className="space-y-10 sm:space-y-12">
      {demoMode && (
        <div className="rounded-2xl bg-[#141417] border border-white/[0.08] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#D4D4D8]">
            <span className="w-1.5 h-1.5 rounded-full bg-white/75 shrink-0" aria-hidden="true" />
            <span>Vista previa de Explorar · Así encuentran y eligen tu barbería los clientes</span>
          </div>
        </div>
      )}

      {/* Photographic Editorial Hero */}
      <section className="space-y-4">
        <div className="rounded-3xl overflow-hidden relative bg-[#141417] border border-white/[0.08] min-h-[380px] sm:min-h-[440px] flex flex-col justify-end">
          {heroSrc && (
            <img
              src={heroSrc}
              alt="Barbería editorial en Guadalajara"
              onError={handleHeroImageError}
              className="absolute inset-0 w-full h-full object-cover object-[50%_25%]"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/90 via-[#0B0B0D]/55 to-[#0B0B0D]/25"
          />

          <div className="relative z-10 p-6 sm:p-10 lg:p-12 space-y-6">
            <div className="space-y-3 max-w-3xl">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4D4D8]/80">
                Zona Metropolitana de Guadalajara
              </p>
              <h1 className="font-display text-3xl sm:text-5xl lg:text-[3.25rem] font-extrabold tracking-tight uppercase leading-[1.03] text-[#FAFAFA] max-w-3xl">
                TU CORTE EN GUADALAJARA. SIN FILAS.
              </h1>
              <p className="text-sm sm:text-base text-[#D4D4D8] max-w-xl">
                Reserva directo en las mejores barberías y estéticas de la ZMG, sin esperar en WhatsApp.
              </p>
            </div>

            {/* Single Floating Matte Dark Bar */}
            <div className="bg-[#141417]/90 backdrop-blur-md border border-white/15 rounded-3xl sm:rounded-full p-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shadow-2xl max-w-3xl">
              <div className="flex-1 min-w-0 relative flex items-center">
                <Search className="w-4 h-4 text-[#9A9AA3] absolute left-4 pointer-events-none" />
                <input
                  type="text"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label="Buscar barbería, estética o colonia"
                  placeholder={
                    demoMode
                      ? 'Busca barbería, colonia o servicio...'
                      : 'Busca barbería, estética o colonia...'
                  }
                  className="w-full pl-11 pr-9 py-2.5 bg-transparent text-sm text-[#FAFAFA] placeholder:text-[#9A9AA3] focus:outline-none"
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => setQ('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-3 p-1 text-[#9A9AA3] hover:text-[#FAFAFA] transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFiltersOpen((v) => !v)}
                  aria-expanded={filtersOpen}
                  className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full text-sm font-medium border transition ${
                    filtersOpen
                      ? 'bg-white/20 text-white border-white/35 ring-1 ring-white/20'
                      : activeFiltersCount > 0
                        ? 'bg-white/15 text-white border-white/20 hover:bg-white/20'
                        : 'bg-white/10 text-white border-transparent hover:bg-white/15'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Filtros</span>
                  {activeFiltersCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFFFFF] text-[#0B0B0D] text-[10px] font-bold">
                      {activeFiltersCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={geoLoading}
                  onClick={handleNearMeClick}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition disabled:opacity-60"
                >
                  {userCoords ? (
                    <span className="w-2 h-2 rounded-full bg-[#22C55E]" aria-hidden="true" />
                  ) : (
                    <Crosshair className="w-4 h-4" />
                  )}
                  <span>
                    {geoLoading
                      ? 'Ubicando...'
                      : userCoords
                        ? 'Cerca de mí'
                        : 'Cerca de mí'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Clean Filters Panel */}
        {filtersOpen && (
          <div className="rounded-2xl bg-[#141417] border border-white/[0.08] p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="filter-municipality"
                  className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9A9AA3] mb-2"
                >
                  Municipio
                </label>
                <div className="relative">
                  <select
                    id="filter-municipality"
                    name="municipality"
                    value={municipality}
                    onChange={(e) => {
                      setMunicipality(e.target.value);
                      setNeighborhood('');
                    }}
                    className="w-full pl-3.5 pr-9 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] focus:outline-none focus:border-white/25 transition appearance-none cursor-pointer"
                  >
                    <option value="">Todo Guadalajara (ZMG)</option>
                    {ZMG_ZONES.map((z) => (
                      <option key={z.municipality} value={z.municipality}>
                        {z.municipality}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9A9AA3]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="filter-neighborhood"
                  className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9A9AA3] mb-2"
                >
                  Colonia
                </label>
                <div className="relative">
                  <select
                    id="filter-neighborhood"
                    name="neighborhood"
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    className="w-full pl-3.5 pr-9 py-2.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm text-[#FAFAFA] focus:outline-none focus:border-white/25 transition appearance-none cursor-pointer"
                  >
                    <option value="">Todas las colonias</option>
                    {availableNeighborhoods.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#9A9AA3]"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9A9AA3]">
                Giro
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'ALL', label: 'Todo' },
                  { id: 'BARBERSHOP', label: 'Barberías' },
                  { id: 'SALON', label: 'Estéticas' },
                  { id: 'UNISEX', label: 'Unisex' }
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setCategory(pill.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition border ${
                      category === pill.id
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                        : 'bg-white/[0.04] text-[#9A9AA3] border-white/[0.08] hover:text-[#FAFAFA] hover:bg-white/[0.08]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/[0.08]">
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs text-[#FAFAFA] cursor-pointer select-none mr-1">
                  <input
                    type="checkbox"
                    checked={openToday}
                    onChange={(e) => setOpenToday(e.target.checked)}
                    className="rounded accent-[#FFFFFF] w-4 h-4 bg-[#0B0B0D] border-white/20"
                  />
                  Solo con lugares libres hoy
                </label>

                {[
                  {
                    key: 'openSunday',
                    label: 'Abierto en domingo',
                    active: openSunday,
                    toggle: () => setOpenSunday((v) => !v)
                  },
                  {
                    key: 'hasStore',
                    label: 'Con tienda',
                    active: hasStore,
                    toggle: () => setHasStore((v) => !v)
                  },
                  {
                    key: 'hasPromos',
                    label: 'Con promociones',
                    active: hasPromos,
                    toggle: () => setHasPromos((v) => !v)
                  }
                ].map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.toggle}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                      chip.active
                        ? 'bg-[#FFFFFF] text-[#0B0B0D] border-[#FFFFFF]'
                        : 'bg-white/[0.04] text-[#9A9AA3] border-white/[0.08] hover:text-[#FAFAFA] hover:bg-white/[0.08]'
                    }`}
                  >
                    {chip.active ? '✓ ' : ''}
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                {loading && (
                  <span
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-1.5 text-xs text-[#9A9AA3]"
                  >
                    <Loader2
                      aria-hidden="true"
                      className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                    />
                    Actualizando...
                  </span>
                )}
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 transition"
                >
                  Limpiar filtros
                </button>
              </div>
            </div>
          </div>
        )}

        {geoMessage && (
          <div className="rounded-xl bg-[#141417] border border-white/[0.08] px-4 py-2.5 text-xs text-[#D4D4D8]">
            {geoMessage}
          </div>
        )}
      </section>

      {/* Editorial Catalog Grid */}
      <section className="space-y-6">
        {(() => {
          const trimmedQuery = q.trim();
          const hasActiveSearchOrFilters = activeFiltersCount > 0 || Boolean(trimmedQuery);
          const isDirectoryEmpty = !loading && !error && shops.length === 0 && !hasActiveSearchOrFilters;

          return (
            <>
              {!isDirectoryEmpty && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <h2
                      aria-live="polite"
                      className="font-display text-lg font-bold tracking-tight text-[#FAFAFA] inline-flex items-center gap-2"
                    >
                      {loading && (
                        <Loader2
                          aria-hidden="true"
                          className="w-4 h-4 text-[#9A9AA3] animate-spin motion-reduce:animate-none shrink-0"
                        />
                      )}
                      {loading
                        ? shops.length > 0
                          ? 'Actualizando resultados...'
                          : 'Buscando locales...'
                        : `${shops.length} negocio${shops.length === 1 ? '' : 's'} disponible${shops.length === 1 ? '' : 's'}`}
                    </h2>
                    {userCoords && (
                      <button
                        type="button"
                        onClick={() => setUserCoords(null)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium bg-white/10 text-[#FAFAFA] px-3 py-1 rounded-full hover:bg-white/15 transition"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" aria-hidden="true" />
                        Ordenado por cercanía <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <Link
                    to="/registro"
                    className="text-xs font-medium text-[#9A9AA3] hover:text-[#FAFAFA] transition"
                  >
                    ¿Tienes barbería o estética? Regístrala →
                  </Link>
                </div>
              )}

              {!loading && error && shops.length > 0 && (
                <div className="p-4 rounded-2xl bg-[#141417] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm text-[#FAFAFA]">
                    No pudimos cargar la información en este momento
                  </span>
                  <button
                    type="button"
                    onClick={retryLoadShops}
                    className="inline-flex items-center px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {!loading && error && shops.length === 0 && (
                <div className="p-10 rounded-2xl bg-[#141417] border border-white/[0.08] text-center space-y-4">
                  <div className="font-display text-base font-bold text-[#FAFAFA]">
                    No pudimos cargar la información en este momento
                  </div>
                  <p className="text-sm text-[#9A9AA3]">
                    Hubo un problema temporal al conectar con el servidor. Intenta nuevamente.
                  </p>
                  <button
                    type="button"
                    onClick={retryLoadShops}
                    className="inline-flex items-center px-5 py-2.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs font-semibold transition"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {isDirectoryEmpty && (
                <div className="p-10 sm:p-12 rounded-2xl bg-[#141417] border border-white/[0.08] text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-full bg-[#1C1C21] border border-white/[0.08] flex items-center justify-center">
                    <Scissors className="w-5 h-5 text-[#FAFAFA]" />
                  </div>
                  <div className="space-y-2 max-w-md mx-auto">
                    <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#FAFAFA]">
                      Estamos sumando las primeras barberías y estéticas de Guadalajara
                    </h2>
                    <p className="text-sm text-[#9A9AA3]">
                      ¿Tienes una barbería o estética en la ZMG? Crea tu perfil gratis y empieza a recibir citas hoy.
                    </p>
                  </div>
                  <div className="pt-1">
                    <Link
                      to="/registro"
                      className="inline-flex items-center justify-center px-6 py-3 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-sm font-semibold tracking-tight transition"
                    >
                      Registrar mi negocio
                    </Link>
                  </div>
                </div>
              )}

              {!loading && !error && shops.length === 0 && hasActiveSearchOrFilters && (() => {
                const isTextOnlySearch = Boolean(trimmedQuery) && activeFiltersCount === 0;
                const isCombinedSearch = Boolean(trimmedQuery) && activeFiltersCount > 0;
                const emptyTitle = isTextOnlySearch
                  ? `No encontramos negocios para '${trimmedQuery}' — intenta con otro nombre o colonia`
                  : isCombinedSearch
                    ? `No encontramos negocios para '${trimmedQuery}' con esos filtros`
                    : 'No encontramos negocios con estos filtros.';
                const emptySubtitle = isTextOnlySearch
                  ? 'Revisa la ortografía o explora todos los locales disponibles en la ZMG.'
                  : isCombinedSearch
                    ? 'Prueba quitando algunos filtros o buscando otro nombre o colonia.'
                    : 'Prueba limpiando los filtros o cambiando de colonia.';
                const emptyActionLabel = isTextOnlySearch
                  ? 'Limpiar búsqueda'
                  : isCombinedSearch
                    ? 'Limpiar búsqueda y filtros'
                    : 'Limpiar filtros';

                return (
                  <div className="p-10 rounded-2xl bg-[#141417] border border-white/[0.08] text-center space-y-3">
                    <div className="font-display text-base font-bold text-[#FAFAFA]">{emptyTitle}</div>
                    <p className="text-sm text-[#9A9AA3]">{emptySubtitle}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setQ('');
                        clearFilters();
                      }}
                      className="inline-flex items-center px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition"
                    >
                      {emptyActionLabel}
                    </button>
                  </div>
                );
              })()}
            </>
          );
        })()}

        {loading && shops.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="space-y-3.5 animate-pulse">
                <div className="aspect-[16/10] w-full rounded-2xl bg-[#141417] border border-white/[0.06]" />
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="h-5 w-2/3 rounded bg-[#1C1C21]" />
                    <div className="h-4 w-1/2 rounded bg-[#141417]" />
                  </div>
                  <div className="h-4 w-16 rounded bg-[#1C1C21]" />
                </div>
                <div className="h-3.5 w-1/3 rounded bg-[#141417]" />
              </div>
            ))}
          </div>
        ) : (
          <div
            aria-busy={loading}
            className={`${
              shops.length <= 2
                ? 'grid grid-cols-1 md:grid-cols-2 gap-8'
                : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8'
            } transition-opacity duration-200 motion-reduce:transition-none ${
              loading ? 'opacity-60' : 'opacity-100'
            }`}
          >
            {shops.map((shop) => (
              <ShopCatalogCard
                key={shop.id}
                shop={shop}
                reducedMotion={reducedMotion}
                href={demoMode ? `/demos/${shop.slug}` : undefined}
                demoBadge={demoMode ? shop.demoBadge : undefined}
                showVerifiedBadge={demoMode}
                showAddressAndHours={demoMode}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
