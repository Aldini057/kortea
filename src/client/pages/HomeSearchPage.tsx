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
  minPriceMxn: number;
  slotsToday: number;
  closedReason: string;
  todayHours: string | null;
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
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const [shops, setShops] = useState<ShopCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const availableNeighborhoods = municipality
    ? ZMG_ZONES.find((z) => z.municipality === municipality)?.neighborhoods || []
    : ZMG_ZONES.flatMap((z) => z.neighborhoods);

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
      {/* Hero & Search Bar */}
      <section className="rounded-2xl bg-[#141210] text-[#FAF8F5] p-5 sm:p-7 shadow-md border border-stone-800 space-y-4">
        <div className="space-y-1.5 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold bg-amber-500/20 text-amber-300 px-2.5 py-1 rounded-full border border-amber-500/30">
            <MapPin className="w-3.5 h-3.5" /> Zona Metropolitana de Guadalajara
          </span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
            Encuentra tu barbería o estética y aparta horario en segundos
          </h1>
          <p className="text-sm text-stone-300">
            Sin descargar aplicaciones ni esperar horas en WhatsApp. Elige día, manda tu solicitud y
            el barbero o estilista te confirma directo.
          </p>
        </div>

        {/* Search Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-1">
          <div className="sm:col-span-5 relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Busca por nombre o colonia (ej. Imperial, Americana)..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#1F1C18] border border-stone-700 text-sm text-white placeholder:text-stone-400 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={municipality}
              onChange={(e) => {
                setMunicipality(e.target.value);
                setNeighborhood('');
              }}
              className="w-full px-3 py-2.5 rounded-xl bg-[#1F1C18] border border-stone-700 text-sm text-white focus:outline-none focus:border-amber-400"
            >
              <option value="">Todo Guadalajara (ZMG)</option>
              {ZMG_ZONES.map((z) => (
                <option key={z.municipality} value={z.municipality}>
                  {z.municipality}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-4">
            <select
              value={neighborhood}
              onChange={(e) => setNeighborhood(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#1F1C18] border border-stone-700 text-sm text-white focus:outline-none focus:border-amber-400"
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

        {/* Category Pills, Near Me GPS & Open Today Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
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
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  category === pill.id
                    ? pill.id === 'SALON'
                      ? 'bg-[#C26D53] text-white font-semibold'
                      : 'bg-amber-500 text-stone-950 font-semibold'
                    : 'bg-[#1F1C18] text-stone-300 border border-stone-700 hover:bg-stone-800'
                }`}
              >
                {pill.label}
              </button>
            ))}

            <button
              type="button"
              disabled={geoLoading}
              onClick={handleNearMeClick}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                userCoords
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                  : 'bg-[#1F1C18] text-amber-300 border-amber-500/40 hover:bg-stone-800'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              {geoLoading
                ? 'Ubicando...'
                : userCoords
                  ? '📍 Cerca de mí (Activo)'
                  : '📍 Cerca de mí'}
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-stone-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={openToday}
              onChange={(e) => setOpenToday(e.target.checked)}
              className="rounded accent-amber-500 w-4 h-4"
            />
            Solo con lugares libres hoy
          </label>
        </div>

        {/* Extra PRD Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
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
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/60'
                  : 'bg-[#1F1C18] text-stone-300 border-stone-700 hover:border-stone-500'
              }`}
            >
              {chip.active ? '✓ ' : ''}
              {chip.label}
            </button>
          ))}
        </div>

        {geoMessage && <div className="text-xs text-amber-300">{geoMessage}</div>}
      </section>

      {/* Results List */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display text-base font-bold text-[#141210]">
              {loading
                ? 'Buscando locales...'
                : `${shops.length} negocio${shops.length === 1 ? '' : 's'} disponible${shops.length === 1 ? '' : 's'}`}
            </h2>
            {userCoords && (
              <button
                type="button"
                onClick={() => setUserCoords(null)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full hover:bg-emerald-100"
              >
                Ordenado por cercanía a tu ubicación <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <Link to="/registro" className="text-xs font-semibold text-amber-700 hover:underline">
            ¿Tienes barbería o estética? Regístrala gratis →
          </Link>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {!loading && shops.length === 0 && (
          <div className="p-8 rounded-2xl bg-white border border-stone-200 text-center space-y-2">
            <Scissors className="w-8 h-8 text-stone-400 mx-auto" />
            <div className="font-semibold text-stone-800">
              No encontramos locales con esos filtros
            </div>
            <p className="text-sm text-stone-500">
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
                className="group block rounded-2xl bg-white border border-stone-200 hover:border-[#141210] p-4 sm:p-5 transition shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                          isSalon
                            ? 'bg-[#FBF0EC] text-[#9A4732] border-[#E7C2B5]'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {CATEGORY_LABELS[shop.category] || 'Barbería'}
                      </span>
                      {shop.isVerified && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                          <CheckCircle2 className="w-3 h-3" /> Verificado
                        </span>
                      )}
                      {distanceLabel && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#141210] text-amber-300 px-2 py-0.5 rounded-full">
                          <MapPin className="w-2.5 h-2.5" /> {distanceLabel}
                        </span>
                      )}
                    </div>
                    <h3
                      className={`font-display font-bold text-base text-[#141210] transition ${
                        isSalon ? 'group-hover:text-[#C26D53]' : 'group-hover:text-amber-700'
                      }`}
                    >
                      {shop.name}
                    </h3>
                    <div className="text-xs text-stone-500">
                      {shop.neighborhood}, {shop.municipality}
                    </div>
                    <div className="text-xs text-stone-500 truncate">{shop.addressLine}</div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xs text-stone-500">Desde</div>
                    <div className="font-display font-bold text-base text-[#141210]">
                      ${shop.minPriceMxn}
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between gap-2 text-xs">
                  {shop.slotsToday > 0 ? (
                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      {shop.slotsToday} horario{shop.slotsToday === 1 ? '' : 's'} libre
                      {shop.slotsToday === 1 ? '' : 's'} hoy
                    </span>
                  ) : shop.closedReason === 'CLOSED_TODAY_OVERRIDE' ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-red-600">
                      <Clock className="w-3.5 h-3.5" /> Cerrado por hoy (agenda mañana)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-medium text-stone-500">
                      <Clock className="w-3.5 h-3.5" /> Sin lugares hoy • Ver próximos días
                    </span>
                  )}

                  <span className="inline-flex items-center gap-1 font-semibold text-[#141210] group-hover:translate-x-0.5 transition">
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
