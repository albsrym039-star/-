// Preserves Background Sync messaging for Google Drive auto-sync inside Workbox SW.
self.addEventListener('sync', (event) => {
  if (event.tag !== 'smart-debt-sync') return;
  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then((clients) => {
      for (const client of clients) {
        client.postMessage({ type: 'BACKGROUND_SYNC_REQUEST' });
      }
    }),
  );
});
