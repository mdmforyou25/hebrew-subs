/* Service worker: keeps the app working offline and enables
   cross-origin isolation so the speech model can use several CPU threads. */
const VERSION = "v3";
const SHELL_CACHE = "heb-subs-shell-" + VERSION;
const CDN_CACHE = "heb-subs-cdn-" + VERSION;
const SHELL = ["./", "./index.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.map((n) => {
      if (n !== SHELL_CACHE && n !== CDN_CACHE && n.startsWith("heb-subs-")) return caches.delete(n);
      return null;
    }));
    await self.clients.claim();
  })());
});

function withIsolationHeaders(res) {
  const headers = new Headers(res.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  headers.delete("Content-Length");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL_CACHE);
        cache.put("./index.html", fresh.clone()).catch(() => {});
        return withIsolationHeaders(fresh);
      } catch (e) {
        const cached = await caches.match("./index.html");
        if (cached) return withIsolationHeaders(cached);
        return new Response("Offline and no cached copy yet.", { status: 503 });
      }
    })());
    return;
  }

  const isCdn = /(^|\.)jsdelivr\.net$|(^|\.)unpkg\.com$|(^|\.)esm\.sh$/.test(url.hostname);
  if (isCdn) {
    event.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      return fetch(req);
    })());
  }
  // everything else (model files on huggingface.co) is left to the page,
  // which keeps its own copy in the browser cache.
});
