self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { title: 'Kortea', body: event.data.text() };
  }

  const title = data.title || 'Kortea';
  const options = {
    body: data.body || 'Tienes una actualización en Kortea.',
    icon: data.icon || '/icons/icon-192.png',
    badge: data.badge || '/icons/icon-192.png',
    tag: data.tag || 'kortea-notification',
    renotify: true,
    data: {
      url: (data.data && data.data.url) || data.url || '/'
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification && event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        try {
          const url = new URL(client.url);
          if (url.origin === self.location.origin) {
            if (url.pathname === targetUrl && 'focus' in client) {
              return client.focus();
            }
          }
        } catch {
          // ignore malformed client url
        }
      }
      for (const client of windowClients) {
        try {
          const url = new URL(client.url);
          if (url.origin === self.location.origin && 'navigate' in client) {
            return client.navigate(targetUrl).then((navigated) => {
              if (navigated && 'focus' in navigated) return navigated.focus();
              return undefined;
            });
          }
        } catch {
          // ignore
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
