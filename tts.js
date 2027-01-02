// TTS бутон в редактора на бележки: четене на глас с
// bgmtts3-fast („Глас БГ“, BRAIN++, модел CC-BY-4.0, Мони Дочев; атрибуция в
// tts/README.md) изцяло в браузъра — текстът не напуска устройството.
// Отделен модул като ai.js: само DOM, никакви зависимости от main.js (той се
// минифицира с преименуване на имената).
//
// Нашият worker е в tts/, моделът и данните в tts/vendor-bgmtts3-fast/ (измерено на телефона на Сергей
// 2026-12-24: RTF 1,37× без дупки срещу 0,59× и 7 дупки при bgmtts2q);
// заменяема папка, огледало на Hugging Face. Всичко се
// зарежда при първо ползване от сървъра на приложението, после от кеша.
// TTS зависи от езика на интерфейса (localStorage 'language', както го
// пази main.js; решение на Сергей 2026-12-25): при български интерфейс
// чете българският модел, при английски - стандартният TTS на устройството
// (speechSynthesis) с английски глас, без теглене на модел. Бутонът 🔊 се
// показва и на двата езика. В панела има и select за езика на четене
// (като в Настройки, без етикет): сменя двигателя временно само за
// текущата бележка, без да пипа интерфейса и без запис в бележката;
// автоматичният говор (sp) остава по езика на интерфейса. Таг в началото
// на текста от вида [en_US] / [bg_BG] (идентификатори като в езиковия
// панел, Сергей 2027-01-01) задава езика на изговаряне за тази бележка:
// маха се от произнасяния текст, [bg_BG] чете българският модел, всеки
// друг таг - гласът на устройството с този език. Важи и за ръчното
// четене от панела, и за автоматичното (sp); без таг - както досега.
// Българският таг приема и глас: [bg_BG_m3], [bg_BG_w2]; без глас се
// подразбира [bg_BG_w1] (Сергей, 2027-01-01). При български таг панелът
// не се показва за зареждане на модела: моделът се зарежда сам и
// говорът тръгва без участие на потребителя (без потвърждение).
// Долният ред на
// панела е Спри · Пауза/Продължи · език: паузата спира звуковия поток
// (български: AudioContext.suspend(), синтезът и опашката от парчета
// продължават и се насрочват във замразеното аудио време; английски:
// speechSynthesis.pause()), без да отменя четенето. Автоматичният говор
// без панел няма пауза.
//
// uiState.sp = 1 (изговаряне при отваряне): задържане на 🔊 или Ctrl+клик
// превключва ключа през window.cxTtsApi (блокът „TTS sp“ в края на main.js);
// при отваряне main.js праща DOM събитие cx-tts-note-opened с текста.
// Автоматичното изговаряне е без панел: бутонът в хедъра става ■ „Спри
// четенето“ до края на говора. Панелът се показва само при ръчно четене и
// при първо зареждане на гласа (потвърждението за ~65 MB не се прескача).
// Тук няма зависимости от имена в main.js.
(function () {
  'use strict';
  const ENGINE_URL = 'tts/worker.js';
  const VOICES = [
    ['woman', 'Женски глас'],
    ['man', 'Мъжки глас'],
    ['woman2', 'Женски глас 2'],
    ['man2', 'Мъжки глас 2'],
    ['woman3', 'Женски глас 3'],
    ['man3', 'Мъжки глас 3'],
  ];
  let worker = null;
  let workerGen = 0; // поколение на worker-а: късни съобщения от прекратен стар worker се игнорират
  let engineStartedOnce = false; // моделът е зареждан поне веднъж (потвърждението е дадено)
  let suppressReadyAuto = false; // след презареждане ready не пуска четене само, чака „Прочети“
  let engineLoadingText = 'Зареждаме гласа – само първия път…';
  let ready = false;
  let seq = 0;
  let job = null; // { id, useBuffer } на текущия synth (цялата бележка наведнъж)
  let playing = false;
  let synthDone = false; // worker-ът е върнал done за текущия job
  let audioCtx = null;
  let sources = new Set(); // насрочени/свирещи chunk-ове
  let nextTime = 0; // кога свършва последният насрочен chunk (audioCtx време)
  let pendingChunks = []; // първото парче, докато се синтезира буферното
  let bufferTimer = null; // таван на чакането за буферното парче
  let playbackStarted = false; // свиренето е тръгнало (има 1 парче преднина)
  let panel = null;
  let panelNoteWindow = null; // прозорецът на бележката, за която е панелът
  let panelNoteWasVisible = false;
  let panelNoteObserver = null;
  let pendingText = '';
  let synthInFlight = null; // id на synth, чийто done/error още не е дошъл
  let queuedSynth = null; // текст, чакащ отменения synth да приключи
  let autoBtn = null; // бутонът в хедъра по време на автоматичен говор (■ стоп)
  let autoNoteWindow = null; // прозорецът на автоматично изговаряната бележка
  let autoNoteWasVisible = false;
  let autoNoteObserver = null;
  let panelLang = null; // езикът на четене в панела ('bg'/'en'); по подразбиране езикът на интерфейса, select-ът го сменя временно за текущата бележка
  let lastUiLang = null; // за спиране при смяна на езика на интерфейса
  let enSpeaking = false; // стандартен TTS (английски интерфейс) чете сега
  let paused = false; // ръчното четене в панела е на пауза (и за двата двигателя)
  let enSeq = 0; // пази от късни onend/onerror на отменено четене
  let enVoiceWaitTimer = null; // кратко изчакване гласовете да се напълнят
  let loadConfirmShown = false;
  let pendingLocale = null; // език от таг [en_US] в началото на pendingText (BCP 47, напр. 'en-US'); null = без таг
  let pendingVoice = null; // глас от български таг [bg_BG_m3] (id от VOICES); без глас в тага - 'woman' (w1)
  let pendingRecord = false; // „Запис“ е натиснат преди моделът да е готов: при ready се синтезира за WAV, без пускане
  let panelMinimized = false; // панелът е свит в квадратче долу вдясно; четенето продължава
  let miniBtn = null; // квадратчето с 🔊 при минимизиран панел // потвърждението за първо зареждане е показано; следващият клик на бутона зарежда

  // Езикът на интерфейса се пази от main.js в localStorage 'language'; без
  // запис - bg/en според езика на браузъра (същата формула като в
  // index.html за първоначалните преводи). Той избира двигателя: български
  // модел при 'bg', стандартен TTS на устройството при 'en'.
  function uiLang() {
    const lang =
      localStorage.getItem('language') ||
      (navigator.language && navigator.language.startsWith('bg') ? 'bg' : 'en');
    return lang === 'bg' ? 'bg' : 'en';
  }
  function isBulgarianUi() {
    return uiLang() === 'bg';
  }
  // Таг за език в началото на текста: [en_US], [bg_BG], [de_DE]...
  // Изисква се регионът с долна черта, за да не се бърка с обикновен
  // текст в скоби като [OK]. Българският таг приема и глас след втори
  // разделител: [bg_BG_m3], [bg_BG_w2] (m = мъжки, w = женски, номер
  // 1-3 като гласовете на модела); без глас се подразбира w1. Връща
  // { locale, voice, text } - locale е BCP 47 ('en-US') или null без
  // таг, voice е id от VOICES само за български таг, text е без тага.
  const TAG_VOICES = {
    w1: 'woman', w2: 'woman2', w3: 'woman3',
    m1: 'man', m2: 'man2', m3: 'man3',
  };
  function extractLangTag(text) {
    const m = /^\s*\[([A-Za-z]{2,3})[_-]([A-Za-z]{2})(?:[_-]([mwMW][123]))?\]\s*/.exec(
      String(text || '')
    );
    if (!m) return { locale: null, voice: null, text: String(text || '') };
    const locale = m[1].toLowerCase() + '-' + m[2].toUpperCase();
    return {
      locale,
      voice: localePrimary(locale) === 'bg'
        ? TAG_VOICES[(m[3] || 'w1').toLowerCase()]
        : null,
      text: String(text).slice(m[0].length),
    };
  }
  function localePrimary(locale) {
    return String(locale || '').split('-')[0].toLowerCase();
  }
  // Двигател за таг: българският модел само за bg, иначе устройството
  // (панелът му е 'en' независимо от конкретния език на тага).
  function tagEngine(locale) {
    return localePrimary(locale) === 'bg' ? 'bg' : 'en';
  }
  // Текстове на английския панел и общите съобщения за sp: от езиковите
  // файлове през _() на main.js (правилото за твърдо кодираните текстове;
  // английският TTS не е български TTS изключение). Резервата е само ако
  // езиковият файл още не е зареден - както в ai.js. Българските TTS
  // текстове на модела си остават твърдо кодирани както досега.
  const TTS_TEXT_FALLBACK = {
    bg: {
      ttsReadAloudTooltip: 'Прочети на глас',
      ttsReadAloudSpeakOnOpenTooltip: 'Прочети на глас (изговаря се при отваряне)',
      ttsStopReadingTooltip: 'Спри четенето',
      ttsEnRead: '▶ Прочети',
      ttsEnStop: '■ Спри',
      ttsPause: '❚❚ Пауза',
      ttsResume: '▶ Продължи',
      ttsPaused: 'Пауза.',
      ttsEnReading: 'Чета…',
      ttsEnDone: 'Готово.',
      ttsEnStopped: 'Спряно.',
      ttsEnEmptyNote: 'Бележката е празна.',
      ttsEnUnavailable: 'Четенето на глас не е налично в този браузър.',
      ttsEnError: 'Грешка при четенето.',
      ttsSpeakOnOpenOn: 'Бележката ще се изговаря при отваряне.',
      ttsSpeakOnOpenOff: 'Изговарянето при отваряне е изключено.',
      ttsSpeakOnOpenUnavailable: 'Изговарянето при отваряне не е налично тук.',
      ttsSpeakOnOpenUnsaved: 'Бележката още не е записана — първо я запиши.',
      ttsLanguageLabel: 'Език на четене',
      ttsMinimize: 'Минимизирай',
      ttsRestorePanel: 'Покажи панела за четене',
      ttsResumeReading: 'Продължи четенето',
      ttsReloadModel: 'Презареди модела',
      ttsRecordWav: '● Запис',
      ttsRecordWavTitle: 'Запиши генерирания глас в WAV файл',
      ttsRecordUnavailable: 'Записът е само за българските гласове — гласът на устройството не може да се запише.',
      ttsRecording: 'Генерирам за запис…',
      ttsRecordSaved: 'WAV файлът е записан.',
    },
    en: {
      ttsReadAloudTooltip: 'Read aloud',
      ttsReadAloudSpeakOnOpenTooltip: 'Read aloud (spoken on open)',
      ttsStopReadingTooltip: 'Stop reading',
      ttsEnRead: '▶ Read',
      ttsEnStop: '■ Stop',
      ttsPause: '❚❚ Pause',
      ttsResume: '▶ Resume',
      ttsPaused: 'Paused.',
      ttsEnReading: 'Reading…',
      ttsEnDone: 'Done.',
      ttsEnStopped: 'Stopped.',
      ttsEnEmptyNote: 'The note is empty.',
      ttsEnUnavailable: 'Reading aloud is not available in this browser.',
      ttsEnError: 'Reading error.',
      ttsSpeakOnOpenOn: 'The note will be spoken on open.',
      ttsSpeakOnOpenOff: 'Speaking on open is off.',
      ttsSpeakOnOpenUnavailable: 'Speaking on open is not available here.',
      ttsSpeakOnOpenUnsaved: 'The note is not saved yet — save it first.',
      ttsLanguageLabel: 'Reading language',
      ttsMinimize: 'Minimize',
      ttsRestorePanel: 'Show the reading panel',
      ttsResumeReading: 'Resume reading',
      ttsReloadModel: 'Reload the model',
      ttsRecordWav: '● Record',
      ttsRecordWavTitle: 'Save the generated voice to a WAV file',
      ttsRecordUnavailable: 'Recording is only for the Bulgarian voices — the device voice cannot be recorded.',
      ttsRecording: 'Generating for recording…',
      ttsRecordSaved: 'The WAV file has been saved.',
    },
  };
  function t(key, lang) {
    // Текст на езика на четене, когато той се различава от интерфейса
    // (select-ът в панела): _() дава езика на интерфейса, затова тогава
    // взимаме резервата на избрания език - същите текстове като в
    // езиковите файлове.
    if (lang && lang !== uiLang()) {
      const dict = TTS_TEXT_FALLBACK[lang];
      return (dict && dict[key]) || TTS_TEXT_FALLBACK.en[key] || key;
    }
    try {
      const translated = _(key);
      if (translated) return translated;
    } catch (e) {
      // _() от main.js още не е наличен — ползваме резервата по-долу.
    }
    const dict = TTS_TEXT_FALLBACK[uiLang()];
    return dict[key] || TTS_TEXT_FALLBACK.en[key] || key;
  }
  // Select за езика на четене в панела: опции EN/BG като в Настройки,
  // без етикет - няма място. Стилът е тъмният на панела, като останалите
  // контроли, за да не стои бял на тъмния фон.
  function langSelectHtml() {
    const label = t('ttsLanguageLabel', panelLang);
    return (
      '<select id="tts-lang" ' +
      'style="width:58px;flex:0 0 58px;padding:8px 4px;border-radius:8px;' +
      'border:1px solid #4a5578;background:#2a3350;color:#eee;' +
      'font:inherit;box-sizing:border-box" ' +
      'title="' + label + '" aria-label="' + label + '">' +
      '<option value="en"' + (panelLang === 'en' ? ' selected' : '') + '>EN</option>' +
      '<option value="bg"' + (panelLang === 'bg' ? ' selected' : '') + '>BG</option>' +
      '</select>'
    );
  }
  // Смяна на езика на четене от select-а: четенето спира, панелът се
  // пренастройва за другия двигател, текстът и бележката се запазват.
  // Временно е - нищо не се записва; затварянето на панела/бележката
  // връща езика на интерфейса при следващо отваряне.
  function switchPanelLang(lang) {
    if (!panel || lang === panelLang) return;
    const text = pendingText;
    stopPlaybackOnly();
    endAuto();
    panel.remove();
    panel = null;
    loadConfirmShown = false;
    panelLang = lang;
    ensurePanel(lang);
    if (panelMinimized && panel) panel.style.display = 'none';
    pendingText = text;
  }
  function bindLangSelect() {
    const sel = panel.querySelector('#tts-lang');
    if (sel)
      sel.addEventListener('change', () => {
        pendingLocale = null; // ръчният избор от select-а отменя тага
        pendingVoice = null;
        switchPanelLang(sel.value);
      });
  }
  // Пауза/Продължи в долния ред на панела (и двата двигателя). Бутонът е
  // активен само докато има четене (вкл. подготовка/синтез преди първия
  // звук и чакане на английските гласове); при зареждане на модела и след
  // край/спиране е изключен. Паузата не отменя нищо: българският синтез
  // продължава в worker-а и парчетата се насрочват във замразеното аудио
  // време, английските изречения чакат в опашката на speechSynthesis.
  function readingActive() {
    return playing || enSpeaking;
  }
  function updatePauseBtn() {
    if (!panel) return;
    const btn = panel.querySelector('#tts-pause');
    if (!btn) return;
    btn.textContent = paused ? t('ttsResume', panelLang) : t('ttsPause', panelLang);
    btn.disabled = !readingActive() || !!(job && job.record); // записът не се паузира
    btn.style.opacity = btn.disabled ? '0.45' : '';
  }
  // Бутонът за презареждане на модела (🔄 до избора на глас, само
  // български панел): изключен е, докато моделът никога не е зареждан -
  // първото зареждане минава през потвърждението за ~65 MB и не се
  // прескача оттук. След първото зареждане остава включен и при грешка/
  // увисване, за да може моделът да се презареди наново.
  function updateReloadBtn() {
    if (!panel || panelLang !== 'bg') return;
    const btn = panel.querySelector('#tts-reload');
    if (!btn) return;
    btn.disabled = !worker && !engineStartedOnce;
    btn.style.opacity = btn.disabled ? '0.45' : '';
    btn.style.cursor = btn.disabled ? 'default' : 'pointer';
  }
  // Презареждане на българския модел при увисване (Сергей, 2026-12-25:
  // след няколко спиране/пускане моделът увисва): текущото четене/пауза
  // спира, старият worker се прекратява и се стартира нов, който зарежда
  // модела от кеша. Панелът се връща чисто; текстът на бележката се пази,
  // но четенето не тръгва само при ready - следващото „Прочети“ го пуска
  // (клик на „Прочети“ по време на презареждането също се уважава).
  function reloadModel() {
    if (!worker && !engineStartedOnce) return;
    stopPlaybackOnly(); // спира звука/паузата и отменя текущия synth
    endAuto();
    const old = worker;
    worker = null;
    workerGen++; // късни съобщения от стария worker вече не важат
    if (old && old.terminate) old.terminate();
    ready = false;
    synthInFlight = null;
    queuedSynth = null;
    pendingChunks = [];
    playbackStarted = false;
    loadConfirmShown = false;
    suppressReadyAuto = true;
    if (panel && panelLang === 'bg') {
      const playBtn = panel.querySelector('#tts-play');
      if (playBtn) playBtn.textContent = '▶ Прочети';
    }
    updatePauseBtn();
    primeAudio();
    initEngine(true); // нов worker; моделът се зарежда от кеша
    updateReloadBtn();
  }
  // Сваля паузата и връща звуковия поток в нормално състояние при стоп,
  // затваряне, смяна на език и край на четенето - иначе следващото четене
  // щеше да тръгне в спрян AudioContext / паузиран speechSynthesis.
  // При българския двигател източниците вече са спрени от извикващия,
  // затова resume() тук не пуска стар звук.
  function clearPaused() {
    paused = false;
    if (audioCtx && audioCtx.state === 'suspended')
      audioCtx.resume().catch(() => {});
    if ('speechSynthesis' in window && speechSynthesis.paused)
      speechSynthesis.resume();
    updatePauseBtn();
    updateMiniBtn();
  }
  function togglePause() {
    if (!readingActive()) return;
    if (paused) {
      paused = false;
      if (panelLang === 'en') {
        if ('speechSynthesis' in window) speechSynthesis.resume();
        setStatus(t('ttsEnReading', 'en'), null);
      } else {
        if (audioCtx && audioCtx.state === 'suspended')
          audioCtx.resume().catch(() => {});
        setStatus(
          !playbackStarted && pendingChunks.length ? 'Подготвям…' : 'Чета…',
          null
        );
      }
    } else {
      paused = true;
      if (panelLang === 'en') {
        // Ако английските гласове още се чакат и няма изречения в опашката,
        // pause() може да не хване нищо; тогава паузата се прилага отново
        // след нареждането на изреченията в startReadingEn.
        if ('speechSynthesis' in window) speechSynthesis.pause();
      } else if (audioCtx) {
        audioCtx.suspend().catch(() => {});
      }
      setStatus(t('ttsPaused', panelLang), null);
    }
    updatePauseBtn();
    updateMiniBtn();
  }
  // Ръчно четене от бутона в панела: по избрания език на четене.
  function playPending() {
    const tagged = extractLangTag(String(pendingText || ''));
    if (tagged.locale) { pendingLocale = tagged.locale; pendingVoice = tagged.voice; }
    const text = stripLinks(tagged.text).trim();
    if (!text) {
      setStatus(panelLang === 'bg' ? 'Бележката е празна.' : t('ttsEnEmptyNote', 'en'), null);
      return;
    }
    pendingText = text;
    // Тагът избира двигателя: панелът се пренастройва, ако е за другия.
    if (pendingLocale && tagEngine(pendingLocale) !== panelLang)
      switchPanelLang(tagEngine(pendingLocale));
    pendingText = text; // switchPanelLang пази стария текст с тага
    if (panelLang === 'en') {
      startReadingEn(text, pendingLocale || 'en-US');
    } else if (pendingLocale && tagEngine(pendingLocale) === 'bg' && !ready) {
      // Български таг, моделът още не е зареден: панелът се маха,
      // моделът се зарежда сам и говорът тръгва при ready, без
      // потвърждение и без участие на потребителя.
      const winEl = panelNoteWindow;
      closePanel();
      pendingText = text;
      pendingLocale = tagged.locale;
      pendingVoice = tagged.voice;
      primeAudio();
      startAutoUi(winEl);
      startReading(text, pendingRecord);
      pendingRecord = false;
    } else if (!worker && loadConfirmShown) {
      // Потвърждението вече е показано („Зареди гласа и прочети“):
      // този клик е самото потвърждение - зареждаме и после четем.
      loadConfirmShown = false;
      primeAudio();
      startReading(text, pendingRecord); // потвърждението може да е за „Запис“
    } else if (!worker) {
      firstUseConfirm();
    } else if (ready) {
      primeAudio();
      startReading(text);
    } else {
      // Клик по време на (пре)зареждане: четенето да тръгне при ready.
      suppressReadyAuto = false;
      setStatus('Гласът още се зарежда…', null);
    }
  }

  // „Запис“ (само български гласове): речта се синтезира както при
  // четене, но парчетата не се пускат — събират се и накрая се свалят
  // като WAV файл (ръчно писан, без библиотека). Гласът на устройството
  // (speechSynthesis) не дава достъп до звука, затова там бутонът е
  // неактивен с обяснение.
  function recordPending() {
    if (panelLang !== 'bg') {
      setStatus(t('ttsRecordUnavailable', panelLang), null);
      return;
    }
    const tagged = extractLangTag(String(pendingText || ''));
    if (tagged.locale) { pendingLocale = tagged.locale; pendingVoice = tagged.voice; }
    if (pendingLocale && tagEngine(pendingLocale) !== 'bg') {
      // Таг за друг език: гласът на устройството не се записва.
      pendingText = stripLinks(tagged.text).trim();
      setStatus(t('ttsRecordUnavailable', 'bg'), null);
      return;
    }
    const text = stripLinks(tagged.text).trim();
    if (!text) {
      setStatus('Бележката е празна.', null);
      return;
    }
    pendingText = text;
    if (!worker && loadConfirmShown) {
      loadConfirmShown = false;
      pendingRecord = true;
      startReading(text, true);
    } else if (!worker) {
      pendingRecord = true;
      firstUseConfirm();
    } else if (ready) {
      startReading(text, true);
    } else {
      pendingRecord = true;
      suppressReadyAuto = false;
      setStatus('Гласът още се зарежда…', null);
    }
  }

  // WAV (PCM 16-bit, едноканален) от събраните Float32 парчета на модела.
  function downloadWav(chunks, sampleRate) {
    let total = 0;
    chunks.forEach((c) => { total += c.length; });
    const buffer = new ArrayBuffer(44 + total * 2);
    const view = new DataView(buffer);
    const writeStr = (off, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + total * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // размер на fmt блока
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // канали
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // байтове/секунда
    view.setUint16(32, 2, true); // байтове на семпъл (всички канали)
    view.setUint16(34, 16, true); // битове на семпъл
    writeStr(36, 'data');
    view.setUint32(40, total * 2, true);
    let off = 44;
    chunks.forEach((c) => {
      for (let i = 0; i < c.length; i++) {
        const v = Math.max(-1, Math.min(1, c[i]));
        view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true);
        off += 2;
      }
    });
    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    a.href = url;
    a.download =
      'cx-notes-tts-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.wav';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // Говорителчето е графичен SVG в стила на останалите бутони в хедъра
  // (20x20, stroke currentColor, stroke-width 2 - както списъците и
  // калкулаторът в index.html), не емоджи. Шаблонът в index.html носи
  // същия SVG; тук го слагаме и при нужда, защото бутонът се клонира от
  // шаблона, а състоянията (■ при автоматичен говор) се сменят оттук.
  const SPEAKER_SVG =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
    '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>' +
    '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>';
  const STOP_SVG =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" ' +
    'aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5"></rect></svg>';
  function setButtonIcon(btn, stop) {
    const html = stop ? STOP_SVG : SPEAKER_SVG;
    if (btn.innerHTML !== html) btn.innerHTML = html;
  }

  // Линк адресите в бележките не се четат (Сергей, 2026-12-25) - и при
  // българския модел, и при английския стандартен TTS. Махат се markdown
  // линкове (остава видимият текст), голи http(s):// и www. адреси,
  // домейни с път и e-mail адреси. Обикновени думи с точка („напр.“,
  // „5.145“, край на изречение) не се пипат: гол домейн се маха само с
  // известен TLD и поне още една точка/път след него или с път.
  function stripLinks(text) {
    return String(text || '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // markdown снимка: остава alt текстът
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // markdown линк: остава текстът
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1') // markdown линк с препратка
      .replace(/<((?:https?:\/\/|www\.)[^>\s]+)>/gi, ' ') // <адрес>
      .replace(/\b(?:https?:\/\/|ftp:\/\/)[^\s<>"')\]]+/gi, ' ')
      .replace(/\bwww\.[^\s<>"')\]]+/gi, ' ')
      .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, ' ') // e-mail
      .replace(
        /\b(?:[a-z0-9-]+\.)+(?:com|net|org|bg|eu|io|app|site|info|gov|edu|co|me|dev|online|store|tech)(?:\/[^\s<>"')\],;]*)?/gi,
        ' '
      )
      .split(/\r?\n/)
      .map((line) =>
        line
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\s+([,.;:!?…])/g, '$1')
          .replace(/^[,;:]+\s*/, '')
          .trim()
      )
      .filter(Boolean)
      .join('\n');
  }
  function applyButtonVisibility() {
    // Долната лента се пресъздава при рисуване на бележката: ако това стане по време
    // на автоматичен говор, ■ стопът се прехвърля на новия бутон в същия прозорец.
    if (autoBtn && !autoBtn.isConnected && autoNoteWindow) {
      const fresh = autoNoteWindow.querySelector('.nw-tts-btn');
      if (fresh && fresh !== autoBtn) {
        fresh.classList.toggle('nw-tts-sp-on', autoBtn.classList.contains('nw-tts-sp-on'));
        autoBtn = fresh;
        setButtonIcon(fresh, true);
        fresh.title = t('ttsStopReadingTooltip');
        fresh.setAttribute('aria-label', t('ttsStopReadingTooltip'));
        fresh.classList.add('nw-tts-auto-stop');
      }
    }
    const lang = uiLang();
    document.querySelectorAll('.nw-tts-btn').forEach((btn) => {
      btn.style.display = '';
      if (btn !== autoBtn) setButtonIcon(btn, false);
    });
    if (lastUiLang !== null && lang !== lastUiLang) {
      // Смяна на езика на интерфейса: спиране и коректно състояние, както
      // преди при скриване на бутона. Панелът се строи наново на новия език
      // при следващо ползване (panelLang).
      if (panel) closePanel();
      if (autoBtn) stopAuto();
      stopEnSpeech();
    }
    lastUiLang = lang;
  }
  // Бележките се клонират от шаблон, а езикът може да се смени без
  // презареждане (setLanguage пише в localStorage и пренаписва DOM-а):
  // наблюдаваме DOM-а и преоценяваме видимостта при всяка промяна.
  let visQueued = false;
  new MutationObserver(() => {
    if (visQueued) return;
    visQueued = true;
    requestAnimationFrame(() => {
      visQueued = false;
      applyButtonVisibility();
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('storage', (e) => {
    if (e.key === 'language') applyButtonVisibility();
  });

  // TTS sp: бележка с uiState.sp = 1 - бутонът стои с тъмен фон и точка.
  const spStyle = document.createElement('style');
  spStyle.textContent =
    '.nw-tts-btn{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}' +
    '.nw-tts-btn svg{display:block;margin:auto;pointer-events:none}' +
    '.nw-tts-btn.nw-tts-sp-on{background:#33102a!important;color:#fff!important;' +
    'border-radius:50%;box-shadow:inset 0 0 0 2px #48b7a2}' +
    '.nw-tts-btn.nw-tts-auto-stop{background:#5c1010!important;color:#ff7b72!important;' +
    'border-radius:50%;box-shadow:inset 0 0 0 2px #ff7b72}';
  document.head.appendChild(spStyle);

  const fmtMB = (n) =>
    n == null ? '?' : (n / 1048576).toFixed(n > 104857600 ? 0 : 1) + ' MB';

  // Буфер от 1 парче: изключен по подразбиране (подготовката отнема време),
  // включва се с чекбокса в панела; стойността се пази в localStorage и се
  // проверява при всяко изговаряне.
  function bufferEnabled() {
    return localStorage.getItem('ttsBuffer') === '1';
  }
  function syncBufferCheckbox() {
    if (!panel) return;
    const cb = panel.querySelector('#tts-buffer');
    if (cb) cb.checked = bufferEnabled();
  }

  // Минимизиране: панелът се скрива, долу вдясно остава малко квадратче
  // с емоджи говорител (Сергей изрично иска емоджи тук). Четенето и
  // паузата продължават; докосване на квадратчето връща панела както е
  // бил. Квадратчето е над бутоните на асистента и (+), за да не ги
  // закрива. Затварянето на бележката/панела маха и квадратчето.
  // Пауза от квадратчето (Сергей, 2026-12-25): продължително натискане
  // на телефон или Ctrl+click на компютър включва паузата и иконката
  // става ⏸; след пауза първият обикновен клик възстановява
  // възпроизвеждането (не отваря панела) и иконката се връща на 🔊.
  // Обикновен клик докато чете (без пауза) връща панела, както досега.
  let miniPressTimer = null;
  let suppressMiniClick = false;
  function updateMiniBtn() {
    if (!miniBtn) return;
    miniBtn.textContent = paused ? '⏸' : '🔊';
    const label = t(paused ? 'ttsResumeReading' : 'ttsRestorePanel', panelLang);
    miniBtn.title = label;
    miniBtn.setAttribute('aria-label', label);
  }
  function pauseFromMini() {
    if (!readingActive() || paused) return;
    togglePause(); // същата пауза като бутона в панела; синхронизира и него
    if (navigator.vibrate) navigator.vibrate(30);
  }
  function onMiniClick(e) {
    if (suppressMiniClick) {
      // Кликът при отпускане след продължително натискане се поглъща,
      // за да не върне панела / не възстанови четенето веднага.
      suppressMiniClick = false;
      return;
    }
    if (paused) {
      togglePause(); // първи клик след пауза: продължава четенето
      return;
    }
    if (e && (e.ctrlKey || e.metaKey)) {
      pauseFromMini();
      return;
    }
    restorePanel();
  }
  function minimizePanel() {
    if (!panel || panelMinimized) return;
    panelMinimized = true;
    panel.style.display = 'none';
    if (!miniBtn) {
      miniBtn = document.createElement('button');
      miniBtn.id = 'tts-mini';
      miniBtn.style.cssText =
        'position:fixed;right:10px;bottom:72px;z-index:99999;' +
        'width:44px;height:44px;padding:0;border-radius:10px;' +
        'border:1px solid #4a5578;background:#1b2030;font-size:22px;' +
        'cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.5);' +
        '-webkit-touch-callout:none;-webkit-user-select:none;' +
        'user-select:none;touch-action:manipulation';
      miniBtn.addEventListener('click', onMiniClick);
      miniBtn.addEventListener('pointerdown', (e) => {
        if (e.ctrlKey || e.metaKey || paused || !readingActive()) return;
        clearTimeout(miniPressTimer);
        miniPressTimer = setTimeout(() => {
          miniPressTimer = null;
          suppressMiniClick = true;
          setTimeout(() => { suppressMiniClick = false; }, 800);
          pauseFromMini();
        }, 550);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) =>
        miniBtn.addEventListener(type, () => {
          clearTimeout(miniPressTimer);
          miniPressTimer = null;
        })
      );
      miniBtn.addEventListener('contextmenu', (e) => e.preventDefault());
      document.body.appendChild(miniBtn);
    }
    updateMiniBtn();
    miniBtn.style.display = '';
  }
  function restorePanel() {
    if (!panel) return;
    panelMinimized = false;
    panel.style.display = '';
    if (miniBtn) miniBtn.style.display = 'none';
  }
  function removeMini() {
    panelMinimized = false;
    clearTimeout(miniPressTimer);
    miniPressTimer = null;
    suppressMiniClick = false;
    if (miniBtn) miniBtn.remove();
    miniBtn = null;
  }
  function panelHeaderHtml() {
    const label = t('ttsMinimize', panelLang);
    return (
      '<button id="tts-close" style="float:right;background:none;border:none;color:#eee;font-size:20px;cursor:pointer;padding:0 0 0 12px">×</button>' +
      '<button id="tts-minimize" title="' + label + '" aria-label="' + label +
      '" style="float:right;background:none;border:none;color:#eee;font-size:20px;cursor:pointer;padding:0 0 0 12px">—</button>'
    );
  }

  // Панелът принадлежи на конкретен прозорец на бележка: затварянето на
  // бележката затваря и панела и спира четенето. Затваряне в приложението е
  // сваляне на класа 'visible' от прозореца (той може да остане в DOM като
  // празен/idle и да се преизползва), затова следим прехода visible -> не.
  // Скриването добавя само 'note-window-hidden' и не сваля 'visible', а
  // разширяването и prev/next в същия прозорец също го пазят — панелът
  // остава. Друг прозорец не се наблюдава, затова затварянето му не влияе.
  function closePanel() {
    stopPlaybackOnly();
    endAuto();
    pendingText = '';
    pendingLocale = null;
    pendingVoice = null;
    if (panelNoteObserver) panelNoteObserver.disconnect();
    panelNoteObserver = null;
    panelNoteWindow = null;
    panelNoteWasVisible = false;
    if (panel) panel.remove();
    panel = null;
    removeMini();
    panelLang = null; // временният език на четене не оцелява затварянето
    loadConfirmShown = false;
  }
  function bindPanelToNoteWindow(winEl) {
    if (!winEl || !winEl.classList || panelNoteWindow === winEl) return;
    if (panelNoteObserver) panelNoteObserver.disconnect();
    panelNoteWindow = winEl;
    // При изговаряне при отваряне 'visible' се добавя в следващия кадър:
    // затваряме само при преход от видимо към невидимо, не преди показването.
    panelNoteWasVisible = winEl.classList.contains('visible');
    panelNoteObserver = new MutationObserver(() => {
      if (panelNoteWindow !== winEl) return;
      const visible = winEl.classList.contains('visible');
      const closed = panelNoteWasVisible && !visible;
      panelNoteWasVisible = visible;
      if (closed || !winEl.isConnected) closePanel();
    });
    panelNoteObserver.observe(winEl, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  // Автоматичен говор (sp) без панел: бутонът в долния тулбар на бележката става
  // ■ „Спри четенето“, докато говорът върви (вкл. докато гласът се зарежда
  // след вече дадено потвърждение или synth-ът чака отменен предишен).
  // endAuto само възстановява бутона; спирането на звука е stopAuto /
  // stopPlaybackOnly при съответното действие.
  function startAutoUi(noteWindowEl) {
    endAuto();
    const btn = noteWindowEl
      ? noteWindowEl.querySelector('.nw-tts-btn')
      : null;
    if (!btn) return;
    autoBtn = btn;
    setButtonIcon(btn, true);
    btn.title = t('ttsStopReadingTooltip');
    btn.setAttribute('aria-label', t('ttsStopReadingTooltip'));
    btn.classList.add('nw-tts-auto-stop');
    bindAutoToNoteWindow(noteWindowEl);
  }
  function endAuto() {
    if (autoNoteObserver) autoNoteObserver.disconnect();
    autoNoteObserver = null;
    autoNoteWindow = null;
    autoNoteWasVisible = false;
    if (!autoBtn) return;
    setButtonIcon(autoBtn, false);
    autoBtn.title = isBulgarianUi()
      ? autoBtn.classList.contains('nw-tts-sp-on')
        ? 'Прочети на глас (изговаря се при отваряне)'
        : 'Прочети на глас'
      : t(autoBtn.classList.contains('nw-tts-sp-on')
          ? 'ttsReadAloudSpeakOnOpenTooltip'
          : 'ttsReadAloudTooltip');
    autoBtn.removeAttribute('aria-label');
    autoBtn.classList.remove('nw-tts-auto-stop');
    autoBtn = null;
  }
  function stopAuto() {
    pendingText = '';
    pendingLocale = null;
    pendingVoice = null;
    stopPlaybackOnly();
    endAuto();
  }
  // Затваряне на бележката по време на автоматичен говор спира говора и
  // възстановява бутона — както панелът се затваряше с бележката (същият
  // преход visible -> невидимо; скриването не спира).
  function bindAutoToNoteWindow(winEl) {
    if (!winEl || !winEl.classList) return;
    autoNoteWindow = winEl;
    autoNoteWasVisible = winEl.classList.contains('visible');
    autoNoteObserver = new MutationObserver(() => {
      if (autoNoteWindow !== winEl) return;
      const visible = winEl.classList.contains('visible');
      const closed = autoNoteWasVisible && !visible;
      autoNoteWasVisible = visible;
      if (closed || !winEl.isConnected) stopAuto();
    });
    autoNoteObserver.observe(winEl, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
  // Грешка при автоматичен говор няма панел, в който да се покаже, а
  // toast-ът на приложението е име в main.js (минифицира се) — затова
  // кратък собствен toast само за този случай.
  let autoToastEl = null;
  let autoToastTimer = null;
  function autoToast(text) {
    if (!autoToastEl) {
      autoToastEl = document.createElement('div');
      autoToastEl.style.cssText =
        'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;' +
        'max-width:min(92vw,460px);background:#1b2030;color:#eee;' +
        'border:1px solid #4a5578;border-radius:12px;padding:10px 14px;' +
        'font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
      document.body.appendChild(autoToastEl);
    }
    autoToastEl.textContent = text;
    autoToastEl.style.display = '';
    clearTimeout(autoToastTimer);
    autoToastTimer = setTimeout(() => {
      if (autoToastEl) autoToastEl.style.display = 'none';
    }, 4000);
  }

  function ensurePanel(lang) {
    lang = lang || uiLang();
    if (panel && panelLang !== lang) closePanel();
    if (panel) {
      if (panelMinimized) restorePanel(); // ръчно отваряне връща панела
      syncBufferCheckbox();
      return panel;
    }
    panelLang = lang;
    if (panelLang === 'en') return ensureEnPanel();
    panel = document.createElement('div');
    panel.id = 'tts-panel';
    panel.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;' +
      'width:max-content;max-width:min(92vw,400px);min-width:min(320px,92vw);box-sizing:border-box;background:#1b2030;color:#eee;' +
      'border:1px solid #4a5578;border-radius:12px;padding:14px 12px;' +
      'font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
    panel.innerHTML =
      panelHeaderHtml() +
      '<div id="tts-status"></div>' +
      '<div style="height:6px;background:#2a3350;border-radius:3px;margin:10px 0;overflow:hidden">' +
      '<div id="tts-bar" style="height:100%;width:0;background:#48b7a2;transition:width .2s"></div></div>' +
      '<div style="display:flex;gap:6px;align-items:stretch">' +
      '<select id="tts-voice" style="flex:1 1 auto;min-width:0;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;font:inherit"></select>' +
      '<button id="tts-reload" title="' + t('ttsReloadModel', 'bg') + '" aria-label="' + t('ttsReloadModel', 'bg') + '" style="flex:0 0 40px;width:40px;padding:0;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer;font-size:18px;line-height:1">🔄</button>' +
      '</div>' +
      '<div style="display:flex;gap:6px;align-items:stretch;margin-top:8px">' +
      '<label style="display:inline-flex;gap:4px;align-items:center;cursor:pointer;flex:0 0 auto"><input type="checkbox" id="tts-buffer"> Буфер</label>' +
      '<button id="tts-play" style="flex:1 1 auto;min-width:0;padding:8px 10px;border-radius:8px;border:1px solid #4a5578;background:#35507a;color:#eee;cursor:pointer;font:inherit">▶ Прочети</button>' +
      '<button id="tts-record" title="' + t('ttsRecordWavTitle', 'bg') + '" style="flex:0 0 auto;padding:8px 10px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer;font:inherit;white-space:nowrap">' + t('ttsRecordWav', 'bg') + '</button>' +
      '</div>' +
      '<div style="display:flex;gap:6px;align-items:stretch;margin-top:6px">' +
      '<button id="tts-stop" style="flex:1 1 0;min-width:0;padding:8px 6px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer;font:inherit;white-space:nowrap">■ Спри</button>' +
      '<button id="tts-pause" disabled style="flex:1 1 0;min-width:0;padding:8px 6px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer;font:inherit;white-space:nowrap;opacity:0.45">' + t('ttsPause', 'bg') + '</button>' +
      langSelectHtml() +
      '</div>';
    document.body.appendChild(panel);
    const sel = panel.querySelector('#tts-voice');
    VOICES.forEach(([id, label]) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = label;
      sel.appendChild(o);
    });
    const savedVoice = localStorage.getItem('ttsVoice');
    sel.value = VOICES.some(([id]) => id === savedVoice) ? savedVoice : 'woman';
    sel.addEventListener('change', () => {
      pendingVoice = null; // ръчният избор на глас отменя гласа от тага
      localStorage.setItem('ttsVoice', sel.value);
    });
    const bufferCb = panel.querySelector('#tts-buffer');
    bufferCb.checked = bufferEnabled();
    bufferCb.addEventListener('change', () =>
      localStorage.setItem('ttsBuffer', bufferCb.checked ? '1' : '0')
    );
    panel.querySelector('#tts-close').addEventListener('click', closePanel);
    panel.querySelector('#tts-minimize').addEventListener('click', minimizePanel);
    panel.querySelector('#tts-stop').addEventListener('click', stopAll);
    panel.querySelector('#tts-pause').addEventListener('click', togglePause);
    panel.querySelector('#tts-play').addEventListener('click', playPending);
    panel.querySelector('#tts-record').addEventListener('click', recordPending);
    panel.querySelector('#tts-reload').addEventListener('click', reloadModel);
    bindLangSelect();
    updatePauseBtn();
    updateReloadBtn();
    return panel;
  }

  // Английски панел: опростен - глас от устройството, скорост, четене и
  // спиране. Без зареждане на модел, без буфер и без лента за напредък.
  function ensureEnPanel() {
    panel = document.createElement('div');
    panel.id = 'tts-panel';
    panel.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;' +
      'width:max-content;max-width:min(92vw,400px);min-width:min(320px,92vw);box-sizing:border-box;background:#1b2030;color:#eee;' +
      'border:1px solid #4a5578;border-radius:12px;padding:14px 12px;' +
      'font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
    panel.innerHTML =
      panelHeaderHtml() +
      '<div id="tts-status"></div>' +
      '<select id="tts-voice" style="display:block;width:100%;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;font:inherit;margin-top:10px"></select>' +
      '<div style="display:flex;gap:6px;align-items:stretch;margin-top:8px">' +
      '<select id="tts-rate" style="flex:0 0 auto;padding:8px 4px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;font:inherit;box-sizing:border-box">' +
      '<option value="0.8">0.8×</option><option value="1">1×</option>' +
      '<option value="1.2">1.2×</option><option value="1.5">1.5×</option></select>' +
      '<button id="tts-play" style="flex:1 1 auto;min-width:0;padding:8px 10px;border-radius:8px;border:1px solid #4a5578;background:#35507a;color:#eee;cursor:pointer;font:inherit">' + t('ttsEnRead', 'en') + '</button>' +
      '<button id="tts-record" disabled title="' + t('ttsRecordUnavailable', 'en') + '" style="flex:0 0 auto;padding:8px 10px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;font:inherit;white-space:nowrap;opacity:0.45">' + t('ttsRecordWav', 'en') + '</button>' +
      '</div>' +
      '<div style="display:flex;gap:6px;align-items:stretch;margin-top:6px">' +
      '<button id="tts-stop" style="flex:1 1 0;min-width:0;padding:8px 6px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer;font:inherit;white-space:nowrap">' + t('ttsEnStop', 'en') + '</button>' +
      '<button id="tts-pause" disabled style="flex:1 1 0;min-width:0;padding:8px 6px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer;font:inherit;white-space:nowrap;opacity:0.45">' + t('ttsPause', 'en') + '</button>' +
      langSelectHtml() +
      '</div>';
    document.body.appendChild(panel);
    const rateSel = panel.querySelector('#tts-rate');
    const savedRate = localStorage.getItem('ttsEnRate');
    rateSel.value = ['0.8', '1', '1.2', '1.5'].includes(savedRate) ? savedRate : '1';
    rateSel.addEventListener('change', () =>
      localStorage.setItem('ttsEnRate', rateSel.value)
    );
    fillEnVoices();
    if ('speechSynthesis' in window)
      speechSynthesis.onvoiceschanged = fillEnVoices;
    panel.querySelector('#tts-close').addEventListener('click', closePanel);
    panel.querySelector('#tts-minimize').addEventListener('click', minimizePanel);
    panel.querySelector('#tts-stop').addEventListener('click', stopAll);
    panel.querySelector('#tts-pause').addEventListener('click', togglePause);
    panel.querySelector('#tts-play').addEventListener('click', playPending);
    bindLangSelect();
    updatePauseBtn();
    return panel;
  }
  // Езикът на устройството за текущото четене: тагът, ако има, иначе
  // английски (панелът 'en' обслужва всички езици освен българския).
  function deviceLocale() {
    return pendingLocale && tagEngine(pendingLocale) === 'en'
      ? pendingLocale
      : 'en-US';
  }
  function voiceStorageKey(locale) {
    return localePrimary(locale) === 'en'
      ? 'ttsEnVoice'
      : 'ttsVoice_' + locale;
  }
  function enVoices(locale) {
    if (!('speechSynthesis' in window)) return [];
    const primary = localePrimary(locale || deviceLocale());
    return speechSynthesis.getVoices().filter(
      (v) => localePrimary((v.lang || '').replace('_', '-')) === primary
    );
  }
  function fillEnVoices() {
    if (!panel || panelLang !== 'en') return;
    const sel = panel.querySelector('#tts-voice');
    if (!sel) return;
    const locale = deviceLocale();
    const voices = enVoices(locale);
    const saved = localStorage.getItem(voiceStorageKey(locale));
    sel.innerHTML = '';
    voices.forEach((v) => {
      const o = document.createElement('option');
      o.value = v.voiceURI;
      o.textContent = v.name + ' (' + v.lang + ')';
      sel.appendChild(o);
    });
    // Точният регион от тага (en_US) е пред запазения глас от друг регион.
    const exact = voices.filter(
      (v) => (v.lang || '').replace('_', '-').toLowerCase() === locale.toLowerCase()
    );
    const pool = exact.length ? exact : voices;
    const chosen =
      pool.find((v) => v.voiceURI === saved) ||
      pool.find((v) => v.default) ||
      pool[0];
    if (chosen) sel.value = chosen.voiceURI;
    sel.style.display = voices.length ? 'block' : 'none';
    sel.onchange = () => localStorage.setItem(voiceStorageKey(locale), sel.value);
    const play = panel.querySelector('#tts-play');
    const rate = panel.querySelector('#tts-rate');
    if (voices.length) {
      clearTimeout(enVoiceWaitTimer);
      enVoiceWaitTimer = null;
      if (play) play.disabled = false;
      if (rate) rate.disabled = false;
      const status = panel.querySelector('#tts-status');
      if (status && status.textContent === t('ttsEnUnavailable', 'en'))
        status.textContent = '';
    } else {
      // Гласове може да се напълнят асинхронно (voiceschanged): не
      // обявяваме недостъпност веднага, а след кратко изчакване.
      if (play) play.disabled = true;
      if (rate) rate.disabled = true;
      clearTimeout(enVoiceWaitTimer);
      enVoiceWaitTimer = setTimeout(() => {
        enVoiceWaitTimer = null;
        if (!panel || panelLang !== 'en' || enVoices().length) return;
        if (!enSpeaking) setStatus(t('ttsEnUnavailable', 'en'), null);
      }, 1500);
    }
  }
  // Изчаква английските гласове да се появят (някои браузъри пълнят
  // списъка асинхронно и първият getVoices() е празен). Връща гласовете
  // или празен списък след кратък срок - тогава четенето е недостъпно,
  // а не „грешка при четене“.
  function waitEnVoices(timeoutMs, locale) {
    const now = enVoices(locale);
    if (now.length || !('speechSynthesis' in window))
      return Promise.resolve(now);
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        speechSynthesis.removeEventListener('voiceschanged', onChange);
        clearTimeout(timer);
        resolve(enVoices(locale));
      };
      const onChange = () => {
        if (enVoices(locale).length) finish();
      };
      const timer = setTimeout(finish, timeoutMs || 1500);
      speechSynthesis.addEventListener('voiceschanged', onChange);
    });
  }
  function chosenEnVoice(locale) {
    locale = locale || deviceLocale();
    const voices = enVoices(locale);
    const fromPanel = panel && panelLang === 'en'
      ? panel.querySelector('#tts-voice').value
      : localStorage.getItem(voiceStorageKey(locale));
    const exact = voices.filter(
      (v) => (v.lang || '').replace('_', '-').toLowerCase() === locale.toLowerCase()
    );
    const pool = exact.length ? exact : voices;
    return (
      pool.find((v) => v.voiceURI === fromPanel) ||
      pool.find((v) => v.default) ||
      pool[0] ||
      null
    );
  }
  // Стандартен TTS: текстът се реже на изречения/редове, защото дълъг
  // utterance се прекъсва в някои браузъри; парчетата се нареждат в опашка.
  function enChunks(text) {
    const chunks = [];
    text.split(/\r?\n/).forEach((line) => {
      line = line.trim();
      if (!line) return;
      const sentences = line.match(/[^.!?…]+[.!?…]+["»“”']?|[^.!?…]+$/g) || [line];
      sentences.forEach((sentence) => {
        let rest = sentence.trim();
        while (rest.length > 200) {
          let cut = rest.lastIndexOf(' ', 200);
          if (cut < 80) cut = 200;
          chunks.push(rest.slice(0, cut).trim());
          rest = rest.slice(cut).trim();
        }
        if (rest) chunks.push(rest);
      });
    });
    return chunks;
  }
  async function startReadingEn(text, locale) {
    locale = locale || deviceLocale();
    pendingLocale = locale;
    pendingText = text;
    const unavailable = () => {
      const wasAuto = !!autoBtn;
      enSpeaking = false;
      clearPaused();
      endAuto();
      setStatus(t('ttsEnUnavailable', 'en'), null);
      // Автоматичен говор без глас: честен toast за недостъпност, не
      // грешка при четене и не мълчание - потребителят очаква говор.
      if (wasAuto && !panel) autoToast(t('ttsEnUnavailable', 'en'));
    };
    if (!('speechSynthesis' in window)) {
      unavailable();
      return;
    }
    stopEnSpeech();
    paused = false; // ново четене тръгва без пауза, дори след паузирано старо
    updateMiniBtn();
    const chunks = enChunks(text);
    if (!chunks.length) {
      updatePauseBtn();
      return;
    }
    const id = ++enSeq;
    enSpeaking = true;
    updatePauseBtn(); // паузата е възможна и докато се чакат гласовете
    const voices = await waitEnVoices(1500, locale);
    if (id !== enSeq) return; // отменено, докато чакахме гласовете
    if (!voices.length) {
      unavailable();
      return;
    }
    fillEnVoices();
    setStatus(paused ? t('ttsPaused', 'en') : t('ttsEnReading', 'en'), null);
    const voice = chosenEnVoice(locale);
    const rate = parseFloat(
      (panel && panelLang === 'en'
        ? panel.querySelector('#tts-rate').value
        : localStorage.getItem('ttsEnRate')) || '1'
    ) || 1;
    chunks.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = voice ? voice.lang : locale;
      if (voice) u.voice = voice;
      u.rate = rate;
      if (i === chunks.length - 1) {
        u.onend = () => {
          if (id !== enSeq) return;
          enSpeaking = false;
          clearPaused();
          endAuto();
          setStatus(t('ttsEnDone', 'en'), null);
        };
      }
      u.onerror = (e) => {
        if (id !== enSeq) return;
        if (e.error === 'canceled' || e.error === 'interrupted') return;
        enSpeaking = false;
        clearPaused();
        const wasAuto = !!autoBtn;
        endAuto();
        setStatus(t('ttsEnError', 'en'), null);
        if (wasAuto && !panel) autoToast(t('ttsEnError', 'en'));
      };
      speechSynthesis.speak(u);
    });
    // Пауза, натисната докато се чакаха гласовете: прилага се чак сега,
    // когато изреченията вече са в опашката.
    if (paused) speechSynthesis.pause();
    updatePauseBtn();
  }
  function stopEnSpeech() {
    enSeq++;
    enSpeaking = false;
    if ('speechSynthesis' in window) {
      // cancel() по време на пауза в някои браузъри (Chrome) не изчиства
      // опашката и следващото четене увисва паузирано - първо resume().
      if (speechSynthesis.paused) speechSynthesis.resume();
      speechSynthesis.cancel();
    }
  }

  function setStatus(text, frac) {
    // Затворен панел (напр. заедно с бележката) не се възкресява от късен
    // статус на worker-а или от асинхронна проверка на хранилището.
    if (!panel) return;
    panel.querySelector('#tts-status').textContent = text;
    const bar = panel.querySelector('#tts-bar');
    if (frac != null && bar)
      bar.style.width = Math.round(Math.min(1, frac) * 100) + '%';
  }

  // Проверка за постоянно хранилище ПРЕДИ зареждане/кеширане на модела:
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

  function initEngine(reloading) {
    if (worker) return;
    engineLoadingText = reloading
      ? 'Презареждаме модела…'
      : 'Зареждаме гласа – само първия път…';
    const gen = ++workerGen;
    const w = new Worker(ENGINE_URL, { type: 'module' });
    worker = w;
    engineStartedOnce = true;
    // Съобщения само от текущия worker: прекратен при презареждане стар
    // worker не трябва да маркира новия като готов или да го събаря.
    w.onmessage = (e) => {
      if (worker === w && gen === workerGen) onWorker(e);
    };
    w.onerror = (e) => {
      if (worker !== w || gen !== workerGen) return;
      const where = e.filename
        ? ' (' + e.filename.split('/').pop() + ':' + (e.lineno || '?') + ')'
        : '';
      const msg =
        'Гласът не се зареди: ' + (e.message || 'грешка в браузъра') + where;
      const wasAuto = !!autoBtn;
      endAuto();
      setStatus(msg);
      if (wasAuto && !panel) autoToast(msg);
      worker = null; // следващото натискане да опита отново
      ready = false;
      playing = false;
      clearPaused(); // да не остане спрян AudioContext от пауза
      synthInFlight = null;
      queuedSynth = null;
      pendingChunks = [];
      playbackStarted = false;
      suppressReadyAuto = false;
      updateReloadBtn(); // 🔄 остава включен: моделът вече е зареждан веднъж
    };
    const threads = self.crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 4)
      : 1;
    worker.postMessage({
      type: 'init',
      model: 'small',
      tts: 'bgmtts3fq', // bgmtts3-fast q8 моделът в tts/vendor-bgmtts3-fast/models/
      threads,
    });
    setStatus(engineLoadingText, 0);
    updateReloadBtn();
  }

  function onWorker({ data: m }) {
    if (m.type === 'status') {
      if (!ready)
        setStatus(
          engineLoadingText + ' ' +
            Math.round((m.frac || 0) * 100) +
            '%',
          m.frac
        );
    } else if (m.type === 'ready') {
      ready = true;
      worker.postMessage({ type: 'stress' }); // моделът за ударения, на заден план
      // Панелът междувременно може да е превключен на английски от
      // select-а: тогава не пишем български статус и не тръгваме с модела.
      if (!panel || panelLang === 'bg' || autoBtn) {
        setStatus('Гласът е готов.', 1);
        if (suppressReadyAuto) {
          // Презареждане от 🔄: панелът е чист и чака „Прочети“, не
          // тръгва да чете само (освен ако междувременно е натиснато).
          suppressReadyAuto = false;
        } else if (pendingText) startReading(pendingText, pendingRecord);
        pendingRecord = false;
      }
    } else if (m.type === 'error') {
      if (m.id != null && synthInFlight === m.id) synthInFlight = null;
      // Грешка от стар (отменен) synth не трябва да спира текущото четене.
      if (job && m.id != null && m.id !== job.id) {
        flushQueuedSynth();
        return;
      }
      queuedSynth = null;
      stopPlaybackOnly();
      const wasAuto = !!autoBtn;
      endAuto();
      setStatus('Грешка: ' + m.msg);
      if (wasAuto && !panel) autoToast('Грешка: ' + m.msg);
    } else if (m.type === 'chunk') {
      // Буфер от 1 парче (само ако чекбоксът „Буфер“ е включен за това
      // изговаряне): първото се задържа, докато дойде второто, за да има
      // синтезът преднина и малките закъснения да не се чуват като паузи.
      // При едно-единствено парче свиренето тръгва веднага след него.
      // Без буфер свиренето тръгва с първото парче, без подготовка.
      if (job && m.id === job.id && playing) {
        const frac = m.n ? (m.i + 1) / m.n : null;
        if (job.record) {
          // Запис: парчетата се събират за WAV, без пускане и без буфер.
          if (m.wav && m.wav.length) {
            job.recordChunks.push(m.wav);
            job.recordSr = m.sr || job.recordSr || 24000;
          }
          setStatus(t('ttsRecording', 'bg'), frac);
        } else
        if (job.useBuffer && !playbackStarted && m.n !== 1 && pendingChunks.length === 0) {
          pendingChunks.push([m.wav, m.sr]);
          setStatus(paused ? t('ttsPaused', 'bg') : 'Подготвям…', frac);
          // Таван на подготовката: буферът е преднина от 1 парче, но ако
          // синтезът на второто се бави, не чакаме безкрайно — след 1,5 s
          // първото тръгва, а второто се насрочва след него както обикновено.
          // Подготовката иначе е синтез на ДВЕ парчета подред и на по-бавен
          // компютър изглежда като увисване.
          clearTimeout(bufferTimer);
          bufferTimer = setTimeout(() => {
            bufferTimer = null;
            if (job && playing && flushPendingChunks())
              setStatus(paused ? t('ttsPaused', 'bg') : 'Чета…', null);
          }, 1500);
        } else {
          flushPendingChunks();
          scheduleChunk(m.wav, m.sr);
          setStatus(paused ? t('ttsPaused', 'bg') : 'Чета…', frac);
        }
      }
    } else if (m.type === 'done') {
      if (synthInFlight === m.id) synthInFlight = null;
      if (!job || m.id !== job.id) {
        // done на отменен synth: чак сега е безопасно да тръгне следващият.
        flushQueuedSynth();
        return;
      }
      const recordJob = job.record ? job : null;
      job = null;
      synthDone = true;
      if (recordJob) {
        playing = false;
        clearPaused();
        endAuto();
        if (recordJob.recordChunks.length) {
          downloadWav(recordJob.recordChunks, recordJob.recordSr || 24000);
          setStatus(t('ttsRecordSaved', 'bg'), 1);
        } else {
          setStatus('Грешка: няма генериран звук.', null);
        }
        updatePauseBtn();
        return;
      }
      // Ако са дошли по-малко парчета от очакваното, задържаното тръгва сега.
      if (flushPendingChunks())
        setStatus(paused ? t('ttsPaused', 'bg') : 'Чета…', 1);
      maybeFinish();
    }
  }

  // Пауза преди нов ред: worker-ът свива новите редове до интервал и
  // съединява късите парчета (joinMin 20), затова редовете от списък се
  // сливаха без пауза. Затова всеки ред се завършва с точка, ако няма
  // пунктуация за край на изречение, а joinMin се сваля на 4: всяко
  // изречение/ред става отделно парче и получава стандартната endPause
  // (0,65 s след точка). 4, а не 1, за да не се отделят фрагменти като
  // „1.“ от номериран списък или „3.“ от десетично число — те се
  // съединяват със следващото парче.
  function textForSpeech(text) {
    return text
      .replace(/(\d)\.(\d)/g, '$1,$2') // десетични числа/дати: точката не е край на изречение
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/[,;:]+$/, ''))
      .filter(Boolean)
      .map((line) => (/[.!?…]["»“”']?$/.test(line) ? line : line + '.'))
      .join(' ');
  }

  // Цялата бележка се подава с ЕДИН synth: worker-ът сам я реже на парчета
  // (pieces) и връща chunk-ове поточно по време на синтеза. Така следващото
  // парче се синтезира, докато текущото свири, и няма паузи между параграфите.
  function startReading(text, record) {
    pendingText = text;
    suppressReadyAuto = false; // изрично четене: при ready да тръгне
    if (!worker || !ready) {
      ready = false;
      initEngine();
      return;
    }
    stopPlaybackOnly();
    playing = true;
    synthDone = false;
    nextTime = 0;
    pendingChunks = [];
    playbackStarted = false;
    // Проверката за буфера е при всяко изговаряне, от localStorage.
    const useBuffer = !record && bufferEnabled();
    setStatus(record ? t('ttsRecording', 'bg') : useBuffer ? 'Подготвям…' : 'Чета…', null);
    updatePauseBtn(); // пауза и по време на синтез/подготовка, преди звука
    job = { id: ++seq, useBuffer, record: !!record, recordChunks: [], recordSr: 24000 };
    // След „Спри“ отмененият synth още може да върви в worker-а. Нов synth
    // паралелно с него върху същите ONNX сесии увисваше без chunk-ове
    // („Чета…“, но нищо не се случва), затова чакаме неговия done/error.
    if (synthInFlight != null) {
      queuedSynth = text;
      return;
    }
    sendSynth(text);
  }

  function sendSynth(text) {
    synthInFlight = job.id;
    worker.postMessage({
      type: 'synth',
      id: job.id,
      text: textForSpeech(text),
      params: { joinMin: 4 }, // пауза след всеки ред/изречение (виж textForSpeech)
      speed: 1,
      useStress: true,
      noLex: false,
      voice: pendingVoice || (panel && panelLang === 'bg' ? panel.querySelector('#tts-voice').value : localStorage.getItem('ttsVoice') || 'woman'),
    });
  }

  function flushQueuedSynth() {
    if (queuedSynth == null || synthInFlight != null) return;
    const text = queuedSynth;
    queuedSynth = null;
    if (playing && job && worker && ready) sendSynth(text);
  }

  // Пуска задържаното първо парче, щом буферното е готово (или synth-ът е
  // свършил). Връща дали е имало задържано парче.
  function flushPendingChunks() {
    clearTimeout(bufferTimer);
    bufferTimer = null;
    if (playbackStarted) return false;
    playbackStarted = true;
    const held = pendingChunks;
    pendingChunks = [];
    held.forEach(([wav, sr]) => scheduleChunk(wav, sr));
    return held.length > 0;
  }

  // Насрочва chunk веднага след предишния в Web Audio времето. Ако синтезът
  // изостава (nextTime е в миналото), тръгва почти веднага — дупка само
  // колкото е закъснението, без застъпване.
  function scheduleChunk(wav, sr) {
    if (!wav || !wav.length) return;
    if (!audioCtx)
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    // На пауза контекстът остава спрян: парчето се насрочва във
    // замразеното време и тръгва при Продължи, не веднага.
    if (audioCtx.state === 'suspended' && !paused) audioCtx.resume();
    const buf = audioCtx.createBuffer(1, wav.length, sr || 24000);
    buf.getChannelData(0).set(wav);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    const startAt = Math.max(audioCtx.currentTime + 0.05, nextTime);
    nextTime = startAt + buf.duration;
    sources.add(src);
    src.onended = () => {
      sources.delete(src);
      maybeFinish();
    };
    src.start(startAt);
  }

  function maybeFinish() {
    if (playing && synthDone && sources.size === 0) {
      playing = false;
      clearPaused();
      endAuto();
      setStatus('Готово.', 1);
    }
  }

  function stopPlaybackOnly() {
    stopEnSpeech();
    sources.forEach((src) => {
      src.onended = null;
      try {
        src.stop();
      } catch (e) {}
    });
    sources.clear();
    nextTime = 0;
    clearTimeout(bufferTimer);
    bufferTimer = null;
    pendingChunks = [];
    playbackStarted = false;
    if (job && worker) worker.postMessage({ type: 'cancel', id: job.id });
    queuedSynth = null;
    job = null;
    synthDone = false;
    playing = false;
    // Стоп/затваряне/смяна на език по време на пауза: източниците вече са
    // спрени и английската опашка е отменена (stopEnSpeech), затова
    // resume() тук само връща потока в нормално състояние за следващото
    // четене и бутонът се връща на Пауза/изключен.
    clearPaused();
  }

  function stopAll() {
    pendingRecord = false;
    stopPlaybackOnly();
    endAuto();
    if (panel)
      setStatus(panelLang === 'bg' ? 'Спряно.' : t('ttsEnStopped', 'en'), null);
  }

  // Първо ползване: проверка за persist + estimate, показване на състоянието
  // и зареждане само ако хранилището е постоянно или потребителят потвърди.
  async function firstUseConfirm() {
    ensurePanel('bg');
    setStatus('Проверявам хранилището…', null);
    const st = await checkStorage();
    if (!panel) return; // бележката/панелът са затворени междувременно
    const lines = [
      'Четенето на глас работи изцяло на устройството, текстът не се изпраща никъде.',
      'Първия път се зарежда моделът на гласа (около 33 MB, а заедно с ударенията и двигателя общо около 65 MB) от сървъра на приложението и се кешира в браузъра.',
      st.persisted
        ? 'Хранилището на приложението е постоянно — кешът няма да се изтрие сам.'
        : 'Хранилището НЕ е постоянно — браузърът може да изтрие кеша и моделът да се зарежда отново.',
      'Заето: ' + fmtMB(st.usage) + ' от ' + fmtMB(st.quota) + '.',
    ];
    setStatus(lines.join(' '), 0);
    const playBtn = panel.querySelector('#tts-play');
    playBtn.textContent = st.persisted
      ? '▶ Зареди гласа и прочети'
      : '▶ Въпреки това зареди и прочети';
    loadConfirmShown = true;
    // startReading се вика от бутона; initEngine тръгва едва след потвърждението.
  }

  // AudioContext се създава/събужда в жеста на потребителя (клик/отваряне),
  // иначе autoplay политиката го държи suspended и chunk-овете не тръгват.
  function primeAudio() {
    if (!audioCtx)
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    // На пауза не събуждаме стария поток: спирането в startReading /
    // closePanel сваля паузата и resume-ва след спрените източници.
    if (audioCtx.state === 'suspended' && !paused) audioCtx.resume();
    return audioCtx;
  }

  // Общ вход за четене. Ръчното е с панел, както досега. Автоматичното при
  // отваряне (sp, auto=true) е без панел и без съобщения: само бутонът в
  // хедъра става ■ за спиране. Единственото изключение е първото зареждане
  // на гласа: потвърждението за ~65 MB и persist проверката не се прескачат
  // мълчаливо, затова тогава се показва панелът и четенето тръгва от него.
  function readText(text, noteWindowEl, auto) {
    // Таг [en_US]/[bg_BG] в началото задава езика на изговаряне и се маха
    // от текста; важи и ръчно, и автоматично (sp).
    const tagged = extractLangTag(String(text || ''));
    pendingLocale = tagged.locale;
    pendingVoice = tagged.voice;
    // Линковете не се четат; бележка само от линк става празна и получава
    // съобщението за празна бележка по-долу.
    text = stripLinks(tagged.text).trim();
    // Език на четене: автоматичният говор винаги е по интерфейса;
    // ръчният пази временния избор от select-а, докато панелът е за
    // същата бележка. Панел за друга бележка се затваря и изборът се
    // връща към езика на интерфейса.
    if (!auto && panel && panelNoteWindow && noteWindowEl &&
        panelNoteWindow !== noteWindowEl)
      closePanel();
    const lang = pendingLocale
      ? tagEngine(pendingLocale)
      : auto
        ? uiLang()
        : panel && panelLang
          ? panelLang
          : uiLang();
    if (!text) {
      if (auto) return; // празна бележка при отваряне: нищо, без панел
      ensurePanel(lang);
      pendingLocale = tagged.locale; // ensurePanel може да е затворил стария панел
      pendingVoice = tagged.voice;
      bindPanelToNoteWindow(noteWindowEl);
      setStatus(lang === 'bg' ? 'Бележката е празна.' : t('ttsEnEmptyNote', 'en'), null);
      return;
    }
    if (lang !== 'bg') {
      // Английски интерфейс: стандартен TTS на устройството, без модел.
      pendingText = text;
      if (!auto) {
        endAuto();
        ensurePanel(lang);
        pendingText = text; // ensurePanel може да е затворил панела за другия двигател
        pendingLocale = tagged.locale;
        pendingVoice = tagged.voice;
        bindPanelToNoteWindow(noteWindowEl);
        startReadingEn(text, tagged.locale || 'en-US');
        return;
      }
      if (panel) closePanel();
      pendingText = text; // closePanel го изчиства
      pendingLocale = tagged.locale;
      pendingVoice = tagged.voice;
      if (document.visibilityState !== 'visible') {
        // Аларма на заден фон: не говорим на празно; докосването на
        // системното известие изкарва приложението отпред и задейства
        // изговарянето отново - както при българския модел.
        pendingText = '';
        pendingLocale = null;
        pendingVoice = null;
        return;
      }
      startAutoUi(noteWindowEl);
      startReadingEn(text);
      return;
    }
    pendingText = text;
    if (!auto && tagged.locale && !ready) {
      // Български таг, моделът още не е зареден: без панел и без
      // потвърждение - моделът се зарежда сам и говорът тръгва при
      // ready; бутонът в хедъра е ■ за спиране, както при sp.
      endAuto();
      if (panel) closePanel();
      pendingText = text; // closePanel го изчиства
      pendingLocale = tagged.locale;
      pendingVoice = tagged.voice;
      primeAudio();
      startAutoUi(noteWindowEl);
      startReading(text);
      return;
    }
    if (!auto) {
      endAuto(); // ръчното четене заменя евентуален автоматичен говор
      ensurePanel(lang);
      pendingText = text; // ensurePanel може да е затворил панела за другия двигател
      pendingLocale = tagged.locale;
      pendingVoice = tagged.voice;
      bindPanelToNoteWindow(noteWindowEl);
      primeAudio();
      if (!worker) {
        firstUseConfirm();
      } else if (ready) {
        startReading(text);
      } else {
        setStatus('Гласът още се зарежда…', null);
      }
      return;
    }
    // Автоматично: панел от предишно ръчно четене не остава на екрана.
    if (panel) closePanel();
    pendingText = text; // closePanel го изчиства
    pendingLocale = tagged.locale;
    pendingVoice = tagged.voice;
    primeAudio();
    if (!worker && tagged.locale) {
      // Български таг: без панел и без потвърждение - моделът се
      // зарежда сам и говорът тръгва при ready.
      startAutoUi(noteWindowEl);
      startReading(text);
      return;
    }
    if (!worker) {
      ensurePanel('bg');
      bindPanelToNoteWindow(noteWindowEl);
      firstUseConfirm();
      return;
    }
    const startAuto = () => {
      startAutoUi(noteWindowEl);
      if (ready) {
        startReading(text);
      }
      // Иначе гласът още се зарежда (потвърждението вече е дадено): при
      // 'ready' worker-ът пуска pendingText, а ■ бутонът може да го отмени.
    };
    if (ready && audioCtx.state === 'suspended' &&
        !(navigator.userActivation && navigator.userActivation.isActive)) {
      // Без потребителски жест звукът може да е блокиран (отваряне от аларма на
      // заден фон): тогава не синтезираме на празно и не показваме панел -
      // системното известие за алармата ще изкара приложението отпред и
      // докосването му задейства изговарянето отново. На преден план (напр.
      // току-що докоснато известие) първо пробваме да събудим контекста:
      // страницата вече е отключена от предишно взаимодействие.
      if (document.visibilityState !== 'visible') {
        pendingText = '';
        return;
      }
      audioCtx.resume().then(() => {
        if (audioCtx.state === 'running' && pendingText === text) startAuto();
        else if (pendingText === text) pendingText = '';
      }).catch(() => {
        if (pendingText === text) pendingText = '';
      });
      return;
    }
    startAuto();
  }

  function noteBodyOf(btn) {
    const win = btn.closest('.note-window') || document;
    return win.querySelector('.nw-modal-body');
  }

  // TTS sp: задържане / Ctrl+клик превключва uiState.sp през cxTtsApi.
  async function toggleSpeakOnOpen(btn) {
    const api = window.cxTtsApi;
    const body = noteBodyOf(btn);
    const winEl = btn.closest('.note-window');
    if (panel && panelNoteWindow && winEl && panelNoteWindow !== winEl)
      closePanel(); // временният език е само за текущата бележка
    ensurePanel(panel ? panelLang : uiLang());
    bindPanelToNoteWindow(btn.closest('.note-window'));
    if (!api || !body) {
      setStatus(t('ttsSpeakOnOpenUnavailable'), null);
      return;
    }
    const on = await api.toggleSpeakOnOpen(body);
    if (!panel) return; // бележката/панелът са затворени междувременно
    if (on === null) {
      setStatus(t('ttsSpeakOnOpenUnsaved'), null);
      return;
    }
    btn.classList.toggle('nw-tts-sp-on', on);
    pendingText = (body.innerText || '').trim();
    const taggedSp = extractLangTag(pendingText);
    pendingLocale = taggedSp.locale;
    pendingVoice = taggedSp.voice;
    if (navigator.vibrate) navigator.vibrate(30);
    panel.querySelector('#tts-play').textContent =
      panelLang === 'bg' ? '▶ Прочети' : t('ttsEnRead', 'en');
    setStatus(t(on ? 'ttsSpeakOnOpenOn' : 'ttsSpeakOnOpenOff'), null);
  }

  // Задържане на мобилно (и с мишка): след 550 ms превключва sp, а кликът
  // при отпускане се поглъща, за да не тръгне и обикновено четене.
  let pressTimer = null;
  let suppressClick = false;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const btn = e.target.closest('.nw-tts-btn');
      if (!btn || e.ctrlKey || e.metaKey) return;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => {
        pressTimer = null;
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 800);
        toggleSpeakOnOpen(btn);
      }, 550);
    },
    true
  );
  ['pointerup', 'pointercancel'].forEach((type) =>
    document.addEventListener(
      type,
      () => {
        clearTimeout(pressTimer);
        pressTimer = null;
      },
      true
    )
  );
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (e.target.closest('.nw-tts-btn')) e.preventDefault();
    },
    true
  );

  // TTS sp: main.js съобщава отваряне на бележка с uiState.sp = 1.
  document.addEventListener('cx-tts-note-opened', (e) => {
    const text =
      (e.detail && e.detail.text) ||
      (e.detail && e.detail.windowEl
        ? (e.detail.windowEl.querySelector('.nw-modal-body') || {}).innerText
        : '');
    readText(text, e.detail && e.detail.windowEl, true);
  });

  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('.nw-tts-btn');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        toggleSpeakOnOpen(btn);
        return;
      }
      if (autoBtn === btn) {
        // По време на автоматичен говор бутонът е ■: клик спира веднага,
        // без панел, и бутонът се връща към 🔊 със sp маркировката.
        stopAuto();
        return;
      }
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
      readText(
        selected ||
          (editor && editor.value ? editor.value : body ? body.innerText : ''),
        win === document ? null : win
      );
    },
    true
  );

  // TTS sp / аларма: състояние на гласа за main.js (при задаване на аларма
  // на бележка с изговаряне при отваряне). Само през window.cxTtsApi:
  // 'ready' = готов в тази сесия, 'loading' = зарежда се,
  // 'cached' = не е зареждан в тази сесия, но моделът е в кеша на
  // устройството, 'not-loaded' = не е зареждан и моделът го няма в кеша.
  // Проверката на кеша не зарежда нищо - само пита Cache Storage.
  async function voiceState() {
    // Английски интерфейс: гласът е на устройството; готов е само ако
    // браузърът наистина има английски глас (иначе честно 'not-loaded').
    if (!isBulgarianUi()) {
      if (!('speechSynthesis' in window)) return 'not-loaded';
      const voices = await waitEnVoices(1000);
      return voices.length ? 'ready' : 'not-loaded';
    }
    if (ready) return 'ready';
    if (worker) return 'loading';
    try {
      if ('caches' in window) {
        const files = [
          'tts/vendor-bgmtts3-fast/models/bgmtts3fq/text.q8.onnx',
          'tts/vendor-bgmtts3-fast/models/bgmtts3fq/sound.q8.onnx',
        ];
        const hits = await Promise.all(files.map(f =>
          caches.match(new URL(f, window.location.href).href).catch(() => null)));
        if (hits.every(Boolean)) return 'cached';
      }
    } catch (e) { /* кешът не отговаря - честно 'not-loaded' */ }
    return 'not-loaded';
  }
  window.cxTtsApi = window.cxTtsApi || {};
  window.cxTtsApi.voiceState = voiceState;

  applyButtonVisibility();
})();
