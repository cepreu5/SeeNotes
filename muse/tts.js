// TTS бутон в редактора на бележки (проба само в muse/): четене на глас с
// bgmtts („Глас БГ“, BRAIN++, MIT, Мони Дочев) изцяло в браузъра — текстът не
// напуска устройството. Отделен модул като ai.js: само DOM, никакви
// зависимости от main.js (той се минифицира с преименуване на имената).
//
// Двигателят (worker + модел + ONNX Runtime Web) се зарежда при първо
// ползване от Hugging Face Space monydochev/bgmtts2-demo — същият, който
// brainplusplus.bg копира непроменен в демото си. От brainplusplus.bg не
// може: файловете там са с Cross-Origin-Resource-Policy: same-origin и без
// CORS, а HF връща Access-Control-Allow-Origin за нашия origin.
// Worker-ът е cross-origin, затова се стартира през blob, който го импортира;
// вътре import.meta.url сочи към HF и всички относителни пътища (модел,
// stress, g2p, wasm) се теглят оттам.
(function () {
  'use strict';
  const ENGINE_URL =
    'https://huggingface.co/spaces/monydochev/bgmtts2-demo/resolve/main/js/worker.js';
  const VOICES = [
    ['woman', 'Женски глас'],
    ['man', 'Мъжки глас'],
    ['woman2', 'Женски глас 2'],
    ['man2', 'Мъжки глас 2'],
    ['woman3', 'Женски глас 3'],
  ];
  let worker = null;
  let ready = false;
  let seq = 0;
  let job = null; // { id, chunks: [] }
  let queue = []; // изречения за озвучаване
  let playing = false;
  let audioCtx = null;
  let currentSource = null;
  let panel = null;
  let pendingText = '';

  const fmtMB = (n) =>
    n == null ? '?' : (n / 1048576).toFixed(n > 104857600 ? 0 : 1) + ' MB';

  function ensurePanel() {
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'tts-panel';
    panel.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;' +
      'max-width:min(92vw,460px);background:#1b2030;color:#eee;' +
      'border:1px solid #4a5578;border-radius:12px;padding:14px 16px;' +
      'font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
    panel.innerHTML =
      '<button id="tts-close" style="float:right;background:none;border:none;color:#eee;font-size:20px;cursor:pointer;padding:0 0 0 12px">×</button>' +
      '<div id="tts-status"></div>' +
      '<div style="height:6px;background:#2a3350;border-radius:3px;margin:10px 0;overflow:hidden">' +
      '<div id="tts-bar" style="height:100%;width:0;background:#48b7a2;transition:width .2s"></div></div>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
      '<select id="tts-voice" style="padding:8px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee"></select>' +
      '<button id="tts-play" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5578;background:#35507a;color:#eee;cursor:pointer">▶ Прочети</button>' +
      '<button id="tts-stop" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer">■ Спри</button>' +
      '</div>';
    document.body.appendChild(panel);
    const sel = panel.querySelector('#tts-voice');
    VOICES.forEach(([id, label]) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = label;
      sel.appendChild(o);
    });
    sel.value = localStorage.getItem('ttsVoice') || 'woman';
    sel.addEventListener('change', () =>
      localStorage.setItem('ttsVoice', sel.value)
    );
    panel.querySelector('#tts-close').addEventListener('click', () => {
      stopAll();
      panel.remove();
      panel = null;
    });
    panel.querySelector('#tts-stop').addEventListener('click', stopAll);
    panel.querySelector('#tts-play').addEventListener('click', () => {
      if (pendingText) startReading(pendingText);
    });
    return panel;
  }

  function setStatus(text, frac) {
    ensurePanel();
    panel.querySelector('#tts-status').textContent = text;
    if (frac != null)
      panel.querySelector('#tts-bar').style.width =
        Math.round(Math.min(1, frac) * 100) + '%';
  }

  // Проверка за постоянно хранилище ПРЕДИ сваляне/кеширане на модела:
  // persisted() -> ако е false, persist() -> estimate usage/quota.
  // Връща { persisted, usage, quota }.
  async function checkStorage() {
    const out = { persisted: false, usage: null, quota: null };
    try {
      if (navigator.storage && navigator.storage.persisted) {
        out.persisted = await navigator.storage.persisted();
        if (!out.persisted && navigator.storage.persist) {
          out.persisted = await navigator.storage.persist();
        }
      }
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        out.usage = est.usage;
        out.quota = est.quota;
      }
    } catch (e) {
      /* хранилището не отговаря — продължаваме с потвърждение от потребителя */
    }
    return out;
  }

  function initEngine() {
    if (worker) return;
    const code = 'import ' + JSON.stringify(ENGINE_URL) + ';';
    const url = URL.createObjectURL(
      new Blob([code], { type: 'text/javascript' })
    );
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = onWorker;
    worker.onerror = (e) =>
      setStatus('Гласът не се зареди: ' + (e.message || 'грешка в браузъра'));
    const threads = self.crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 4)
      : 1;
    worker.postMessage({
      type: 'init',
      model: 'small',
      tts: 'bgmtts2q',
      threads,
    });
    setStatus('Изтегляме гласа – само първия път…', 0);
  }

  function onWorker({ data: m }) {
    if (m.type === 'status') {
      if (!ready)
        setStatus(
          'Изтегляме гласа – само първия път… ' +
            Math.round((m.frac || 0) * 100) +
            '%',
          m.frac
        );
    } else if (m.type === 'ready') {
      ready = true;
      worker.postMessage({ type: 'stress' }); // моделът за ударения, на заден план
      setStatus('Гласът е готов.', 1);
      if (pendingText) startReading(pendingText);
    } else if (m.type === 'error') {
      setStatus('Грешка: ' + m.msg);
      job = null;
      playing = false;
    } else if (m.type === 'chunk') {
      if (job && m.id === job.id) job.chunks.push(m.wav);
    } else if (m.type === 'done') {
      if (!job || m.id !== job.id) return;
      const chunks = job.chunks;
      job = null;
      playChunks(chunks, () => {
        if (playing) nextSentence();
      });
    }
  }

  function splitSentences(text) {
    return text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function startReading(text) {
    pendingText = text;
    if (!ready) {
      initEngine();
      return;
    }
    stopPlaybackOnly();
    queue = splitSentences(text);
    playing = true;
    setStatus('Чета…', null);
    nextSentence();
  }

  function nextSentence() {
    if (!playing) return;
    const text = queue.shift();
    if (!text) {
      playing = false;
      setStatus('Готово.', 1);
      return;
    }
    job = { id: ++seq, chunks: [] };
    worker.postMessage({
      type: 'synth',
      id: job.id,
      text,
      speed: 1,
      useStress: true,
      noLex: false,
      voice: panel.querySelector('#tts-voice').value,
    });
  }

  function playChunks(chunks, onEnd) {
    if (!chunks.length) return onEnd();
    if (!audioCtx)
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    let total = 0;
    chunks.forEach((c) => (total += c.length));
    const buf = audioCtx.createBuffer(1, total, 24000);
    const data = buf.getChannelData(0);
    let off = 0;
    chunks.forEach((c) => {
      data.set(c, off);
      off += c.length;
    });
    currentSource = audioCtx.createBufferSource();
    currentSource.buffer = buf;
    currentSource.connect(audioCtx.destination);
    currentSource.onended = () => {
      currentSource = null;
      onEnd();
    };
    currentSource.start();
  }

  function stopPlaybackOnly() {
    if (currentSource) {
      currentSource.onended = null;
      try {
        currentSource.stop();
      } catch (e) {}
      currentSource = null;
    }
    if (job && worker) worker.postMessage({ type: 'cancel', id: job.id });
    job = null;
    queue = [];
    playing = false;
  }

  function stopAll() {
    stopPlaybackOnly();
    if (panel) setStatus('Спряно.', null);
  }

  // Първо ползване: проверка за persist + estimate, показване на състоянието
  // и сваляне само ако хранилището е постоянно или потребителят потвърди.
  async function firstUseConfirm() {
    ensurePanel();
    setStatus('Проверявам хранилището…', null);
    const st = await checkStorage();
    const lines = [
      'Четенето на глас работи изцяло на устройството, текстът не се изпраща никъде.',
      'Първия път се изтегля моделът на гласа (около 55 MB) и се кешира в браузъра.',
      st.persisted
        ? 'Хранилището на приложението е постоянно — кешът няма да се изтрие сам.'
        : 'Хранилището НЕ е постоянно — браузърът може да изтрие кеша и моделът да се тегли отново.',
      'Заето: ' + fmtMB(st.usage) + ' от ' + fmtMB(st.quota) + '.',
    ];
    setStatus(lines.join(' '), 0);
    const playBtn = panel.querySelector('#tts-play');
    playBtn.textContent = st.persisted
      ? '▶ Свали гласа и прочети'
      : '▶ Въпреки това свали и прочети';
    // startReading се вика от бутона; initEngine тръгва едва след потвърждението.
  }

  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('.nw-tts-btn');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const win = btn.closest('.note-window') || document;
      const editor =
        win.querySelector('#note-edit-textarea, textarea') ||
        document.getElementById('note-edit-textarea');
      const body = win.querySelector('.nw-modal-body');
      let selected = '';
      if (
        editor &&
        typeof editor.selectionStart === 'number' &&
        editor.selectionEnd > editor.selectionStart
      ) {
        selected = editor.value
          .slice(editor.selectionStart, editor.selectionEnd)
          .trim();
      }
      if (!selected) selected = String(window.getSelection() || '').trim();
      const text = (
        selected ||
        (editor && editor.value ? editor.value : body ? body.innerText : '')
      ).trim();
      if (!text) {
        ensurePanel();
        setStatus('Бележката е празна.', null);
        return;
      }
      pendingText = text;
      ensurePanel();
      if (!worker) {
        firstUseConfirm();
      } else if (ready) {
        startReading(text);
      } else {
        setStatus('Гласът още се зарежда…', null);
      }
    },
    true
  );
})();
