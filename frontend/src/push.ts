import { useEffect, useState } from 'react';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Stops notifications for this browser; the server forgets the address when the push service rejects it. */
export async function unsubscribe() {
  if (!supported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
}

export function usePush(token: string) {
  const [on, setOn] = useState(false);

  async function subscribe() {
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    await navigator.serviceWorker.register('/sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    const res = await fetch('/api/push/key', { headers });
    if (!res.ok) throw new Error('no key');
    const { key } = await res.json();
    const applicationServerKey = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const options = { userVisibleOnly: true, applicationServerKey };
    // Subscribing fails if an old subscription used another server key.
    const sub = await pushManager.subscribe(options).catch(async () => {
      await (await pushManager.getSubscription())?.unsubscribe();
      return pushManager.subscribe(options);
    });
    const saved = await fetch('/api/push/subscribe', { method: 'POST', headers, body: JSON.stringify({ endpoint: sub.endpoint }) });
    if (!saved.ok) throw new Error('not saved');
    setOn(true);
  }

  useEffect(() => {
    if (supported() && Notification.permission === 'granted' && localStorage.getItem('push') !== 'off') subscribe().catch(() => {});
  }, []);

  async function toggle() {
    try {
      if (on) {
        await unsubscribe();
        localStorage.setItem('push', 'off');
        return setOn(false);
      }
      if (await Notification.requestPermission() !== 'granted') return alert('Trình duyệt đang chặn thông báo.');
      localStorage.removeItem('push');
      await subscribe();
    } catch {
      alert('Không bật được thông báo.');
    }
  }

  return { on, toggle, supported: supported() };
}
