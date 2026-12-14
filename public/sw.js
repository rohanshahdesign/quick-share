/* Tap service worker: receives Android share-sheet shares (Web Share Target). */
const SHARE_CACHE = "tap-share-target";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(handleShare(event.request));
  }
});

async function handleShare(request) {
  const form = await request.formData();
  const files = form.getAll("files").filter((f) => f && typeof f === "object" && f.size > 0);
  const cache = await caches.open(SHARE_CACHE);
  // Clear anything left from an earlier share.
  for (const key of await cache.keys()) await cache.delete(key);
  let i = 0;
  for (const f of files) {
    await cache.put(
      `/__shared/${i++}`,
      new Response(f, {
        headers: {
          "content-type": f.type || "application/octet-stream",
          "x-name": encodeURIComponent(f.name || `shared-${i}`),
          "x-modified": String(f.lastModified || Date.now()),
        },
      }),
    );
  }
  const params = new URLSearchParams();
  for (const k of ["title", "text", "url"]) {
    const v = form.get(k);
    if (typeof v === "string" && v) params.set(k, v);
  }
  if (i) params.set("files", String(i));
  return Response.redirect(`/share?${params.toString()}`, 303);
}
