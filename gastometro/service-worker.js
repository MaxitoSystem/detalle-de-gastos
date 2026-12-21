/* Service worker de Gastómetro.
   Función: que la app abra sin internet (con la última versión guardada en el
   teléfono o la compu) y, cuando hay señal, refresque esa copia por detrás.
   Los datos reales (gastos, etc.) viven en IndexedDB y en la planilla de
   Google: esto solo guarda los archivos de la app en sí.

   Arreglos de esta versión (los 4 huecos que se encontraron el 5/11):
   1. Gráficos: Chart.js se pide en modo CORS (el HTML lo carga con
      crossorigin) y se guarda desde la instalación, así el Resumen tiene
      gráficos sin señal.
   2. Letra: el encabezado es un dibujo (SVG) y no usa fuentes de internet,
      así que no hay nada que guardar; se dejó anotado para no volver a buscarlo.
   3. Inflación y cotizaciones: las consultas a ArgentinaDatos nunca se guardan
      acá (antes podía devolver un dato viejo). La app guarda sola lo que necesita.
   4. Dirección exacta: si la app se abre como ".../gastometro/" o con algo
      agregado al final ("?..."), igual encuentra su copia guardada. */

const CACHE_NAME = 'gastometro-cache-v9';
const URL_CHART = 'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js';

const ARCHIVOS_APP = [
  './',
  './index.html',
  './manifest.json',
  './gastometro-192.png',
  './gastometro-512.png',
  './gastometro-android-192.png',
  './gastometro-android-512.png'
];

// Al instalar: guarda una primera copia de los archivos de la app y de Chart.js.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 'reload': baja siempre lo publicado, no una copia vieja del navegador
    await cache.addAll(ARCHIVOS_APP.map((u) => new Request(u, { cache: 'reload' })));
    try {
      const r = await fetch(URL_CHART, { mode: 'cors' });
      if (r.ok) await cache.put(URL_CHART, r);
    } catch (e) { /* sin señal al instalar: se guarda la próxima vez que se pida */ }
  })());
  self.skipWaiting();
});

// Al activarse: borra las copias de versiones anteriores.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((nombres) =>
      Promise.all(nombres.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
    )
  );
  self.clients.claim();
});

function guardarSiSirve(request, respuesta) {
  // status 0 = respuesta "opaca" de otro sitio: también sirve para usarla sin señal
  if (respuesta && (respuesta.ok || respuesta.type === 'opaque')) {
    const copia = respuesta.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copia));
  }
  return respuesta;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // La planilla (Apps Script) y los datos de inflación y cotizaciones van
  // siempre a internet: nunca se contesta con una copia vieja.
  if (url.hostname.includes('script.google.com') ||
      url.hostname.includes('googleusercontent.com') ||
      url.hostname.includes('argentinadatos.com')) {
    return;
  }

  // Abrir la app: se muestra al instante lo guardado (sea cual sea la
  // dirección exacta) y por detrás se busca la versión nueva para la próxima.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const guardada = await cache.match('./index.html');
      const deRed = fetch(req).then((r) => {
        if (r && r.ok) cache.put('./index.html', r.clone());
        return r;
      }).catch(() => null);
      if (guardada) { event.waitUntil(deRed); return guardada; }
      const r = await deRed;
      return r || new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
    return;
  }

  // Chart.js: si ya está guardado, se usa ese (no cambia nunca).
  if (url.href === URL_CHART) {
    event.respondWith(
      caches.match(URL_CHART).then((enCache) =>
        enCache || fetch(req).then((r) => guardarSiSirve(URL_CHART, r))
      )
    );
    return;
  }

  // Resto de los archivos de la app: lo guardado al instante y, de paso,
  // se trae la versión nueva para la próxima vez.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((enCache) => {
      const deRed = fetch(req).then((r) => guardarSiSirve(req, r)).catch(() => enCache);
      return enCache || deRed;
    })
  );
});
