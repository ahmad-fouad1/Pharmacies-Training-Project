self.addEventListener("push", (event) => {
  if (!event.data) return;

  let data;
  try {
    data = event.data.json();
  } catch {
    // A non-JSON payload must not throw: the listener would fail and the
    // notification would never be shown.
    data = { body: event.data.text() };
  }

  const options = {
    body: data.body || "",
    dir: "rtl",
    lang: "ar",
  };

  event.waitUntil(self.registration.showNotification(data.title || "إشعار", options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ("focus" in client) return client.focus();
        }
        return self.clients.openWindow("/");
      }),
  );
});
