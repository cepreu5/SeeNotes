// Smart редактор: собствен модал (копие на модала на бележката) и редакторски
// функции в новия модул. Данните и записът минават през приложението
// (parent.smartBridge в smart.js), за да няма второ копие на базата.
(function () {
    var bridge = (window.parent !== window && window.parent.smartBridge) || null;
    var openTestBtn = document.getElementById('smart-open-test');
    var TEST_KEY = 'smartTestNote';
    var TEST_DEFAULT = {
        notetxt: 'Тестова бележка|Това е тестова бележка в Smart редактора.\n\n' +
            '**Удебелен текст** и обикновен текст.\n\n' +
            '- първа точка\n- втора точка\n\n' +
            '| Продукт | Цена |\n|---|---:|\n| Хляб | 1.50 |\n| Мляко | 2.30 |\n\n' +
            '1.50 + 2.30',
        text_span: '', title_span: '', datemod: 0
    };
    var modal = document.getElementById('smart-modal');
    var box = modal.querySelector('.modal-content-box');
    var bodyEl = modal.querySelector('.nw-modal-body');
    var boardNameEl = modal.querySelector('.nw-modal-board-name');
    var dateEl = document.getElementById('smart-note-date');
    var editBtn = document.getElementById('smart-edit-btn');
    var saveBtn = document.getElementById('smart-save-btn');
    var previewBtn = document.getElementById('smart-preview-btn');
    var searchBtn = document.getElementById('smart-search-btn');
    var moduleCloseBtn = document.getElementById('smart-module-close');
    var headerButtons = modal.querySelector('.modal-header-buttons');
    var headerToolbar = modal.querySelector('.modal-header-toolbar');
    var editToolbar = null;
    var previewing = false;
    var draftTitle = '', draftBody = '';
    var undoStack = [], redoStack = [], undoTimer = null;

    var notes = [];
    var currentIndex = -1;
    var currentNote = null;
    var editing = false;
    var editState = null;
    var editStartTitle = '';
    var editStartBody = '';

    function pick(name) { return modal.querySelector('[data-mwid="' + name + '"]'); }
    var prevBtn = pick('prev-note-btn');
    var nextBtn = pick('next-note-btn');
    var bulletBtn = pick('bullet-list-btn');
    var numberedBtn = pick('numbered-list-btn');
    var copyBtn = pick('copy-modal-btn');
    var pasteBtn = pick('paste-modal-btn');
    var deleteBtn = pick('delete-modal-btn');
    var expandBtn = pick('modal-expand-btn');
    var closeBtn = modal.querySelector('.modal-close');

    var toastTimer = null;
    function toast(msg) {
        var t = document.getElementById('smart-toast');
        t.textContent = msg;
        t.style.display = 'block';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { t.style.display = 'none'; }, 2600);
    }

    function confirmBox(text) {
        return new Promise(function (resolve) {
            var c = document.getElementById('smart-confirm');
            var yes = document.getElementById('smart-confirm-yes');
            var no = document.getElementById('smart-confirm-no');
            document.getElementById('smart-confirm-text').textContent = text;
            yes.textContent = 'Да';
            no.style.display = '';
            c.style.display = 'flex';
            yes.onclick = function () { c.style.display = 'none'; resolve(true); };
            no.onclick = function () { c.style.display = 'none'; resolve(false); };
        });
    }

    // Грешка, която чака OK — не изчезва сама като toast-а.
    function alertBox(text) {
        return new Promise(function (resolve) {
            var c = document.getElementById('smart-confirm');
            var yes = document.getElementById('smart-confirm-yes');
            var no = document.getElementById('smart-confirm-no');
            document.getElementById('smart-confirm-text').textContent = text;
            yes.textContent = 'OK';
            no.style.display = 'none';
            c.style.display = 'flex';
            yes.onclick = function () { c.style.display = 'none'; resolve(true); };
        });
    }

    function fmtDate(ts) {
        if (!ts) return '';
        var d = new Date(ts);
        return d.toLocaleDateString('bg-BG') + ' ' + d.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });
    }

    function loadTestNote() {
        try {
            var raw = localStorage.getItem(TEST_KEY);
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && typeof parsed.notetxt === 'string') return parsed;
            }
        } catch (e) { /* празна тестова бележка */ }
        return JSON.parse(JSON.stringify(TEST_DEFAULT));
    }

    function storeTestNote() {
        try { localStorage.setItem(TEST_KEY, JSON.stringify(currentNote)); } catch (e) { /* без запис */ }
    }

    function setEditUi(on) {
        editing = on;
        bulletBtn.style.display = on ? 'flex' : 'none';
        numberedBtn.style.display = on ? 'flex' : 'none';
        pasteBtn.style.display = on ? 'flex' : 'none';
        copyBtn.style.display = 'flex';
        editBtn.style.display = on ? 'none' : 'flex';
        saveBtn.style.display = on ? 'flex' : 'none';
        previewBtn.style.display = on ? 'flex' : 'none';
        if (!on) removeEditToolbar();
    }

    function activeField() {
        var t = titleField(), b = bodyField();
        if (document.activeElement === t) return t;
        return b || t;
    }

    function snapshot() {
        var t = titleField(), b = bodyField();
        return {
            title: t ? t.value : '', body: b ? b.value : '',
            titleFormats: JSON.parse(JSON.stringify(editState ? editState.titleFormats || [] : [])),
            bodyFormats: JSON.parse(JSON.stringify(editState ? editState.bodyFormats || [] : [])),
            caret: b ? b.selectionStart : 0
        };
    }
    function applySnapshot(snap) {
        var t = titleField(), b = bodyField();
        if (t) { t.value = snap.title; t.dataset.lastVal = snap.title; }
        if (b) { b.value = snap.body; b.dataset.lastVal = snap.body; }
        if (editState) {
            editState.titleFormats = snap.titleFormats || [];
            editState.bodyFormats = snap.bodyFormats || [];
        }
        refreshBackdrops();
        if (b) { b.focus(); b.setSelectionRange(snap.caret || 0, snap.caret || 0); }
    }
    function refreshBackdrops() {
        [titleField(), bodyField()].forEach(function (f) {
            if (!f) return;
            var wrap = f.parentNode;
            var bd = wrap ? wrap.querySelector('.smart-edit-backdrop') : null;
            if (!bd) return;
            var key = f.id === 'smart-edit-title' ? 'titleFormats' : 'bodyFormats';
            bd.innerHTML = backdropHtml(f.value, editState ? editState[key] : []);
            bd.scrollTop = f.scrollTop;
        });
    }
    function pushUndo() {
        undoStack.push(snapshot());
        if (undoStack.length > 100) undoStack.shift();
        redoStack = [];
        updateUndoButtons();
    }
    function updateUndoButtons() {
        if (!editToolbar) return;
        var u = editToolbar.querySelector('.is-undo'), r = editToolbar.querySelector('.is-redo');
        if (u) u.classList.toggle('is-disabled', !undoStack.length);
        if (r) r.classList.toggle('is-disabled', !redoStack.length);
    }

    var lastEditSnapshot = null;
    function pushUndoSnapshot() {
        if (!lastEditSnapshot) { lastEditSnapshot = snapshot(); return; }
        var cur = snapshot();
        if (JSON.stringify(cur) !== JSON.stringify(lastEditSnapshot)) {
            undoStack.push(lastEditSnapshot);
            if (undoStack.length > 100) undoStack.shift();
            redoStack = [];
            updateUndoButtons();
        }
        lastEditSnapshot = cur;
    }
    function doUndo() {
        if (!undoStack.length) return;
        redoStack.push(snapshot());
        applySnapshot(undoStack.pop());
        updateUndoButtons();
    }
    function doRedo() {
        if (!redoStack.length) return;
        undoStack.push(snapshot());
        applySnapshot(redoStack.pop());
        updateUndoButtons();
    }


    // --...-- се визуализира веднага при писане, както в главния модул:
    // маркерите изчезват и форматите в обхвата се махат на момента.
    function applyClearMarkersLive(f, key) {
        var t = f.value;
        var caret = f.selectionStart;
        var formats = editState[key] || [];
        var tableLines = {};
        t.split('\n').forEach(function (line, i) {
            if (/^\s*\|.*\|\s*$/.test(line)) tableLines[i] = true;
        });
        var lineOf = function (pos) { return t.slice(0, pos).split('\n').length - 1; };
        var from = 0, changed = false;
        while (true) {
            var start = t.indexOf('--', from);
            if (start === -1) break;
            var end = t.indexOf('--', start + 2);
            if (end === -1) break;
            if (tableLines[lineOf(start)] || tableLines[lineOf(end)]) { from = start + 2; continue; }
            var rangeEnd = end + 2;
            formats = formats.filter(function (fm) { return !(fm.start < rangeEnd && fm.end > start); });
            var shift = function (pos, len) {
                formats.forEach(function (fm) {
                    if (fm.start > pos + len) fm.start -= len; else if (fm.start > pos) fm.start = pos;
                    if (fm.end > pos + len) fm.end -= len; else if (fm.end > pos) fm.end = pos;
                });
                if (caret > pos + len) caret -= len; else if (caret > pos) caret = pos;
            };
            t = t.substring(0, end) + t.substring(end + 2);
            shift(end, 2);
            t = t.substring(0, start) + t.substring(start + 2);
            shift(start, 2);
            from = start;
            changed = true;
        }
        if (changed) {
            editState[key] = formats.filter(function (fm) { return fm.end > fm.start; });
            f.value = t;
            f.dataset.lastVal = t;
            f.setSelectionRange(caret, caret);
        }
    }
    var stickyFormats = {};
    var openedDatemod = 0;
    var lastRealRef = null;
    function toggleFormat(type) {
        var ta = activeField();
        if (!ta || !editState || !bridge) return;
        var key = ta.id === 'smart-edit-title' ? 'titleFormats' : 'bodyFormats';
        var start = ta.selectionStart, end = ta.selectionEnd;
        if (start === end) {
            stickyFormats[type] = !stickyFormats[type];
            toast(stickyFormats[type] ? 'Форматът е включен за писане.' : 'Форматът е изключен.');
            ta.focus();
            return;
        }
        pushUndo();
        var formats = editState[key] || [];
        var covered = formats.some(function (f) {
            return f.type === type && f.start <= start && f.end >= end;
        });
        editState[key] = covered
            ? bridge.removeColorRange(formats, start, end, type)
            : bridge.addFormatRange(formats, start, end, type);
        refreshBackdrops();
        ta.focus();
        ta.setSelectionRange(start, end);
    }

    function moveCaret(dir, toEdge) {
        var ta = activeField();
        if (!ta) return;
        var pos = dir < 0 ? ta.selectionStart : ta.selectionEnd;
        var next;
        if (!toEdge) next = pos + dir;
        else if (dir < 0) {
            var ls = ta.value.lastIndexOf('\n', pos - 1) + 1;
            next = (pos > ls) ? ls : 0;
        } else {
            var le = ta.value.indexOf('\n', pos);
            if (le === -1) le = ta.value.length;
            next = (pos < le) ? le : ta.value.length;
        }
        next = Math.max(0, Math.min(ta.value.length, next));
        ta.focus();
        ta.setSelectionRange(next, next);
    }

    function alignTable(all) {
        var ta = bodyField();
        if (!ta) return;
        pushUndo();
        var lines = ta.value.split('\n');
        var caretLine = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
        var isRow = function (l) { return /^\s*\|.*\|\s*$/.test(l); };
        var alignBlock = function (from, to) {
            var rows = [];
            for (var i = from; i <= to; i++) {
                rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }));
            }
            var cols = Math.max.apply(null, rows.map(function (r) { return r.length; }));
            var widths = [];
            rows.forEach(function (r, ri) {
                for (var c = 0; c < cols; c++) {
                    var cell = r[c] || '';
                    if (ri === 1 && /^:?-{3,}:?$/.test(cell)) continue;
                    widths[c] = Math.max(widths[c] || 3, cell.length);
                }
            });
            for (var i2 = from; i2 <= to; i2++) {
                var r2 = rows[i2 - from];
                var cells = [];
                for (var c2 = 0; c2 < cols; c2++) {
                    var cell2 = r2[c2] || '';
                    if (i2 - from === 1 && /^:?-{3,}:?$/.test(cell2)) {
                        var left = cell2.startsWith(':'), right = cell2.endsWith(':');
                        cell2 = (left ? ':' : '') + '-'.repeat(Math.max(3, widths[c2] - (left ? 1 : 0) - (right ? 1 : 0))) + (right ? ':' : '');
                    }
                    cells.push(' ' + cell2.padEnd(widths[c2]) + ' ');
                }
                lines[i2] = '|' + cells.join('|') + '|';
            }
        };
        var blocks = [];
        for (var i = 0; i < lines.length; i++) {
            if (isRow(lines[i])) {
                var j = i;
                while (j + 1 < lines.length && isRow(lines[j + 1])) j++;
                if (j > i) blocks.push([i, j]);
                i = j;
            }
        }
        var done = false;
        blocks.forEach(function (bl) {
            if (all || (caretLine >= bl[0] && caretLine <= bl[1])) { alignBlock(bl[0], bl[1]); done = true; }
        });
        if (!done) { toast('Няма таблица при курсора.'); undoStack.pop(); updateUndoButtons(); return; }
        var pos = ta.selectionStart;
        ta.value = lines.join('\n');
        ta.focus();
        ta.setSelectionRange(Math.min(pos, ta.value.length), Math.min(pos, ta.value.length));
        ta.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function buildEditToolbar() {
        removeEditToolbar();
        editToolbar = document.createElement('div');
        editToolbar.className = 'modal-edit-toolbar';
        editToolbar.setAttribute('aria-label', 'Инструменти за форматиране');
        var add = function (label, title, cls, action, longAction) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'modal-edit-toolbar-btn modal-header-btn ' + (cls || '');
            b.textContent = label;
            b.title = title;
            b.addEventListener('mousedown', function (e) { e.preventDefault(); });
            var longDone = false, timer = null;
            if (longAction) {
                var start = function () {
                    longDone = false;
                    timer = setTimeout(function () { longDone = true; longAction(); }, 500);
                };
                var stop = function () { clearTimeout(timer); };
                b.addEventListener('touchstart', start, { passive: true });
                b.addEventListener('touchend', stop);
                b.addEventListener('mousedown', start);
                b.addEventListener('mouseup', stop);
                b.addEventListener('mouseleave', stop);
            }
            b.addEventListener('click', function (e) {
                if (longDone) { longDone = false; return; }
                action(e);
            });
            editToolbar.appendChild(b);
            return b;
        };
        add('↶', 'Отмяна (Ctrl+Z)', 'is-undo', doUndo);
        add('↷', 'Повтаряне (Ctrl+Shift+Z)', 'is-redo', doRedo);
        add('B', 'Удебелен текст', 'is-bold', function () { toggleFormat(1); });
        add('I', 'Наклонен текст', 'is-italic', function () { toggleFormat(2); });
        add('U', 'Подчертан текст', 'is-underline', function () { toggleFormat(3); });
        add('S', 'Зачеркнат текст', 'is-strike', function () { toggleFormat(7); });
        bulletBtn.style.display = 'flex';
        numberedBtn.style.display = 'flex';
        editToolbar.appendChild(bulletBtn);
        editToolbar.appendChild(numberedBtn);
        add('←', 'Един знак наляво · задръж: начало на реда, пак: начало на текста', 'is-caret-left',
            function (e) { moveCaret(-1, !!(e.ctrlKey || e.metaKey)); },
            function () { moveCaret(-1, true); });
        add('→', 'Един знак надясно · задръж: край на реда, пак: край на текста', 'is-caret-right',
            function (e) { moveCaret(1, !!(e.ctrlKey || e.metaKey)); },
            function () { moveCaret(1, true); });
        add('▦', 'Подравняване на таблицата при курсора · задръж: всички таблици', 'is-table',
            function (e) { alignTable(!!(e.ctrlKey || e.metaKey)); },
            function () { alignTable(true); });
        headerToolbar.appendChild(editToolbar);
        box.classList.add('has-edit-toolbar');
        updateUndoButtons();
    }
    function removeEditToolbar() {
        if (!editToolbar) return;
        headerButtons.appendChild(bulletBtn);
        headerButtons.appendChild(numberedBtn);
        bulletBtn.style.display = 'none';
        numberedBtn.style.display = 'none';
        editToolbar.remove();
        editToolbar = null;
        box.classList.remove('has-edit-toolbar');
    }

    function showView() {
        previewing = false;
        setEditUi(false);
        editState = null;
        if (bridge) {
            bodyEl.innerHTML = bridge.renderHtml(currentNote);
        }
        else bodyEl.textContent = String(currentNote.notetxt || '').replace('|', '\n');
    }

    // --- Жив фон зад полетата при редактиране: цветовете на текста се виждат веднага ---
    function escapeHtml(t) {
        return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function colorIntCss(v) {
        var a = (v >> 24) & 0xff;
        if (a === 0 && (v & 0x00ffffff) !== 0) a = 255;
        return 'rgba(' + ((v >> 16) & 0xff) + ',' + ((v >> 8) & 0xff) + ',' + (v & 0xff) + ',' + (a / 255) + ')';
    }
    // Като renderNoteEditBackdrop в основния модул: bold с контур, italic с наклон —
    // ширината на буквите не се променя и каретата не бяга от текста.
    function backdropHtml(text, formats) {
        var valid = (formats || []).filter(function (f) {
            return f && isFinite(f.start) && isFinite(f.end) && f.end > f.start;
        });
        var points = [0, text.length];
        valid.forEach(function (f) {
            points.push(Math.max(0, Math.min(text.length, f.start)));
            points.push(Math.max(0, Math.min(text.length, f.end)));
        });
        points = Array.from(new Set(points)).sort(function (a, b) { return a - b; });
        var html = '';
        for (var i = 0; i < points.length - 1; i++) {
            var s = points[i], en = points[i + 1];
            if (en <= s) continue;
            var seg = text.slice(s, en);
            var active = valid.filter(function (f) { return f.start <= s && f.end >= en; });
            if (!active.length) { html += escapeHtml(seg); continue; }
            var classes = [], css = [], deco = [], italic = false;
            active.forEach(function (f) {
                if (f.type === 1) classes.push('nmd-b');
                else if (f.type === 2) italic = true;
                else if (f.type === 3) deco.push('underline');
                else if (f.type === 7) deco.push('line-through');
                else if (f.type === 4) css.push('color:' + colorIntCss(f.paramint));
                else if (f.type === 5) css.push('background-color:' + colorIntCss(f.paramint));
                else if (f.type === 6 && f.paramfloat > 1) classes.push('nmd-h');
                else if (f.type === 6 && f.paramfloat > 0 && f.paramfloat < 1) classes.push('nmd-small');
            });
            if (deco.length) css.push('text-decoration-line:' + Array.from(new Set(deco)).join(' '));
            var open = (classes.length || css.length)
                ? '<span' + (classes.length ? ' class="' + classes.join(' ') + '"' : '') +
                  (css.length ? ' style="' + css.join(';') + '"' : '') + '>'
                : '';
            var wrap = function (t) { return open ? open + escapeHtml(t) + '</span>' : escapeHtml(t); };
            if (italic) {
                html += seg.split(/(\s+)/).map(function (part) {
                    if (!part) return '';
                    return /^\s+$/.test(part) ? wrap(part) : '<span class="nmd-i">' + wrap(part) + '</span>';
                }).join('');
            } else {
                html += wrap(seg);
            }
        }
        return html + (text.endsWith('\n') ? '\n ' : '');
    }
    function attachBackdrop(field, formatsKey) {
        var wrap = document.createElement('div');
        wrap.style.cssText = 'position:relative;width:100%;';
        field.parentNode.insertBefore(wrap, field);
        wrap.appendChild(field);
        var bd = document.createElement('div');
        bd.className = 'smart-edit-backdrop';
        bd.setAttribute('aria-hidden', 'true');
        wrap.insertBefore(bd, field);
        field.style.position = 'relative';
        field.style.background = 'transparent';
        field.style.color = 'transparent';
        field.style.caretColor = '#000';
        function sync() {
            bd.innerHTML = backdropHtml(field.value, editState ? editState[formatsKey] : []);
            var sb = Math.max(0, field.offsetWidth - field.clientWidth);
            if (sb) bd.style.paddingRight = (parseFloat(getComputedStyle(field).paddingRight) + sb) + 'px';
            bd.scrollTop = field.scrollTop;
            bd.scrollLeft = field.scrollLeft;
        }
        field.addEventListener('input', sync);
        field.addEventListener('scroll', sync);
        field._syncBackdrop = sync;
        var cs = getComputedStyle(field);
        bd.style.font = cs.font;
        bd.style.padding = cs.padding;
        bd.style.lineHeight = cs.lineHeight;
        sync();
    }
    function syncBackdrops() {
        [titleField(), bodyField()].forEach(function (f) {
            if (f && f._syncBackdrop) f._syncBackdrop();
        });
    }

    // --- Фон на бележката: графичният фон (милиметрова хартия) се маха, когато има цвят ---
    function applyNoteBg(color) {
        if (color) {
            box.style.backgroundColor = color;
            box.style.backgroundImage = 'none';
            box.classList.add('no-bg-image');
            bodyEl.classList.add('no-bg-image');
        } else {
            box.style.backgroundColor = '';
            box.style.backgroundImage = '';
            box.classList.remove('no-bg-image');
            bodyEl.classList.remove('no-bg-image');
        }
    }


    function noteBgCss() {
        if (!currentNote) return '';
        if (bridge && bridge.colorCssOf) return bridge.colorCssOf(currentNote.color) || '';
        return typeof currentNote.color === 'string' ? currentNote.color : '';
    }

    // Ширина на модала: ако бележката има зададена (uiState.size.w) — точно толкова;
    // иначе 95% от екрана.
    function applyModalWidth() {
        var w = currentNote && currentNote.uiState && currentNote.uiState.size
            ? currentNote.uiState.size.w : 0;
        if (w) {
            // Както в основната програма: зададената ширина, но style.css я ограничава
            // до max-width: 90% — затова отстрани остава разстояние до края на екрана.
            box.style.width = w + 'px';
            box.style.maxWidth = '';
        } else {
            box.style.width = '95%';
            box.style.maxWidth = '95%';
        }
    }
    function openTestNote() {
        var stored = loadTestNote();
        currentNote = {
            id: 'smart-test', gdid: '', boardid: '',
            notetxt: stored.notetxt, text_span: stored.text_span || '',
            title_span: stored.title_span || '', datemod: stored.datemod || 0,
            pass: false, status: 0, color: stored.color !== undefined ? stored.color : ''
        };
        applyModalWidth();
        boardNameEl.textContent = 'Smart · тестова бележка';
        dateEl.textContent = fmtDate(currentNote.datemod);
        applyNoteBg(noteBgCss());
        prevBtn.style.display = 'none';
        nextBtn.style.display = 'none';
        editBtn.style.display = '';
        showView();
        modal.classList.add('visible');
        bodyEl.scrollTop = 0;
    }


    // --- Реална бележка, предадена от приложението ---
    function isRealNote() {
        return !!(currentNote && currentNote.id !== 'smart-test' && (currentNote.gdid || currentNote.id));
    }
    function openRealNote(gdid, id) {
        if (!bridge) { openTestNote(); return; }
        var note = bridge.getNote(gdid, id);
        if (!note) { toast('Бележката не е намерена.'); openTestNote(); return; }
        currentNote = note;
        openedDatemod = note.datemod || 0;
        lastRealRef = { gdid: note.gdid, id: note.id };
        applyModalWidth();
        boardNameEl.textContent = bridge.boardName ? bridge.boardName(note.boardid) : '';
        dateEl.textContent = fmtDate(note.datemod);
        applyNoteBg(noteBgCss());
        prevBtn.style.display = 'none';
        nextBtn.style.display = 'none';
        showView();
        modal.classList.add('visible');
        bodyEl.scrollTop = 0;
    }

    function titleField() { return document.getElementById('smart-edit-title'); }
    function bodyField() { return document.getElementById('note-edit-textarea'); }
    var editStartState = '';
    function currentEditState() {
        var t = titleField(), b = bodyField();
        return JSON.stringify({
            title: previewing ? draftTitle : (t ? t.value : ''),
            body: previewing ? draftBody : (b ? b.value : ''),
            titleFormats: editState ? editState.titleFormats : [],
            bodyFormats: editState ? editState.bodyFormats : [],
            color: currentNote ? currentNote.color : ''
        });
    }
    function isDirty() {
        if (!editing) return false;
        return currentEditState() !== editStartState;
    }

    async function checkUnsaved() {
        if (!isDirty()) return true;
        return confirmBox('Има незаписани промени. Да се затворят без запис?');
    }

    async function closeModal() {
        if (!(await checkUnsaved())) return;
        modal.classList.remove('visible');
        modal.classList.remove('smart-expanded');
        setEditUi(false);
        currentNote = null;
        currentIndex = -1;
    }

    function startEdit() {
        if (!currentNote) { toast('Няма отворена бележка.'); return; }
        try {
            editState = bridge ? bridge.toEdit(currentNote)
                : { hasTitle: false, title: '', body: String(currentNote.notetxt || ''), titleFormats: [], bodyFormats: [], maskedLinks: [] };
        } catch (err) {
            alertBox('Грешка при отваряне за редактиране: ' + (err && err.message ? err.message : err));
            return;
        }
        bodyEl.innerHTML = '';
        if (editState.hasTitle) {
            var t = document.createElement('textarea');
            t.id = 'smart-edit-title';
            t.className = 'smart-edit-field';
            t.rows = 1;
            t.value = editState.title;
            bodyEl.appendChild(t);
        }
        var ta = document.createElement('textarea');
        ta.id = 'note-edit-textarea';
        ta.className = 'smart-edit-field';
        ta.value = editState.body;
        ta.style.minHeight = '45vh';
        bodyEl.appendChild(ta);
        if (titleField()) attachBackdrop(titleField(), 'titleFormats');
        attachBackdrop(ta, 'bodyFormats');
        editStartTitle = editState.hasTitle ? editState.title : '';
        editStartBody = editState.body;
        editStartState = '';
        setTimeout(function () { editStartState = currentEditState(); }, 0);
        previewing = false;
        undoStack = []; redoStack = []; stickyFormats = {}; lastEditSnapshot = null;
        setEditUi(true);
        buildEditToolbar();
        [titleField(), ta].forEach(function (f) {
            if (!f) return;
            f.dataset.lastVal = f.value;
            f.addEventListener('input', function () {
                var key = f.id === 'smart-edit-title' ? 'titleFormats' : 'bodyFormats';
                var text = f.value;
                var lastVal = f.dataset.lastVal !== undefined ? f.dataset.lastVal : text;
                var diff = text.length - lastVal.length;
                var pos = f.selectionStart;
                var formats = editState[key] || [];
                if (diff > 0) {
                    var P = pos - diff, L = diff;
                    var inserted = text.substr(P, L);
                    formats.forEach(function (fm) {
                        if (fm.type === 6 && P >= fm.start && P <= fm.end) {
                            if (inserted.indexOf('\n') === -1) fm.end += L;
                            else if (P === fm.start) { fm.start += L; fm.end += L; }
                            else fm.end = P;
                            return;
                        }
                        if (P <= fm.start) { fm.start += L; fm.end += L; }
                        else if (P < fm.end) { fm.end += L; }
                    });
                    Object.keys(stickyFormats).forEach(function (type) {
                        if (stickyFormats[type] && bridge) {
                            formats = bridge.addFormatRange(formats, P, P + L, Number(type));
                        }
                    });
                } else if (diff < 0) {
                    var L2 = Math.abs(diff), P2 = pos;
                    formats.forEach(function (fm) {
                        if (fm.start > P2 + L2) fm.start -= L2; else if (fm.start > P2) fm.start = P2;
                        if (fm.end > P2 + L2) fm.end -= L2; else if (fm.end > P2) fm.end = P2;
                    });
                    formats = formats.filter(function (fm) { return fm.end > fm.start; });
                }
                editState[key] = formats;
                f.dataset.lastVal = text;
                applyClearMarkersLive(f, key);
                refreshBackdrops();
                clearTimeout(undoTimer);
                undoTimer = setTimeout(function () { pushUndoSnapshot(); }, 800);
            });
            f.addEventListener('keydown', function (e) {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                    if (e.shiftKey && redoStack.length) { e.preventDefault(); doRedo(); }
                    else if (!e.shiftKey && undoStack.length) { e.preventDefault(); doUndo(); }
                }
            });
        });
        ta.focus();
    }

    var saving = false;
    async function save() {
        if (!editing || !currentNote || saving) return;
        if (!isDirty()) { toast('Няма промени за запис.'); showView(); return; }
        saving = true;
        try { await saveInner(); } finally { saving = false; }
    }
    async function saveInner() {
        var t = titleField(), b = bodyField();
        var titleVal = previewing ? draftTitle : (t ? t.value : '');
        var bodyVal = previewing ? draftBody : (b ? b.value : '');
        var data = bridge
            ? bridge.fromEdit(editState, titleVal, bodyVal)
            : { notetxt: bodyVal, text_span: '', title_span: '' };
        currentNote.notetxt = data.notetxt;
        currentNote.text_span = data.text_span;
        currentNote.title_span = data.title_span;
        currentNote.datemod = Date.now();
        previewing = false;
        if (isRealNote()) {
            var res = await bridge.save(currentNote.gdid, currentNote.id, {
                notetxt: data.notetxt, text_span: data.text_span, title_span: data.title_span,
                color: currentNote.color, openedDatemod: openedDatemod
            });
            if (res && res.conflict) {
                var ok = await confirmBox('Бележката е променена на друго място, откакто е отворена. Да се презапише с твоя вариант?');
                if (!ok) { toast('Записът е отменен.'); return; }
                res = await bridge.save(currentNote.gdid, currentNote.id, {
                    notetxt: data.notetxt, text_span: data.text_span, title_span: data.title_span,
                    color: currentNote.color, force: true
                });
            }
            openedDatemod = currentNote.datemod;
            toast('Бележката е записана.');
        } else {
            storeTestNote();
            toast('Записано в тестовата бележка.');
        }
        dateEl.textContent = fmtDate(currentNote.datemod);
        if (localStorage.getItem('closeAfterSave') === 'true') {
            setEditUi(false);
            modal.classList.remove('visible');
            modal.classList.remove('smart-expanded');
            currentNote = null;
        } else {
            showView();
        }
    }

    function toggleList(kind) {
        var ta = bodyField();
        if (!ta) return;
        pushUndo();
        var start = ta.selectionStart, end = ta.selectionEnd;
        var text = ta.value;
        var lineStart = text.lastIndexOf('\n', start - 1) + 1;
        var lineEnd = text.indexOf('\n', end);
        if (lineEnd === -1) lineEnd = text.length;
        var lines = text.substring(lineStart, lineEnd).split('\n');
        var allMarked = lines.every(function (l) {
            return kind === 'bullet' ? /^\s*[-*•]\s/.test(l) : /^\s*\d+[.)]\s/.test(l);
        });
        var out = lines.map(function (l, idx) {
            var clean = l.replace(/^\s*([-*•]|\d+[.)])\s+/, '');
            if (allMarked) return clean;
            return kind === 'bullet' ? '- ' + clean : (idx + 1) + '. ' + clean;
        }).join('\n');
        ta.setRangeText(out, lineStart, lineEnd, 'select');
        ta.focus();
        ta.dispatchEvent(new Event('input', { bubbles: true }));
    }

    bulletBtn.addEventListener('mousedown', function (e) { e.preventDefault(); toggleList('bullet'); });
    numberedBtn.addEventListener('mousedown', function (e) { e.preventDefault(); toggleList('numbered'); });
    editBtn.addEventListener('click', startEdit);
    saveBtn.addEventListener('click', save);
    closeBtn.addEventListener('click', closeModal);
    expandBtn.addEventListener('click', function () { modal.classList.toggle('smart-expanded'); });

    copyBtn.innerHTML = '⧉';
    copyBtn.addEventListener('click', function () {
        var sel = window.getSelection();
        var text = (sel && sel.toString().trim() && bodyEl.contains(sel.anchorNode))
            ? sel.toString()
            : String(currentNote ? currentNote.notetxt : '').trim();
        if (!text || !navigator.clipboard) return;
        navigator.clipboard.writeText(text).then(function () {
            copyBtn.innerHTML = '✓';
            setTimeout(function () { copyBtn.innerHTML = '⧉'; }, 3000);
        }).catch(function () { toast('Копирането не успя.'); });
    });

    pasteBtn.addEventListener('click', async function () {
        var ta = bodyField();
        if (!ta) return;
        try {
            var text = await navigator.clipboard.readText();
            ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
            ta.focus();
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        } catch (e) {
            toast('Неуспешно четене от клипборда.');
        }
    });

    deleteBtn.addEventListener('click', async function () {
        if (!currentNote) return;
        if (isRealNote()) {
            var okReal = await confirmBox('Бележката да се премести в кошчето?');
            if (!okReal) return;
            await bridge.deleteNote(currentNote.gdid, currentNote.id);
            toast('Бележката е в кошчето.');
            setEditUi(false);
            modal.classList.remove('visible');
            currentNote = null;
            return;
        }
        var ok = await confirmBox('Тестовата бележка да се върне към началния си текст?');
        if (!ok) return;
        try { localStorage.removeItem(TEST_KEY); } catch (e) { /* нищо */ }
        toast('Тестовата бележка е нулирана.');
        openTestNote();
    });

    // --- Цветове: капка в горния тулбар и палитра с три секции, както в основния редактор ---
    var colorBtn = document.createElement('div');
    colorBtn.id = 'modal-color-btn';
    colorBtn.className = 'modal-header-btn';
    colorBtn.title = 'Цветове';
    colorBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="gray" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path></svg>';
    colorBtn.style.cssText = 'cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:0.7;';
    colorBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    headerButtons.insertBefore(colorBtn, expandBtn && expandBtn.parentNode === headerButtons ? expandBtn : null);

    var palette = document.createElement('div');
    palette.id = 'color-palette-dropdown';
    palette.style.cssText = 'position:absolute;top:40px;right:40px;background:#fff;border:1px solid #ccc;' +
        'padding:10px;display:none;grid-template-columns:auto;gap:4px;z-index:10050;border-radius:8px;' +
        'box-shadow:0 4px 15px rgba(0,0,0,0.2);max-height:calc(100vh - 80px);overflow-y:auto;';
    box.appendChild(palette);

    var colorTarget = null;
    function snapColorTarget() {
        var f = activeField();
        colorTarget = (editing && f) ? { field: f, start: f.selectionStart, end: f.selectionEnd } : null;
    }
    function applyTextColor(type, colorHex) {
        var t = colorTarget;
        if (!t || !t.field || !editState) { toast('Цветът на текста се задава при редактиране, върху маркиран текст.'); return; }
        if (t.start === t.end) { toast('Маркирай текст първо.'); return; }
        pushUndo();
        var key = (t.field === titleField()) ? 'titleFormats' : 'bodyFormats';
        editState[key] = colorHex === null
            ? bridge.removeColorRange(editState[key], t.start, t.end, type)
            : bridge.addColorRange(editState[key], t.start, t.end, type, bridge.hexToColorInt(colorHex));
        syncBackdrops();
        toast(type === 4 ? 'Цвят на текста е зададен.' : 'Фон на текста е зададен.');
    }
    function swatch(color, title, onClick) {
        var sw = document.createElement('div');
        sw.style.cssText = 'width:22px;height:22px;background:' + color + ';cursor:pointer;border-radius:50%;' +
            'border:1px solid #ccc;box-shadow:inset 0 0 2px rgba(0,0,0,0.2);box-sizing:border-box;';
        sw.title = title || color;
        sw.addEventListener('mousedown', function (e) { e.preventDefault(); });
        sw.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
        return sw;
    }
    function customSwatch(onPick) {
        var sw = document.createElement('div');
        sw.style.cssText = 'width:22px;height:22px;cursor:pointer;border-radius:50%;border:1px solid #ccc;' +
            'background:conic-gradient(red, yellow, lime, aqua, blue, magenta, red);box-sizing:border-box;position:relative;';
        sw.title = 'Произволен цвят';
        var input = document.createElement('input');
        input.type = 'color';
        input.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;opacity:0;cursor:pointer;';
        input.addEventListener('input', function () { onPick(input.value.toUpperCase()); });
        sw.appendChild(input);
        return sw;
    }
    function paletteSection(label) {
        var lab = document.createElement('div');
        lab.textContent = label;
        lab.style.cssText = 'font-size:11px;color:#555;margin:2px 0 0 0;';
        var grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(8, 22px);gap:8px;margin-bottom:4px;';
        palette.appendChild(lab);
        palette.appendChild(grid);
        return grid;
    }
    function buildPalette() {
        palette.innerHTML = '';
        var closeRow = document.createElement('div');
        closeRow.style.cssText = 'display:flex;justify-content:flex-end;';
        var pc = document.createElement('div');
        pc.textContent = '✕';
        pc.title = 'Затвори';
        pc.style.cssText = 'width:20px;height:20px;cursor:pointer;border-radius:50%;display:flex;' +
            'align-items:center;justify-content:center;color:#777;font-size:14px;';
        pc.addEventListener('mousedown', function (e) { e.preventDefault(); });
        pc.addEventListener('click', function (e) { e.stopPropagation(); closePalette(); });
        closeRow.appendChild(pc);
        palette.appendChild(closeRow);
        if (!bridge) {
            var msg = document.createElement('div');
            msg.textContent = 'Цветовете работят при отворен Smart от приложението.';
            msg.style.cssText = 'color:#555;font-size:13px;max-width:220px;';
            palette.appendChild(msg);
            return;
        }
        [[4, 'Цвят на текста'], [5, 'Фон на текста']].forEach(function (sec) {
            var grid = paletteSection(sec[1]);
            bridge.textColors().forEach(function (c) {
                grid.appendChild(swatch(c, c, function () { applyTextColor(sec[0], c); }));
            });
            var reset = swatch('#fff', 'Стандартен цвят', function () { applyTextColor(sec[0], null); });
            reset.textContent = '×';
            reset.style.color = '#777';
            reset.style.display = 'flex';
            reset.style.alignItems = 'center';
            reset.style.justifyContent = 'center';
            grid.appendChild(reset);
            grid.appendChild(customSwatch(function (hex) { applyTextColor(sec[0], hex); }));
        });
        var noteGrid = paletteSection('Фон на бележката');
        bridge.noteColors().forEach(function (c) {
            noteGrid.appendChild(swatch(c, c, function () {
                if (!currentNote) return;
                var idx = bridge.noteColors().indexOf(c);
                currentNote.color = idx !== -1 ? idx : c;
                applyNoteBg(c);
                palette.style.display = 'none';
            }));
        });
        noteGrid.appendChild(customSwatch(function (hex) {
            if (!currentNote) return;
            currentNote.color = bridge.hexToColorInt ? bridge.hexToColorInt(hex) : hex;
            applyNoteBg(hex);
        }));
    }
    function closePalette() {
        if (palette.style.display === 'none') return;
        palette.style.display = 'none';
        var t = colorTarget;
        if (t && t.released && t.field && t.field.isConnected) {
            t.released = false;
            try { t.field.setSelectionRange(t.start, t.end); } catch (err) { /* нищо */ }
            if (t.wasFocused) { try { t.field.focus({ preventScroll: true }); } catch (err) { /* нищо */ } }
        }
    }
    colorBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (palette.style.display === 'none') {
            snapColorTarget();
            buildPalette();
            palette.style.display = 'grid';
            var t = colorTarget;
            if (touchPointer && t && t.field && t.start !== t.end) {
                t.wasFocused = document.activeElement === t.field;
                try { t.field.blur(); } catch (err) { /* нищо */ }
                try { t.field.setSelectionRange(t.start, t.start); } catch (err) { /* нищо */ }
                t.released = true;
            }
        } else {
            closePalette();
        }
    });
    document.addEventListener('click', function (e) {
        if (palette.style.display === 'grid' && !palette.contains(e.target) && !colorBtn.contains(e.target)) {
            closePalette();
        }
    });

    // --- Debug: JSON записът на бележката ---
    var debugBtn = document.getElementById('smart-debug-btn');
    var debugPanel = document.createElement('div');
    debugPanel.style.cssText = 'position:absolute;inset:36px 8px 8px 8px;background:#111;color:#d6ffd6;' +
        'border-radius:8px;z-index:10060;display:none;flex-direction:column;box-shadow:0 4px 20px rgba(0,0,0,0.4);';
    var debugHead = document.createElement('div');
    debugHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:6px 10px;' +
        'border-bottom:1px solid #333;color:#fff;font-size:13px;';
    debugHead.innerHTML = '<span>JSON запис на бележката</span>';
    var debugBtns = document.createElement('span');
    var debugCopy = document.createElement('button');
    debugCopy.textContent = 'Копирай';
    debugCopy.style.cssText = 'margin-right:8px;cursor:pointer;';
    var debugClose = document.createElement('button');
    debugClose.textContent = '×';
    debugClose.style.cssText = 'cursor:pointer;';
    debugBtns.appendChild(debugCopy);
    debugBtns.appendChild(debugClose);
    debugHead.appendChild(debugBtns);
    var debugPre = document.createElement('pre');
    debugPre.style.cssText = 'margin:0;padding:10px;overflow:auto;flex:1;font-size:12px;line-height:1.45;' +
        'white-space:pre-wrap;word-break:break-word;user-select:text;';
    debugPanel.appendChild(debugHead);
    debugPanel.appendChild(debugPre);
    box.appendChild(debugPanel);
    debugBtn.addEventListener('click', function () {
        var record = currentNote ? JSON.parse(JSON.stringify(currentNote)) : null;
        if (editing && editState) {
            var t = titleField(), b = bodyField();
            record = record || {};
            record._editing = {
                title: t ? t.value : null,
                body: b ? b.value : null,
                titleFormats: editState.titleFormats,
                bodyFormats: editState.bodyFormats
            };
        }
        debugPre.textContent = JSON.stringify(record, null, 2);
        debugPanel.style.display = 'flex';
    });
    debugClose.addEventListener('click', function () { debugPanel.style.display = 'none'; });
    debugCopy.addEventListener('click', function () {
        if (!navigator.clipboard) return;
        navigator.clipboard.writeText(debugPre.textContent).then(function () {
            debugCopy.textContent = '✓';
            setTimeout(function () { debugCopy.textContent = 'Копирай'; }, 2000);
        }).catch(function () { toast('Копирането не успя.'); });
    });


    // Системното меню при маркиране на текст се ограничава, както в основния редактор:
    // на сензорен екран contextmenu се потиска при маркиран текст в бележката и докато
    // палитрата е отворена. На компютър десният клик в редактора остава.
    var touchPointer = typeof window.matchMedia === 'function'
        && window.matchMedia('(pointer: coarse)').matches;
    document.addEventListener('contextmenu', function (e) {
        if (palette.style.display === 'grid') {
            if (palette.contains(e.target)) { e.preventDefault(); return; }
            if (touchPointer) e.preventDefault();
            return;
        }
        if (!touchPointer) return;
        var t = e.target;
        if (t && (t === bodyField() || t === titleField())
            && t.selectionStart !== t.selectionEnd) {
            e.preventDefault();
            return;
        }
        var sel = window.getSelection();
        if (sel && sel.toString() && bodyEl.contains(sel.anchorNode)) e.preventDefault();
    });

    previewBtn.addEventListener('click', function () {
        if (!editing) return;
        if (!previewing) {
            var t = titleField(), b = bodyField();
            draftTitle = t ? t.value : '';
            draftBody = b ? b.value : '';
            var data = bridge
                ? bridge.fromEdit(editState, draftTitle, draftBody)
                : { notetxt: draftBody, text_span: '', title_span: '' };
            removeEditToolbar();
            bodyEl.innerHTML = bridge
                ? bridge.renderHtml({ notetxt: data.notetxt, text_span: data.text_span, title_span: data.title_span })
                : '';
            if (!bridge) bodyEl.textContent = data.notetxt;
            previewing = true;
            toast('Преглед — натисни окото пак за връщане към редактиране.');
        } else {
            previewing = false;
            var keepTitle = draftTitle, keepBody = draftBody;
            var keepTitleFormats = editState ? editState.titleFormats : [];
            var keepBodyFormats = editState ? editState.bodyFormats : [];
            startEdit();
            if (editState) {
                editState.titleFormats = keepTitleFormats;
                editState.bodyFormats = keepBodyFormats;
            }
            var t2 = titleField(), b2 = bodyField();
            if (t2) { t2.value = keepTitle; t2.dataset.lastVal = keepTitle; }
            if (b2) { b2.value = keepBody; b2.dataset.lastVal = keepBody; b2.focus(); }
            refreshBackdrops();
        }
    });

    // Търсене в бележката като в основната програма: лента в долния тулбар,
    // съвпаденията се маркират в жълто, активното в оранжево.
    var searchBar = document.getElementById('smart-search-bar');
    var searchInput = document.getElementById('smart-search-input');
    var searchMarks = [];
    var searchIdx = -1;
    function clearSearchMarks() {
        searchMarks = [];
        searchIdx = -1;
        if (!editing && currentNote) showView();
    }
    function paintSearchMarks() {
        searchMarks.forEach(function (m, i) {
            m.style.backgroundColor = i === searchIdx ? '#ff9900' : '#ffff00';
            m.style.boxShadow = i === searchIdx ? '0 0 5px rgba(0,0,0,0.3)' : 'none';
        });
        if (searchMarks[searchIdx]) {
            searchMarks[searchIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }
    function performSearch() {
        var q = searchInput.value.trim();
        if (!editing && currentNote) showView();
        searchMarks = [];
        searchIdx = -1;
        if (q.length < 2 || editing) return;
        var regex = new RegExp('(' + q.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&') + ')', 'gi');
        var walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT);
        var nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach(function (node) {
            var text = node.textContent;
            if (!regex.test(text)) return;
            var fragment = document.createDocumentFragment();
            var lastIdx = 0;
            text.replace(regex, function (match, p1, offset) {
                fragment.appendChild(document.createTextNode(text.substring(lastIdx, offset)));
                var mark = document.createElement('mark');
                mark.className = 'modal-search-highlight';
                mark.textContent = match;
                mark.style.cssText = 'background-color:#ffff00;color:black;padding:0;border-radius:2px;font-weight:bold;';
                fragment.appendChild(mark);
                searchMarks.push(mark);
                lastIdx = offset + match.length;
            });
            fragment.appendChild(document.createTextNode(text.substring(lastIdx)));
            node.parentNode.replaceChild(fragment, node);
        });
        if (searchMarks.length) {
            searchIdx = 0;
            paintSearchMarks();
        }
    }
    searchBtn.addEventListener('click', function () {
        var show = searchBar.style.display === 'none';
        searchBar.style.display = show ? 'flex' : 'none';
        if (show) searchInput.focus();
        else clearSearchMarks();
    });
    searchInput.addEventListener('input', performSearch);
    document.getElementById('smart-search-close').addEventListener('click', function () {
        searchBar.style.display = 'none';
        clearSearchMarks();
    });
    document.getElementById('smart-search-next').addEventListener('click', function () {
        var ta = bodyField();
        var q = searchInput.value;
        if (editing && ta && q) {
            var from = ta.selectionEnd || 0;
            var idx = ta.value.toLowerCase().indexOf(q.toLowerCase(), from);
            if (idx === -1) idx = ta.value.toLowerCase().indexOf(q.toLowerCase());
            if (idx === -1) { toast('Няма съвпадение.'); return; }
            ta.focus();
            ta.setSelectionRange(idx, idx + q.length);
            return;
        }
        if (searchMarks.length) {
            searchIdx = (searchIdx + 1) % searchMarks.length;
            paintSearchMarks();
        }
    });

    // При отворена клавиатура модалът се вдига горе и се скъсява до видимото място,
    // както в основната програма, вместо клавиатурата да го закрива.
    if (window.visualViewport) {
        var dockToKeyboard = function () {
            var vv = window.visualViewport;
            if (vv.height < window.innerHeight - 80) {
                modal.style.alignItems = 'flex-start';
                modal.style.paddingTop = '8px';
                box.style.maxHeight = (vv.height - 16) + 'px';
            } else {
                modal.style.alignItems = '';
                modal.style.paddingTop = '';
                box.style.maxHeight = '';
            }
        };
        window.visualViewport.addEventListener('resize', dockToKeyboard);
    }

    moduleCloseBtn.addEventListener('click', async function () {
        if (modal.classList.contains('visible') && !(await checkUnsaved())) return;
        if (window.parent !== window && parent.closeSmartOverlay) parent.closeSmartOverlay();
    });

    openTestBtn.addEventListener('click', function () {
        // След запис със затваряне бутонът отваря същата реална бележка, не вградената тестова.
        if (lastRealRef) openRealNote(lastRealRef.gdid, lastRealRef.id);
        else openTestNote();
    });
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modal.classList.contains('visible')) closeModal();
    });

    window.addEventListener('message', async function (e) {
        if (!e.data || e.data.type !== 'smart-open-note') return;
        if (modal.classList.contains('visible') && !(await checkUnsaved())) return;
        if (e.data.gdid || e.data.id) openRealNote(e.data.gdid, e.data.id);
        else openTestNote();
    });

    var pending = bridge && bridge.takePendingNote ? bridge.takePendingNote() : null;
    if (pending && (pending.gdid || pending.id)) openRealNote(pending.gdid, pending.id);
    else openTestNote();
})();
