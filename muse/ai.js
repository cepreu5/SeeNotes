// AI бутон в редактора на бележки (само muse/): обобщение или извличане на
// разходи в таблица през /.netlify/functions/ai (DeepSeek през OpenRouter).
(function () {
  let lastResult = '';
  let lastEditor = null;
  const BG_STRINGS = {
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
    aiWaiting: 'Чакам отговор от модела ',
    aiAnsweredBy: 'Отговор от модела ',
    aiErrorStatus: 'Грешка: ',
    aiConnectionError: 'Грешка при връзката: '
  };
  const t = (key, fallback) => {
    const lang = (localStorage.getItem('language') || 'en').toLowerCase();
    return (lang.startsWith('bg') && BG_STRINGS[key]) ? BG_STRINGS[key] : fallback;
  };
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
    insertBtn.textContent = t('aiInsertToNote', 'Insert into note');
    insertBtn.style.display = lastEditor ? '' : 'none';
    b.querySelector('#ai-copy').textContent = t('aiCopy', 'Copy');
  }

  function menu(btn, run) {
    document.getElementById('ai-menu')?.remove();
    const m = document.createElement('div');
    m.id = 'ai-menu';
    m.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;background:#1b2030;color:#eee;' +
      'border:1px solid #4a5578;border-radius:10px;padding:6px;' +
      'font:15px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
    [['summary', t('aiModeSummary', 'Summary')], ['expenses', t('aiModeExpenses', 'Expenses table')], ['translate', t('aiModeTranslate', 'Translate')]].forEach(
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
    c.querySelector('#ai-refuse').textContent = t('aiRefuse', 'Cancel');
    c.querySelector('#ai-approve').textContent = t('aiApprove', 'Approve');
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
        show(t('aiEmptyNote', 'The note is empty.'), false);
        return;
      }
      const message = selected
        ? t('aiConfirmSelected', 'The selected text will be sent to an AI service on the internet')
        : t('aiConfirmNote', 'The note text will be sent to an AI service on the internet');
      confirmSend(message, () =>
      menu(btn, async (mode) => {
        btn.disabled = true;
        const waitingModel = expectedModel(text, mode);
        show(t('aiWaiting', 'Waiting for response from model ') + waitingModel + '...', false);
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
              ? t('aiAnsweredBy', 'Response from model ') + data.model + ':\n\n'
              : '';
          show(
            answeredBy + (data.result || data.error || t('aiErrorStatus', 'Error: ') + r.status),
            Boolean(data.result)
          );
        } catch (err) {
          show(t('aiConnectionError', 'Connection error: ') + err.message, false);
        } finally {
          btn.disabled = false;
        }
      }));
    },
    true
  );
})();
