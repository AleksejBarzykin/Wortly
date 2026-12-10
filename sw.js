// Service worker Wortly: кэширует оболочку приложения, чтобы оно работало офлайн.
// При изменении любых файлов увеличьте версию — старый кэш удалится.
const CACHE = 'wortly-v11';

const ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/main.js',
  './js/store.js',
  './js/data.js',
  './js/speech.js',
  './js/ui.js',
  './js/levels.js',
  './js/listen.js',
  './js/views/home.js',
  './js/views/lesson.js',
  './js/views/review.js',
  './js/views/reading.js',
  './js/views/settings.js',
  './js/views/dictionary.js',
  './js/views/puzzle.js',
  './js/views/articles.js',
  './js/views/test.js',
  './js/views/dialogues.js',
  './js/views/speaking.js',
  './js/views/stories.js',
  './data/languages.json',
  './data/de/words.json',
  './data/de/sentences.json',
  './data/de/dialogues.json',
  './data/de/stories.json',
  './data/en/words.json',
  './data/en/sentences.json',
  './data/en/dialogues.json',
  './data/en/stories.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Переходы по страницам: сначала сеть (чтобы получать обновления), офлайн — из кэша.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'))) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  // Остальное: из кэша, а в фоне обновляем копию (stale-while-revalidate).
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
