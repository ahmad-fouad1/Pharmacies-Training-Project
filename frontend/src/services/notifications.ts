import { api, getToken } from './api/client';

const VAPID_KEY_STORAGE = 'vapid_public_key';
const SUBSCRIPTION_STORAGE = 'push_subscription';

export async function initializePushNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    console.warn('Push notifications are not supported in this browser');
    return;
  }

  // `ready` only settles once a registration exists, so the worker has to be
  // registered before anything can subscribe to push.
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    await requestPermissionAndSubscribe(registration);
  } else {
    await syncExistingSubscription(subscription);
  }
}

async function syncExistingSubscription(subscription: PushSubscription) {
  try {
    const subscriptionJson = subscription.toJSON();
    if (!subscriptionJson.endpoint || !subscriptionJson.keys?.p256dh || !subscriptionJson.keys?.auth) {
      return;
    }
    await api.subscribeToPush({
      endpoint: subscriptionJson.endpoint,
      keys: {
        p256dh: subscriptionJson.keys.p256dh,
        auth: subscriptionJson.keys.auth,
      },
    });
    sessionStorage.setItem(SUBSCRIPTION_STORAGE, JSON.stringify(subscriptionJson));
  } catch (error) {
    console.error('Failed to sync existing push subscription:', error);
  }
}

async function requestPermissionAndSubscribe(registration: ServiceWorkerRegistration) {
  const permission = await Notification.requestPermission();

  if (permission !== 'granted') {
    console.log('Notification permission denied');
    return;
  }

  try {
    const { publicKey } = await api.getVapidPublicKey();
    sessionStorage.setItem(VAPID_KEY_STORAGE, publicKey);

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });

    const subscriptionJson = subscription.toJSON();
    await api.subscribeToPush({
      endpoint: subscriptionJson.endpoint!,
      keys: {
        p256dh: subscriptionJson.keys!.p256dh,
        auth: subscriptionJson.keys!.auth,
      },
    });

    sessionStorage.setItem(SUBSCRIPTION_STORAGE, JSON.stringify(subscriptionJson));
  } catch (error) {
    console.error('Failed to subscribe to push notifications:', error);
  }
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }

  return outputArray;
}

/**
 * Delete the server-side subscription first, synchronously, so the request
 * still carries the token — `logout()` clears it on the next statement.
 */
export function unregisterPushNotifications(options?: { notifyServer?: boolean }) {
  if (!('serviceWorker' in navigator)) return;

  const shouldNotifyServer = options?.notifyServer !== false && Boolean(getToken());
  const stored = sessionStorage.getItem(SUBSCRIPTION_STORAGE);
  if (stored) {
    sessionStorage.removeItem(SUBSCRIPTION_STORAGE);
    if (shouldNotifyServer) {
      try {
        const endpoint = (JSON.parse(stored) as { endpoint?: string }).endpoint;
        if (endpoint) {
          void api
            .unsubscribeFromPush(endpoint)
            .catch((error) => console.error('Failed to drop the push subscription:', error));
        }
      } catch {
        console.error('Stored push subscription could not be read');
      }
    }
  }

  // `ready` would hang forever when no worker was ever registered.
  void navigator.serviceWorker
    .getRegistration()
    .then((registration) => registration?.pushManager.getSubscription())
    .then((subscription) => subscription?.unsubscribe())
    .catch((error) => console.error('Failed to unsubscribe from push notifications:', error));
}
