// Smart модул: отваря smart.html като overlay върху бележките, без презареждане.
// Затварянето само скрива overlay-а — бележките остават точно както са оставени.
// Бутонът „назад" на телефона затваря overlay-а (history state), вместо да излиза.
(function () {
    var overlay = null;
    var frame = null;
    var isOpen = false;
    var pushedState = false;
    var skipPopstateCheck = false;

    function buildOverlay() {
        overlay = document.createElement('div');
        overlay.id = 'smart-overlay';
        overlay.style.cssText =
            'position:fixed;inset:0;z-index:99998;background:#23262b;display:none;';

        frame = document.createElement('iframe');
        frame.id = 'smart-frame';
        frame.title = 'Smart';
        frame.style.cssText = 'width:100%;height:100%;border:none;display:block;';
        overlay.appendChild(frame);

        document.body.appendChild(overlay);
    }

    // Предаване на бележка към модула: само идентификаторите (gdid/id) пътуват,
    // модулът взима пълния запис през моста. За теста се предава първата бележка
    // от активния борд — първата видима карта, както е подредена на екрана.
    function firstNoteOfActiveBoard() {
        var cards = document.querySelectorAll('.note[data-g], .note[data-i]');
        for (var i = 0; i < cards.length; i++) {
            var c = cards[i];
            if (c.offsetParent === null) continue;
            var g = c.dataset.g || '', id = c.dataset.i || '';
            if (g || id) return { gdid: g, id: id };
        }
        return null;
    }
    window.smartPendingNote = null;
    function passNoteToModule() {
        var ref = firstNoteOfActiveBoard();
        window.smartPendingNote = ref;
        if (frame && frame.contentWindow) {
            frame.contentWindow.postMessage(
                { type: 'smart-open-note', gdid: ref ? ref.gdid : '', id: ref ? ref.id : '' }, '*');
        }
    }

    window.openSmartOverlay = function () {
        if (!overlay) buildOverlay();
        if (!frame.src) frame.src = 'smart.html';
        passNoteToModule();
        overlay.style.display = 'block';
        isOpen = true;
        try {
            history.pushState({ smartOverlay: true }, '');
            pushedState = true;
        } catch (e) { pushedState = false; }
    };

    function hideOverlay() {
        if (overlay) overlay.style.display = 'none';
        isOpen = false;
    }

    window.closeSmartOverlay = function () {
        if (!isOpen) return;
        if (pushedState) {
            pushedState = false;
            skipPopstateCheck = true;
            history.back(); // popstate скрива overlay-а
        } else {
            hideOverlay();
        }
    };

    window.addEventListener('popstate', async function () {
        if (!isOpen) return;
        pushedState = false;
        if (skipPopstateCheck) {
            skipPopstateCheck = false;
            hideOverlay();
            return;
        }
        var canClose = true;
        if (frame && frame.contentWindow && typeof frame.contentWindow.smartCanClose === 'function') {
            try { canClose = await frame.contentWindow.smartCanClose(); } catch (e) { canClose = true; }
        }
        if (canClose) {
            hideOverlay();
        } else {
            try {
                history.pushState({ smartOverlay: true }, '');
                pushedState = true;
            } catch (e) { pushedState = false; }
        }
    });

    document.addEventListener('click', function (e) {
        var fab = e.target.closest ? e.target.closest('#smart-fab') : null;
        if (fab) window.openSmartOverlay();
    });
})();

// Мост към приложението за Smart редактора (smart.html в overlay-а).
// Данните и записът остават в приложението: Smart получава копие на бележката,
// а записът минава през същия път като смяната на отметка (карта, модал, източници).
window.smartBridge = (function () {
    // Основната програма се вика само през window.cxSmartApi (виж края на main.js),
    // за да работи и след минифициране на main.js с преименуване на имената.
    var api = window.cxSmartApi || {};
    function findNote(gdid, id) {
        return (api.allNotesData || []).find(n =>
            (gdid && n.gdid && String(n.gdid) === String(gdid)) ||
            (id !== undefined && id !== null && n.id !== undefined && String(n.id) === String(id)));
    }
    function boardName(boardid) {
        const b = (api.boardsData || []).find(x => String(x.gdid) === String(boardid) || String(x.id) === String(boardid));
        return b ? (b.title || '') : '';
    }
    function noteTitle(note) {
        const text = String(note.notetxt || note.text || '');
        const pipe = typeof api.getPipeIndex === 'function' ? api.getPipeIndex(text) : text.indexOf('|');
        const head = pipe !== -1 ? text.substring(0, pipe) : text;
        return head.split('\n')[0].replace(/[*_~`#]/g, '').trim() || '(без заглавие)';
    }
    return {
        listNotes: function () {
            return (api.allNotesData || [])
                .filter(n => n && n.status !== 1)
                .slice()
                .sort((a, b) => (b.datemod || 0) - (a.datemod || 0))
                .map(n => ({
                    id: n.id, gdid: n.gdid, boardid: n.boardid,
                    boardName: boardName(n.boardid),
                    title: noteTitle(n),
                    datemod: n.datemod || 0,
                    colorCss: (typeof api.getNoteColorCss === 'function') ? api.getNoteColorCss(n.color) : '',
                    pass: n.pass === true
                }));
        },
        // Пълният запис на бележката, точно както е в приложението — без добавени
        // и без изпуснати ключове. Производните неща (име на борд, цвят като CSS)
        // се взимат отделно, за да не замърсяват записа.
        getNote: function (gdid, id) {
            const n = findNote(gdid, id);
            if (!n) return null;
            return JSON.parse(JSON.stringify(n));
        },
        boardName: function (boardid) { return boardName(boardid); },
        colorCssOf: function (color) {
            return (typeof api.getNoteColorCss === 'function') ? api.getNoteColorCss(color) : '';
        },
        renderHtml: function (note) {
            return api.getFormattedNoteHtml(note.notetxt || '', note.text_span, note.title_span, true);
        },
        parseFormats: function (str) {
            return typeof api.parseFormatsString === 'function' ? api.parseFormatsString(str) : [];
        },
        shiftFormatsToBody: function (str, offset, bodyLen) {
            return typeof api.nmShiftFormatsToBody === 'function' ? api.nmShiftFormatsToBody(str, offset, bodyLen) : str;
        },
        pipeIndex: function (str) {
            return typeof api.getPipeIndex === 'function' ? api.getPipeIndex(str) : String(str || '').indexOf('|');
        },
        renderAttachments: function (host, noteId, noteGdid, editMode) {
            if (typeof api.buildNoteAttachmentStrip === 'function') {
                return api.buildNoteAttachmentStrip(host, noteId, noteGdid, editMode ? { editMode: true } : undefined);
            }
            return null;
        },
        t: function (key) {
            return typeof api.t === 'function' ? api.t(key) : '';
        },
        // Същата подготовка за редактиране като enableNoteEditing (заглавие/тяло, формати, линкове).
        toEdit: function (note) {
            const text = String(note.notetxt || '');
            let bodyFormats = api.parseFormatsString(note.text_span);
            const titleFormats = api.parseFormatsString(note.title_span);
            const pipeIdx = typeof api.getPipeIndex === 'function' ? api.getPipeIndex(text) : text.indexOf('|');
            if (pipeIdx !== -1) {
                const titleRaw = text.substring(0, pipeIdx);
                const bodyRaw = text.substring(pipeIdx + 1);
                if (bodyFormats.length) {
                    bodyFormats = api.parseFormatsString(api.nmShiftFormatsToBody(api.stringifyFormatsArray(bodyFormats), pipeIdx + 1, bodyRaw.length));
                }
                const linkSlots = api.reserveLinkMarkerSlots(titleRaw + '\n' + bodyRaw);
                const t = api.preEdit(titleRaw, titleFormats, -1, linkSlots);
                const b = api.preEdit(bodyRaw, bodyFormats, -1, linkSlots);
                return { hasTitle: true, title: t.text, body: b.text, titleFormats: t.formats, bodyFormats: b.formats, maskedLinks: linkSlots };
            }
            const r = api.preEdit(text, bodyFormats);
            return { hasTitle: false, title: '', body: r.text, titleFormats: [], bodyFormats: r.formats, maskedLinks: r.maskedLinks || [] };
        },
        // Същото обратно преобразуване като saveEditedNote.

        // --...-- изчиства форматите в обхвата и маркерите изчезват, както в основния модул.
        // postEdit го пропуска при бележка с таблица, затова го правим тук, извън редовете на таблицата.
        clearMarkers: function (text, formats) {
            let t = String(text || '');
            let fmts = (formats || []).map(f => ({ ...f }));
            const tableLines = new Set();
            t.split('\n').forEach((line, i) => { if (/^\s*\|.*\|\s*$/.test(line)) tableLines.add(i); });
            const lineOf = pos => t.slice(0, pos).split('\n').length - 1;
            let from = 0;
            while (true) {
                const start = t.indexOf('--', from);
                if (start === -1) break;
                const end = t.indexOf('--', start + 2);
                if (end === -1) break;
                if (tableLines.has(lineOf(start)) || tableLines.has(lineOf(end))) { from = start + 2; continue; }
                const rangeEnd = end + 2;
                fmts = fmts.filter(f => !(f.start < rangeEnd && f.end > start));
                const shift = (pos, len) => {
                    fmts.forEach(f => {
                        if (f.start > pos + len) f.start -= len; else if (f.start > pos) f.start = pos;
                        if (f.end > pos + len) f.end -= len; else if (f.end > pos) f.end = pos;
                    });
                };
                t = t.substring(0, end) + t.substring(end + 2);
                shift(end, 2);
                t = t.substring(0, start) + t.substring(start + 2);
                shift(start, 2);
                from = start;
            }
            return { text: t, formats: fmts.filter(f => f.end > f.start) };
        },
        fromEdit: function (state, title, body) {
            if (state.hasTitle) {
                const ct = this.clearMarkers(title, state.titleFormats);
                const cb = this.clearMarkers(body, state.bodyFormats);
                const t = api.postEdit(ct.text, ct.formats, state.maskedLinks);
                const b = api.postEdit(cb.text, cb.formats, state.maskedLinks);
                return {
                    notetxt: t.text ? t.text + '|' + b.text : b.text,
                    text_span: api.nmRaiseFormatsBy(api.stringifyFormatsArray(b.formats), t.text.length + 1),
                    title_span: api.stringifyFormatsArray(t.formats)
                };
            }
            const cb2 = this.clearMarkers(body, state.bodyFormats);
            const r = api.postEdit(cb2.text, cb2.formats, state.maskedLinks);
            return { notetxt: r.text, text_span: api.stringifyFormatsArray(r.formats), title_span: '' };
        },
        takePendingNote: function () {
            const ref = window.smartPendingNote || null;
            window.smartPendingNote = null;
            return ref;
        },
        save: async function (gdid, id, data) {
            const noteObj = findNote(gdid, id);
            if (!noteObj) return false;
            // Конфликт: бележката е променена (друго устройство/прозорец), откакто е отворена.
            if (!data.force && data.openedDatemod && noteObj.datemod !== data.openedDatemod) {
                return { conflict: true, datemod: noteObj.datemod };
            }
            noteObj.notetxt = data.notetxt;
            noteObj.text_span = data.text_span;
            noteObj.title_span = data.title_span;
            if (data.color !== undefined) noteObj.color = data.color;
            if (data.uiState !== undefined) noteObj.uiState = data.uiState;
            // Версия, дата, карта, отворен модал и запис по източниците — както при отметка.
            await api.saveNoteCheckboxChange(noteObj);
            return true;
        },
        deleteNote: async function (gdid, id) {
            const noteObj = findNote(gdid, id);
            if (!noteObj) return false;
            if (noteObj.status === 1) await api.permanentlyDeleteNote(gdid, id);
            else await api.moveNoteToTrash(gdid, id);
            return true;
        },
        textColors: function () { return api.noteTextColors.slice(); },
        noteColors: function () { return api.noteColorMap.slice(); },
        hexToColorInt: function (hex) { return api.hexToColorInt(hex); },
        addFormatRange: function (formats, start, end, type) {
            return api.addNoteFormatRange(formats || [], start, end, type);
        },
        addColorRange: function (formats, start, end, type, colorInt) {
            return api.addNoteColorRange(formats || [], start, end, type, colorInt);
        },
        removeColorRange: function (formats, start, end, type) {
            return api.removeNoteFormatRange(formats || [], start, end, function (f) { return f.type === type; });
        }
    };
})();
