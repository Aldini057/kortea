import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  MapPin,
  Scissors,
  Clock,
  CheckCircle2,
  ArrowRight,
  Crosshair,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { apiRequest } from '../api.js';
import { formatDistanceKm } from '../../shared/geo.js';
import { CATEGORY_LABELS, ZMG_ZONES } from '../../shared/zmgZones.js';

interface ShopCard {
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
  minPriceMxn: number;
  slotsToday: number;
  closedReason: string;
  todayHours: string | null;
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

export function HomeSearchPage() {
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
  const [shops, setShops] = useState<ShopCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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

  async function loadShops() {
    setLoading(true);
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
      setShops(res.shops);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las barberías.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadShops();
    }, 180);
    return () => clearTimeout(timer);
  }, [q, municipality, neighborhood, category, openToday, openSunday, hasStore, hasPromos, userCoords]);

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

  return (
    <div className="space-y-6">
      {/* Hero & Minimalist Search Bar */}
      <section className="rounded-2xl bg-[#1B1916] text-[#F5F2ED] p-5 sm:p-7 shadow-md border border-[#504d46] space-y-4">
        <div className="space-y-1.5 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#484036] text-[#c3baad] px-2.5 py-1 rounded-full border border-[#504d46]">
            <MapPin className="w-3.5 h-3.5" /> Zona Metropolitana de Guadalajara
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#F5F2ED]">
            Encuentra tu barbería o estética y aparta horario en segundos
          </h1>
          <p className="text-sm text-[#c3baad]">
            Sin descargar aplicaciones ni esperar horas en WhatsApp. Elige día, manda tu solicitud y
            el barbero o estilista te confirma directo.
          </p>
        </div>

        {/* Single Clean Row: Search Input + Filtros + Cerca de mí */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
          <div className="flex-1 min-w-0 relative">
            <Search className="w-4 h-4 text-[#c3baad] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nombre o colonia (ej. Chapultepec)"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#121310] border border-[#504d46] text-sm text-[#F5F2ED] placeholder:text-[#c3baad]/60 focus:outline-none focus:border-[#c3baad]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold border transition ${
                filtersOpen || activeFiltersCount > 0
                  ? 'bg-[#484036] border-[#c3baad] text-[#F5F2ED]'
                  : 'bg-[#121310] border-[#504d46] text-[#F5F2ED] hover:border-[#c3baad]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4 text-[#c3baad]" />
              <span>Filtros</span>
              {activeFiltersCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#694a37] text-[#F5F2ED] text-[11px] font-bold">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            <button
              type="button"
              disabled={geoLoading}
              onClick={handleNearMeClick}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition border ${
                userCoords
                  ? 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60 hover:bg-emerald-900/60'
                  : 'bg-[#694a37] hover:bg-[#7D5A44] text-[#F5F2ED] border-[#694a37]'
              }`}
            >
              <Crosshair className="w-4 h-4" />
              <span>
                {geoLoading
                  ? 'Ubicando...'
                  : userCoords
                    ? 'Cerca de mí (Activo)'
                    : 'Cerca de mí'}
              </span>
            </button>
          </div>
        </div>

        {/* Collapsible Filters Panel */}
        {filtersOpen && (
          <div className="rounded-xl bg-[#121310] border border-[#504d46] p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#c3baad] mb-1">
                  Municipio
                </label>
                <select
                  value={municipality}
                  onChange={(e) => {
                    setMunicipality(e.target.value);
                    setNeighborhood('');
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[#1B1916] border border-[#504d46] text-sm text-[#F5F2ED] focus:outline-none focus:border-[#c3baad]"
                >
                  <option value="">Todo Guadalajara (ZMG)</option>
                  {ZMG_ZONES.map((z) => (
                    <option key={z.municipality} value={z.municipality}>
                      {z.municipality}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#c3baad] mb-1">
                  Colonia
                </label>
                <select
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#1B1916] border border-[#504d46] text-sm text-[#F5F2ED] focus:outline-none focus:border-[#c3baad]"
                >
                  <option value="">Todas las colonias</option>
                  {availableNeighborhoods.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#c3baad]">
                Giro
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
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
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                      category === pill.id
                        ? pill.id === 'SALON'
                          ? 'bg-[#c3baad] text-[#121310] border-[#c3baad]'
                          : 'bg-[#694a37] text-[#F5F2ED] border-[#694a37]'
                        : 'bg-[#1B1916] text-[#c3baad] border-[#504d46] hover:text-[#F5F2ED] hover:border-[#c3baad]'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#504d46]/60">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-[#F5F2ED] cursor-pointer select-none mr-1">
                  <input
                    type="checkbox"
                    checked={openToday}
                    onChange={(e) => setOpenToday(e.target.checked)}
                    className="rounded accent-[#694a37] w-4 h-4"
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
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      chip.active
                        ? 'bg-[#694a37] text-[#F5F2ED] border-[#7D5A44]'
                        : 'bg-[#1B1916] text-[#c3baad] border-[#504d46] hover:text-[#F5F2ED] hover:border-[#c3baad]'
                    }`}
                  >
                    {chip.active ? '✓ ' : ''}
                    {chip.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-[#c3baad] hover:text-[#F5F2ED] underline"
              >
                Limpiar filtros
              </button>
            </div>
          </div>
        )}

        {geoMessage && <div className="text-xs text-amber-300">{geoMessage}</div>}
      </section>

      {/* Results List */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display text-base font-bold text-[#F5F2ED]">
              {loading
                ? 'Buscando locales...'
                : `${shops.length} negocio${shops.length === 1 ? '' : 's'} disponible${shops.length === 1 ? '' : 's'}`}
            </h2>
            {userCoords && (
              <button
                type="button"
                onClick={() => setUserCoords(null)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 px-2.5 py-0.5 rounded-full hover:bg-emerald-900/60"
              >
                Ordenado por cercanía a tu ubicación <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <Link to="/registro" className="text-xs font-semibold text-[#c3baad] hover:text-[#F5F2ED] hover:underline">
            ¿Tienes barbería o estética? Regístrala gratis →
          </Link>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-950/60 border border-red-700/60 text-sm text-red-300">
            {error}
          </div>
        )}

        {!loading && shops.length === 0 && (
          <div className="p-8 rounded-2xl bg-[#1B1916] border border-[#504d46] text-center space-y-2">
            <Scissors className="w-8 h-8 text-[#c3baad] mx-auto" />
            <div className="font-semibold text-[#F5F2ED]">
              No encontramos locales con esos filtros
            </div>
            <p className="text-sm text-[#c3baad]">
              Prueba cambiando la colonia o quitando el filtro de lugares hoy.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {shops.map((shop) => {
            const isSalon = shop.category === 'SALON' || shop.category === 'UNISEX';
            const distanceLabel =
              typeof shop.distanceKm === 'number' ? formatDistanceKm(shop.distanceKm) : null;
            return (
              <Link
                key={shop.id}
                to={`/${shop.slug}`}
                className="group block rounded-2xl bg-[#1B1916] border border-[#504d46] hover:border-[#c3baad] p-4 sm:p-5 transition shadow-sm"
              >
                <div className="flex items-start gap-3.5">
                  {shop.logoUrl ? (
                    <img
                      src={shop.logoUrl}
                      alt={`Logo de ${shop.name}`}
                      loading="lazy"
                      className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl object-cover shrink-0 border border-[#504d46]/60 bg-[#121310]"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl shrink-0 border border-[#504d46]/60 bg-[#484036] text-[#F5F2ED] flex items-center justify-center font-display font-extrabold text-xl sm:text-2xl tracking-tight"
                    >
                      {getShopInitials(shop.name)}
                    </div>
                  )}

                  <div className="flex-1 min-w-0 flex items-start justify-between gap-2.5">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                            isSalon
                              ? 'bg-[#484036] text-[#c3baad] border-[#504d46]'
                              : 'bg-amber-950/60 text-amber-300 border-amber-700/60'
                          }`}
                        >
                          {CATEGORY_LABELS[shop.category] || 'Barbería'}
                        </span>
                        {shop.isVerified && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 px-2 py-0.5 rounded-full">
                            <CheckCircle2 className="w-3 h-3" /> Verificado
                          </span>
                        )}
                        {distanceLabel && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#484036] text-[#F5F2ED] border border-[#504d46] px-2 py-0.5 rounded-full">
                            <MapPin className="w-2.5 h-2.5 text-[#c3baad]" /> {distanceLabel}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-bold text-base text-[#F5F2ED] group-hover:text-[#c3baad] transition leading-snug">
                        {shop.name}
                      </h3>
                      <div className="text-xs text-[#c3baad]">
                        {shop.neighborhood}, {shop.municipality}
                      </div>
                      <div className="text-xs text-[#c3baad]/80 truncate">{shop.addressLine}</div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[11px] text-[#c3baad]">Desde</div>
                      <div className="font-display font-bold text-base text-[#c3baad]">
                        ${shop.minPriceMxn}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#504d46]/60 flex items-center justify-between gap-2 text-xs">
                  {shop.slotsToday > 0 ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                      <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                      {shop.slotsToday} horario{shop.slotsToday === 1 ? '' : 's'} libre
                      {shop.slotsToday === 1 ? '' : 's'} hoy
                    </span>
                  ) : shop.closedReason === 'CLOSED_TODAY_OVERRIDE' ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-red-400">
                      <Clock className="w-3.5 h-3.5" /> Cerrado por hoy (agenda mañana)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#c3baad]">
                      <Clock className="w-3.5 h-3.5" /> Sin lugares hoy • Ver próximos días
                    </span>
                  )}

                  <span className="inline-flex items-center gap-1 font-semibold text-[#F5F2ED] group-hover:text-[#c3baad] group-hover:translate-x-0.5 transition">
                    Ver horarios <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
