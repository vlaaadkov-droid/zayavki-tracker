// Обработчик Web Push уведомлений и переходов по клику (подключается через Workbox importScripts)

function resolveScopeUrl(relativeOrAbsolute) {
  const base =
    self.registration && self.registration.scope
      ? self.registration.scope
      : self.location.href;
  try {
    return new URL(relativeOrAbsolute || './', base).href;
  } catch {
    return base;
  }
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Трекер заявок',
    body: 'Новое событие по заявке',
    url: './',
    tag: 'zayavki-notification',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' ? parsed.body : payload.body,
          url: typeof parsed.url === 'string' && parsed.url ? parsed.url : payload.url,
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text) {
          payload.body = text;
        }
      } catch {
        // Игнорируем нечитаемый payload
      }
    }
  }

  const iconUrl = resolveScopeUrl('./icons/icon-192.png');

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: iconUrl,
      badge: iconUrl,
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : './') || './';

  const resolvedUrl = resolveScopeUrl(targetUrl);
  const scopeBase =
    self.registration && self.registration.scope
      ? self.registration.scope
      : self.location.origin;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(scopeBase) && 'focus' in client) {
            if ('navigate' in client && typeof client.navigate === 'function') {
              return client.navigate(resolvedUrl).then(() => client.focus()).catch(() => client.focus());
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(resolvedUrl);
        }
        return undefined;
      })
  );
});
