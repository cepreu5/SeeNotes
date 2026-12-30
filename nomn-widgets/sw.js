const CACHE_NAME = 'nomn-b5.299';
// TTS моделът (bgmtts3-fast q8 ~33 MB + ударения/ORT, всичко в
// tts/vendor-bgmtts3-fast/) не е в предкеша: тегли се при първо ползване
// на четенето на глас и се пази в отделен кеш, който не се трие при обновяване на
// приложението (иначе моделът щеше да се тегли отново след всяка нова версия).
const TTS_CACHE = 'cx-tts-model-v1';
// Снимките на асистента (msm-ex/, 28 файла ~31 MB) не са в предкеша: всяка се
// тегли при първото си показване в промо бележката и се пази в отделен кеш,
// който не се трие при обновяване на приложението (иначе 31 MB щяха да се
// теглят отново след всяка нова версия). При първо активиране на тази версия
// снимките се пренасят от стария кеш, където предкешът ги беше сложил.
const PROMO_CACHE = 'cx-promo-images-v1';
const OFFLINE_PAGE = 'index.html';
// Демо режимът (index.html?demo=1) не минава през кеша: данните му живеят само в IndexedDB
// (NotesDB-demo) и нищо не се записва тук. Fetch handler-ът пропуска cross-origin заявки,
// а демото не прави такива — така че кешът не пречи на отварянето на демото. При напълно
// първо отваряне без мрежа (преди който и да е онлайн старт) страницата не е в кеша, но това
// важи за приложението като цяло, не само за демото.
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './set.html',
  './manifest.webmanifest',
  './style.css',
  './main.js',
  './widgets.js',
  './widgets-catalog.json',
  './ai.js',
  './tts.js',
  './tts/worker.js',
  './tts/vendor-bgmtts3-fast/models/symbols.json',
  './tts/vendor-bgmtts3-fast/js/stress.js',
  './tts/vendor-bgmtts3-fast/js/g2p/g2p_bg.js',
  './tts/vendor-bgmtts3-fast/js/g2p/lexicon.js',
  './tts/vendor-bgmtts3-fast/js/g2p/normalize.js',
  './tts/vendor-bgmtts3-fast/js/g2p/text.js',
  './tts/vendor-bgmtts3-fast/vendor/ort-1.20.1/ort.wasm.min.mjs',
  './tts/vendor-bgmtts3-fast/vendor/ort-1.20.1/ort-wasm-simd-threaded.mjs',
  './fs.js',
  './languages.json',
  './lang/i18n-bg.json',
  './lang/i18n-en.json',
  './CXLogo.png',
  './skin/NoteFav.png',
  './skin/Refresh.png',
  './skin/Logout.png',
  './skin/Snail.png',
  './skin/GDrive.png',
  './skin/Rabbit.png',
  './skin/Database.png',
  './skin/Folder.png',
  './skin/Zip.png',
  './skin/Notebook.png',
  './CXNotes48.png',
  './CXNotes72.png',
  './CXNotes96.png',
  './CXNotes144.png',
  './CXNotes180.png',
  './CXNotes384.png',
  './CXNotes192.png',
  './CXNotes512.png',
  './skin/Board.png',
  './skin/Frame.png',
  './skin/Frame.jpg',
  './skin/notebg.jpg',
  './skin/note5.png',
  './skin/note6.png',
  './skin/note7.png',
  './skin/note4.png',
  './skin/note3.png',
  './skin/note1.png',
  './skin/note2.png',
  './msm/msm-assist.png',
  './user-icon.png',
  './msm/1.png',
  './msm/expl.png',
  './msm/l-up.png',
  './msm/r-up.png',
  './msm/l-down.png',
  './msm/r-down.png',
  './msm/l-up-w.png',
  './msm/r-up-w.png',
  './msm/l-down-w.png',
  './msm/r-down-w.png',
];
// Асистентът се зарежда при първо отваряне (ensureKBAssistant в main.js), затова
// файловете му не са в предкеша, а влизат в кеша при първото ползване.
const LAZY_ASSETS = [
  './kb-assistantt.js',
  './kb-assistant.css',
  './msmrtt.js',
  './msmstyle.css',
  './lang/kb-core.json',
  './lang/kb-bg.json',
  './lang/kb-en.json',
  './lang/kb-tour-core.json',
  './lang/kb-tour-bg.json',
  './lang/kb-tour-en.json',
];
const LAZY_ASSET_URLS = LAZY_ASSETS.map(url => new URL(url, self.location.href).href);

function swLog(...args) {
  try {
    console.log(...args);
    const bc = new BroadcastChannel('sw_debug_channel');
    bc.postMessage({
      type: 'LOG',
      args: args.map(a => {
        try {
          return typeof a === 'object' ? JSON.stringify(a) : String(a);
        } catch (e) { return "[Unserializable Object]"; }
      })
    });
    bc.close();
  } catch (e) {
    console.error('swLog failed:', e);
  }
}

// --- Дебъг на споделянето ---
// На телефон няма конзола, затова всяко споделяне оставя кратък запис в кеша
// (какво е пристигнало, кои файлове, какво е паднало). Приложението го показва на екран.
const SHARE_DEBUG_CACHE = 'share-target-image';
const SHARE_DEBUG_KEY = 'share-debug';
const SHARE_DEBUG_MAX = 8;

// Чакащите споделяния се пазят по едно на споделяне, всяко под ключ със своя sid.
// Така ново споделяне не трие предишното, което приложението още не е взело (иначе снимка,
// споделена преди приложението да се отвори, изчезва при следващо споделяне).
const SHARE_PAYLOAD_PREFIX = 'share-payload-';
const SHARE_FILE_PREFIX = 'shared-file-';
const SHARE_PAYLOAD_MAX_AGE_MS = 10 * 60 * 1000;

async function removeStaleShares(cache) {
  try {
    const keys = await cache.keys();
    const liveSids = {};
    for (const key of keys) {
      const name = (new URL(key.url).pathname.split('/').pop() || '');
      if (!name.startsWith(SHARE_PAYLOAD_PREFIX)) continue;
      try {
        const res = await cache.match(key);
        const payload = res ? await res.json() : null;
        if (!payload || !payload.ts || (Date.now() - payload.ts) > SHARE_PAYLOAD_MAX_AGE_MS) {
          await cache.delete(key);
        } else {
          liveSids[payload.sid] = 1;
        }
      } catch (e) {
        await cache.delete(key);
      }
    }
    // Файл без чакащо споделяне е боклук (взет, изтекъл или от стария формат).
    for (const key of keys) {
      const name = (new URL(key.url).pathname.split('/').pop() || '');
      if (!name.startsWith(SHARE_FILE_PREFIX)) continue;
      const rest = name.slice(SHARE_FILE_PREFIX.length);
      const sid = rest.slice(0, rest.lastIndexOf('-'));
      if (!sid || !liveSids[sid]) await cache.delete(key);
    }
  } catch (e) {
    swLog('[SW] Share cleanup failed:', e && e.message);
  }
}

async function recordShareDebug(entry) {
  try {
    const cache = await caches.open(SHARE_DEBUG_CACHE);
    const res = await cache.match(SHARE_DEBUG_KEY);
    let list = [];
    if (res) {
      try { list = await res.json(); } catch (e) { list = []; }
    }
    if (!Array.isArray(list)) list = [];
    list.unshift(Object.assign({ ts: Date.now() }, entry));
    if (list.length > SHARE_DEBUG_MAX) list = list.slice(0, SHARE_DEBUG_MAX);
    await cache.put(SHARE_DEBUG_KEY, new Response(JSON.stringify(list), {
      headers: { 'Content-Type': 'application/json' }
    }));
  } catch (e) {
    swLog('[SW] share debug write failed:', e && e.message);
  }
}

self.addEventListener('install', (event) => {
  swLog('[SW] Install event triggered.');
  // Предкешът се чака (waitUntil): worker-ът става чакащ едва когато новият
  // кеш е пълен. Без чакане main.js го пускаше веднага, activate триеше стария
  // кеш, а презаредената страница теглеше main.js/картинките от мрежата в
  // състезание с още вървящия предкеш - спинърът „Зареждане на данни“ въртеше
  // дълго, а част от файловете можеше изобщо да не влязат в новия кеш, ако
  // браузърът спре worker-а по средата (Сергей, 2026-12-27).
  // Код/текст се тегли с cache: 'reload' (иначе HTTP кешът може да сложи стар
  // файл в новия кеш - Beta 5.204). Картинките минават през HTTP кеша с
  // ревалидация: непроменените отговарят 304 и не се теглят наново при всяка
  // версия (85+ файла), променените се взимат свежи.
  // Тегленето е на малки партиди, за да не задръства мрежата срещу
  // зареждането на данните от Drive на същата страница.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const isImage = (url) => /\.(png|jpe?g|gif|svg|webp|ico)$/i.test(url);
    for (let i = 0; i < ASSETS_TO_CACHE.length; i += 6) {
      await Promise.allSettled(
        ASSETS_TO_CACHE.slice(i, i + 6).map(url =>
          cache.add(new Request(url, { cache: isImage(url) ? 'default' : 'reload' }))
            .catch(err => swLog(`Failed to cache ${url}:`, err))
        )
      );
    }
  })());
  // Без поемане на контрола при install: новият SW изчаква. main.js го пуска
  // (SKIP_WAITING) веднага щом страницата се зареди, ако потребителят още не е
  // пипал приложението - тогава обикновен refresh вдига версията. Ако вече се
  // работи в приложението, банерът изчаква натискането на Refresh now.
  // НЕ връщай self.skipWaiting() тук (виж projects/seenotes-sw-update в паметта).
});

self.addEventListener('activate', (event) => {
  swLog('[SW] Activate event triggered.');
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    // Снимките на асистента от стария предкеш се пренасят в PROMO_CACHE, преди
    // старият кеш да се изтрие - иначе вече изтеглените 31 MB щяха да се теглят
    // отново при първо показване след обновяването.
    try {
      const promoCache = await caches.open(PROMO_CACHE);
      for (const cacheName of cacheNames) {
        if (cacheName === CACHE_NAME || cacheName === PROMO_CACHE) continue;
        const oldCache = await caches.open(cacheName);
        for (const request of await oldCache.keys()) {
          if (!new URL(request.url).pathname.includes('/msm-ex/')) continue;
          if (await promoCache.match(request)) continue;
          const response = await oldCache.match(request);
          if (response) await promoCache.put(request, response);
        }
      }
    } catch (e) {
      swLog('[SW] Promo images migration failed:', e && e.message);
    }
    await Promise.all(
      cacheNames.map((cacheName) => {
        if (cacheName !== CACHE_NAME && cacheName !== TTS_CACHE && cacheName !== PROMO_CACHE && cacheName !== 'bgmtts3-stress-v1' && cacheName !== 'app-cache' && cacheName !== 'share-target-image') {
          return caches.delete(cacheName);
        }
      })
    );
    swLog('[SW] Activated and claiming clients...');
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  // main.js чете версията на приложението от CACHE_NAME (отговор през MessageChannel).
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ type: 'VERSION', cacheName: CACHE_NAME });
  }
  // Изпраща се след първото успешно зареждане на асистента: допълва липсващите
  // му файлове (напр. другия езиков KB файл), за да работи и офлайн.
  if (event.data && event.data.type === 'CACHE_KB_ASSETS') {
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        LAZY_ASSETS.map(url => cache.match(url).then(hit => hit || cache.add(url)))
      );
    }));
  }
});

self.addEventListener('fetch', (event) => {
  // Skip cross-origin requests
  if (!event.request.url.startsWith(self.location.origin)) {
    return;
  }
  // Самият sw.js никога не минава през кеша/стария worker: проверката за нова
  // версия чете sw.js от мрежата, иначе може да види старата версия и да каже
  // „актуална“, макар на сървъра да има по-нова.
  if (new URL(event.request.url).pathname.endsWith('/sw.js')) {
    return;
  }
  // --- Share Target POST handler ---
  // Ред: първо записваме споделеното в кеша (трайно), после пробваме да го дадем на
  // отворен прозорец. Прозорецът на споделянето се затваря САМО след като приложението
  // потвърди, че е приело данните. Ако потвърждение няма (замразен или убит фон), отваряме
  // приложението с ?share_id=<id> и то взима данните от кеша. Така линк или снимка не се губи.
  if (event.request.method === 'POST') {
    const url = new URL(event.request.url);
    if (url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
      event.respondWith((async () => {
        const redirectToApp = (sid) => {
          const target = new URL(url.pathname || './index.html', self.location.origin);
          if (sid) target.searchParams.set('share_id', sid);
          // Дебъг панелът НЕ се включва сам: отваря се само когато човек поиска - ?share_debug=1
          // в адреса или докосване на реда с версията в Настройки (собственик, 24.11.2026).
          return Response.redirect(target.toString(), 303);
        };
        try {
          // Панелът трябва да покаже и какво точно е дошло в тялото, не само какво е
          // успял да прочете парсерът. При снимка от Chrome тялото пристига с граница
          // в content-type, но с нула части — без дължината и началото на тялото не се
          // знае дали Chrome не е пратил нищо, или парсерът не е разпознал нещо.
          let rawLen = '?';
          let rawHead = '';
          try {
            const raw = await event.request.clone().arrayBuffer();
            rawLen = raw.byteLength;
            rawHead = new TextDecoder('utf-8', { fatal: false })
              .decode(raw.slice(0, 260))
              .replace(/\s+/g, ' ')
              .trim();
          } catch (bodyErr) {
            rawHead = 'тялото не се прочете: ' + ((bodyErr && bodyErr.name) || '');
          }

          await recordShareDebug({
            stage: 'post',
            note: 'POST пристигна',
            path: url.pathname,
            bytes: event.request.headers.get('content-length') || '?',
            real: rawLen,
            head: rawHead,
            ctype: event.request.headers.get('content-type') || '?'
          });
          const formData = await event.request.formData();
          const title = (formData.get('shared_title') || '').toString();
          const text = (formData.get('shared_text') || '').toString();
          const sharedUrl = (formData.get('shared_url') || '').toString();
          const allImageParts = formData.getAll('shared_image');
          let imageFiles = allImageParts.filter(f => f && f.size > 0);
          if (imageFiles.length > 1 && imageFiles.some(f => f.type && f.type !== 'image/bmp' && f.type.startsWith('image/'))) {
            imageFiles = imageFiles.filter(f => !(f.name === 'shared_image.bmp' && f.type === 'image/bmp'));
          }
          const sid = 'sh-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

          // Всички части, както са дошли — преди филтъра по размер. Част с размер 0
          // значи, че Chrome е дал файла, но приложението не може да го прочете.
          const partNames = [];
          for (const [name, value] of formData.entries()) {
            if (value && typeof value === 'object' && 'size' in value) {
              partNames.push(name + ' [' + (value.type || '?') + ', ' + value.size + 'B]');
            } else {
              partNames.push(name + '=' + String(value).slice(0, 40));
            }
          }

          await recordShareDebug({
            stage: 'fields',
            note: 'полета',
            sid: sid,
            title: title.slice(0, 100),
            text: text.slice(0, 200),
            url: sharedUrl.slice(0, 200),
            files: allImageParts.length,
            parts: partNames.join(' | ').slice(0, 240) || '(нито една част)'
          });

          const cache = await caches.open('share-target-image');
          // Ново споделяне НЕ трие предишното, което още не е взето — махат се само изтеклите.
          await removeStaleShares(cache);

          const files = [];
          for (let i = 0; i < imageFiles.length; i++) {
            const f = imageFiles[i];
            const key = SHARE_FILE_PREFIX + sid + '-' + i;
            const name = f.name || ('shared_' + Date.now() + '_' + i);
            const type = f.type || 'application/octet-stream';
            const headers = new Headers({
              'Content-Type': type,
              'X-Filename': encodeURIComponent(name)
            });
            // Файл, който не се събере в кеша, не бива да отменя цялото споделяне:
            // записваме грешката и продължаваме, за да стигне поне текстът/линкът.
            try {
              await cache.put(key, new Response(f, { headers }));
              files.push({ key: key, name: name, type: type, size: f.size });
              await recordShareDebug({ stage: 'file', note: 'файл записан', name: name, type: type, size: f.size });
            } catch (fileErr) {
              await recordShareDebug({
                stage: 'file-error',
                note: 'файлът не се записа',
                name: name,
                type: type,
                size: f.size,
                error: (fileErr && fileErr.name ? fileErr.name + ': ' : '') + (fileErr && fileErr.message)
              });
            }
          }

          const payload = { sid: sid, title: title, text: text, url: sharedUrl, files: files, ts: Date.now() };
          await cache.put(SHARE_PAYLOAD_PREFIX + sid, new Response(JSON.stringify(payload), {
            headers: { 'Content-Type': 'application/json' }
          }));
          swLog('[SW] Share stored:', sid, files.length, 'file(s)');

          // Колко чакаме отворен прозорец да потвърди, че е приел споделеното.
          const ACK_TIMEOUT_MS = 3000;
          const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          let existingClient = clients.find(c => {
            const clientUrl = new URL(c.url);
            const reqPath = url.pathname.replace(/\/+$/, '');
            const cPath = clientUrl.pathname.replace(/\/+$/, '').replace(/\/index\.html$/, '');
            return clientUrl.origin === self.location.origin && reqPath.includes(cPath);
          });
          if (!existingClient && clients.length > 0) existingClient = clients[0];

          if (existingClient && existingClient.postMessage) {
            const acked = await new Promise((resolve) => {
              let settled = false;
              const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
              const timer = setTimeout(() => finish(false), ACK_TIMEOUT_MS);
              const channel = new MessageChannel();
              channel.port1.onmessage = (msg) => {
                if (msg.data && msg.data.type === 'SHARE_TARGET_ACK') {
                  clearTimeout(timer);
                  finish(msg.data.sid === sid || !msg.data.sid);
                }
              };
              try {
                existingClient.postMessage({ type: 'SHARE_TARGET_EVENT', data: { sid: sid } }, [channel.port2]);
              } catch (postErr) {
                swLog('[SW] postMessage to client failed:', postErr.message);
                clearTimeout(timer);
                finish(false);
              }
            });

            if (acked) {
              await recordShareDebug({ stage: 'delivered', note: 'отворен прозорец прие споделянето' });
              try {
                await existingClient.focus();
              } catch (focusErr) {
                swLog('[SW] Focus blocked by browser (continuing anyway):', focusErr.message);
              }
              return new Response(
                '<!doctype html><meta charset="utf-8"><title>CX Notes</title>' +
                '<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;' +
                'background:#000;color:#eee;font:16px system-ui,sans-serif"><div>Записано в CX Notes · Saved in CX Notes</div>' +
                '<script>setTimeout(function(){try{window.close()}catch(e){}},250)<\/script>',
                { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
              );
            }
            swLog('[SW] No confirmation from the open window - opening the app instead.');
          } else {
            swLog('[SW] No open window to hand the share to.');
          }

          await recordShareDebug({
            stage: 'redirect',
            note: existingClient ? 'няма потвърждение от отворения прозорец, отварям приложението' : 'няма отворен прозорец, отварям приложението'
          });
          return redirectToApp(sid);
        } catch (err) {
          swLog('[SW] CRITICAL ERROR in Share Target:', err.message);
          await recordShareDebug({
            stage: 'error',
            note: 'грешка при споделянето',
            error: (err && err.name ? err.name + ': ' : '') + (err && err.message)
          });
          return redirectToApp(null);
        }
      })());
      return;
    }
  }
  // Only handle GET requests
  if (event.request.method !== 'GET') {
    return;
  }

  const isNavigation = event.request.mode === 'navigate';
  // Адресът на споделянето носи ?share_id= - кешът да го търси без параметрите.
  const hasShareId = new URL(event.request.url).searchParams.has('share_id');

  const ttsPath = new URL(event.request.url).pathname;
  const isTtsAsset = ttsPath.includes('/tts/');
  // Снимка на асистента: при първо показване се тегли от мрежата и влиза в
  // PROMO_CACHE, следващите пъти идва оттам (caches.match търси във всички кешове).
  const isPromoImage = ttsPath.includes('/msm-ex/');
  event.respondWith(
    caches.match(event.request, { ignoreSearch: hasShareId || isTtsAsset }).then((cachedResponse) => {
      // 1. If match in cache, return it
      if (cachedResponse) {
        return cachedResponse;
      }

      // 2. If not in cache, try network
      return fetch(event.request).then((networkResponse) => {
        if (networkResponse.ok && (LAZY_ASSET_URLS.includes(event.request.url) || isTtsAsset || isPromoImage)) {
          const copy = networkResponse.clone();
          caches.open(isTtsAsset ? TTS_CACHE : isPromoImage ? PROMO_CACHE : CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return networkResponse;
      }).catch(() => {
        // 3. Fallback logic for offline/network failure
        if (isNavigation) {
          return caches.match('./index.html').then((fallback) => {
            return fallback || new Response('Offline: Page not found.', {
              status: 404,
              headers: { 'Content-Type': 'text/plain' }
            });
          });
        }
        return new Response('Offline: Resource not found.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain' }
        });
      });
    })
  );
});

// Системно известие при аларма: докосването изкарва приложението на преден план и му
// казва коя бележка да покаже/изговори. Ако прозорец няма, приложението се отваря с
// параметър за бележката (?cx_alarm_note=...), който main.js обработва при зареждане.
self.addEventListener('notificationclick', (event) => {
  const data = (event.notification && event.notification.data) || {};
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration ? self.registration.scope : self.location.href;
    const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = clientList.find(c => c.url && c.url.startsWith(scope)) || clientList[0];
    if (client) {
      try { await client.focus(); } catch (e) { }
      client.postMessage({
        type: 'CX_ALARM_NOTIFICATION_CLICK',
        noteId: data.noteId || '',
        gdid: data.gdid || ''
      });
      return;
    }
    await self.clients.openWindow(data.url || './index.html');
  })());
});
