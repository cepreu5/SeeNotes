// AI бутон в редактора на бележки (само muse/): обобщава отворената бележка
// през /.netlify/functions/ai (DeepSeek през OpenRouter).
(function () {
  function showResult(text) {
    let box = document.getElementById('ai-result-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'ai-result-box';
      box.style.cssText =
        'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);' +
        'max-width:min(92vw,560px);max-height:50vh;overflow:auto;z-index:99999;' +
        'background:#1b2030;color:#eee;border:1px solid #4a5578;border-radius:12px;' +
        'padding:14px 16px;font:15px/1.5 system-ui,sans-serif;white-space:pre-wrap;' +
        'box-shadow:0 10px 30px rgba(0,0,0,.5)';
      const close = document.createElement('button');
      close.textContent = '×';
      close.style.cssText =
        'float:right;background:none;border:none;color:#eee;font-size:20px;cursor:pointer;padding:0 0 0 12px';
      close.addEventListener('click', () => box.remove());
      box.appendChild(close);
      const body = document.createElement('div');
      body.id = 'ai-result-text';
      box.appendChild(body);
      document.body.appendChild(box);
    }
    document.getElementById('ai-result-text').textContent = text;
  }

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('.nw-ai-btn');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();

    const win = btn.closest('.note-window') || document;
    const editor =
      win.querySelector('#note-edit-textarea, textarea') ||
      document.getElementById('note-edit-textarea');
    const body = win.querySelector('.nw-modal-body');
    const text = (
      editor && editor.value ? editor.value : body ? body.innerText : ''
    ).trim();

    if (!text) {
      showResult('Бележката е празна.');
      return;
    }

    btn.disabled = true;
    showResult('Чакам отговор от модела...');
    try {
      const r = await fetch('/.netlify/functions/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await r.json().catch(() => ({}));
      showResult(data.result || data.error || 'Грешка: ' + r.status);
    } catch (err) {
      showResult('Грешка при връзката: ' + err.message);
    } finally {
      btn.disabled = false;
    }
  }, true);
})();
