/* SeeNotes Widgets — experimental manager (widgets-lab).
 * Keep this module independent from main.js internals; use CXNotesWidgetHost only.
 */
(function () {
    'use strict';
    const catalog = [
        { id:'calculator', name:'Calculator', description:'Бързи аритметични сметки.', icon:'🧮', width:340, height:390, html: calculatorHtml() },
        { id:'html-custom', name:'HTML Widget', description:'Собствен HTML/CSS/JavaScript в изолиран прозорец.', icon:'</>', width:480, height:400, custom:true }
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
    function readCustom() {
        const host = hostApi();
        return host && typeof host.listLibraryWidgets === 'function' ? host.listLibraryWidgets() : [];
    }
    function openItem(item) {
        const host = window.CXNotesWidgetHost;
        if (!host || typeof host.openWindow !== 'function') {
            alert('Widget Engine още не е готов. Презареди SeeNotes и опитай отново.');
            return;
        }
        try {
            if (item && item.noteId !== undefined && typeof host.openLibraryWidget === 'function') {
                host.openLibraryWidget(item.id);
            } else {
                host.openWindow(item.name, item.html, { width:item.width, height:item.height });
            }
        } catch (e) { console.error('[Widgets]',e); alert('Widget не можа да бъде отворен: '+e.message); }
    }
    function openCustomEditor(existingItem = null) {
        const overlay=document.createElement('div');overlay.className='cxw-overlay';
        overlay.innerHTML=`<section class="cxw-dialog"><header><strong>${existingItem ? 'Редакция на HTML Widget' : 'Нов HTML Widget'}</strong><button type="button" data-close>×</button></header>
        <label>Име<input data-name maxlength="60" placeholder="Например: Моето табло"></label>
        <label>HTML / CSS / JavaScript<textarea data-html spellcheck="false" placeholder="<!doctype html>..."></textarea></label>
        <footer><button type="button" data-cancel>Отказ</button><button type="button" data-save class="primary">Запази и отвори</button></footer></section>`;
        document.body.appendChild(overlay);
        if (existingItem) {
            overlay.querySelector('[data-name]').value = existingItem.name || '';
            overlay.querySelector('[data-html]').value = existingItem.html || '';
            overlay.querySelector('[data-save]').textContent = 'Запази промените';
        }
        const close=()=>overlay.remove();
        overlay.querySelector('[data-close]').onclick=close;overlay.querySelector('[data-cancel]').onclick=close;
        overlay.querySelector('[data-save]').onclick=async()=>{
            const name=overlay.querySelector('[data-name]').value.trim()||'HTML Widget';
            const html=overlay.querySelector('[data-html]').value;
            if(!html.trim()){alert('Въведи HTML съдържание.');return;}
            const host=hostApi();
            if(!host || typeof host.saveLibraryWidget!=='function'){alert('Системата за запис на бележки още не е готова.');return;}
            const saveButton=overlay.querySelector('[data-save]');
            saveButton.disabled=true;
            try {
                const item=await host.saveLibraryWidget({name,html,width:existingItem?.width,height:existingItem?.height},existingItem?.id);
                close();
                openItem(item);
                await render();
            } catch(e) {
                console.error('[Widgets] Could not save widget note',e);
                alert('Записът не успя: '+(e.message||e));
                saveButton.disabled=false;
            }
        };
    }
    async function render() {
        let root=document.getElementById('cx-widget-manager');
        if(!root){root=document.createElement('aside');root.id='cx-widget-manager';root.className='cxw-manager';document.body.appendChild(root);}
        const custom=readCustom();
        root.innerHTML=`<div class="cxw-head"><div><strong>Widgets</strong><small>Експериментална библиотека</small></div><button type="button" data-close aria-label="Затвори">×</button></div>
        <div class="cxw-list">${catalog.map(x=>`<article class="cxw-item"><span class="cxw-icon">${x.icon}</span><div><b>${x.name}</b><small>${x.description}</small></div><button type="button" data-open="${x.id}">Отвори</button></article>`).join('')}
        ${custom.map(x=>`<article class="cxw-item"><span class="cxw-icon">⌘</span><div><b>${escapeText(x.name)}</b><small>Потребителски HTML Widget</small></div><button type="button" data-custom="${x.id}">Отвори</button><button type="button" data-edit="${x.id}" aria-label="Редактирай ${escapeText(x.name)}">✎</button><button type="button" data-delete="${x.id}" aria-label="Изтрий ${escapeText(x.name)}">×</button></article>`).join('')}</div>
        <div class="cxw-actions"><button type="button" data-add>＋ HTML Widget</button><button type="button" data-mode>Note ↔ Widget</button><button type="button" data-help>За Widgets</button></div>
        <p class="cxw-foot">HTML Widgets работят в sandboxed iframe. Персоналните Widgets се пазят като специални бележки.</p>`;
        root.querySelector('[data-close]').onclick=()=>root.classList.remove('is-open');
        root.querySelector('[data-add]').onclick=openCustomEditor;
        root.querySelector('[data-mode]').onclick=async()=>{
            const host=hostApi();
            if(!host || typeof host.toggleActiveNoteMode!=='function'){
                alert('Widget режимът още не е готов. Презареди SeeNotes и опитай отново.');
                return;
            }
            const modeButton=root.querySelector('[data-mode]');
            modeButton.disabled=true;
            try { await host.toggleActiveNoteMode(); }
            catch(e) { console.error('[Widgets] Mode toggle failed',e); alert('Смяната на режима не успя: '+(e.message||e)); }
            finally { modeButton.disabled=false; }
        };
        root.querySelector('[data-help]').onclick=()=>alert('Персоналните HTML Widgets се съхраняват като специални бележки чрез избрания в Настройки източник за запис.');
        root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{
            const item=catalog.find(x=>x.id===b.dataset.open);
            root.classList.remove('is-open');
            openItem(item);
        });
        root.querySelectorAll('[data-custom]').forEach(b=>b.onclick=()=>{
            const item=custom.find(x=>x.id===b.dataset.custom);
            root.classList.remove('is-open');
            openItem(item);
        });
        root.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{
            const item=custom.find(x=>x.id===b.dataset.edit);
            if(item) openCustomEditor(item);
        });
        root.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{
            const item=custom.find(x=>x.id===b.dataset.delete);
            if(!item || !confirm('Да изтрия ли Widget „'+item.name+'“?')) return;
            const host=hostApi();
            if(!host || typeof host.deleteLibraryWidget!=='function') return;
            b.disabled=true;
            host.deleteLibraryWidget(item.id).then(()=>render()).catch(e=>{b.disabled=false;alert('Изтриването не успя: '+(e.message||e));});
        });
    }
    function escapeText(s){return String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
    function init() {
        render();
        const button=document.createElement('button');button.id='cx-widget-launcher';button.type='button';button.title='Widgets';button.textContent='▦';
        button.title='Направи активната бележка Widget / Направи активния Widget обикновена бележка';
        button.setAttribute('aria-label',button.title);
        // The launcher keeps its original primary action: open/close the Widgets panel.
        // Note ↔ Widget conversion remains available as an explicit action inside that panel.
        button.addEventListener('click',()=>{
            const panel=document.getElementById('cx-widget-manager');
            if(panel) panel.classList.toggle('is-open');
        });
        document.body.appendChild(button);

        // Reuse the original SeeNotes floating-button behavior without modifying it.
        // The Widgets launcher has its own saved position, independent from other FABs.
        if (typeof window.makeElementDraggable === 'function') {
            window.makeElementDraggable(button, 'cxWidgetLauncherPosition');
            if (!localStorage.getItem('cxWidgetLauncherPosition')) {
                // Start at mid-left so it does not overlap the existing yellow menu FAB.
                button.style.setProperty('left', '5px', 'important');
                button.style.setProperty('right', 'auto', 'important');
                button.style.setProperty('top', 'calc(50% - 23px)', 'important');
                button.style.setProperty('bottom', 'auto', 'important');
                button.style.setProperty('transform', 'none', 'important');
            }
        } else {
            console.warn('[Widgets] Original draggable-button helper is not available.');
        }
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
