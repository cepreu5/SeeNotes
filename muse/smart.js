// Smart модул: отваря smart.html като overlay върху бележките, без презареждане.
// Затварянето само скрива overlay-а — бележките остават точно както са оставени.
// Бутонът „назад" на телефона затваря overlay-а (history state), вместо да излиза.
(function () {
    var overlay = null;
    var frame = null;
    var isOpen = false;
    var pushedState = false;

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

        var closeBtn = document.createElement('button');
        closeBtn.id = 'smart-close';
        closeBtn.title = 'Затвори Smart';
        closeBtn.textContent = '×';
        closeBtn.style.cssText =
            'position:absolute;top:calc(10px + env(safe-area-inset-top, 0px));right:14px;' +
            'width:44px;height:44px;border-radius:50%;border:none;cursor:pointer;' +
            'background:linear-gradient(135deg, #48b7a2 0%, #3a9688 100%);color:#fff;' +
            'font-size:26px;line-height:1;box-shadow:0 4px 12px rgba(0,0,0,0.35);z-index:1;';
        closeBtn.addEventListener('click', function () { window.closeSmartOverlay(); });
        overlay.appendChild(closeBtn);

        document.body.appendChild(overlay);
    }

    window.openSmartOverlay = function () {
        if (!overlay) buildOverlay();
        if (!frame.src) frame.src = 'smart.html';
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
            history.back(); // popstate скрива overlay-а
        } else {
            hideOverlay();
        }
    };

    window.addEventListener('popstate', function () {
        if (isOpen) {
            pushedState = false;
            hideOverlay();
        }
    });

    document.addEventListener('click', function (e) {
        var fab = e.target.closest ? e.target.closest('#smart-fab') : null;
        if (fab) window.openSmartOverlay();
    });
})();
