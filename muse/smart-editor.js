// Smart редактор: собствен модал (копие на модала на бележката) и редакторски
// функции в новия модул. Данните и записът минават през приложението
// (parent.smartBridge в smart.js), за да няма второ копие на базата.
(function () {
    var bridge = (window.parent !== window && window.parent.smartBridge) || null;
    var listEl = document.getElementById('smart-list');
    var emptyEl = document.getElementById('smart-empty');
    var searchEl = document.getElementById('smart-search');
    var modal = document.getElementById('smart-modal');
    var box = modal.querySelector('.modal-content-box');
    var bodyEl = modal.querySelector('.nw-modal-body');
    var boardNameEl = modal.querySelector('.nw-modal-board-name');
    var dateEl = document.getElementById('smart-note-date');
    var editBtn = document.getElementById('smart-edit-btn');
    var saveBtn = document.getElementById('smart-save-btn');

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
    var calcBtn = pick('calculate-modal-btn');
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
            document.getElementById('smart-confirm-text').textContent = text;
            c.style.display = 'flex';
            document.getElementById('smart-confirm-yes').onclick = function () { c.style.display = 'none'; resolve(true); };
            document.getElementById('smart-confirm-no').onclick = function () { c.style.display = 'none'; resolve(false); };
        });
    }

    function fmtDate(ts) {
        if (!ts) return '';
        var d = new Date(ts);
        return d.toLocaleDateString('bg-BG') + ' ' + d.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });
    }

    function renderList() {
        var q = (searchEl.value || '').trim().toLowerCase();
        listEl.innerHTML = '';
        var shown = 0;
        notes.forEach(function (n, i) {
            if (q && (n.title + ' ' + n.boardName).toLowerCase().indexOf(q) === -1) return;
            shown++;
            var row = document.createElement('button');
            row.className = 'smart-note-row';
            var dot = document.createElement('span');
            dot.className = 'dot';
            dot.style.background = n.colorCss || '#888';
            var t = document.createElement('span');
            t.className = 't';
            t.textContent = (n.pass ? '🔒 ' : '') + n.title;
            var b = document.createElement('span');
            b.className = 'b';
            b.textContent = n.boardName;
            row.appendChild(dot); row.appendChild(t); row.appendChild(b);
            row.addEventListener('click', function () { openNote(i); });
            listEl.appendChild(row);
        });
        emptyEl.style.display = shown ? 'none' : 'block';
        emptyEl.textContent = bridge
            ? (notes.length ? 'Няма бележки за това търсене.' : 'Няма бележки.')
            : 'Smart се отваря от приложението с бутона с бухала.';
    }

    function refreshList() {
        notes = bridge ? bridge.listNotes() : [];
        renderList();
    }

    function setEditUi(on) {
        editing = on;
        bulletBtn.style.display = on ? 'flex' : 'none';
        numberedBtn.style.display = on ? 'flex' : 'none';
        pasteBtn.style.display = on ? 'flex' : 'none';
        copyBtn.style.display = on ? 'none' : 'flex';
        editBtn.style.display = on ? 'none' : '';
        saveBtn.style.display = on ? '' : 'none';
    }

    function showView() {
        setEditUi(false);
        editState = null;
        bodyEl.innerHTML = bridge.renderHtml(currentNote);
    }

    function openNote(i) {
        if (i < 0 || i >= notes.length) return;
        var ref = notes[i];
        var note = bridge.getNote(ref.gdid, ref.id);
        if (!note) { toast('Бележката не е намерена.'); refreshList(); return; }
        currentIndex = i;
        currentNote = note;
        boardNameEl.textContent = note.boardName || '';
        dateEl.textContent = fmtDate(note.datemod);
        if (note.colorCss) box.style.backgroundColor = note.colorCss;
        prevBtn.style.display = i > 0 ? 'flex' : 'none';
        nextBtn.style.display = i < notes.length - 1 ? 'flex' : 'none';
        if (note.pass) {
            setEditUi(false);
            editBtn.style.display = 'none';
            bodyEl.innerHTML = '';
            bodyEl.textContent = '🔒 Заключена бележка — засега се отваря от основния редактор.';
        } else {
            editBtn.style.display = '';
            showView();
        }
        modal.classList.add('visible');
        bodyEl.scrollTop = 0;
    }

    function titleField() { return document.getElementById('smart-edit-title'); }
    function bodyField() { return document.getElementById('note-edit-textarea'); }
    function isDirty() {
        if (!editing) return false;
        var t = titleField(), b = bodyField();
        return (t ? t.value : '') !== editStartTitle || (b ? b.value : '') !== editStartBody;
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
        refreshList();
    }

    function startEdit() {
        if (!currentNote || currentNote.pass) return;
        editState = bridge.toEdit(currentNote);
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
        editStartTitle = editState.hasTitle ? editState.title : '';
        editStartBody = editState.body;
        setEditUi(true);
        ta.focus();
    }

    async function save() {
        if (!editing || !currentNote) return;
        var t = titleField(), b = bodyField();
        var data = bridge.fromEdit(editState, t ? t.value : '', b ? b.value : '');
        saveBtn.disabled = true;
        try {
            var ok = await bridge.save(currentNote.gdid, currentNote.id, data);
            if (!ok) { toast('Бележката не е намерена за запис.'); return; }
            toast('Записано.');
            var fresh = bridge.getNote(currentNote.gdid, currentNote.id);
            if (fresh) currentNote = fresh;
            dateEl.textContent = fmtDate(currentNote.datemod);
            refreshList();
            if (localStorage.getItem('closeAfterSave') === 'true') {
                setEditUi(false);
                modal.classList.remove('visible');
                modal.classList.remove('smart-expanded');
                currentNote = null;
                currentIndex = -1;
            } else {
                showView();
            }
        } catch (e) {
            toast('Грешка при запис: ' + (e && e.message ? e.message : e));
        } finally {
            saveBtn.disabled = false;
        }
    }

    function toggleList(kind) {
        var ta = bodyField();
        if (!ta) return;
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

    var calcSnapshot = '';
    async function calculate(checkList) {
        var ta = bodyField();
        var expr = '';
        if (ta && ta.selectionEnd > ta.selectionStart) expr = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        if (!expr.trim()) {
            var sel = window.getSelection();
            if (sel && sel.toString().trim() && bodyEl.contains(sel.anchorNode)) expr = sel.toString();
        }
        if (!expr.trim() && calcSnapshot) expr = calcSnapshot;
        calcSnapshot = '';
        if (!expr.trim()) {
            try {
                expr = (await navigator.clipboard.readText()).trim();
            } catch (e) {
                toast('Неуспешно четене от клипборда.');
                return;
            }
        }
        if (!expr.trim()) return;
        try {
            var line = bridge.calculate(expr, checkList);
            if (ta) {
                var trimmed = ta.value.replace(/\s+$/, '');
                ta.value = (trimmed ? trimmed + '\n' : '') + line;
                ta.focus();
                ta.setSelectionRange(ta.value.length, ta.value.length);
                ta.dispatchEvent(new Event('input', { bubbles: true }));
            } else {
                bodyEl.appendChild(document.createTextNode('\n' + line));
            }
        } catch (e) {
            toast('Невалиден израз: ' + expr.trim());
        }
    }

    prevBtn.addEventListener('click', async function () { if (await checkUnsaved()) openNote(currentIndex - 1); });
    nextBtn.addEventListener('click', async function () { if (await checkUnsaved()) openNote(currentIndex + 1); });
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
        var inTrash = currentNote.status === 1;
        var ok = await confirmBox(inTrash
            ? 'Бележката да се изтрие окончателно?'
            : 'Бележката да се премести в Кошче?');
        if (!ok) return;
        try {
            await bridge.deleteNote(currentNote.gdid, currentNote.id);
            toast(inTrash ? 'Бележката е изтрита.' : 'Бележката е преместена в Кошче.');
            setEditUi(false);
            modal.classList.remove('visible');
            modal.classList.remove('smart-expanded');
            currentNote = null;
            currentIndex = -1;
            refreshList();
        } catch (e) {
            toast('Грешка при изтриване: ' + (e && e.message ? e.message : e));
        }
    });

    var calcLong = false, calcTimer = null;
    calcBtn.addEventListener('pointerdown', function () {
        var ta = bodyField();
        if (ta && ta.selectionEnd > ta.selectionStart) calcSnapshot = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        else {
            var sel = window.getSelection();
            calcSnapshot = (sel && bodyEl.contains(sel.anchorNode)) ? sel.toString() : '';
        }
    }, { capture: true });
    calcBtn.addEventListener('click', function (e) {
        if (calcLong) { calcLong = false; return; }
        calculate(!!e.ctrlKey);
    });
    function calcPressStart() {
        calcLong = false;
        calcTimer = setTimeout(function () { calcLong = true; calculate(true); }, 500);
    }
    function calcPressEnd() { clearTimeout(calcTimer); }
    calcBtn.addEventListener('mousedown', calcPressStart);
    calcBtn.addEventListener('mouseup', calcPressEnd);
    calcBtn.addEventListener('mouseleave', calcPressEnd);
    calcBtn.addEventListener('touchstart', calcPressStart, { passive: true });
    calcBtn.addEventListener('touchend', calcPressEnd);

    searchEl.addEventListener('input', renderList);
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modal.classList.contains('visible')) closeModal();
    });

    refreshList();
})();
