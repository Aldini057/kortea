import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { Scissors, UserCheck } from 'lucide-react';
import { HomeSearchPage } from './pages/HomeSearchPage.js';
import { ShopProfilePage } from './pages/ShopProfilePage.js';
import { AppointmentTrackPage } from './pages/AppointmentTrackPage.js';
import { AuthPage } from './pages/AuthPage.js';
import { OwnerPanelPage } from './pages/OwnerPanelPage.js';
import { getAuthToken } from './api.js';

export function App() {
  const loggedIn = Boolean(getAuthToken());

  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col bg-stone-50">
        {/* Header */}
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-stone-200">
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
            <Link to="/" className="flex items-center gap-2 font-extrabold text-stone-900 tracking-tight">
              <span className="w-7 h-7 rounded-lg bg-stone-900 text-amber-400 flex items-center justify-center">
                <Scissors className="w-4 h-4" />
              </span>
              <span>KORTEA</span>
              <span className="text-[10px] font-semibold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                GDL
              </span>
            </Link>

            <nav className="flex items-center gap-2">
              <Link
                to="/"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-100"
              >
                Buscar Barberías
              </Link>
              <Link
                to={loggedIn ? '/panel' : '/acceso'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold transition"
              >
                <UserCheck className="w-3.5 h-3.5 text-amber-400" />
                {loggedIn ? 'Mi Panel' : 'Soy Barbería'}
              </Link>
            </nav>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5 sm:py-7">
          <Routes>
            <Route path="/" element={<HomeSearchPage />} />
            <Route path="/acceso" element={<AuthPage mode="login" />} />
            <Route path="/registro" element={<AuthPage mode="register" />} />
            <Route path="/panel" element={<OwnerPanelPage />} />
            <Route path="/c/:id" element={<AppointmentTrackPage />} />
            <Route path="/:slug" element={<ShopProfilePage />} />
          </Routes>
        </main>

        <footer className="border-t border-stone-200 py-5 text-center text-xs text-stone-400">
          Kortea Guadalajara • Fase 1 MVP (Buscador, QR y Citas con Aprobación Manual)
        </footer>
      </div>
    </BrowserRouter>
  );
}
