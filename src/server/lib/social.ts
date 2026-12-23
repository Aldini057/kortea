export type SocialPlatform = 'instagram' | 'tiktok';

export type NormalizeSocialResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com']);
const TIKTOK_HOSTS = new Set([
  'tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vm.tiktok.com',
  'vt.tiktok.com'
]);

const INSTAGRAM_DOMAIN_NO_PROTO_RE = /^(?:www\.|m\.)?instagram\.com\//i;
const TIKTOK_DOMAIN_NO_PROTO_RE = /^(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\//i;

// Standard handle characters: letters, digits, dots, underscores (1-30 chars, no consecutive dots)
const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/;

function platformLabel(platform: SocialPlatform): string {
  return platform === 'instagram' ? 'Instagram' : 'TikTok';
}

export function normalizeSocialUrl(
  raw: unknown,
  platform: SocialPlatform
): NormalizeSocialResult {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return {
      ok: false,
      error: `El enlace o usuario de ${platformLabel(platform)} debe ser texto válido.`
    };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }

  if (trimmed.length > 260 || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    return {
      ok: false,
      error: `El usuario o enlace de ${platformLabel(platform)} no es válido.`
    };
  }

  const looksLikeUrl =
    trimmed.includes(':') ||
    trimmed.includes('/') ||
    (platform === 'instagram'
      ? INSTAGRAM_DOMAIN_NO_PROTO_RE.test(trimmed)
      : TIKTOK_DOMAIN_NO_PROTO_RE.test(trimmed));

  if (looksLikeUrl) {
    let candidate = trimmed;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
      const matchesOwnDomain =
        platform === 'instagram'
          ? INSTAGRAM_DOMAIN_NO_PROTO_RE.test(candidate)
          : TIKTOK_DOMAIN_NO_PROTO_RE.test(candidate);
      if (!matchesOwnDomain) {
        return {
          ok: false,
          error: `Ingresa tu @usuario o un enlace https:// válido de ${platformLabel(platform)}.`
        };
      }
      candidate = `https://${candidate}`;
    }

    let parsed: URL;
    try {
      parsed = new URL(candidate);
    } catch {
      return {
        ok: false,
        error: `El enlace de ${platformLabel(platform)} no tiene un formato válido.`
      };
    }

    if (parsed.protocol !== 'https:') {
      return {
        ok: false,
        error: `El enlace de ${platformLabel(platform)} debe usar https://.`
      };
    }

    if (parsed.username || parsed.password) {
      return {
        ok: false,
        error: `El enlace de ${platformLabel(platform)} no es válido.`
      };
    }

    const host = parsed.hostname.toLowerCase();
    const allowedHosts = platform === 'instagram' ? INSTAGRAM_HOSTS : TIKTOK_HOSTS;
    if (!allowedHosts.has(host)) {
      return {
        ok: false,
        error:
          platform === 'instagram'
            ? 'El enlace debe pertenecer a instagram.com.'
            : 'El enlace debe pertenecer a tiktok.com.'
      };
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath === '/') {
      return {
        ok: false,
        error: `Incluye el perfil en el enlace de ${platformLabel(platform)}.`
      };
    }

    const canonicalHost =
      platform === 'instagram'
        ? 'instagram.com'
        : host === 'vm.tiktok.com' || host === 'vt.tiktok.com'
          ? host
          : 'tiktok.com';

    return {
      ok: true,
      value: `https://${canonicalHost}${cleanPath}`
    };
  }

  // Handle-only input: "@mi_barberia" or "mi_barberia"
  const handle = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (!HANDLE_RE.test(handle) || handle.includes('..')) {
    return {
      ok: false,
      error: `Usuario de ${platformLabel(platform)} inválido. Usa @usuario o un enlace https://.`
    };
  }

  return {
    ok: true,
    value:
      platform === 'instagram'
        ? `https://instagram.com/${handle}`
        : `https://tiktok.com/@${handle}`
  };
}

export function sanitizeSocialUrl(
  raw: string | null | undefined,
  platform: SocialPlatform
): string | null {
  const res = normalizeSocialUrl(raw, platform);
  return res.ok ? res.value : null;
}
