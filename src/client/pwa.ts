export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

let controllerChangeListenerBound = false;
let hasReloadedOnControllerChange = false;

export async function registerKorteaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (!controllerChangeListenerBound) {
    controllerChangeListenerBound = true;
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (hasReloadedOnControllerChange) return;
      hasReloadedOnControllerChange = true;
      window.location.reload();
    });
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none'
    });
    void reg.update().catch(() => undefined);
    return reg;
  } catch {
    return null;
  }
}

export async function getActivePushEndpoint(): Promise<string | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return null;
    const sub = await reg.pushManager.getSubscription();
    return sub?.endpoint || null;
  } catch {
    return null;
  }
}

export async function subscribeBrowserToPush(params: {
  token: string;
  scope: 'OWNER' | 'CLIENT';
}): Promise<{ ok: boolean; error?: string; endpoint?: string }> {
  if (!isPushSupported()) {
    return { ok: false, error: 'Tu navegador no soporta notificaciones push en segundo plano.' };
  }

  try {
    const keyRes = await fetch('/api/public/push/vapid-key');
    const keyData = (await keyRes.json()) as { enabled?: boolean; publicKey?: string | null };
    if (!keyRes.ok || !keyData.enabled || !keyData.publicKey) {
      return { ok: false, error: 'Las notificaciones push aún no están habilitadas en el servidor.' };
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return {
        ok: false,
        error:
          permission === 'denied'
            ? 'Bloqueaste las notificaciones en tu navegador. Actívalas desde el candado de la barra de direcciones.'
            : 'No diste permiso para mostrar notificaciones.'
      };
    }

    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      reg = (await registerKorteaServiceWorker()) || undefined;
    }
    if (!reg) {
      return {
        ok: false,
        error: 'El Service Worker PWA aún no está activo (solo funciona en build/HTTPS o app instalada).'
      };
    }
    await navigator.serviceWorker.ready;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer
      });
    }

    const subJson = sub.toJSON();
    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.token}`
      },
      body: JSON.stringify({
        endpoint: sub.endpoint,
        keys: subJson.keys,
        scope: params.scope
      })
    });
    const saveData = (await saveRes.json().catch(() => ({}))) as { error?: string };
    if (!saveRes.ok) {
      return { ok: false, error: saveData.error || 'No se pudo guardar la suscripción.' };
    }

    return { ok: true, endpoint: sub.endpoint };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error al activar notificaciones push.'
    };
  }
}

export async function unsubscribeBrowserFromPush(token: string): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (!sub) return true;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ endpoint })
    });
    return true;
  } catch {
    return false;
  }
}
