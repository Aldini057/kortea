export type SessionRole = 'visitor' | 'client' | 'owner' | 'staff' | 'admin';

export interface OwnerShopSummary {
  id: string;
  slug: string;
  name: string;
  isClosedRestOfToday: boolean;
  logoUrl?: string | null;
  onboardingCompleted?: boolean;
  onboarding_completed?: number;
}

const TOKEN_KEY = 'kortea_owner_token';
const OWNER_SHOP_KEY = 'kortea_owner_shop';
const CLIENT_TOKEN_KEY = 'kortea_client_token';
const CLIENT_INFO_KEY = 'kortea_client_info';
const STAFF_TOKEN_KEY = 'kortea_staff_token';
const ADMIN_TOKEN_KEY = 'kortea_admin_token';

const ALL_ROLE_TOKEN_KEYS = [TOKEN_KEY, CLIENT_TOKEN_KEY, STAFF_TOKEN_KEY, ADMIN_TOKEN_KEY] as const;

function emitAuthChange(): void {
  window.dispatchEvent(new Event('kortea-auth-change'));
}

export function emitAppointmentChange(): void {
  window.dispatchEvent(new Event('kortea-appointment-change'));
}

function setExclusiveRoleToken(
  targetKey: string,
  token: string | null,
  initialShop?: OwnerShopSummary | null
): void {
  if (targetKey !== TOKEN_KEY || !token || localStorage.getItem(TOKEN_KEY) !== token) {
    localStorage.removeItem(OWNER_SHOP_KEY);
  }
  if (token) {
    for (const key of ALL_ROLE_TOKEN_KEYS) {
      if (key === targetKey) localStorage.setItem(key, token);
      else localStorage.removeItem(key);
    }
    if (targetKey === TOKEN_KEY && initialShop) {
      try {
        localStorage.setItem(OWNER_SHOP_KEY, JSON.stringify(initialShop));
      } catch {
        // ignore storage errors
      }
    }
  } else {
    localStorage.removeItem(targetKey);
  }
  emitAuthChange();
}

export function clearAllSessions(): void {
  for (const key of ALL_ROLE_TOKEN_KEYS) {
    localStorage.removeItem(key);
  }
  localStorage.removeItem(OWNER_SHOP_KEY);
  emitAuthChange();
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSavedOwnerShop(): OwnerShopSummary | null {
  try {
    if (!getAuthToken()) {
      localStorage.removeItem(OWNER_SHOP_KEY);
      return null;
    }
    const raw = localStorage.getItem(OWNER_SHOP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OwnerShopSummary>;
    if (!parsed.id || !parsed.slug || !parsed.name) return null;
    const onboardingCompleted =
      parsed.onboarding_completed !== undefined
        ? Number(parsed.onboarding_completed) !== 0
        : parsed.onboardingCompleted === undefined
          ? undefined
          : Boolean(parsed.onboardingCompleted);
    return {
      id: parsed.id,
      slug: parsed.slug,
      name: parsed.name,
      isClosedRestOfToday: Boolean(parsed.isClosedRestOfToday),
      logoUrl: parsed.logoUrl || null,
      onboardingCompleted,
      onboarding_completed:
        onboardingCompleted === undefined ? undefined : onboardingCompleted ? 1 : 0
    };
  } catch {
    return null;
  }
}

export function saveOwnerShop(shop: OwnerShopSummary | null): void {
  try {
    if (shop) {
      localStorage.setItem(OWNER_SHOP_KEY, JSON.stringify(shop));
    } else {
      localStorage.removeItem(OWNER_SHOP_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function setAuthToken(token: string | null, initialShop?: OwnerShopSummary | null): void {
  setExclusiveRoleToken(TOKEN_KEY, token, initialShop);
}

export function getClientToken(): string | null {
  return localStorage.getItem(CLIENT_TOKEN_KEY);
}

export function setClientToken(token: string | null): void {
  setExclusiveRoleToken(CLIENT_TOKEN_KEY, token);
}

export function getStaffToken(): string | null {
  return localStorage.getItem(STAFF_TOKEN_KEY);
}

export function setStaffToken(token: string | null): void {
  setExclusiveRoleToken(STAFF_TOKEN_KEY, token);
}

export function getAdminToken(): string | null {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  setExclusiveRoleToken(ADMIN_TOKEN_KEY, token);
}

export function getActiveSessionRole(pathname?: string): SessionRole {
  const hasOwner = Boolean(getAuthToken());
  const hasClient = Boolean(getClientToken());
  const hasStaff = Boolean(getStaffToken());
  const hasAdmin = Boolean(getAdminToken());

  if (pathname) {
    if ((pathname === '/admin' || pathname.startsWith('/admin/')) && hasAdmin) return 'admin';
    if ((pathname === '/silla' || pathname.startsWith('/silla/')) && hasStaff) return 'staff';
    if ((pathname === '/panel' || pathname.startsWith('/panel/')) && hasOwner) return 'owner';
    if ((pathname === '/mis-citas' || pathname.startsWith('/c/')) && hasClient) return 'client';
  }

  if (hasOwner) return 'owner';
  if (hasClient) return 'client';
  if (hasStaff) return 'staff';
  if (hasAdmin) return 'admin';
  return 'visitor';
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

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    isNetworkError = false,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isNotFoundError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}

export function isAuthError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403);
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  authRole: boolean | 'owner' | 'client' | 'staff' | 'admin' = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const isBinaryOrForm =
    options.body instanceof FormData ||
    options.body instanceof Blob ||
    options.body instanceof ArrayBuffer;
  if (options.body && !isBinaryOrForm && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resolvedRole = authRole === true ? 'owner' : authRole === false ? null : authRole;
  if (resolvedRole === 'owner') {
    const token = getAuthToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  } else if (resolvedRole === 'client') {
    const token = getClientToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  } else if (resolvedRole === 'staff') {
    const token = getStaffToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  } else if (resolvedRole === 'admin') {
    const token = getAdminToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    throw new ApiError(
      'No pudimos conectar con el servidor. Revisa tu conexión e intenta nuevamente.',
      0,
      true
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    retryAfterSeconds?: number;
  };
  if (!res.ok) {
    throw new ApiError(
      data.error || `Error HTTP ${res.status}`,
      res.status,
      false,
      typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined
    );
  }
  return data as T;
}

export function clientApiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  return apiRequest<T>(url, options, 'client');
}

export function staffApiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  return apiRequest<T>(url, options, 'staff');
}

export function adminApiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  return apiRequest<T>(url, options, 'admin');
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
