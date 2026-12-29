// No application data, responses, QR codes or pairing credentials enter a cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).catch(() => {
    const title = 'Pocket is offline';
    const help = 'Check your local network and Pocket service. Retrying automatically.';
    const label = 'Retry';
    const target = new URL(event.request.url).pathname === '/manage' ? '/manage' : '/';
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="8"><title>Tiiny Go</title><body><main><h1>Tiiny Go</h1><h2>'+title+'</h2><p>'+help+'</p><a href="'+target+'">↻ '+label+'</a></main></body></html>',{
      status:503, headers:{'Content-Type':'text/html;charset=UTF-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'","Referrer-Policy":"no-referrer"}
    });
  }));
});

// A background ping never contains task data. Always render a visible, generic
// notification without contacting Pocket, even when away from its Wi-Fi.
self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('Tiiny Go', {
    body: 'Task update. Open Tasks to review it.',
    tag: 'tiiny-tasks', renotify:true, data: {action:'tasks'}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    for (const win of windows) {
      const url = new URL(win.url);
      if (url.origin !== self.location.origin || url.pathname !== '/') continue;
      try {
        await win.focus();
        win.postMessage({type:'open-tasks'});
        return;
      } catch { /* A closed page cannot receive the click. */ }
    }
    await self.clients.openWindow('/#tasks');
  })());
});
