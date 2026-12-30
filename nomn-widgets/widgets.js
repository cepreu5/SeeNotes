/* SeeNotes Widgets — панел и каталог (widgets-lab).
 * Този модул не пипа вътрешностите на main.js: всичко минава през
 * window.CXNotesWidgetHost, а текстовете — през lang файловете чрез _().
 * Редакторът на HTML е един и е в Host Bridge, в прозореца на бележката.
 */
(function () {
    'use strict';
    const t = (key) => (typeof window._ === 'function' ? window._(key) : '');
    // Каталогът е външен файл (widgets-catalog.json): готови шаблони, които
    // при отваряне стават собствени widget-бележки. Нов шаблон се добавя там,
    // без да се пипа кодът.
    let catalog = [];
    let catalogLoaded = false;
    // Библиотеката се зарежда само когато отметката „Widget библиотека“ е
    // включена (по подразбиране е); изключена — файлът изобщо не се тегли.
    const showLibrary = () => localStorage.getItem('cxWidgetShowLibrary') !== '0';
    function loadCatalog() {
        if (catalogLoaded || !showLibrary()) return;
        catalogLoaded = true;
        fetch('widgets-catalog.json')
            .then(r => r.ok ? r.json() : [])
            .then(list => { catalog = Array.isArray(list) ? list : []; render(); })
            .catch(() => { catalog = []; catalogLoaded = false; });
    }
    loadCatalog();
    function hostApi() { return window.CXNotesWidgetHost || null; }
    function escapeText(s) {
        return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }
    const ICON_OPEN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>';
    const ICON_LEFT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12H5"/><path d="M11 6l-6 6 6 6"/></svg>';
    const ICON_RIGHT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15"/><path d="M13 6l6 6-6 6"/></svg>';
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
                name: t(item.nameKey || 'widgetCalculatorName'), html: item.html,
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
        const library = showLibrary();
        const custom = showAll ? allCustom : allCustom.filter(x => !x.inBoard);
        root.innerHTML = `<div class="cxw-head"><div><strong>Widgets</strong><small>${escapeText(t('widgetPanelSubtitle'))}</small></div><button type="button" data-close aria-label="${escapeText(t('widgetClose'))}">×</button></div>
        <div class="cxw-list">${(library ? catalog : []).map(x => `<article class="cxw-item"><span class="cxw-icon">${x.icon}</span><div><b>${escapeText(t(x.nameKey || 'widgetCalculatorName'))}</b><small>${escapeText(t(x.descriptionKey || 'widgetCalculatorDescription'))}</small></div><button type="button" class="cxw-icon-btn" data-open="${x.id}" title="${escapeText(t('widgetOpen'))}" aria-label="${escapeText(t('widgetOpen'))}">${ICON_OPEN}</button></article>`).join('')}
        ${custom.map(x => `<article class="cxw-item"><span class="cxw-icon">🧩</span><div><b>${escapeText(x.name)}</b><small>${escapeText(itemSubtitle(x))}</small></div><button type="button" class="cxw-icon-btn" data-custom="${escapeText(x.id)}" title="${escapeText(t('widgetOpen'))}" aria-label="${escapeText(t('widgetOpen'))} ${escapeText(x.name)}">${ICON_OPEN}</button><button type="button" data-edit="${escapeText(x.id)}" aria-label="${escapeText(t('widgetEdit'))} ${escapeText(x.name)}">✎</button>${x.inBoard ? `<button type="button" class="cxw-icon-btn" data-panel="${escapeText(x.id)}" title="${escapeText(t('widgetToPanel'))}" aria-label="${escapeText(t('widgetToPanel'))} ${escapeText(x.name)}">${ICON_RIGHT}</button>` : `<button type="button" class="cxw-icon-btn" data-board="${escapeText(x.id)}" title="${escapeText(t('widgetAddToBoard'))}" aria-label="${escapeText(t('widgetAddToBoard'))} ${escapeText(x.name)}">${ICON_LEFT}</button>`}<button type="button" data-delete="${escapeText(x.id)}" aria-label="${escapeText(t('widgetDelete'))} ${escapeText(x.name)}">×</button></article>`).join('')}</div>
        <div class="cxw-options"><label class="cxw-show-all"><input type="checkbox" data-show-library ${library ? 'checked' : ''}> ${escapeText(t('widgetShowLibrary'))}</label><label class="cxw-show-all"><input type="checkbox" data-show-all ${showAll ? 'checked' : ''}> ${escapeText(t('widgetShowAll'))}</label></div>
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
        root.querySelector('[data-show-library]').onchange = (e) => {
            localStorage.setItem('cxWidgetShowLibrary', e.currentTarget.checked ? '1' : '0');
            if (e.currentTarget.checked) loadCatalog();
            render();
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
        root.querySelectorAll('[data-panel]').forEach(b => b.onclick = async () => {
            b.disabled = true;
            try { await host.removeWidgetNoteFromBoard(b.dataset.panel); }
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
        button.textContent = '🧩';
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
