import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import { ExternalLink, LogOut, Menu, Power, Settings, ShoppingBag, Sparkles } from 'lucide-react';
import { HomeSearchPage } from './pages/HomeSearchPage.js';
import { ShopProfilePage } from './pages/ShopProfilePage.js';
import { DemosPage } from './pages/DemosPage.js';
import { AppointmentTrackPage } from './pages/AppointmentTrackPage.js';
import { AuthPage } from './pages/AuthPage.js';
import { OwnerPanelPage } from './pages/OwnerPanelPage.js';
import { OnboardingPage } from './pages/OnboardingPage.js';
import { ClientAuthPage } from './pages/ClientAuthPage.js';
import { ClientDashboardPage } from './pages/ClientDashboardPage.js';
import { StaffChairPage } from './pages/StaffChairPage.js';
import { AdminPanelPage } from './pages/AdminPanelPage.js';
import { LegalPage } from './pages/LegalPage.js';
import { registerKorteaServiceWorker } from './pwa.js';
import { ConfirmModal } from '../components/ConfirmModal.js';
import { CloseTodayModal, type CloseTodaySummary } from '../components/CloseTodayModal.js';
import { NotFoundPage } from '../components/NotFoundPage.js';
import {
  apiRequest,
  clearAllSessions,
  clientApiRequest,
  formatDateFriendly,
  formatTime12,
  getActiveSessionRole,
  getAuthToken,
  getClientToken,
  getSavedOwnerShop,
  isAuthError,
  saveOwnerShop,
  setAuthToken,
  setClientToken,
  type OwnerShopSummary,
  type SessionRole
} from './api.js';

interface ClientAlert {
  id: string;
  status: string;
  date: string;
  startTime: string;
  proposedDate: string | null;
  proposedStartTime: string | null;
  shopName: string;
  serviceName: string;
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

function ClientAlertBanner({
  topAlert,
  onDismiss
}: {
  topAlert: ClientAlert | null;
  onDismiss: (id: string) => void;
}) {
  const { pathname } = useLocation();
  if (!topAlert || pathname === '/panel' || pathname.startsWith('/panel/')) {
    return null;
  }

  return (
    <div className="bg-[#141417] border-b border-white/[0.08] px-4 sm:px-6 py-3 text-xs text-[#D4D4D8]">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 font-medium">
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full shrink-0 ${
              topAlert.status === 'CONFIRMED'
                ? 'bg-[#22C55E]'
                : topAlert.status === 'COUNTER_PROPOSED'
                  ? 'bg-[#FAFAFA]'
                  : 'bg-[#F87171]'
            }`}
          />
          <span>
            {topAlert.status === 'CONFIRMED' && (
              <>
                <strong className="text-[#FAFAFA]">¡Cita confirmada!</strong> {topAlert.shopName} aceptó tu cita (
                {formatDateFriendly(topAlert.date)} {formatTime12(topAlert.startTime)}).
              </>
            )}
            {topAlert.status === 'COUNTER_PROPOSED' && (
              <>
                <strong className="text-[#FAFAFA]">Nuevo horario sugerido:</strong> {topAlert.shopName} te ofrece{' '}
                {formatDateFriendly(topAlert.proposedDate || '')} a las{' '}
                {formatTime12(topAlert.proposedStartTime || '')}.
              </>
            )}
            {topAlert.status === 'REJECTED' && (
              <>
                <strong className="text-[#FAFAFA]">Solicitud rechazada:</strong> {topAlert.shopName} no pudo confirmar el
                horario elegido.
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/mis-citas"
            className="px-3.5 py-1.5 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] font-semibold transition"
          >
            Ver en Mis Citas
          </Link>
          {topAlert.status !== 'COUNTER_PROPOSED' && (
            <button
              type="button"
              onClick={() => onDismiss(topAlert.id)}
              className="text-[#9A9AA3] hover:text-[#FAFAFA] underline underline-offset-4 font-medium transition"
            >
              Entendido
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function navLinkClass(active: boolean): string {
  return active
    ? 'inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-[#1C1C21] border border-white/[0.12] text-xs sm:text-sm font-semibold text-[#FFFFFF] transition'
    : 'inline-flex items-center gap-1.5 whitespace-nowrap px-1.5 sm:px-2 py-1 text-xs sm:text-sm font-medium text-[#9A9AA3] hover:text-[#FFFFFF] transition';
}

function AppHeader({
  sessionRole,
  alertsCount,
  ownerShop,
  ownerShopLoading,
  ownerToggleBusy,
  onToggleCloseToday,
  onSyncClosedToday,
  onOwnerLogout
}: {
  sessionRole: SessionRole;
  alertsCount: number;
  ownerShop: OwnerShopSummary | null;
  ownerShopLoading: boolean;
  ownerToggleBusy: boolean;
  onToggleCloseToday: (opts?: {
    mode?: 'TOGGLE' | 'CLOSE' | 'OPEN';
    cancelTodayAppointments?: boolean;
  }) => Promise<{
    ok: boolean;
    error?: string;
    isClosedRestOfToday?: boolean;
    cancelledAppointmentsCount?: number;
  }>;
  onSyncClosedToday: (isClosedRestOfToday: boolean) => void;
  onOwnerLogout: () => void;
}) {
  const { pathname } = useLocation();
  const [ownerMenuOpen, setOwnerMenuOpen] = useState(false);
  const [closeTodayConfirmOpen, setCloseTodayConfirmOpen] = useState(false);
  const [closeTodaySummary, setCloseTodaySummary] = useState<CloseTodaySummary | null>(null);
  const [closeTodaySummaryLoading, setCloseTodaySummaryLoading] = useState(false);
  const [closeTodaySummaryError, setCloseTodaySummaryError] = useState('');
  const [closeTodayActionError, setCloseTodayActionError] = useState('');
  const [closeTodaySubmittingMode, setCloseTodaySubmittingMode] = useState<
    'pause' | 'cancel-all' | null
  >(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [ownerLogoFailed, setOwnerLogoFailed] = useState(false);
  const ownerMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOwnerLogoFailed(false);
  }, [ownerShop?.logoUrl]);

  const loadCloseTodaySummary = useCallback(async (isActive: () => boolean) => {
    setCloseTodaySummaryLoading(true);
    setCloseTodaySummaryError('');
    setCloseTodayActionError('');
    try {
      const res = await apiRequest<CloseTodaySummary>(
        '/api/panel/close-today-summary',
        {},
        'owner'
      );
      if (!isActive()) return;
      if (res.isClosedRestOfToday) {
        onSyncClosedToday(true);
        setCloseTodayConfirmOpen(false);
        return;
      }
      setCloseTodaySummary(res);
    } catch (err) {
      if (!isActive()) return;
      setCloseTodaySummaryError(
        err instanceof Error ? err.message : 'No se pudo consultar tus citas de hoy.'
      );
    } finally {
      if (isActive()) setCloseTodaySummaryLoading(false);
    }
  }, [onSyncClosedToday]);

  useEffect(() => {
    if (!closeTodayConfirmOpen) return;
    let active = true;
    void loadCloseTodaySummary(() => active);
    return () => {
      active = false;
    };
  }, [closeTodayConfirmOpen, loadCloseTodaySummary]);

  useEffect(() => {
    setOwnerMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (sessionRole !== 'owner') {
      setOwnerMenuOpen(false);
      setCloseTodayConfirmOpen(false);
      setLogoutConfirmOpen(false);
    }
  }, [sessionRole]);

  useEffect(() => {
    if (!ownerMenuOpen) return;
    const onPointerDown = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (ownerMenuRef.current && target && !ownerMenuRef.current.contains(target)) {
        setOwnerMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOwnerMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [ownerMenuOpen]);

  const isDemoRoute = pathname === '/demos' || pathname.startsWith('/demos/');
  const explorarHref = isDemoRoute ? '/demos' : '/';
  const isExplorarActive = isDemoRoute ? pathname === '/demos' : pathname === '/';
  const isClientAuthActive = pathname === '/cliente' || pathname === '/mis-citas';
  const isBusinessAuthActive = pathname === '/acceso' || pathname === '/registro';
  const isMisCitasActive = pathname === '/mis-citas' || pathname.startsWith('/c/');
  const isPanelActive = pathname === '/panel' || pathname.startsWith('/panel/');
  const isSillaActive = pathname === '/silla' || pathname.startsWith('/silla/');
  const isAdminActive = pathname === '/admin' || pathname.startsWith('/admin/');
  const isOwner = sessionRole === 'owner';

  return (
    <header
      className={`sticky top-0 ${
        ownerMenuOpen ? 'z-[70]' : 'z-30'
      } bg-[#0B0B0D]/85 backdrop-blur-md border-b border-white/[0.08] h-16`}
    >
      <div className="max-w-6xl mx-auto px-3 sm:px-6 h-full flex items-center justify-between gap-2 sm:gap-4">
        <Link
          to={explorarHref}
          className="flex items-center gap-2.5 shrink-0 focus:outline-none"
        >
          <span className="font-display text-base sm:text-xl font-extrabold tracking-tighter text-[#FAFAFA]">
            KORTEA
          </span>
          <span className="hidden sm:inline-flex text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9A9AA3] border border-white/[0.12] rounded-full px-2 py-0.5 leading-none">
            GDL
          </span>
        </Link>

        <nav className="flex items-center gap-1.5 sm:gap-5 shrink-0">
          <Link
            to={explorarHref}
            aria-current={isExplorarActive ? 'page' : undefined}
            className={navLinkClass(isExplorarActive)}
          >
            Explorar
          </Link>

          {sessionRole === 'visitor' && (
            <>
              <Link
                to="/cliente"
                aria-current={isClientAuthActive ? 'page' : undefined}
                className={navLinkClass(isClientAuthActive)}
              >
                Soy cliente
              </Link>
              <Link
                to="/acceso"
                aria-current={isBusinessAuthActive ? 'page' : undefined}
                className="inline-flex items-center justify-center whitespace-nowrap px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs sm:text-sm font-semibold tracking-tight transition shrink-0"
              >
                Soy negocio
              </Link>
            </>
          )}

          {sessionRole === 'client' && (
            <Link
              to="/mis-citas"
              aria-current={isMisCitasActive ? 'page' : undefined}
              className={navLinkClass(isMisCitasActive)}
            >
              <span>Mis Citas</span>
              {alertsCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFFFFF] text-[#0B0B0D] text-[10px] font-bold">
                  {alertsCount}
                </span>
              )}
            </Link>
          )}

          {isOwner &&
            (pathname === '/panel/bienvenida' ? (
              <div className="flex items-center gap-2 shrink-0">
                <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-[#141417] border border-white/[0.10] text-[11px] font-semibold text-[#9A9AA3]">
                  Configuración inicial
                </span>
                <button
                  type="button"
                  onClick={() => setLogoutConfirmOpen(true)}
                  className="min-h-[36px] px-3 rounded-full border border-white/[0.14] hover:border-white/[0.3] text-xs font-semibold text-[#FAFAFA] inline-flex items-center gap-1.5 transition shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            ) : (
            <>
              <Link
                to={
                  ownerShop?.onboardingCompleted === false ||
                  (ownerShop?.onboarding_completed !== undefined &&
                    Number(ownerShop.onboarding_completed) === 0)
                    ? '/panel/bienvenida'
                    : '/panel'
                }
                aria-current={isPanelActive ? 'page' : undefined}
                className={navLinkClass(isPanelActive)}
              >
                Mi Panel
              </Link>

              {ownerShop ? (
                <div ref={ownerMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-label="Menú de la barbería"
                  aria-expanded={ownerMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setOwnerMenuOpen((v) => !v)}
                  className="h-9 sm:h-10 pl-1.5 pr-2.5 sm:pl-2 sm:pr-3 rounded-full bg-[#141417] border border-white/[0.12] hover:border-white/[0.25] text-[#FAFAFA] inline-flex items-center gap-1.5 transition relative shrink-0"
                >
                  {ownerShop.logoUrl && !ownerLogoFailed ? (
                    <img
                      src={ownerShop.logoUrl}
                      alt={ownerShop.name}
                      onError={() => setOwnerLogoFailed(true)}
                      className="w-6 h-6 rounded-full object-cover border border-white/[0.12] shrink-0"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#1C1C21] border border-white/[0.12] text-[10px] font-bold text-[#FAFAFA] inline-flex items-center justify-center shrink-0">
                      {getShopInitials(ownerShop.name)}
                    </span>
                  )}
                  <Menu className="w-4 h-4 text-[#FAFAFA] shrink-0" />
                  {ownerShop.isClosedRestOfToday && (
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full bg-red-500 ring-2 ring-[#0B0B0D] absolute -top-0.5 -right-0.5"
                    />
                  )}
                </button>

                {ownerMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 z-[70] rounded-2xl bg-[#141417] border border-white/[0.12] shadow-2xl p-1.5"
                  >
                    <div className="px-3 py-2.5 border-b border-white/[0.08] mb-1">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-sm font-bold text-[#FAFAFA] truncate">
                          {ownerShop.name}
                        </span>
                        {ownerShop.isClosedRestOfToday && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-950/70 border border-red-700/60 text-red-300 shrink-0">
                            Cerrado hoy
                          </span>
                        )}
                      </div>
                    </div>

                    {ownerShop?.slug ? (
                      <a
                        href={`/${ownerShop.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        role="menuitem"
                        onClick={() => setOwnerMenuOpen(false)}
                        className="min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium text-[#FAFAFA] hover:bg-white/[0.06] transition"
                      >
                        <ExternalLink className="w-4 h-4 text-[#9A9AA3] shrink-0" />
                        <span>Ver mi página</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        disabled
                        className="min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium text-[#9A9AA3]/60 cursor-not-allowed"
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" />
                        <span>Ver mi página</span>
                      </button>
                    )}

                    <Link
                      to="/panel/tienda"
                      role="menuitem"
                      onClick={() => setOwnerMenuOpen(false)}
                      className={`min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition ${
                        pathname === '/panel/tienda'
                          ? 'bg-[#1C1C21] text-[#FFFFFF] font-semibold'
                          : 'text-[#FAFAFA] hover:bg-white/[0.06]'
                      }`}
                    >
                      <ShoppingBag className="w-4 h-4 text-[#9A9AA3] shrink-0" />
                      <span>Tienda</span>
                    </Link>

                    <Link
                      to="/panel/promociones"
                      role="menuitem"
                      onClick={() => setOwnerMenuOpen(false)}
                      className={`min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition ${
                        pathname === '/panel/promociones'
                          ? 'bg-[#1C1C21] text-[#FFFFFF] font-semibold'
                          : 'text-[#FAFAFA] hover:bg-white/[0.06]'
                      }`}
                    >
                      <Sparkles className="w-4 h-4 text-[#9A9AA3] shrink-0" />
                      <span>Promociones</span>
                    </Link>

                    <Link
                      to="/panel/ajustes"
                      role="menuitem"
                      onClick={() => setOwnerMenuOpen(false)}
                      className={`min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition ${
                        pathname === '/panel/ajustes'
                          ? 'bg-[#1C1C21] text-[#FFFFFF] font-semibold'
                          : 'text-[#FAFAFA] hover:bg-white/[0.06]'
                      }`}
                    >
                      <Settings className="w-4 h-4 text-[#9A9AA3] shrink-0" />
                      <span>Ajustes</span>
                    </Link>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={ownerToggleBusy || !ownerShop}
                      onClick={() => {
                        if (ownerShop?.isClosedRestOfToday) {
                          void onToggleCloseToday({ mode: 'OPEN' }).finally(() =>
                            setOwnerMenuOpen(false)
                          );
                        } else {
                          setOwnerMenuOpen(false);
                          setCloseTodaySummary(null);
                          setCloseTodaySummaryError('');
                          setCloseTodayActionError('');
                          setCloseTodayConfirmOpen(true);
                        }
                      }}
                      className={`min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm text-left transition disabled:opacity-50 ${
                        ownerShop?.isClosedRestOfToday
                          ? 'bg-red-950/60 text-red-200 hover:bg-red-950 font-semibold'
                          : 'text-[#FAFAFA] font-medium hover:bg-white/[0.06]'
                      }`}
                    >
                      <Power className="w-4 h-4 shrink-0" />
                      <span>
                        {ownerToggleBusy
                          ? 'Actualizando...'
                          : ownerShop?.isClosedRestOfToday
                            ? 'Reabrir hoy'
                            : 'Cerrar por hoy'}
                      </span>
                    </button>

                    <div className="my-1.5 border-t border-white/[0.08]" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOwnerMenuOpen(false);
                        setLogoutConfirmOpen(true);
                      }}
                      className="min-h-[44px] w-full px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium text-left text-[#9A9AA3] hover:text-[#FAFAFA] hover:bg-white/[0.06] transition"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                )}
              </div>
              ) : ownerShopLoading ? (
                <span
                  aria-hidden="true"
                  className="h-9 sm:h-10 w-[58px] sm:w-[66px] rounded-full bg-[#141417] border border-white/[0.08] animate-pulse shrink-0"
                />
              ) : null}
            </>
            ))}

          {sessionRole === 'staff' && (
            <Link
              to="/silla"
              aria-current={isSillaActive ? 'page' : undefined}
              className={navLinkClass(isSillaActive)}
            >
              Mi Silla
            </Link>
          )}

          {sessionRole === 'admin' && (
            <Link
              to="/admin"
              aria-current={isAdminActive ? 'page' : undefined}
              className={navLinkClass(isAdminActive)}
            >
              Admin
            </Link>
          )}
        </nav>
      </div>

      {isOwner && (
        <>
          <CloseTodayModal
            open={closeTodayConfirmOpen}
            shopName={ownerShop?.name}
            summary={closeTodaySummary}
            loadingSummary={closeTodaySummaryLoading}
            summaryError={closeTodaySummaryError}
            actionError={closeTodayActionError}
            submittingMode={closeTodaySubmittingMode}
            onRetrySummary={() => void loadCloseTodaySummary(() => true)}
            onPauseNewBookings={async () => {
              setCloseTodayActionError('');
              setCloseTodaySubmittingMode('pause');
              try {
                const res = await onToggleCloseToday({
                  mode: 'CLOSE',
                  cancelTodayAppointments: false
                });
                if (res.ok) {
                  setCloseTodayConfirmOpen(false);
                } else {
                  setCloseTodayActionError(
                    res.error || 'No se pudo cerrar el negocio por hoy.'
                  );
                }
              } finally {
                setCloseTodaySubmittingMode(null);
              }
            }}
            onCloseAndCancelToday={async () => {
              setCloseTodayActionError('');
              setCloseTodaySubmittingMode('cancel-all');
              try {
                const res = await onToggleCloseToday({
                  mode: 'CLOSE',
                  cancelTodayAppointments: true
                });
                if (res.ok) {
                  setCloseTodayConfirmOpen(false);
                } else {
                  setCloseTodayActionError(
                    res.error || 'No se pudo cerrar y cancelar las citas de hoy.'
                  );
                }
              } finally {
                setCloseTodaySubmittingMode(null);
              }
            }}
            onCancel={() => {
              if (closeTodaySubmittingMode === null) {
                setCloseTodayConfirmOpen(false);
              }
            }}
          />

          <ConfirmModal
            open={logoutConfirmOpen}
            variant="confirm"
            title="¿Cerrar sesión?"
            warningText="Tendrás que volver a iniciar sesión para acceder a tu cuenta."
            cancelLabel="Cancelar"
            confirmLabel="Sí, cerrar sesión"
            onConfirm={() => {
              setLogoutConfirmOpen(false);
              onOwnerLogout();
            }}
            onCancel={() => setLogoutConfirmOpen(false)}
          />
        </>
      )}
    </header>
  );
}

function AppShell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const [sessionRole, setSessionRole] = useState<SessionRole>(() =>
    getActiveSessionRole(pathname)
  );
  const [alerts, setAlerts] = useState<ClientAlert[]>([]);
  const [clientVerified, setClientVerified] = useState(false);
  const [hasActiveAppointments, setHasActiveAppointments] = useState(false);
  const [ownerShop, setOwnerShop] = useState<OwnerShopSummary | null>(() =>
    getActiveSessionRole(pathname) === 'owner' ? getSavedOwnerShop() : null
  );
  const [ownerShopLoading, setOwnerShopLoading] = useState<boolean>(() =>
    getActiveSessionRole(pathname) === 'owner' && !getSavedOwnerShop()
  );
  const [ownerToggleBusy, setOwnerToggleBusy] = useState(false);

  useEffect(() => {
    const isProd = (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD;
    if (isProd) {
      void registerKorteaServiceWorker();
    }
  }, []);

  const fetchClientAlerts = useCallback(async () => {
    const tokenAtStart = getClientToken();
    if (!tokenAtStart) {
      setClientVerified(false);
      setAlerts([]);
      setHasActiveAppointments(false);
      return;
    }

    try {
      const res = await clientApiRequest<{
        alerts: ClientAlert[];
        hasActivePendingAppointments?: boolean;
      }>('/api/client/me');
      if (getClientToken() !== tokenAtStart) return;
      setClientVerified(true);
      setAlerts(res.alerts || []);
      setHasActiveAppointments(Boolean(res.hasActivePendingAppointments));
    } catch (err) {
      if (getClientToken() !== tokenAtStart) return;
      setClientVerified(false);
      setAlerts([]);
      setHasActiveAppointments(false);
      if (isAuthError(err)) {
        setClientToken(null);
      }
    }
  }, []);

  const fetchOwnerShop = useCallback(async () => {
    const tokenAtStart = getAuthToken();
    if (!tokenAtStart) {
      setOwnerShop(null);
      setOwnerShopLoading(false);
      saveOwnerShop(null);
      return;
    }

    if (!getSavedOwnerShop()) {
      setOwnerShopLoading(true);
    }

    try {
      const res = await apiRequest<{
        shop: OwnerShopSummary & { onboarding_completed?: number };
      }>('/api/panel/overview', {}, 'owner');
      if (getAuthToken() !== tokenAtStart) return;
      const isPendingOnboarding =
        res.shop.onboardingCompleted === false ||
        (res.shop.onboarding_completed !== undefined &&
          Number(res.shop.onboarding_completed) === 0);
      const onboardingCompleted = !isPendingOnboarding;
      const summary: OwnerShopSummary = {
        id: res.shop.id,
        slug: res.shop.slug,
        name: res.shop.name,
        isClosedRestOfToday: Boolean(res.shop.isClosedRestOfToday),
        logoUrl: res.shop.logoUrl || null,
        onboardingCompleted,
        onboarding_completed: onboardingCompleted ? 1 : 0
      };
      setOwnerShop(summary);
      saveOwnerShop(summary);
      setOwnerShopLoading(false);
    } catch (err) {
      if (getAuthToken() !== tokenAtStart) return;
      setOwnerShopLoading(false);
      if (isAuthError(err)) {
        setOwnerShop(null);
        setAuthToken(null);
      }
    }
  }, []);

  const handleSyncClosedToday = useCallback((isClosedRestOfToday: boolean) => {
    setOwnerShop((prev) => {
      if (!prev) return prev;
      const next = { ...prev, isClosedRestOfToday };
      saveOwnerShop(next);
      return next;
    });
  }, []);

  const handleToggleCloseToday = useCallback(
    async (opts?: {
      mode?: 'TOGGLE' | 'CLOSE' | 'OPEN';
      cancelTodayAppointments?: boolean;
    }): Promise<{
      ok: boolean;
      error?: string;
      isClosedRestOfToday?: boolean;
      cancelledAppointmentsCount?: number;
    }> => {
      if (!getAuthToken()) {
        return { ok: false, error: 'Tu sesión expiró. Inicia sesión nuevamente.' };
      }
      setOwnerToggleBusy(true);
      try {
        const res = await apiRequest<{
          isClosedRestOfToday: boolean;
          cancelledAppointmentsCount?: number;
        }>(
          '/api/panel/toggle-close-today',
          {
            method: 'POST',
            body: JSON.stringify({
              mode: opts?.mode,
              cancelTodayAppointments: Boolean(opts?.cancelTodayAppointments)
            })
          },
          'owner'
        );
        const cancelledAppointmentsCount = Number(res.cancelledAppointmentsCount ?? 0);
        setOwnerShop((prev) => {
          if (!prev) return prev;
          const next = { ...prev, isClosedRestOfToday: res.isClosedRestOfToday };
          saveOwnerShop(next);
          return next;
        });
        window.dispatchEvent(
          new CustomEvent('kortea-shop-updated', {
            detail: {
              isClosedRestOfToday: res.isClosedRestOfToday,
              cancelledAppointmentsCount,
              source: 'header'
            }
          })
        );
        return {
          ok: true,
          isClosedRestOfToday: res.isClosedRestOfToday,
          cancelledAppointmentsCount
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'No se pudo actualizar el estado del negocio.'
        };
      } finally {
        setOwnerToggleBusy(false);
      }
    },
    []
  );

  const handleOwnerLogout = useCallback(() => {
    clearAllSessions();
    setClientVerified(false);
    setOwnerShop(null);
    setOwnerShopLoading(false);
    if (pathnameRef.current === '/panel' || pathnameRef.current.startsWith('/panel/')) {
      navigate('/');
    }
  }, [navigate]);

  useEffect(() => {
    setSessionRole(getActiveSessionRole(pathname));
  }, [pathname]);

  useEffect(() => {
    const onAuthSync = () => {
      const nextRole = getActiveSessionRole(pathnameRef.current);
      setSessionRole(nextRole);
      if (nextRole === 'client') {
        void fetchClientAlerts();
      } else {
        setClientVerified(false);
        setAlerts([]);
        setHasActiveAppointments(false);
      }
      if (nextRole === 'owner') {
        const cached = getSavedOwnerShop();
        setOwnerShop(cached);
        setOwnerShopLoading(!cached);
        void fetchOwnerShop();
      } else {
        setOwnerShop(null);
        setOwnerShopLoading(false);
      }
    };
    const onAppointmentSync = () => {
      if (getActiveSessionRole(pathnameRef.current) === 'client') {
        void fetchClientAlerts();
      }
    };
    const onShopUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ source?: string; onboardingCompleted?: boolean }>).detail;
      if (detail?.onboardingCompleted === true) {
        setOwnerShop((prev) => {
          const base = prev || getSavedOwnerShop();
          return base
            ? { ...base, onboardingCompleted: true, onboarding_completed: 1 }
            : base;
        });
      }
      if (detail?.source !== 'header' && getActiveSessionRole(pathnameRef.current) === 'owner') {
        void fetchOwnerShop();
      }
    };

    window.addEventListener('kortea-auth-change', onAuthSync);
    window.addEventListener('storage', onAuthSync);
    window.addEventListener('kortea-appointment-change', onAppointmentSync);
    window.addEventListener('kortea-shop-updated', onShopUpdated);
    return () => {
      window.removeEventListener('kortea-auth-change', onAuthSync);
      window.removeEventListener('storage', onAuthSync);
      window.removeEventListener('kortea-appointment-change', onAppointmentSync);
      window.removeEventListener('kortea-shop-updated', onShopUpdated);
    };
  }, [fetchClientAlerts, fetchOwnerShop]);

  useEffect(() => {
    const onboardingPending =
      ownerShop?.onboardingCompleted === false ||
      (ownerShop?.onboarding_completed !== undefined &&
        Number(ownerShop.onboarding_completed) === 0);
    if (
      sessionRole === 'owner' &&
      onboardingPending &&
      (pathname === '/panel' ||
        (pathname.startsWith('/panel/') && pathname !== '/panel/bienvenida'))
    ) {
      navigate('/panel/bienvenida', { replace: true });
    }
  }, [sessionRole, ownerShop?.onboardingCompleted, ownerShop?.onboarding_completed, pathname, navigate]);

  useEffect(() => {
    if (sessionRole === 'client') {
      void fetchClientAlerts();
    } else {
      setClientVerified(false);
      setAlerts([]);
      setHasActiveAppointments(false);
    }
    if (sessionRole === 'owner') {
      const cached = getSavedOwnerShop();
      setOwnerShop(cached);
      setOwnerShopLoading(!cached);
      void fetchOwnerShop();
    } else {
      setOwnerShop(null);
      setOwnerShopLoading(false);
    }
  }, [sessionRole, fetchClientAlerts, fetchOwnerShop]);

  useEffect(() => {
    if (sessionRole !== 'client' || !hasActiveAppointments) {
      return;
    }

    const poll = setInterval(() => {
      if (!document.hidden && getClientToken()) {
        void fetchClientAlerts();
      }
    }, 50_000);

    const onVisibilityChange = () => {
      if (!document.hidden && getClientToken()) {
        void fetchClientAlerts();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [sessionRole, hasActiveAppointments, fetchClientAlerts]);

  async function dismissAlert(id: string) {
    try {
      await clientApiRequest('/api/client/notifications/ack', {
        method: 'POST',
        body: JSON.stringify({ appointmentId: id })
      });
      await fetchClientAlerts();
    } catch {
      // ignore
    }
  }

  const activeSessionRole = getActiveSessionRole(pathname);
  const headerRole: SessionRole =
    sessionRole === activeSessionRole ? sessionRole : activeSessionRole;

  const topAlert = headerRole === 'client' && clientVerified ? alerts[0] || null : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0B0D] text-[#FAFAFA]">
      {/* Header */}
      <AppHeader
        sessionRole={headerRole}
        alertsCount={headerRole === 'client' && clientVerified ? alerts.length : 0}
        ownerShop={ownerShop}
        ownerShopLoading={ownerShopLoading}
        ownerToggleBusy={ownerToggleBusy}
        onToggleCloseToday={handleToggleCloseToday}
        onSyncClosedToday={handleSyncClosedToday}
        onOwnerLogout={handleOwnerLogout}
      />

      {/* Live Notification Banner for Logged-in Client (hidden on /panel) */}
      <ClientAlertBanner topAlert={topAlert} onDismiss={(id) => void dismissAlert(id)} />

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <Routes>
          <Route path="/" element={<HomeSearchPage />} />
          <Route path="/cliente" element={<ClientAuthPage />} />
          <Route path="/mis-citas" element={<ClientDashboardPage />} />
          <Route path="/acceso" element={<AuthPage mode="login" />} />
          <Route path="/registro" element={<AuthPage mode="register" />} />
          <Route path="/panel" element={<OwnerPanelPage />} />
          <Route path="/panel/bienvenida" element={<OnboardingPage />} />
          <Route path="/panel/tienda" element={<OwnerPanelPage />} />
          <Route path="/panel/promociones" element={<OwnerPanelPage />} />
          <Route path="/panel/ajustes" element={<OwnerPanelPage />} />
          <Route path="/silla" element={<StaffChairPage />} />
          <Route path="/admin" element={<AdminPanelPage />} />
          <Route path="/c/:id" element={<AppointmentTrackPage />} />
          <Route path="/terminos" element={<LegalPage type="terms" />} />
          <Route path="/privacidad" element={<LegalPage type="privacy" />} />
          <Route path="/demos" element={<DemosPage />} />
          <Route path="/demos/:slug" element={<ShopProfilePage demoMode />} />
          <Route path="/:slug" element={<ShopProfilePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>

      <footer className="border-t border-white/[0.08] bg-[#0B0B0D] py-8 px-4 sm:px-6 text-xs text-[#9A9AA3]">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="font-medium tracking-tight text-[#9A9AA3]">
            KORTEA · Guadalajara, ZMG
          </span>
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <Link to="/terminos" className="text-[#9A9AA3] hover:text-[#FFFFFF] transition">
              Términos y Condiciones
            </Link>
            <Link to="/privacidad" className="text-[#9A9AA3] hover:text-[#FFFFFF] transition">
              Aviso de Privacidad
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
