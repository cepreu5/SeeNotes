/* SeeNotes Widgets — панел и каталог (widgets-lab).
 * Този модул не пипа вътрешностите на main.js: всичко минава през
 * window.CXNotesWidgetHost, а текстовете — през lang файловете чрез _().
 * Редакторът на HTML е един и е в Host Bridge, в прозореца на бележката.
 */
(function () {
    'use strict';
    const t = (key) => (typeof window._ === 'function' ? window._(key) : '');
    const catalog = [
        { id: 'calculator', icon: '🧮', width: 340, height: 390, html: calculatorHtml() }
    ];
    function calculatorHtml() {
        return `<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
        *{box-sizing:border-box}body{margin:0;padding:16px;background:#111827;color:#eef2ff;font:15px system-ui}
        .screen{width:100%;padding:18px 12px;text-align:right;font-size:30px;background:#202b3d;border:1px solid #39465d;border-radius:12px;margin-bottom:12px;min-height:70px;overflow:hidden}
        .keys{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}button{border:0;border-radius:10px;padding:15px 4px;background:#29364b;color:white;font-size:18px}
        button.op{background:#155e75}button.eq{background:#0e7490}button.clear{background:#7f1d1d}button:active{filter:brightness(1.3)}
        </style><div class="screen" id="screen">0</div><div class="keys">
        <button class="clear" data-v="C">C</button><button data-v="(">(</button><button data-v=")">)</button><button class="op" data-v="/">÷</button>
        <button data-v="7">7</button><button data-v="8">8</button><button data-v="9">9</button><button class="op" data-v="*">×</button>
        <button data-v="4">4</button><button data-v="5">5</button><button data-v="6">6</button><button class="op" data-v="-">−</button>
        <button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button><button class="op" data-v="+">+</button>
        <button data-v="0">0</button><button data-v=".">.</button><button data-v="back">⌫</button><button class="eq" data-v="=">=</button></div>
        <script>
        const s=document.getElementById('screen');let expr='';
        document.querySelector('.keys').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const v=b.dataset.v;
        if(v==='C')expr='';else if(v==='back')expr=expr.slice(0,-1);else if(v==='='){try{if(!/^[0-9+*/(). %\-]+$/.test(expr))throw 0;const n=Function('"use strict";return ('+expr+')')();if(!Number.isFinite(n))throw 0;expr=String(Number(n.toFixed(10)));}catch(_){expr='Error';}}
        else if(expr==='Error')expr=v;else expr+=v;s.textContent=expr||'0';});
        </script></html>`;
    }
    function hostApi() { return window.CXNotesWidgetHost || null; }
    function escapeText(s) {
        return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }
    function fail(e) {
        console.error('[Widgets]', e);
        alert(t('widgetOpenError') + ' ' + ((e && e.message) || e));
    }
    async function openCatalogItem(item) {
        const host = hostApi();
        if (!host) { alert(t('widgetNotReady')); return; }
        try {
            // Каталогът е само шаблон: при първо отваряне се създава собствена
            // widget-бележка с този код, после се отваря тя — редактира се и
            // мястото/размерът ѝ се записват като при всеки widget.
            const existing = host.listWidgetNotes().find(x => x.catalogId === item.id);
            if (existing) host.openWidgetNote(existing.id);
            else await host.createWidgetNote({ catalogId: item.id,
                name: t('widgetCalculatorName'), html: item.html,
                width: item.width, height: item.height, openOnly: true });
        } catch (e) { fail(e); }
    }
    function itemSubtitle(x) {
        const where = x.inBoard
            ? (x.boardName ? t('widgetInBoardNamed').replace('{board}', x.boardName) : t('widgetInBoard'))
            : t('widgetNotInBoard');
        return x.enabled ? where : where + ' · ' + t('widgetPartDisabled');
    }
    function render() {
        let root = document.getElementById('cx-widget-manager');
        if (!root) {
            root = document.createElement('aside');
            root.id = 'cx-widget-manager';
            root.className = 'cxw-manager';
            document.body.appendChild(root);
        }
        const host = hostApi();
        const allCustom = host ? host.listWidgetNotes() : [];
        // По подразбиране панелът показва само widget-ите извън борд (тези в
        // борд вече се виждат там); „Покажи всички“ ги връща в списъка.
        const showAll = localStorage.getItem('cxWidgetShowAll') === '1';
        const custom = showAll ? allCustom : allCustom.filter(x => !x.inBoard);
        root.innerHTML = `<div class="cxw-head"><div><strong>Widgets</strong><small>${escapeText(t('widgetPanelSubtitle'))}</small></div><button type="button" data-close aria-label="${escapeText(t('widgetClose'))}">×</button></div>
        <div class="cxw-list">${catalog.map(x => `<article class="cxw-item"><span class="cxw-icon">${x.icon}</span><div><b>${escapeText(t('widgetCalculatorName'))}</b><small>${escapeText(t('widgetCalculatorDescription'))}</small></div><button type="button" data-open="${x.id}">${escapeText(t('widgetOpen'))}</button></article>`).join('')}
        ${custom.map(x => `<article class="cxw-item"><span class="cxw-icon">🧩</span><div><b>${escapeText(x.name)}</b><small>${escapeText(itemSubtitle(x))}</small></div><button type="button" data-custom="${escapeText(x.id)}">${escapeText(t('widgetOpen'))}</button><button type="button" data-edit="${escapeText(x.id)}" aria-label="${escapeText(t('widgetEdit'))} ${escapeText(x.name)}">✎</button>${x.inBoard ? '' : `<button type="button" data-board="${escapeText(x.id)}">${escapeText(t('widgetAddToBoard'))}</button>`}<button type="button" data-delete="${escapeText(x.id)}" aria-label="${escapeText(t('widgetDelete'))} ${escapeText(x.name)}">×</button></article>`).join('')}</div>
        <label class="cxw-show-all"><input type="checkbox" data-show-all ${showAll ? 'checked' : ''}> ${escapeText(t('widgetShowAll'))}</label>
        <div class="cxw-actions"><button type="button" data-add>＋ ${escapeText(t('widgetAddHtml'))}</button><button type="button" data-help>${escapeText(t('widgetAbout'))}</button></div>
        <p class="cxw-foot">${escapeText(t('widgetPanelFoot'))}</p>`;
        const closePanel = () => root.classList.remove('is-open');
        root.querySelector('[data-close]').onclick = closePanel;
        root.querySelector('[data-add]').onclick = async (e) => {
            if (!host) { alert(t('widgetNotReady')); return; }
            e.currentTarget.disabled = true;
            try { closePanel(); await host.createWidgetNote(); }
            catch (err) { fail(err); }
            finally { render(); }
        };
        root.querySelector('[data-show-all]').onchange = (e) => {
            localStorage.setItem('cxWidgetShowAll', e.currentTarget.checked ? '1' : '0');
            render();
        };
        root.querySelector('[data-help]').onclick = () => alert(t('widgetAboutText'));
        root.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
            closePanel();
            openCatalogItem(catalog.find(x => x.id === b.dataset.open));
        });
        root.querySelectorAll('[data-custom]').forEach(b => b.onclick = () => {
            closePanel();
            try { host.openWidgetNote(b.dataset.custom); } catch (err) { fail(err); }
        });
        root.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
            closePanel();
            try { host.editWidgetNote(b.dataset.edit); } catch (err) { fail(err); }
        });
        root.querySelectorAll('[data-board]').forEach(b => b.onclick = async () => {
            b.disabled = true;
            try { await host.addWidgetNoteToCurrentBoard(b.dataset.board); }
            catch (err) { fail(err); }
            finally { render(); }
        });
        root.querySelectorAll('[data-delete]').forEach(b => b.onclick = () => {
            const item = custom.find(x => x.id === b.dataset.delete);
            if (!item) return;
            const question = (item.inBoard ? t('widgetDeleteToTrashConfirm') : t('widgetDeleteConfirm'))
                .replace('{name}', item.name);
            if (!confirm(question)) return;
            b.disabled = true;
            host.removeWidgetNote(item.id)
                .then(render)
                .catch(err => { b.disabled = false; alert(t('widgetDeleteError') + ' ' + ((err && err.message) || err)); });
        });
    }
    // След стандартното рендиране widget кодът минава през картите на борда
    // и слага 🧩 маркера и HTML резултата директно в DOM (Host Bridge).
    let badgeTimer = 0;
    function refreshBadges() {
        const host = hostApi();
        if (host && host.refreshWidgetCards) host.refreshWidgetCards();
    }
    function scheduleBadges() {
        clearTimeout(badgeTimer);
        badgeTimer = setTimeout(() => {
            refreshBadges();
            const root = document.getElementById('cx-widget-manager');
            if (root && root.classList.contains('is-open')) render();
        }, 60);
    }
    function init() {
        render();
        const button = document.createElement('button');
        button.id = 'cx-widget-launcher';
        button.type = 'button';
        button.textContent = '▦';
        button.title = 'Widgets';
        button.setAttribute('aria-label', 'Widgets');
        button.addEventListener('click', () => {
            render(); // езикът и списъкът може да са се сменили от последното отваряне
            document.getElementById('cx-widget-manager').classList.toggle('is-open');
        });
        document.body.appendChild(button);
        const host = hostApi();
        if (host && host.makeDraggable(button, 'cxWidgetLauncherPosition')) {
            if (!localStorage.getItem('cxWidgetLauncherPosition')) {
                // Start at mid-left so it does not overlap the existing yellow menu FAB.
                button.style.setProperty('left', '5px', 'important');
                button.style.setProperty('right', 'auto', 'important');
                button.style.setProperty('top', 'calc(50% - 23px)', 'important');
                button.style.setProperty('bottom', 'auto', 'important');
                button.style.setProperty('transform', 'none', 'important');
            }
        }
        window.addEventListener('cx-widgets-changed', () => { render(); scheduleBadges(); });
        window.addEventListener('focus', scheduleBadges);
        const container = document.getElementById('notes-container');
        if (container && typeof MutationObserver === 'function') {
            new MutationObserver(scheduleBadges).observe(container, { childList: true });
        }
        scheduleBadges();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
