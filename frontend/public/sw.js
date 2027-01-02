self.addEventListener('push', e => e.waitUntil((async () => {
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (windows.some(w => w.visibilityState === 'visible')) return;
  await self.registration.showNotification('ChatNow', { body: 'Bạn có tin nhắn hoặc cuộc gọi mới.', tag: 'chat', renotify: true, icon: '/icon-192.png' });
})()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => windows[0]?.focus() ?? clients.openWindow('/')));
});
