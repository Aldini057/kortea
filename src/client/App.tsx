import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { Scissors, UserCheck, Bell, User, Download } from 'lucide-react';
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
      <div className="min-h-screen flex flex-col bg-[#0A0A0C] text-[#FFFFFF]">
        {/* Header */}
        <header className="sticky top-0 z-20 bg-[#141418]/95 backdrop-blur border-b border-[#2C2C35]">
          <div className="h-[3px] w-full bg-gradient-to-r from-[#DC2626] via-[#FFFFFF] to-[#2563EB]" />
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
            <Link
              to="/"
              className="flex items-center gap-2 font-display font-extrabold text-[#FFFFFF] tracking-tight shrink-0"
            >
              <span className="w-7 h-7 rounded-lg bg-[#1E1E24] text-[#FFFFFF] border border-[#2C2C35] flex items-center justify-center shadow-sm">
                <Scissors className="w-4 h-4 text-[#DC2626]" />
              </span>
              <span>KORTEA</span>
              <span className="text-[10px] font-bold bg-[#2563EB]/20 text-blue-300 border border-[#2563EB]/40 px-1.5 py-0.5 rounded">
                ZMG
              </span>
            </Link>

            <nav className="flex items-center gap-1.5 sm:gap-2">
              {installPrompt && (
                <button
                  type="button"
                  onClick={() => void triggerInstall()}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#1E1E24] hover:bg-[#DC2626] text-[#FFFFFF] border border-[#2C2C35] text-xs font-semibold transition"
                >
                  <Download className="w-3.5 h-3.5" /> Instalar App
                </button>
              )}

              <Link
                to="/"
                className="hidden sm:inline-flex items-center px-3 py-1.5 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#2563EB] text-[#FFFFFF] text-xs font-semibold transition"
              >
                Buscar
              </Link>

              <Link
                to={clientLoggedIn ? '/mis-citas' : '/cliente'}
                className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#2C2C35] bg-[#0A0A0C] hover:border-[#A1A1AA] text-[#FFFFFF] text-xs font-semibold transition"
              >
                {clientLoggedIn ? (
                  <Bell className="w-3.5 h-3.5 text-[#A1A1AA]" />
                ) : (
                  <User className="w-3.5 h-3.5 text-[#A1A1AA]" />
                )}
                <span>{clientLoggedIn ? 'Mis Citas' : 'Soy Cliente'}</span>
                {alerts.length > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-[#FFFFFF] text-[10px] font-bold">
                    {alerts.length}
                  </span>
                )}
              </Link>

              <Link
                to={ownerLoggedIn ? '/panel' : '/acceso'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] text-xs font-semibold transition"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#FFFFFF]" />
                <span>{ownerLoggedIn ? 'Mi Panel' : 'Soy Barbería'}</span>
              </Link>
            </nav>
          </div>
        </header>

        {/* Live Notification Banner for Logged-in Client */}
        {topAlert && (
          <div
            className={`border-b px-4 py-2.5 text-xs ${
              topAlert.status === 'CONFIRMED'
                ? 'bg-emerald-950/80 border-emerald-700/60 text-emerald-200'
                : topAlert.status === 'COUNTER_PROPOSED'
                  ? 'bg-sky-950/80 border-sky-700/60 text-sky-200'
                  : 'bg-red-950/80 border-red-700/60 text-red-200'
            }`}
          >
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">
                {topAlert.status === 'CONFIRMED' && (
                  <>
                    <strong>✓ ¡Cita confirmada!</strong> {topAlert.shopName} aceptó tu cita (
                    {formatDateFriendly(topAlert.date)} {formatTime12(topAlert.startTime)}).
                  </>
                )}
                {topAlert.status === 'COUNTER_PROPOSED' && (
                  <>
                    <strong>⚡ Nuevo horario sugerido:</strong> {topAlert.shopName} te ofrece{' '}
                    {formatDateFriendly(topAlert.proposedDate || '')} a las{' '}
                    {formatTime12(topAlert.proposedStartTime || '')}.
                  </>
                )}
                {topAlert.status === 'REJECTED' && (
                  <>
                    <strong>✕ Solicitud rechazada:</strong> {topAlert.shopName} no pudo confirmar el
                    horario elegido.
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Link
                  to="/mis-citas"
                  className="px-2.5 py-1 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-[#FFFFFF] font-semibold transition"
                >
                  Ver en Mis Citas
                </Link>
                {topAlert.status !== 'COUNTER_PROPOSED' && (
                  <button
                    type="button"
                    onClick={() => dismissAlert(topAlert.id)}
                    className="underline font-semibold"
                  >
                    Entendido
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5 sm:py-7">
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

        <footer className="border-t border-[#2C2C35] bg-[#141418] py-5 px-4 text-center text-xs text-[#A1A1AA]">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <span>Kortea ZMG • Agenda, QR y Caja para Barberías y Estéticas</span>
            <Link to="/terminos" className="font-medium text-[#FFFFFF] hover:text-[#A1A1AA] hover:underline">
              Términos y Condiciones
            </Link>
            <Link to="/privacidad" className="font-medium text-[#FFFFFF] hover:text-[#A1A1AA] hover:underline">
              Aviso de Privacidad
            </Link>
            {installPrompt && (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="font-semibold text-[#A1A1AA] hover:text-[#FFFFFF] hover:underline"
              >
                Instalar App
              </button>
            )}
          </div>
        </footer>
      </div>
    </BrowserRouter>
  );
}
