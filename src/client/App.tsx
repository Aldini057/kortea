import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { Download } from 'lucide-react';
import { HomeSearchPage } from './pages/HomeSearchPage.js';
import { ShopProfilePage } from './pages/ShopProfilePage.js';
import { AppointmentTrackPage } from './pages/AppointmentTrackPage.js';
import { AuthPage } from './pages/AuthPage.js';
import { OwnerPanelPage } from './pages/OwnerPanelPage.js';
import { ClientAuthPage } from './pages/ClientAuthPage.js';
import { ClientDashboardPage } from './pages/ClientDashboardPage.js';
import { StaffChairPage } from './pages/StaffChairPage.js';
import { AdminPanelPage } from './pages/AdminPanelPage.js';
import { LegalPage } from './pages/LegalPage.js';
import { registerKorteaServiceWorker } from './pwa.js';
import {
  clientApiRequest,
  formatDateFriendly,
  formatTime12,
  getAuthToken,
  getClientToken,
  setClientToken
} from './api.js';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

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

function AppHeader({
  clientLoggedIn,
  ownerLoggedIn,
  alertsCount,
  canInstall,
  onInstall
}: {
  clientLoggedIn: boolean;
  ownerLoggedIn: boolean;
  alertsCount: number;
  canInstall: boolean;
  onInstall: () => void;
}) {
  const { pathname } = useLocation();
  const isExplorarActive = pathname === '/';
  const isMisCitasActive = pathname === '/mis-citas' || pathname.startsWith('/c/');

  return (
    <header className="sticky top-0 z-30 bg-[#0B0B0D]/85 backdrop-blur-md border-b border-white/[0.08] h-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex items-center gap-2.5 shrink-0 focus:outline-none"
        >
          <span className="font-display text-lg sm:text-xl font-extrabold tracking-tighter text-[#FAFAFA]">
            KORTEA
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#9A9AA3] border border-white/[0.12] rounded-full px-2 py-0.5 leading-none">
            GDL
          </span>
        </Link>

        <nav className="flex items-center gap-4 sm:gap-6">
          <Link
            to="/"
            aria-current={isExplorarActive ? 'page' : undefined}
            className={`hidden sm:inline-flex items-center text-sm transition ${
              isExplorarActive
                ? 'px-3 py-1.5 rounded-full bg-[#1C1C21] border border-white/[0.12] font-semibold text-[#FFFFFF]'
                : 'font-medium text-[#9A9AA3] hover:text-[#FFFFFF]'
            }`}
          >
            Explorar
          </Link>

          <Link
            to={clientLoggedIn ? '/mis-citas' : '/cliente'}
            aria-current={isMisCitasActive ? 'page' : undefined}
            className={`relative inline-flex items-center gap-1.5 text-sm transition ${
              isMisCitasActive
                ? 'px-3 py-1.5 rounded-full bg-[#1C1C21] border border-white/[0.12] font-semibold text-[#FFFFFF]'
                : 'font-medium text-[#9A9AA3] hover:text-[#FFFFFF]'
            }`}
          >
            <span>Mis Citas</span>
            {alertsCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#FFFFFF] text-[#0B0B0D] text-[10px] font-bold">
                {alertsCount}
              </span>
            )}
          </Link>

          {canInstall && (
            <button
              type="button"
              onClick={onInstall}
              className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium text-[#9A9AA3] hover:text-[#FFFFFF] transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Instalar</span>
            </button>
          )}

          <Link
            to={ownerLoggedIn ? '/panel' : '/acceso'}
            className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-[#FFFFFF] hover:bg-[#E4E4E7] text-[#0B0B0D] text-xs sm:text-sm font-semibold tracking-tight transition shrink-0"
          >
            {ownerLoggedIn ? 'Mi Panel' : 'Soy Barbería'}
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function App() {
  const [ownerLoggedIn, setOwnerLoggedIn] = useState(() => Boolean(getAuthToken()));
  const [clientLoggedIn, setClientLoggedIn] = useState(() => Boolean(getClientToken()));
  const [alerts, setAlerts] = useState<ClientAlert[]>([]);
  const [hasActiveAppointments, setHasActiveAppointments] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const isProd = (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD;
    if (isProd) {
      void registerKorteaServiceWorker();
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  async function triggerInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  }

  async function syncSessions() {
    setOwnerLoggedIn(Boolean(getAuthToken()));
    const hasClient = Boolean(getClientToken());
    setClientLoggedIn(hasClient);

    if (!hasClient) {
      setAlerts([]);
      setHasActiveAppointments(false);
      return;
    }

    try {
      const res = await clientApiRequest<{
        alerts: ClientAlert[];
        hasActivePendingAppointments?: boolean;
      }>('/api/client/me');
      setAlerts(res.alerts || []);
      setHasActiveAppointments(Boolean(res.hasActivePendingAppointments));
    } catch {
      setClientToken(null);
      setClientLoggedIn(false);
      setAlerts([]);
      setHasActiveAppointments(false);
    }
  }

  useEffect(() => {
    void syncSessions();
    const onSync = () => void syncSessions();
    window.addEventListener('kortea-auth-change', onSync);
    window.addEventListener('kortea-appointment-change', onSync);
    return () => {
      window.removeEventListener('kortea-auth-change', onSync);
      window.removeEventListener('kortea-appointment-change', onSync);
    };
  }, []);

  useEffect(() => {
    if (!clientLoggedIn || !hasActiveAppointments) {
      return;
    }

    const poll = setInterval(() => {
      if (!document.hidden && getClientToken()) {
        void syncSessions();
      }
    }, 50_000);

    const onVisibilityChange = () => {
      if (!document.hidden && getClientToken()) {
        void syncSessions();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [clientLoggedIn, hasActiveAppointments]);

  async function dismissAlert(id: string) {
    try {
      await clientApiRequest('/api/client/notifications/ack', {
        method: 'POST',
        body: JSON.stringify({ appointmentId: id })
      });
      await syncSessions();
    } catch {
      // ignore
    }
  }

  const topAlert = alerts[0] || null;

  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col bg-[#0B0B0D] text-[#FAFAFA]">
        {/* Header */}
        <AppHeader
          clientLoggedIn={clientLoggedIn}
          ownerLoggedIn={ownerLoggedIn}
          alertsCount={alerts.length}
          canInstall={Boolean(installPrompt)}
          onInstall={() => void triggerInstall()}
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
            <Route path="/silla" element={<StaffChairPage />} />
            <Route path="/admin" element={<AdminPanelPage />} />
            <Route path="/c/:id" element={<AppointmentTrackPage />} />
            <Route path="/terminos" element={<LegalPage type="terms" />} />
            <Route path="/privacidad" element={<LegalPage type="privacy" />} />
            <Route path="/:slug" element={<ShopProfilePage />} />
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
              {installPrompt && (
                <button
                  type="button"
                  onClick={() => void triggerInstall()}
                  className="text-[#9A9AA3] hover:text-[#FFFFFF] transition"
                >
                  Instalar
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    </BrowserRouter>
  );
}
