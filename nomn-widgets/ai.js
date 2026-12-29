// AI бутон в редактора на бележки (само muse/): обобщение или извличане на
// разходи в таблица през /.netlify/functions/ai (DeepSeek през OpenRouter).
(function () {
  let lastResult = '';
  let lastEditor = null;
  // Текстове от lang/i18n-bg.json и lang/i18n-en.json. Резервата е за
  // случай, че езиковият файл още не е зареден или ключът липсва в него.
  const AI_TEXT_FALLBACK = {
    bg: {
      aiInsertToNote: 'Добави в бележката',
      aiCopy: 'Копирай',
      aiModeSummary: 'Обобщение',
      aiModeExpenses: 'Разходи в таблица',
      aiModeTranslate: 'Превод',
      aiRefuse: 'Отказ',
      aiApprove: 'Одобрявам',
      aiEmptyNote: 'Бележката е празна.',
      aiConfirmSelected: 'Маркираният текст ще бъде изпратен към изкуствен интелект в интернет',
      aiConfirmNote: 'Текстът на бележката ще бъде изпратен към изкуствен интелект в интернет',
      aiWaiting: 'Чакам отговор от модела {model}...',
      aiAnsweredBy: 'Отговор от модела {model}:\n\n',
      aiErrorStatus: 'Грешка: ',
      aiConnectionError: 'Грешка при връзката: ',
      aiErrForbiddenOrigin: 'Тази функция приема заявки само от cx-notes.netlify.app и cx-notes.cx-apps.site.',
      aiErrMethodNotAllowed: 'Използвай POST.',
      aiErrInvalidJson: 'Невалиден JSON.',
      aiErrMissingText: 'Липсва текст.',
      aiErrMissingOpenRouterKey: 'Липсва OPENROUTER_API_KEY в настройките на Netlify.',
      aiErrModel: 'Грешка от модела: {detail}',
      aiErrNoAnswer: 'Няма отговор от модела. Причина: {detail}',
      aiErrUnknownError: 'неизвестна грешка',
      aiErrUnknownReason: 'неизвестна'
    },
    en: {
      aiInsertToNote: 'Insert into note',
      aiCopy: 'Copy',
      aiModeSummary: 'Summary',
      aiModeExpenses: 'Expenses table',
      aiModeTranslate: 'Translate',
      aiRefuse: 'Cancel',
      aiApprove: 'Approve',
      aiEmptyNote: 'The note is empty.',
      aiConfirmSelected: 'The selected text will be sent to an AI service on the internet',
      aiConfirmNote: 'The note text will be sent to an AI service on the internet',
      aiWaiting: 'Waiting for response from model {model}...',
      aiAnsweredBy: 'Response from model {model}:\n\n',
      aiErrorStatus: 'Error: ',
      aiConnectionError: 'Connection error: ',
      aiErrForbiddenOrigin: 'This function only accepts requests from cx-notes.netlify.app and cx-notes.cx-apps.site.',
      aiErrMethodNotAllowed: 'Use POST.',
      aiErrInvalidJson: 'Invalid JSON.',
      aiErrMissingText: 'Missing text.',
      aiErrMissingOpenRouterKey: 'OPENROUTER_API_KEY is missing in the Netlify settings.',
      aiErrModel: 'Model error: {detail}',
      aiErrNoAnswer: 'No response from the model. Reason: {detail}',
      aiErrUnknownError: 'unknown error',
      aiErrUnknownReason: 'unknown'
    }
  };
  function t(key) {
    try {
      const translated = _(key);
      if (translated) return translated;
    } catch (e) {
      // _() от main.js още не е наличен — ползваме резервата по-долу.
    }
    let lang = 'en';
    try {
      lang =
        typeof currentLang !== 'undefined' && currentLang
          ? String(currentLang)
          : localStorage.getItem('language') || 'en';
    } catch (e) {
      lang = 'en';
    }
    const dict = lang.toLowerCase().startsWith('bg')
      ? AI_TEXT_FALLBACK.bg
      : AI_TEXT_FALLBACK.en;
    return dict[key] || AI_TEXT_FALLBACK.en[key] || key;
  }
  // Кодове на грешки от сървърната функция, които превеждаме локално.
  const AI_ERROR_CODES = [
    'aiErrForbiddenOrigin',
    'aiErrMethodNotAllowed',
    'aiErrInvalidJson',
    'aiErrMissingText',
    'aiErrMissingOpenRouterKey',
    'aiErrModel',
    'aiErrNoAnswer'
  ];
  function serverErrorText(data, status) {
    if (data && AI_ERROR_CODES.includes(data.errorCode)) {
      const detail =
        data.errorDetail ||
        t(data.errorCode === 'aiErrNoAnswer' ? 'aiErrUnknownReason' : 'aiErrUnknownError');
      return t(data.errorCode).replace('{detail}', detail);
    }
    // Стар сървър без errorCode: показваме неговия текст, както досега.
    return (data && data.error) || t('aiErrorStatus') + status;
  }
  // Същата проверка като в сървърната функция, за да се покаже името на
  // модела още докато се чака отговорът.
  const BGGPT_MODEL = 'BgGPT-4-Q3.8-27B';
  const OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
  function expectedModel(text, mode) {
    const cyrillic = (text.match(/[\u0400-\u04FF]/g) || []).length;
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    return mode !== 'translate' && cyrillic > 0 && cyrillic > latin
      ? BGGPT_MODEL
      : OPENROUTER_MODEL;
  }
  function box() {
    let b = document.getElementById('ai-result-box');
    if (!b) {
      b = document.createElement('div');
      b.id = 'ai-result-box';
      b.style.cssText =
        'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);' +
        'max-width:min(92vw,560px);max-height:60vh;overflow:auto;z-index:99999;' +
        'background:#1b2030;color:#eee;border:1px solid #4a5578;border-radius:12px;' +
        'padding:14px 16px;font:15px/1.5 system-ui,sans-serif;' +
        'box-shadow:0 10px 30px rgba(0,0,0,.5)';
      b.innerHTML =
        '<button id="ai-close" style="float:right;background:none;border:none;color:#eee;font-size:20px;cursor:pointer;padding:0 0 0 12px">×</button>' +
        '<div id="ai-result-text" style="white-space:pre-wrap"></div>' +
        '<div id="ai-actions" style="margin-top:12px;display:none;gap:8px">' +
        '<button id="ai-insert" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer"></button>' +
        '<button id="ai-copy" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer"></button>' +
        '</div>';
      document.body.appendChild(b);
      b.querySelector('#ai-close').addEventListener('click', () => b.remove());
      b.querySelector('#ai-copy').addEventListener('click', (ev) => {
        const btn = ev.currentTarget;
        const done = () => {
          btn.textContent = '✓';
          setTimeout(() => b.remove(), 900);
        };
        if (navigator.clipboard) {
          navigator.clipboard.writeText(lastResult).then(done, done);
        } else {
          done();
        }
      });
      b.querySelector('#ai-insert').addEventListener('click', () => {
        if (lastEditor && lastResult) {
          const pos =
            typeof lastEditor.selectionStart === 'number'
              ? lastEditor.selectionStart
              : lastEditor.value.length;
          const before = lastEditor.value.slice(0, pos);
          const after = lastEditor.value.slice(pos);
          const insert =
            (before && !before.endsWith('\n') ? '\n\n' : '') +
            lastResult +
            '\n';
          lastEditor.value = before + insert + after;
          lastEditor.focus();
          const caret = before.length + insert.length;
          lastEditor.setSelectionRange(caret, caret);
          lastEditor.dispatchEvent(new Event('input', { bubbles: true }));
          b.remove();
        }
      });
    }
    return b;
  }

  function show(text, withActions) {
    const b = box();
    b.querySelector('#ai-result-text').textContent = text;
    b.querySelector('#ai-actions').style.display = withActions ? 'flex' : 'none';
    const insertBtn = b.querySelector('#ai-insert');
    insertBtn.textContent = t('aiInsertToNote');
    insertBtn.style.display = lastEditor ? '' : 'none';
    b.querySelector('#ai-copy').textContent = t('aiCopy');
  }

  function menu(btn, run) {
    document.getElementById('ai-menu')?.remove();
    const m = document.createElement('div');
    m.id = 'ai-menu';
    m.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;background:#1b2030;color:#eee;' +
      'border:1px solid #4a5578;border-radius:10px;padding:6px;' +
      'font:15px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
    [['summary', t('aiModeSummary')], ['expenses', t('aiModeExpenses')], ['translate', t('aiModeTranslate')]].forEach(
      ([mode, label]) => {
        const item = document.createElement('button');
        item.textContent = label;
        item.style.cssText =
          'display:block;width:100%;text-align:left;background:none;border:none;' +
          'color:#eee;padding:8px 12px;cursor:pointer;border-radius:6px';
        item.addEventListener('click', () => {
          m.remove();
          run(mode);
        });
        m.appendChild(item);
      }
    );
    document.body.appendChild(m);
    setTimeout(
      () =>
        document.addEventListener(
          'click',
          () => document.getElementById('ai-menu')?.remove(),
          { once: true, capture: true }
        ),
      0
    );
  }


  function confirmSend(message, onApprove) {
    document.getElementById('ai-confirm')?.remove();
    const c = document.createElement('div');
    c.id = 'ai-confirm';
    c.style.cssText =
      'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:100000;' +
      'max-width:min(92vw,440px);background:#1b2030;color:#eee;' +
      'border:1px solid #4a5578;border-radius:12px;padding:18px;' +
      'font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
    c.innerHTML =
      '<div style="margin-bottom:16px"></div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end">' +
      '<button id="ai-refuse" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5578;background:#2a3350;color:#eee;cursor:pointer"></button>' +
      '<button id="ai-approve" style="padding:8px 14px;border-radius:8px;border:1px solid #4a5578;background:#35507a;color:#eee;cursor:pointer"></button>' +
      '</div>';
    c.firstChild.textContent = message;
    c.querySelector('#ai-refuse').textContent = t('aiRefuse');
    c.querySelector('#ai-approve').textContent = t('aiApprove');
    document.body.appendChild(c);
    c.querySelector('#ai-refuse').addEventListener('click', () => c.remove());
    c.querySelector('#ai-approve').addEventListener('click', () => {
      c.remove();
      onApprove();
    });
  }

  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest('.nw-ai-btn');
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
      if (!selected) {
        selected = String(window.getSelection() || '').trim();
      }
      const text =
        selected ||
        (editor && editor.value ? editor.value : body ? body.innerText : '').trim();
      lastEditor = editor && editor.value ? editor : null;

      if (!text) {
        show(t('aiEmptyNote'), false);
        return;
      }
      const message = selected
        ? t('aiConfirmSelected')
        : t('aiConfirmNote');
      confirmSend(message, () =>
      menu(btn, async (mode) => {
        btn.disabled = true;
        const waitingModel = expectedModel(text, mode);
        show(t('aiWaiting').replace('{model}', waitingModel), false);
        try {
          const r = await fetch('/.netlify/functions/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, mode }),
          });
          const data = await r.json().catch(() => ({}));
          lastResult = data.result || '';
          // Ако сървърът е паднал обратно на другия модел, казваме кой
          // реално е отговорил. lastResult остава само резултатът.
          const answeredBy =
            data.result && data.model && data.model !== waitingModel
              ? t('aiAnsweredBy').replace('{model}', data.model)
              : '';
          show(
            answeredBy + (data.result || serverErrorText(data, r.status)),
            Boolean(data.result)
          );
        } catch (err) {
          show(t('aiConnectionError') + err.message, false);
        } finally {
          btn.disabled = false;
        }
      }));
    },
    true
  );
})();
