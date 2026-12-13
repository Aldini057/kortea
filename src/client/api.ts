const TOKEN_KEY = 'kortea_owner_token';
const CLIENT_INFO_KEY = 'kortea_client_info';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getSavedClientInfo(): { name: string; phone: string } {
  try {
    const raw = localStorage.getItem(CLIENT_INFO_KEY);
    if (!raw) return { name: '', phone: '' };
    const parsed = JSON.parse(raw) as { name?: string; phone?: string };
    return { name: parsed.name || '', phone: parsed.phone || '' };
  } catch {
    return { name: '', phone: '' };
  }
}

export function saveClientInfo(name: string, phone: string): void {
  localStorage.setItem(CLIENT_INFO_KEY, JSON.stringify({ name, phone }));
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  withAuth = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (withAuth) {
    const token = getAuthToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data as T;
}

export function formatTime12(hhmm: string): string {
  if (!hhmm || !hhmm.includes(':')) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatDateFriendly(dateStr: string, todayStr?: string): string {
  if (!dateStr) return '';
  if (todayStr) {
    if (dateStr === todayStr) return 'Hoy';
    const [ty, tm, td] = todayStr.split('-').map(Number);
    const tomorrow = new Date(Date.UTC(ty, tm - 1, td + 1)).toISOString().slice(0, 10);
    if (dateStr === tomorrow) return 'Mañana';
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  return `${days[dt.getUTCDay()]} ${d} ${months[m - 1]}`;
}

export function getUpcomingDates(todayStr: string, count = 14): Array<{ date: string; label: string; sub: string }> {
  const [y, m, d] = todayStr.split('-').map(Number);
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const list: Array<{ date: string; label: string; sub: string }> = [];

  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const iso = `${yy}-${mm}-${dd}`;
    const label = i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : days[dt.getUTCDay()];
    const sub = `${dt.getUTCDate()} ${months[dt.getUTCMonth()]}`;
    list.push({ date: iso, label, sub });
  }
  return list;
}
