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
    var editBtn = document.getElementById('smart-edit-btn');
    var saveBtn = document.getElementById('smart-save-btn');
    var previewBtn = document.getElementById('smart-preview-btn');
    var searchBtn = document.getElementById('smart-search-btn');
    var moduleCloseBtn = document.getElementById('smart-module-close');
    var headerButtons = modal.querySelector('.modal-header-buttons');
    var headerToolbar = modal.querySelector('.modal-header-toolbar');
    var editToolbar = null;
    var extraToolbar = null;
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
    var bulletBtn = pick('bullet-list-btn');
    var numberedBtn = pick('numbered-list-btn');
    var copyBtn = pick('copy-modal-btn');
    var pasteBtn = pick('paste-modal-btn');
    var deleteBtn = pick('delete-modal-btn');
    var expandBtn = pick('modal-expand-btn');
    var closeBtn = modal.querySelector('.modal-close');
    function tr(key, fallback) {
        return (bridge && bridge.t && bridge.t(key)) || fallback;
    }
    function applySmartI18n() {
        modal.querySelectorAll('[data-key-title]').forEach(function (el) {
            var k = el.getAttribute('data-key-title');
            var val = bridge && bridge.t ? bridge.t(k) : '';
            if (val) el.title = val;
        });
        if (searchBtn) searchBtn.title = tr('searchInNoteTooltip', searchBtn.title);
        if (previewBtn) previewBtn.title = tr('previewTooltip', previewBtn.title);
        if (editBtn) editBtn.title = tr('editNoteTooltip', editBtn.title);
        if (saveBtn) saveBtn.title = tr('saveTooltip', saveBtn.title);
        if (typeof colorBtn !== 'undefined' && colorBtn) colorBtn.title = tr('changeColor', colorBtn.title);
        if (expandBtn) {
            var isExp = modal.classList.contains('smart-expanded');
            expandBtn.title = tr(isExp ? 'modalCollapseTooltip' : 'modalExpandTooltip', expandBtn.title);
        }
    }
    applySmartI18n();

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
        if (colorBtn) colorBtn.style.display = on ? 'flex' : 'none';
        if (!on) {
            removeEditToolbar();
            if (typeof closePalette === 'function') closePalette();
        }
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
    var stickyColors = {};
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

    function getVisualLineEdge(ta, caretPos, lineStart, lineEnd, moveToEnd) {
        if (lineEnd <= lineStart) return lineStart;
        var cs = getComputedStyle(ta);
        var mirror = document.createElement('div');
        mirror.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;white-space:pre-wrap;word-break:break-word;box-sizing:border-box;';
        mirror.style.width = ta.clientWidth + 'px';
        mirror.style.font = cs.font;
        mirror.style.padding = cs.padding;
        mirror.style.lineHeight = cs.lineHeight;
        mirror.style.letterSpacing = cs.letterSpacing;
        var seg = ta.value.slice(lineStart, lineEnd);
        mirror.textContent = seg || ' ';
        document.body.appendChild(mirror);
        var tn = mirror.firstChild;
        var range = document.createRange();
        var relCaret = Math.max(0, Math.min(seg.length, caretPos - lineStart));
        var caretRect = null;
        var getRectAt = function (off) {
            range.setStart(tn, off);
            range.setEnd(tn, off);
            var rects = range.getClientRects();
            return rects.length ? rects[0] : range.getBoundingClientRect();
        };
        caretRect = getRectAt(relCaret);
        var targetTop = caretRect ? caretRect.top : 0;
        var result = relCaret;
        if (!moveToEnd) {
            for (var i = relCaret - 1; i >= 0; i--) {
                var r = getRectAt(i);
                if (r && Math.abs(r.top - targetTop) > 3) break;
                result = i;
            }
        } else {
            for (var j = relCaret + 1; j <= seg.length; j++) {
                var r2 = getRectAt(j);
                if (r2 && Math.abs(r2.top - targetTop) > 3) break;
                result = j;
            }
        }
        document.body.removeChild(mirror);
        return lineStart + result;
    }
    function moveCaret(dir, toEdge) {
        var ta = activeField();
        if (!ta) return;
        var pos = dir < 0 ? ta.selectionStart : ta.selectionEnd;
        var next;
        if (!toEdge) next = pos + dir;
        else {
            var ls = ta.value.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
            var le = ta.value.indexOf('\n', pos);
            if (le === -1) le = ta.value.length;
            next = getVisualLineEdge(ta, pos, ls, le, dir > 0);
            if (next === pos) next = dir < 0 ? 0 : ta.value.length;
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
        var edits = [];
        blocks.forEach(function (bl) {
            if (all || (caretLine >= bl[0] && caretLine <= bl[1])) {
                alignBlock(bl[0], bl[1]);
                done = true;
                var off = 0;
                for (var li = 0; li < bl[0]; li++) off += ta.value.split('\n')[li].length + 1;
                var origLines = ta.value.split('\n');
                for (var bi = bl[0]; bi <= bl[1]; bi++) {
                    edits.push({ lineIdx: bi, start: off, oldLen: origLines[bi].length, text: lines[bi] });
                    off += origLines[bi].length + 1;
                }
            }
        });
        if (!done) { toast('Няма таблица при курсора.'); undoStack.pop(); updateUndoButtons(); return; }
        var origLinesAll = ta.value.split('\n');
        var lineStartOff = 0;
        for (var k = 0; k < caretLine; k++) lineStartOff += origLinesAll[k].length + 1;
        var relCaret = Math.max(0, ta.selectionStart - lineStartOff);
        for (var ei = edits.length - 1; ei >= 0; ei--) {
            var ed = edits[ei];
            replaceFieldRange(ta, ed.start, ed.start + ed.oldLen, ed.text);
        }
        var newLinesAll = ta.value.split('\n');
        var newLineStart = 0;
        for (var k2 = 0; k2 < caretLine; k2++) newLineStart += newLinesAll[k2].length + 1;
        var newCaret = newLineStart + Math.min(relCaret, (newLinesAll[caretLine] || '').length);
        ta.focus();
        ta.setSelectionRange(newCaret, newCaret);
        refreshBackdrops();
    }

    function selectWord() {
        var ta = activeField();
        if (!ta) return;
        var text = ta.value;
        var pos = ta.selectionStart;
        var isWordChar = function (ch) { return /[\p{L}\p{N}_]/u.test(ch); };
        if (pos >= text.length || !isWordChar(text[pos])) {
            if (pos > 0 && isWordChar(text[pos - 1])) pos--;
            else return;
        }
        var s = pos, e = pos + 1;
        while (s > 0 && isWordChar(text[s - 1])) s--;
        while (e < text.length && isWordChar(text[e])) e++;
        ta.focus();
        ta.setSelectionRange(s, e);
    }
    function selectSentence() {
        var ta = activeField();
        if (!ta) return;
        var text = ta.value;
        var pos = ta.selectionStart;
        var pStart = text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
        var pEnd = text.indexOf('\n', pos);
        if (pEnd === -1) pEnd = text.length;
        var para = text.slice(pStart, pEnd);
        var rel = Math.max(0, Math.min(para.length, pos - pStart));
        if (rel === para.length && rel > 0) rel--;
        var isTerm = function (ch) { return ch === '.' || ch === '!' || ch === '?' || ch === '…'; };
        var s = rel;
        while (s > 0 && !isTerm(para[s - 1])) s--;
        while (s < para.length && /\s/.test(para[s])) s++;
        var e = rel;
        while (e < para.length && !isTerm(para[e])) e++;
        while (e < para.length && isTerm(para[e])) e++;
        if (e <= s) { s = 0; e = para.length; }
        ta.focus();
        ta.setSelectionRange(pStart + s, pStart + e);
    }
    function selectParagraph() {
        var ta = activeField();
        if (!ta) return;
        var text = ta.value;
        var pos = ta.selectionStart;
        var s = text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
        var e = text.indexOf('\n', pos);
        if (e === -1) e = text.length;
        ta.focus();
        ta.setSelectionRange(s, e);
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
        add('↶', tr('undoTooltip', 'Undo (Ctrl+Z)'), 'is-undo', doUndo);
        add('↷', tr('redoTooltip', 'Redo (Ctrl+Shift+Z)'), 'is-redo', doRedo);
        add('B', tr('boldTooltip', 'Bold text'), 'is-bold', function () { toggleFormat(1); });
        add('I', tr('italicTooltip', 'Italic text'), 'is-italic', function () { toggleFormat(2); });
        add('U', tr('underlineTooltip', 'Underline text'), 'is-underline', function () { toggleFormat(3); });
        add('S', tr('strikeTooltip', 'Strikethrough text'), 'is-strike', function () { toggleFormat(7); });
        bulletBtn.style.display = 'flex';
        numberedBtn.style.display = 'flex';
        editToolbar.appendChild(bulletBtn);
        editToolbar.appendChild(numberedBtn);
        add('←', tr('lineStartTooltip', 'One character left · Ctrl/hold: line start'), 'is-caret-left',
            function (e) { moveCaret(-1, !!(e.ctrlKey || e.metaKey)); },
            function () { moveCaret(-1, true); });
        add('→', tr('lineEndTooltip', 'One character right · Ctrl/hold: line end'), 'is-caret-right',
            function (e) { moveCaret(1, !!(e.ctrlKey || e.metaKey)); },
            function () { moveCaret(1, true); });
        add('▦', tr('tableAlignTooltip', 'Align table'), 'is-table',
            function (e) { alignTable(!!(e.ctrlKey || e.metaKey)); },
            function () { alignTable(true); });
        headerToolbar.appendChild(editToolbar);
        extraToolbar = document.createElement('div');
        extraToolbar.className = 'smart-extra-toolbar';
        extraToolbar.style.gridColumn = '1 / -1';
        extraToolbar.style.gridRow = '3';
        extraToolbar.style.minWidth = '0';
        extraToolbar.setAttribute('aria-label', 'Допълнителни инструменти');
        var wordSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="6" y1="8" x2="6" y2="16"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="18" y1="8" x2="18" y2="16"/></svg>';
        var sentSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="8" x2="3" y2="16"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="21" y1="8" x2="21" y2="16"/></svg>';
        var paraSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="15" y2="15"/></svg>';
        var addExtra = function (svg, title, cls, action) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'modal-edit-toolbar-btn modal-header-btn ' + (cls || '');
            b.innerHTML = svg;
            b.title = title;
            b.addEventListener('mousedown', function (e) { e.preventDefault(); });
            b.addEventListener('click', function (e) { e.preventDefault(); action(e); });
            extraToolbar.appendChild(b);
            return b;
        };
        addExtra(wordSvg, 'Маркирай дума', 'is-select-word', selectWord);
        addExtra(sentSvg, 'Маркирай изречение', 'is-select-sentence', selectSentence);
        addExtra(paraSvg, 'Маркирай параграф', 'is-select-paragraph', selectParagraph);
        var popupSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
        var attachNoteSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>';
        addExtra(popupSvg, 'Прикачи popup към маркирания текст', 'is-attach-popup', attachPopupToSelection);
        addExtra(attachNoteSvg, 'Прикачи бележка към маркирания текст', 'is-attach-note', function () {
            toast('Прикачване на бележка (в разработка).');
        });
        headerToolbar.appendChild(extraToolbar);
        box.classList.add('has-edit-toolbar');
        updateUndoButtons();
        var updateToolbarOverflow = function () {
            if (editToolbar) editToolbar.classList.toggle('is-scrollable', editToolbar.scrollWidth > editToolbar.clientWidth + 1);
            if (extraToolbar) extraToolbar.classList.toggle('is-scrollable', extraToolbar.scrollWidth > extraToolbar.clientWidth + 1);
            if (headerToolbar && box) box.style.setProperty('--nw-header-h', headerToolbar.offsetHeight + 'px');
        };
        requestAnimationFrame(updateToolbarOverflow);
        if (typeof ResizeObserver === 'function') {
            var ro = new ResizeObserver(updateToolbarOverflow);
            ro.observe(editToolbar);
            ro.observe(extraToolbar);
            editToolbar._overflowObserver = ro;
        }
    }
    function removeEditToolbar() {
        if (extraToolbar) {
            extraToolbar.remove();
            extraToolbar = null;
        }
        if (!editToolbar) return;
        if (editToolbar._overflowObserver) {
            editToolbar._overflowObserver.disconnect();
            editToolbar._overflowObserver = null;
        }
        headerButtons.appendChild(bulletBtn);
        headerButtons.appendChild(numberedBtn);
        bulletBtn.style.display = 'none';
        numberedBtn.style.display = 'none';
        editToolbar.remove();
        editToolbar = null;
        box.classList.remove('has-edit-toolbar');
        box.style.removeProperty('--nw-header-h');
    }

    function showView() {
        previewing = false;
        setEditUi(false);
        editState = null;
        if (bridge) {
            bodyEl.innerHTML = bridge.renderHtml(currentNote);
            if (bridge.renderAttachments && isRealNote()) {
                bridge.renderAttachments(bodyEl, currentNote.id, currentNote.gdid, false);
            }
        }
        else bodyEl.textContent = String(currentNote.notetxt || '').replace('|', '\n');
    }

    function toggleCheckboxAt(text, cbIndex, wantChecked) {
        var re = /(^|\n)([ \t]*(?:[-*+•]\s+)?)\[([ xX]?)\](?=\s)/g;
        var count = 0, out = String(text || ''), m;
        while ((m = re.exec(out)) !== null) {
            if (count === cbIndex) {
                var mark = wantChecked ? '[x]' : '[ ]';
                var start = m.index + m[1].length + m[2].length;
                var oldLen = 2 + m[3].length;
                return out.slice(0, start) + mark + out.slice(start + oldLen);
            }
            count++;
        }
        return null;
    }
    bodyEl.addEventListener('change', async function (e) {
        var cb = e.target;
        if (!cb || !cb.classList || !cb.classList.contains('nmd-cb') || !currentNote) return;
        var cbs = Array.prototype.slice.call(bodyEl.querySelectorAll('input.nmd-cb'));
        var idx = parseInt(cb.dataset.cb, 10);
        if (isNaN(idx)) idx = cbs.indexOf(cb);
        if (idx < 0) return;
        if (previewing) {
            var nextDraft = toggleCheckboxAt(draftBody, idx, cb.checked);
            if (nextDraft !== null) draftBody = nextDraft;
            return;
        }
        if (editing) return;
        var updated = toggleCheckboxAt(currentNote.notetxt, idx, cb.checked);
        if (updated === null) return;
        currentNote.notetxt = updated;
        currentNote.datemod = Date.now();
        if (isRealNote() && bridge) {
            var res = await bridge.save(currentNote.gdid, currentNote.id, {
                notetxt: currentNote.notetxt,
                text_span: currentNote.text_span || '',
                title_span: currentNote.title_span || '',
                color: currentNote.color,
                openedDatemod: openedDatemod
            });
            if (res && res.conflict) {
                var ok = await confirmBox('Бележката е променена на друго място, откакто е отворена. Да се презапише с твоя вариант?');
                if (!ok) { showView(); return; }
                await bridge.save(currentNote.gdid, currentNote.id, {
                    notetxt: currentNote.notetxt,
                    text_span: currentNote.text_span || '',
                    title_span: currentNote.title_span || '',
                    color: currentNote.color,
                    force: true
                });
            }
            var refreshedCb = bridge.getNote(currentNote.gdid, currentNote.id);
            if (refreshedCb) currentNote = refreshedCb;
            openedDatemod = currentNote.datemod;
        } else {
            storeTestNote();
        }
    });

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
            var classes = [], css = [], deco = [], italic = false, pid = '';
            active.forEach(function (f) {
                if (f.type === 1) classes.push('nmd-b');
                else if (f.type === 2) italic = true;
                else if (f.type === 3) deco.push('underline');
                else if (f.type === 7) deco.push('line-through');
                else if (f.type === 4) css.push('color:' + colorIntCss(f.paramint));
                else if (f.type === 5) css.push('background-color:' + colorIntCss(f.paramint));
                else if (f.type === 6 && f.paramfloat > 1) classes.push('nmd-h');
                else if (f.type === 6 && f.paramfloat > 0 && f.paramfloat < 1) classes.push('nmd-small');
                else if (f.type === 8 && f.pid) { classes.push('smart-popup-span'); pid = f.pid; }
            });
            if (deco.length) css.push('text-decoration-line:' + Array.from(new Set(deco)).join(' '));
            var open = (classes.length || css.length || pid)
                ? '<span' + (classes.length ? ' class="' + classes.join(' ') + '"' : '') +
                  (pid ? ' data-pid="' + escapeHtml(String(pid)) + '"' : '') +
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
        field.addEventListener('mousemove', function (e) {
            var popups = (currentNote && currentNote.uiState && currentNote.uiState.popups) ? currentNote.uiState.popups : null;
            if (!popups) { field.style.cursor = ''; hideHoverTooltip(); return; }
            var spans = bd.querySelectorAll('.smart-popup-span[data-pid]');
            var hit = null, hitRect = null;
            for (var i = 0; i < spans.length; i++) {
                var rects = spans[i].getClientRects();
                for (var r = 0; r < rects.length; r++) {
                    var rc = rects[r];
                    if (e.clientX >= rc.left && e.clientX <= rc.right && e.clientY >= rc.top && e.clientY <= rc.bottom) {
                        hit = spans[i];
                        hitRect = rc;
                        break;
                    }
                }
                if (hit) break;
            }
            if (hit && popups[hit.dataset.pid]) {
                field.style.cursor = 'help';
                hoverTooltip.textContent = popups[hit.dataset.pid];
                hoverTooltip.style.display = 'block';
                positionHoverTooltip(e.clientX, hitRect);
            } else {
                field.style.cursor = '';
                hideHoverTooltip();
            }
        });
        field.addEventListener('mouseleave', function () {
            field.style.cursor = '';
            hideHoverTooltip();
        });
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
        if (!w) {
            try { w = parseFloat(localStorage.getItem('modalWidth') || '') || 0; } catch (e) { w = 0; }
        }
        if (w > 0) {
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
        applyNoteBg(noteBgCss());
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
        applyNoteBg(noteBgCss());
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
            color: currentNote ? currentNote.color : '',
            uiState: currentNote ? currentNote.uiState : null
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
    window.smartCanClose = function () {
        if (!modal.classList.contains('visible')) return Promise.resolve(true);
        return checkUnsaved();
    };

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
        if (bridge && bridge.renderAttachments && isRealNote()) {
            bridge.renderAttachments(bodyEl, currentNote.id, currentNote.gdid, true);
        }
        editStartTitle = editState.hasTitle ? editState.title : '';
        editStartBody = editState.body;
        editStartState = '';
        var editStartTimer = setTimeout(function () { editStartState = currentEditState(); }, 0);
        startEdit._cancelStartTimer = function () { clearTimeout(editStartTimer); };
        previewing = false;
        undoStack = []; redoStack = []; stickyFormats = {}; stickyColors = {}; lastEditSnapshot = null;
        setEditUi(true);
        buildEditToolbar();
        [titleField(), ta].forEach(function (f) {
            if (!f) return;
            f.dataset.lastVal = f.value;
            f._prevSel = { start: f.selectionStart || 0, end: f.selectionEnd || 0 };
            var saveSel = function () {
                f._prevSel = { start: f.selectionStart || 0, end: f.selectionEnd || 0 };
            };
            ['beforeinput', 'keydown', 'mousedown', 'mouseup', 'select', 'focus'].forEach(function (evName) {
                f.addEventListener(evName, saveSel);
            });
            f.addEventListener('input', function () {
                var key = f.id === 'smart-edit-title' ? 'titleFormats' : 'bodyFormats';
                var text = f.value;
                var lastVal = f.dataset.lastVal !== undefined ? f.dataset.lastVal : text;
                var prevSel = f._prevSel || { start: f.selectionStart, end: f.selectionStart };
                var pos = f.selectionStart;
                var formats = editState[key] || [];
                var removed = Math.max(0, prevSel.end - prevSel.start);
                var insertedLen = text.length - (lastVal.length - removed);
                if (removed > 0 && insertedLen >= 0) {
                    var delStart = prevSel.start, delEnd = prevSel.end;
                    formats.forEach(function (fm) {
                        if (fm.start >= delEnd) fm.start -= removed;
                        else if (fm.start > delStart) fm.start = delStart;
                        if (fm.end >= delEnd) fm.end -= removed;
                        else if (fm.end > delStart) fm.end = delStart;
                    });
                    formats = formats.filter(function (fm) { return fm.end > fm.start; });
                    if (insertedLen > 0) {
                        var insAt = delStart, insText = text.substr(insAt, insertedLen);
                        formats.forEach(function (fm) {
                            if (fm.type === 6 && insAt >= fm.start && insAt <= fm.end) {
                                if (insText.indexOf('\n') === -1) fm.end += insertedLen;
                                else if (insAt === fm.start) { fm.start += insertedLen; fm.end += insertedLen; }
                                else fm.end = insAt;
                                return;
                            }
                            if (insAt <= fm.start) { fm.start += insertedLen; fm.end += insertedLen; }
                            else if (insAt < fm.end) { fm.end += insertedLen; }
                        });
                        Object.keys(stickyFormats).forEach(function (type) {
                            if (stickyFormats[type] && bridge) {
                                formats = bridge.addFormatRange(formats, insAt, insAt + insertedLen, Number(type));
                            }
                        });
                        Object.keys(stickyColors).forEach(function (type) {
                            var val = stickyColors[type];
                            if (val !== undefined && bridge) {
                                var tNum = Number(type);
                                formats = val === null
                                    ? bridge.removeColorRange(formats, insAt, insAt + insertedLen, tNum)
                                    : bridge.addColorRange(formats, insAt, insAt + insertedLen, tNum, val);
                            }
                        });
                    }
                } else {
                    var diff = text.length - lastVal.length;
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
                        Object.keys(stickyColors).forEach(function (type) {
                            var val = stickyColors[type];
                            if (val !== undefined && bridge) {
                                var tNum = Number(type);
                                formats = val === null
                                    ? bridge.removeColorRange(formats, P, P + L, tNum)
                                    : bridge.addColorRange(formats, P, P + L, tNum, val);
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
                }
                f._prevSel = { start: pos, end: f.selectionEnd || pos };
                editState[key] = formats;
                f.dataset.lastVal = text;
                if (f === bodyField() && diff === 1 && text[pos - 1] === '\n') {
                    handleListEnter(f, pos);
                }
                applyClearMarkersLive(f, key);
                refreshBackdrops();
                if (searchBar && searchBar.style.display !== 'none' && searchInput.value.trim().length >= 2) performSearch();
                clearTimeout(undoTimer);
                undoTimer = setTimeout(function () { pushUndoSnapshot(); }, 800);
            });
            f.addEventListener('keydown', function (e) {
                if (!(e.ctrlKey || e.metaKey)) return;
                var k = e.key.toLowerCase();
                var code = e.code;
                if (k === 'z' || code === 'KeyZ' || k === 'y' || code === 'KeyY') {
                    if (k === 'y' || code === 'KeyY' || e.shiftKey) {
                        if (redoStack.length) { e.preventDefault(); doRedo(); }
                    } else if (undoStack.length) { e.preventDefault(); doUndo(); }
                } else if (k === 'b' || code === 'KeyB') {
                    e.preventDefault(); e.stopPropagation(); toggleFormat(1);
                } else if (k === 'i' || code === 'KeyI') {
                    e.preventDefault(); e.stopPropagation(); toggleFormat(2);
                } else if (k === 'u' || code === 'KeyU') {
                    e.preventDefault(); e.stopPropagation(); toggleFormat(3);
                } else if (k === 'd' || code === 'KeyD') {
                    e.preventDefault(); e.stopPropagation(); toggleFormat(7);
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
        if (editState && Array.isArray(editState.maskedLinks) && editState.maskedLinks.length > 0) {
            var combined = titleVal + '\n' + bodyVal;
            var missing = [];
            for (var li = 0; li < editState.maskedLinks.length; li++) {
                if (combined.indexOf('{#L' + li + '#}') === -1) missing.push('{#L' + li + '#}');
            }
            if (missing.length > 0) {
                var okLink = await confirmBox('Изтрит е маркер за линк (' + missing.join(', ') + '). Връзката ще бъде премахната при записа. Да се запише ли?');
                if (!okLink) return;
            }
        }
        var data = bridge
            ? bridge.fromEdit(editState, titleVal, bodyVal)
            : { notetxt: bodyVal, text_span: '', title_span: '' };
        if (isRealNote()) {
            var res = await bridge.save(currentNote.gdid, currentNote.id, {
                notetxt: data.notetxt, text_span: data.text_span, title_span: data.title_span,
                color: currentNote.color, uiState: currentNote.uiState, openedDatemod: openedDatemod
            });
            if (res && res.conflict) {
                var ok = await confirmBox('Бележката е променена на друго място, откакто е отворена. Да се презапише с твоя вариант?');
                if (!ok) { toast('Записът е отменен.'); return; }
                res = await bridge.save(currentNote.gdid, currentNote.id, {
                    notetxt: data.notetxt, text_span: data.text_span, title_span: data.title_span,
                    color: currentNote.color, uiState: currentNote.uiState, force: true
                });
            }
            if (!res) {
                alertBox('Грешка при запис на бележката.');
                return;
            }
            var refreshed = bridge.getNote(currentNote.gdid, currentNote.id);
            if (refreshed) currentNote = refreshed;
            openedDatemod = currentNote.datemod || Date.now();
            previewing = false;
            toast('Бележката е записана.');
        } else {
            currentNote.notetxt = data.notetxt;
            currentNote.text_span = data.text_span;
            currentNote.title_span = data.title_span;
            currentNote.datemod = Date.now();
            previewing = false;
            storeTestNote();
            toast('Записано в тестовата бележка.');
        }
        if (localStorage.getItem('closeAfterSave') === 'true') {
            setEditUi(false);
            modal.classList.remove('visible');
            modal.classList.remove('smart-expanded');
            currentNote = null;
        } else {
            showView();
        }
    }

    function matchListLine(line) {
        var custom = (localStorage.getItem('mdBullet') || '-').trim() || '-';
        var esc = custom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var m = line.match(new RegExp('^(\\s*)(?:(-|\\*|•|\\+|' + esc + ')|(\\d+)\\.)\\s'));
        if (!m) return null;
        return { indent: m[1] || '', bullet: m[2] || null, number: m[3] ? parseInt(m[3], 10) : null, prefixLen: m[0].length };
    }
    function replaceFieldRange(f, start, end, str, newCaret) {
        var key = f.id === 'smart-edit-title' ? 'titleFormats' : 'bodyFormats';
        var oldLen = end - start;
        var newLen = str.length;
        var delta = newLen - oldLen;
        var formats = (editState && editState[key]) ? editState[key] : [];
        formats.forEach(function (fm) {
            if (fm.start >= end) fm.start += delta;
            else if (fm.start > start) fm.start = start + newLen;
            if (fm.end >= end) fm.end += delta;
            else if (fm.end > start) fm.end = start;
        });
        if (editState) editState[key] = formats.filter(function (fm) { return fm.end > fm.start; });
        f.value = f.value.slice(0, start) + str + f.value.slice(end);
        f.dataset.lastVal = f.value;
        var c = newCaret !== undefined ? newCaret : start + newLen;
        f.setSelectionRange(c, c);
    }
    function handleListEnter(f, caret) {
        var text = f.value;
        if (text[caret - 1] !== '\n') return;
        var prevStart = text.lastIndexOf('\n', caret - 2) + 1;
        var prevLine = text.slice(prevStart, caret - 1);
        var m = matchListLine(prevLine);
        if (!m) return;
        var curEnd = text.indexOf('\n', caret);
        if (curEnd === -1) curEnd = text.length;
        if (matchListLine(text.slice(caret, curEnd))) return;
        if (prevLine.length === m.prefixLen) {
            replaceFieldRange(f, prevStart, caret, '', prevStart);
            return;
        }
        var marker = m.number === null ? (m.indent + m.bullet + ' ') : (m.indent + (m.number + 1) + '. ');
        replaceFieldRange(f, caret, caret, marker);
        if (m.number !== null) {
            var caretAfter = f.selectionStart;
            var expected = m.number + 2;
            var ls = f.value.indexOf('\n', caretAfter);
            while (ls !== -1) {
                ls += 1;
                var val = f.value;
                var le = val.indexOf('\n', ls);
                if (le === -1) le = val.length;
                var lm = matchListLine(val.slice(ls, le));
                if (!lm || lm.number === null || lm.indent !== m.indent) break;
                if (lm.number !== expected) {
                    var numStart = ls + lm.indent.length;
                    replaceFieldRange(f, numStart, numStart + String(lm.number).length, String(expected), caretAfter);
                }
                expected++;
                ls = f.value.indexOf('\n', ls);
            }
            f.setSelectionRange(caretAfter, caretAfter);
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
        var rowOffsets = [];
        var curOff = lineStart;
        lines.forEach(function (l) {
            rowOffsets.push({ start: curOff, line: l });
            curOff += l.length + 1;
        });
        var totalDelta = 0;
        for (var i = rowOffsets.length - 1; i >= 0; i--) {
            var item = rowOffsets[i];
            var pm = item.line.match(/^\s*([-*•]|\d+[.)])\s+/);
            var oldPrefLen = pm ? pm[0].length : 0;
            var newPref = allMarked ? '' : (kind === 'bullet' ? '- ' : (i + 1) + '. ');
            replaceFieldRange(ta, item.start, item.start + oldPrefLen, newPref);
            totalDelta += (newPref.length - oldPrefLen);
        }
        ta.focus();
        ta.setSelectionRange(lineStart, lineEnd + totalDelta);
        refreshBackdrops();
    }

    bulletBtn.addEventListener('mousedown', function (e) { e.preventDefault(); toggleList('bullet'); });
    numberedBtn.addEventListener('mousedown', function (e) { e.preventDefault(); toggleList('numbered'); });
    editBtn.addEventListener('click', startEdit);
    saveBtn.addEventListener('click', save);
    closeBtn.addEventListener('click', closeModal);
    expandBtn.addEventListener('click', function () { modal.classList.toggle('smart-expanded'); applySmartI18n(); });

    var copyIconSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="none" d="M0 0h24v24H0z" fill="none"/><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8v-2a2 2 0 0 0 -2 -2h-8a2 2 0 0 0 -2 2v8a2 2 0 0 0 2 2h2" /></svg>';
    copyBtn.innerHTML = copyIconSvg;
    copyBtn.addEventListener('click', function () {
        var sel = window.getSelection();
        var fallbackText = '';
        if (editing) {
            var tf = titleField(), bf = bodyField();
            var tv = previewing ? draftTitle : (tf ? tf.value : '');
            var bv = previewing ? draftBody : (bf ? bf.value : '');
            fallbackText = (tv ? tv + '|' + bv : bv).trim();
        } else {
            fallbackText = String(currentNote ? currentNote.notetxt : '').trim();
        }
        var text = (sel && sel.toString().trim() && bodyEl.contains(sel.anchorNode))
            ? sel.toString()
            : fallbackText;
        if (!text || !navigator.clipboard) return;
        navigator.clipboard.writeText(text).then(function () {
            copyBtn.innerHTML = '✓';
            setTimeout(function () { copyBtn.innerHTML = copyIconSvg; }, 3000);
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
    colorBtn.title = tr('changeColor', 'Change Color');
    colorBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="gray" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path></svg>';
    colorBtn.style.cssText = 'cursor:pointer;display:none;align-items:center;justify-content:center;opacity:0.7;';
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
    var COPIED_COLORS_KEY = 'copiedPaletteColors';
    function normHex(c) {
        if (!c) return '';
        var s = String(c).trim();
        if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
        if (/^#[0-9a-fA-F]{3}$/.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
        var m = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (m) return '#' + [m[1], m[2], m[3]].map(function (v) { return Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0'); }).join('').toUpperCase();
        return s.toUpperCase();
    }
    function intToHex(v) {
        return '#' + (v >>> 0).toString(16).slice(-6).toUpperCase();
    }
    function readCopiedColors() {
        try {
            var raw = localStorage.getItem(COPIED_COLORS_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    function getTextColorIntAt(type) {
        var t = colorTarget;
        if (!t || !t.field || !editState) return null;
        var key = (t.field === titleField()) ? 'titleFormats' : 'bodyFormats';
        var formats = editState[key] || [];
        if (t.start === t.end) {
            if (stickyColors[type] !== undefined) return stickyColors[type];
            var P = t.start;
            var f = formats.find(function (fm) { return fm.type === type && fm.start < P && fm.end >= P; });
            return f ? (f.paramint | 0) : null;
        }
        var S = Math.min(t.start, t.end);
        var f2 = formats.find(function (fm) { return fm.type === type && fm.start <= S && fm.end > S; });
        return f2 ? (f2.paramint | 0) : null;
    }
    function applyTextColorInt(type, colorInt) {
        var t = colorTarget;
        if (!t || !t.field || !editState) { toast('Цветът на текста се задава при редактиране.'); return; }
        if (t.start === t.end) {
            stickyColors[type] = colorInt;
            toast(colorInt === null ? 'Стандартният цвят е включен за писане.' : (type === 4 ? 'Цветът на текста е включен за писане.' : 'Фонът на текста е включен за писане.'));
            buildPalette();
            return;
        }
        pushUndo();
        var key = (t.field === titleField()) ? 'titleFormats' : 'bodyFormats';
        editState[key] = colorInt === null
            ? bridge.removeColorRange(editState[key], t.start, t.end, type)
            : bridge.addColorRange(editState[key], t.start, t.end, type, colorInt);
        syncBackdrops();
        buildPalette();
        toast(type === 4 ? 'Цвят на текста е зададен.' : 'Фон на текста е зададен.');
    }
    function applyTextColor(type, colorHex) {
        applyTextColorInt(type, colorHex === null ? null : bridge.hexToColorInt(colorHex));
    }
    function markSwatch(sw, on) {
        sw.style.border = on ? '2px solid #555' : '1px solid #ccc';
        sw.style.transform = on ? 'scale(1.1)' : '';
        sw.style.borderRadius = on ? '4px' : '50%';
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
    function customSwatch(onPick, initialHex) {
        var sw = document.createElement('div');
        sw.style.cssText = 'width:22px;height:22px;cursor:pointer;border-radius:50%;border:1px solid #ccc;' +
            'background:conic-gradient(red, yellow, lime, aqua, blue, magenta, red);box-sizing:border-box;position:relative;';
        sw.title = 'Произволен цвят';
        var input = document.createElement('input');
        input.type = 'color';
        if (initialHex && /^#[0-9A-F]{6}$/.test(initialHex)) input.value = initialHex;
        input.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;opacity:0;cursor:pointer;';
        input.addEventListener('input', function () { onPick(input.value.toUpperCase()); });
        sw.appendChild(input);
        sw._input = input;
        return sw;
    }
    function paletteSection(label, onBrush) {
        var row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:6px;margin:2px 0 0 0;';
        var lab = document.createElement('div');
        lab.textContent = label;
        lab.style.cssText = 'font-size:11px;color:#555;';
        var saved = readCopiedColors();
        var brush = document.createElement('div');
        brush.title = 'Приложи запомнения цвят';
        brush.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.37 2.63L14 7l-1.59-1.59a2 2 0 0 0-2.82 0L8 7l9 9 1.59-1.59a2 2 0 0 0 0-2.82L17 10l4.37-4.37a2.12 2.12 0 1 0-3-3z"/><path d="M9 8c-2 3-4 3.5-7 4l8 10c2-1 6-5 6-7"/><path d="M14.5 17.5L4.5 15"/></svg>';
        brush.style.cssText = 'width:18px;height:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#555;border-radius:4px;' +
            (saved ? 'opacity:0.85;' : 'opacity:0.35;pointer-events:none;');
        brush.addEventListener('mousedown', function (e) { e.preventDefault(); });
        brush.addEventListener('click', function (e) { e.stopPropagation(); if (onBrush) onBrush(); });
        row.appendChild(lab);
        row.appendChild(brush);
        var grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(8, 22px);gap:8px;margin-bottom:4px;';
        palette.appendChild(row);
        palette.appendChild(grid);
        return grid;
    }
    function buildPalette() {
        palette.innerHTML = '';
        var closeRow = document.createElement('div');
        closeRow.style.cssText = 'display:flex;justify-content:flex-end;align-items:center;gap:4px;';
        var saved = readCopiedColors();
        if (saved) {
            var previewBox = document.createElement('div');
            previewBox.style.cssText = 'display:flex;align-items:center;gap:3px;margin-right:2px;';
            var addSq = function (hex, titleText) {
                var sq = document.createElement('div');
                sq.style.cssText = 'width:14px;height:14px;border-radius:3px;border:1px solid #bbb;box-sizing:border-box;display:flex;align-items:center;justify-content:center;font-size:10px;line-height:1;color:#777;background:#fff;';
                if (hex) { sq.style.backgroundColor = hex; sq.title = titleText + ': ' + hex; }
                else { sq.textContent = '×'; sq.title = titleText + ': Стандартен цвят'; }
                previewBox.appendChild(sq);
            };
            addSq(saved.textColor !== null && saved.textColor !== undefined ? normHex(intToHex(saved.textColor)) : '', 'Цвят на текста');
            addSq(saved.textBg !== null && saved.textBg !== undefined ? normHex(intToHex(saved.textBg)) : '', 'Фон на текста');
            addSq(saved.noteBg || '', 'Фон на бележката');
            closeRow.appendChild(previewBox);
        }
        var copyColorsBtn = document.createElement('div');
        copyColorsBtn.id = 'color-palette-copy';
        copyColorsBtn.title = 'Копирай цветовете (текст, фон на текст, фон на бележка)';
        copyColorsBtn.style.cssText = 'width:20px;height:20px;cursor:pointer;border-radius:4px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:#666;';
        copyColorsBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
        copyColorsBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
        copyColorsBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            var payload = {
                textColor: getTextColorIntAt(4),
                textBg: getTextColorIntAt(5),
                noteBg: normHex(noteBgCss())
            };
            localStorage.setItem(COPIED_COLORS_KEY, JSON.stringify(payload));
            buildPalette();
        });
        var pc = document.createElement('div');
        pc.textContent = '✕';
        pc.title = 'Затвори';
        pc.style.cssText = 'width:20px;height:20px;cursor:pointer;border-radius:50%;display:flex;' +
            'align-items:center;justify-content:center;color:#777;font-size:14px;';
        pc.addEventListener('mousedown', function (e) { e.preventDefault(); });
        pc.addEventListener('click', function (e) { e.stopPropagation(); closePalette(); });
        closeRow.appendChild(copyColorsBtn);
        closeRow.appendChild(pc);
        palette.appendChild(closeRow);
        if (!bridge) {
            var msg = document.createElement('div');
            msg.textContent = 'Цветовете работят при отворен Smart от приложението.';
            msg.style.cssText = 'color:#555;font-size:13px;max-width:220px;';
            palette.appendChild(msg);
            return;
        }
        [[4, 'Цвят на текста', 'textColor'], [5, 'Фон на текста', 'textBg']].forEach(function (sec) {
            var curInt = getTextColorIntAt(sec[0]);
            var stdList = bridge.textColors();
            var foundStd = false;
            var grid = paletteSection(sec[1], function () {
                var s = readCopiedColors();
                if (!s) return;
                applyTextColorInt(sec[0], s[sec[2]] !== undefined ? s[sec[2]] : null);
            });
            stdList.forEach(function (c) {
                var on = curInt !== null && bridge.hexToColorInt(c) === curInt;
                if (on) foundStd = true;
                var sw = swatch(c, c, function () { applyTextColor(sec[0], c); });
                markSwatch(sw, on);
                grid.appendChild(sw);
            });
            var isCustom = curInt !== null && !foundStd;
            var curHex = isCustom ? normHex(intToHex(curInt)) : '';
            var cust = customSwatch(function (hex) { applyTextColor(sec[0], hex); }, curHex);
            var reset = swatch(isCustom ? curHex : '#fff', isCustom ? curHex : 'Стандартен цвят', function () {
                if (isCustom && cust._input) { cust._input.click(); return; }
                applyTextColor(sec[0], null);
            });
            if (!isCustom) {
                reset.textContent = '×';
                reset.style.color = '#777';
                reset.style.display = 'flex';
                reset.style.alignItems = 'center';
                reset.style.justifyContent = 'center';
            }
            markSwatch(reset, isCustom);
            grid.appendChild(reset);
            grid.appendChild(cust);
        });
        var curNoteHex = normHex(noteBgCss());
        var noteColors = bridge.noteColors();
        var stdNoteIdx = noteColors.findIndex(function (col) { return normHex(col) === curNoteHex; });
        var isCustomNote = stdNoteIdx === -1 && /^#[0-9A-F]{6}$/.test(curNoteHex);
        var lastNoteIdx = noteColors.length - 1;
        var noteGrid = paletteSection('Фон на бележката', function () {
            var s = readCopiedColors();
            if (!s || !s.noteBg || !currentNote) return;
            var hex = normHex(s.noteBg);
            var idx = noteColors.findIndex(function (col) { return normHex(col) === hex; });
            currentNote.color = idx !== -1 ? idx : (bridge.hexToColorInt ? bridge.hexToColorInt(hex) : hex);
            applyNoteBg(hex);
            buildPalette();
        });
        var noteCust = customSwatch(function (hex) {
            if (!currentNote) return;
            currentNote.color = bridge.hexToColorInt ? bridge.hexToColorInt(hex) : hex;
            applyNoteBg(hex);
            buildPalette();
        }, isCustomNote ? curNoteHex : '');
        noteColors.forEach(function (c, idx) {
            var isSlot = idx === lastNoteIdx && isCustomNote;
            var bg = isSlot ? curNoteHex : c;
            var on = isSlot || idx === stdNoteIdx;
            var sw = swatch(bg, bg, function () {
                if (isSlot && noteCust._input) { noteCust._input.click(); return; }
                if (!currentNote) return;
                currentNote.color = idx;
                applyNoteBg(c);
                palette.style.display = 'none';
            });
            markSwatch(sw, on);
            noteGrid.appendChild(sw);
        });
        noteGrid.appendChild(noteCust);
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
    function promptPopupBox(initialText) {
        return new Promise(function (resolve) {
            var wrap = document.getElementById('smart-popup-prompt');
            var inp = document.getElementById('smart-popup-input');
            var saveBtnP = document.getElementById('smart-popup-save');
            var cancelBtnP = document.getElementById('smart-popup-cancel');
            inp.value = initialText || '';
            wrap.style.display = 'flex';
            inp.focus();
            var done = function (val) {
                wrap.style.display = 'none';
                saveBtnP.onclick = null;
                cancelBtnP.onclick = null;
                resolve(val);
            };
            saveBtnP.onclick = function () { done(inp.value.trim()); };
            cancelBtnP.onclick = function () { done(null); };
        });
    }
    async function attachPopupToSelection() {
        var ta = activeField();
        if (!ta || !editState || !currentNote) return;
        var start = ta.selectionStart, end = ta.selectionEnd;
        if (start === end) { toast('Маркирай текст първо.'); return; }
        var key = ta.id === 'smart-edit-title' ? 'titleFormats' : 'bodyFormats';
        var formats = editState[key] || [];
        var existing = formats.find(function (f) { return f.type === 8 && f.start < end && f.end > start; });
        var popups = (currentNote.uiState && currentNote.uiState.popups) ? currentNote.uiState.popups : {};
        var initTxt = (existing && existing.pid && popups[existing.pid]) ? popups[existing.pid] : '';
        var val = await promptPopupBox(initTxt);
        if (val === null) return;
        pushUndo();
        formats = formats.filter(function (f) { return !(f.type === 8 && f.start < end && f.end > start); });
        if (val) {
            if (!currentNote.uiState || typeof currentNote.uiState !== 'object') currentNote.uiState = {};
            if (!currentNote.uiState.popups || typeof currentNote.uiState.popups !== 'object') currentNote.uiState.popups = {};
            var pid = (existing && existing.pid) ? existing.pid : ('p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5));
            currentNote.uiState.popups[pid] = val;
            formats.push({ start: start, end: end, type: 8, pid: pid });
            toast('Popup подсказката е прикачена.');
        } else {
            if (existing && existing.pid && currentNote.uiState && currentNote.uiState.popups) {
                delete currentNote.uiState.popups[existing.pid];
            }
            toast('Popup подсказката е премахната.');
        }
        editState[key] = formats;
        refreshBackdrops();
        ta.focus();
        ta.setSelectionRange(start, end);
    }
    var hoverViewBtn = document.getElementById('smart-hover-view-btn');
    var hoverModal = document.getElementById('smart-hover-modal');
    var hoverBody = document.getElementById('smart-hover-body');
    var hoverClose = document.getElementById('smart-hover-close');
    var hoverTooltip = document.getElementById('smart-hover-tooltip');
    var activeHoverPopups = {};
    function hideHoverTooltip() {
        if (hoverTooltip) hoverTooltip.style.display = 'none';
    }
    function positionHoverTooltip(x, anchorRect) {
        if (!hoverTooltip) return;
        var w = hoverTooltip.offsetWidth || 200;
        var h = hoverTooltip.offsetHeight || 60;
        var left = Math.max(8, Math.min((x || (anchorRect ? anchorRect.left : 0)) - w / 2, window.innerWidth - w - 8));
        var top;
        if (anchorRect) {
            top = (anchorRect.top - h - 8 >= 8) ? (anchorRect.top - h - 8) : Math.min(window.innerHeight - h - 8, anchorRect.bottom + 8);
        } else {
            top = Math.max(8, (x ? 0 : 8));
        }
        hoverTooltip.style.left = left + 'px';
        hoverTooltip.style.top = top + 'px';
    }
    function getHoveredRect(sp, clientX, clientY) {
        var rects = sp.getClientRects();
        for (var i = 0; i < rects.length; i++) {
            var rc = rects[i];
            if (clientX >= rc.left && clientX <= rc.right && clientY >= rc.top && clientY <= rc.bottom) return rc;
        }
        return rects[0] || sp.getBoundingClientRect();
    }
    if (hoverBody) {
        hoverBody.addEventListener('mouseover', function (e) {
            var sp = e.target && e.target.closest ? e.target.closest('.smart-popup-span[data-pid]') : null;
            if (!sp) return;
            var txt = activeHoverPopups[sp.dataset.pid];
            if (!txt) return;
            hoverTooltip.textContent = txt;
            hoverTooltip.style.display = 'block';
            positionHoverTooltip(e.clientX, getHoveredRect(sp, e.clientX, e.clientY));
        });
        hoverBody.addEventListener('mousemove', function (e) {
            if (hoverTooltip.style.display !== 'block') return;
            var sp = e.target && e.target.closest ? e.target.closest('.smart-popup-span[data-pid]') : null;
            if (!sp) return;
            positionHoverTooltip(e.clientX, getHoveredRect(sp, e.clientX, e.clientY));
        });
        hoverBody.addEventListener('mouseout', function (e) {
            var sp = e.target && e.target.closest ? e.target.closest('.smart-popup-span[data-pid]') : null;
            if (sp) hideHoverTooltip();
        });
        hoverBody.addEventListener('click', function (e) {
            var sp = e.target && e.target.closest ? e.target.closest('.smart-popup-span[data-pid]') : null;
            if (!sp) { hideHoverTooltip(); return; }
            var txt = activeHoverPopups[sp.dataset.pid];
            if (!txt) return;
            hoverTooltip.textContent = txt;
            hoverTooltip.style.display = 'block';
            var r = sp.getBoundingClientRect();
            positionHoverTooltip(r.left + r.width / 2, r);
        });
    }
    if (hoverClose) {
        hoverClose.addEventListener('click', function () {
            hideHoverTooltip();
            hoverModal.style.display = 'none';
        });
    }
    if (hoverModal) {
        hoverModal.addEventListener('click', function (e) {
            if (e.target === hoverModal) {
                hideHoverTooltip();
                hoverModal.style.display = 'none';
            }
        });
    }
    if (hoverViewBtn) {
        hoverViewBtn.addEventListener('click', function () {
            if (!currentNote) return;
            activeHoverPopups = (currentNote.uiState && currentNote.uiState.popups) ? currentNote.uiState.popups : {};
            var hoverBox = hoverModal.querySelector('.hover-box');
            if (hoverBox) {
                var bg = noteBgCss();
                if (bg) {
                    hoverBox.style.backgroundColor = bg;
                    hoverBox.style.backgroundImage = 'none';
                } else {
                    hoverBox.style.backgroundColor = '';
                    hoverBox.style.backgroundImage = '';
                }
                hoverBox.style.width = box.style.width || '';
                hoverBox.style.maxWidth = box.style.maxWidth || '';
                hoverBox.style.height = box.style.height || '';
                hoverBox.style.maxHeight = box.style.maxHeight || '';
                hoverBox.classList.toggle('smart-expanded', modal.classList.contains('smart-expanded'));
            }
            var hoverTitleBar = hoverModal.querySelector('.hover-head span');
            if (hoverTitleBar) hoverTitleBar.textContent = '';
            var titleText = '', bodyText = '', tFmts = [], bFmts = [];
            if (editing && editState) {
                var tf = titleField(), bf = bodyField();
                titleText = previewing ? draftTitle : (tf ? tf.value : '');
                bodyText = previewing ? draftBody : (bf ? bf.value : '');
                tFmts = editState.titleFormats || [];
                bFmts = editState.bodyFormats || [];
            } else {
                var raw = String(currentNote.notetxt || '');
                var pipe = bridge && bridge.pipeIndex ? bridge.pipeIndex(raw) : raw.indexOf('|');
                if (pipe !== -1) {
                    titleText = raw.substring(0, pipe);
                    bodyText = raw.substring(pipe + 1);
                    tFmts = bridge && bridge.parseFormats ? bridge.parseFormats(currentNote.title_span) : [];
                    var shifted = bridge && bridge.shiftFormatsToBody ? bridge.shiftFormatsToBody(currentNote.text_span || '', pipe + 1, bodyText.length) : (currentNote.text_span || '');
                    bFmts = bridge && bridge.parseFormats ? bridge.parseFormats(shifted) : [];
                } else {
                    bodyText = raw;
                    bFmts = bridge && bridge.parseFormats ? bridge.parseFormats(currentNote.text_span) : [];
                }
            }
            var html = '';
            if (titleText) {
                html += '<div class="hover-title">' + backdropHtml(titleText, tFmts) + '</div>';
            }
            html += '<div>' + backdropHtml(bodyText, bFmts) + '</div>';
            hoverBody.innerHTML = html;
            hoverModal.style.display = 'flex';
        });
    }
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
            if (bridge && bridge.renderAttachments && isRealNote()) {
                bridge.renderAttachments(bodyEl, currentNote.id, currentNote.gdid, false);
            }
            if (!bridge) bodyEl.textContent = data.notetxt;
            previewing = true;
            toast('Преглед — натисни окото пак за връщане към редактиране.');
        } else {
            previewing = false;
            var keepTitle = draftTitle, keepBody = draftBody;
            var keepTitleFormats = editState ? editState.titleFormats : [];
            var keepBodyFormats = editState ? editState.bodyFormats : [];
            var keepUndo = undoStack.slice(), keepRedo = redoStack.slice();
            var keepStartState = editStartState;
            var keepStickyFmt = stickyFormats, keepStickyCol = stickyColors;
            startEdit();
            if (startEdit._cancelStartTimer) startEdit._cancelStartTimer();
            editStartState = keepStartState;
            undoStack = keepUndo; redoStack = keepRedo;
            stickyFormats = keepStickyFmt; stickyColors = keepStickyCol;
            updateUndoButtons();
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
        if (editing) refreshBackdrops();
        else if (currentNote) showView();
    }
    function paintSearchMarks() {
        searchMarks.forEach(function (m, i) {
            m.style.backgroundColor = i === searchIdx ? '#ff9900' : '#ffff00';
            m.style.boxShadow = i === searchIdx ? '0 0 5px rgba(0,0,0,0.3)' : 'none';
        });
        if (searchMarks[searchIdx]) {
            if (editing) {
                var bd = searchMarks[searchIdx].closest('.smart-edit-backdrop');
                var ta = bd ? bd.parentNode.querySelector('textarea') : null;
                if (ta) {
                    var offsetTop = searchMarks[searchIdx].offsetTop;
                    var targetScroll = Math.max(0, offsetTop - ta.clientHeight / 2);
                    ta.scrollTop = targetScroll;
                    bd.scrollTop = targetScroll;
                }
            } else {
                searchMarks[searchIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }
    function highlightNodesIn(root, regex) {
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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
    }
    function performSearch() {
        var q = searchInput.value.trim();
        if (editing) refreshBackdrops();
        else if (currentNote) showView();
        searchMarks = [];
        searchIdx = -1;
        if (q.length < 2) return;
        var regex = new RegExp('(' + q.replace(/[-\\/\\\\^$*+?.()|[\\]{}]/g, '\\$&') + ')', 'gi');
        if (editing) {
            box.querySelectorAll('.smart-edit-backdrop').forEach(function (bd) {
                highlightNodesIn(bd, regex);
            });
        } else {
            highlightNodesIn(bodyEl, regex);
        }
        if (searchMarks.length) {
            searchIdx = 0;
            paintSearchMarks();
        }
    }
    searchBtn.addEventListener('click', function () {
        var show = searchBar.style.display === 'none';
        searchBar.style.display = show ? 'flex' : 'none';
        if (show) { searchInput.focus(); performSearch(); }
        else clearSearchMarks();
    });
    searchInput.addEventListener('input', performSearch);
    searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            document.getElementById('smart-search-next').click();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            searchBar.style.display = 'none';
            clearSearchMarks();
        }
    });
    document.getElementById('smart-search-close').addEventListener('click', function () {
        searchBar.style.display = 'none';
        clearSearchMarks();
    });
    document.getElementById('smart-search-next').addEventListener('click', function () {
        if (searchMarks.length) {
            searchIdx = (searchIdx + 1) % searchMarks.length;
            paintSearchMarks();
            return;
        }
        var ta = bodyField();
        var q = searchInput.value;
        if (editing && ta && q) {
            var from = ta.selectionEnd || 0;
            var idx = ta.value.toLowerCase().indexOf(q.toLowerCase(), from);
            if (idx === -1) idx = ta.value.toLowerCase().indexOf(q.toLowerCase());
            if (idx === -1) { toast('Няма съвпадение.'); return; }
            ta.focus();
            ta.setSelectionRange(idx, idx + q.length);
        }
    });
    // --- Resize дръжка на модала ---
    var resizeHandle = box.querySelector('.modal-resize-handle');
    if (resizeHandle) {
        var startResize = function (clientX, clientY) {
            var rect = box.getBoundingClientRect();
            var startW = rect.width;
            var startH = rect.height;
            var onMove = function (moveX, moveY) {
                var newW = Math.max(260, Math.min(window.innerWidth - 16, startW + (moveX - clientX)));
                var newH = Math.max(220, Math.min(window.innerHeight - 16, startH + (moveY - clientY)));
                box.style.width = Math.round(newW) + 'px';
                box.style.maxWidth = Math.round(newW) + 'px';
                box.style.height = Math.round(newH) + 'px';
                box.style.maxHeight = Math.round(newH) + 'px';
                if (editing) syncBackdrops();
            };
            var onMouseMove = function (ev) { onMove(ev.clientX, ev.clientY); };
            var onTouchMove = function (ev) {
                if (ev.touches && ev.touches[0]) {
                    ev.preventDefault();
                    onMove(ev.touches[0].clientX, ev.touches[0].clientY);
                }
            };
            var stopResize = function () {
                document.removeEventListener('mousemove', onMouseMove);
                document.removeEventListener('mouseup', stopResize);
                document.removeEventListener('touchmove', onTouchMove);
                document.removeEventListener('touchend', stopResize);
            };
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', stopResize);
            document.addEventListener('touchmove', onTouchMove, { passive: false });
            document.addEventListener('touchend', stopResize);
        };
        resizeHandle.addEventListener('mousedown', function (e) {
            e.preventDefault();
            e.stopPropagation();
            startResize(e.clientX, e.clientY);
        });
        resizeHandle.addEventListener('touchstart', function (e) {
            if (!e.touches || !e.touches[0]) return;
            e.preventDefault();
            e.stopPropagation();
            startResize(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: false });
    }

    // При отворена клавиатура модалът се вдига горе и се скъсява до видимото място,
    // както в основната програма, вместо клавиатурата да го закрива.
    if (window.visualViewport) {
        var dockToKeyboard = function () {
            var vv = window.visualViewport;
            if (vv.height < window.innerHeight - 80) {
                modal.style.alignItems = 'flex-start';
                modal.style.paddingTop = '8px';
                box.style.maxHeight = (vv.height - 16) + 'px';
                box.style.width = '98%';
                box.style.maxWidth = '98%';
            } else {
                modal.style.alignItems = '';
                modal.style.paddingTop = '';
                box.style.maxHeight = '';
                applyModalWidth();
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
        if (e.key !== 'Escape' || !modal.classList.contains('visible')) return;
        if (palette.style.display === 'grid') { closePalette(); return; }
        if (debugPanel.style.display === 'flex') { debugPanel.style.display = 'none'; return; }
        if (searchBar.style.display !== 'none') { searchBar.style.display = 'none'; clearSearchMarks(); return; }
        closeModal();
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
