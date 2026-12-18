console.log("msm.js loaded");
let container;
let stepTimer;
let currentActiveStep = null;
let stepTime = 10000;
let animationFrameId; // defined in msmguide.js but let's be safe
let activeSteps = typeof steps !== 'undefined' ? steps : [];
let isTempNoteOpen = false;

window.setGuideSteps = function (newSteps) {
  activeSteps = newSteps;
};

window.showGuideStep = function (step) {
  if (container) {
    container.remove();
    container = null;
  }
  showStep(step, null, true);
}

window.toggleHero = function () {
  if (container && document.body.contains(container)) {
    window.removeGuide();
    return false;
  } else {
    if (activeSteps.length === 0) {
      // Default debug step
      const debugStep = {
        image: 'msm/l-up.png',
        text: { bg: 'Здравей! Аз съм твоят асистент в Debug режим. 🐛', en: 'Hello! I am your assistant in Debug mode. 🐛' },
        x: 20,
        y: 20,
        target: '#search-box',
        bx: 0, by: 120,
        bWidth: 220, bHeight: 100
      };
      showStep(debugStep);
    } else {
      let step = { ...activeSteps[0] };
      // Ако първата стъпка няма target, насочваме я към search-box за сигурност
      if (!step.target || step.target === 'html' || step.target === 'body') {
        step.target = '#search-box';
        step.x = (step.x || 0) + 20;
        step.y = (step.y || 0) + 20;
      }
      showStep(step);
    }
    return true;
  }
};

// Make showStep globally available for internal use (if needed) but showGuideStep is preferred for single steps
window.showStep = showStep;

// Expose removeGuide for external control (e.g. from KB Assistant)
window.removeGuide = function () {
  if (container) {
    container.remove();
    container = null;
  }
  let dbg = document.getElementById('msm-debug-overlay');
  if (dbg) dbg.remove();
  if (stepTimer) clearTimeout(stepTimer);
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  if (isTempNoteOpen) {
    const modal = document.getElementById('content-modal');
    if (modal) modal.classList.remove('visible');
    isTempNoteOpen = false;
  }
  if (window.isGuideActive) {
    window.isGuideActive = false;
    window.dispatchEvent(new CustomEvent('guide-finished'));
  }
  // Кука за почистване при края на водача (напр. демо бележката на Ctrl-actions)
  if (typeof window.onGuideFinish === 'function') {
    const onFinish = window.onGuideFinish;
    window.onGuideFinish = null;
    try { onFinish(); } catch (e) { console.error('Error in onGuideFinish:', e); }
  }
};

// --- Демо бележка за водачи (action "demoNote"): живее само в паметта, никога не стига до Drive/IndexedDB ---
const GUIDE_DEMO_ID = 'guide-demo-note';
let guideDemoState = null;

function guideDemoBoards() {
  return (typeof boardsData !== 'undefined' && Array.isArray(boardsData)) ? boardsData.filter(b => b && (b.gdid || b.id)) : [];
}

// Вика се от onStart на стъпката. Без борд не създава нищо: стъпката показва noBoardText и водачът спира.
window.guideDemoNote = function (step) {
  const boards = guideDemoBoards();
  if (!boards.length) {
    if (step.noBoardText) step.text = step.noBoardText;
    if (step.noBoard) Object.assign(step, step.noBoard);
    step.guideStop = true;
    return false;
  }
  guideDemoCreate(step, boards);
  return true;
};

async function guideDemoCreate(step, boards) {
  if (typeof allNotesData === 'undefined' || typeof createNoteElement !== 'function') return;
  guideDemoDiscard();
  const header = document.querySelector('header');
  const current = boards.find(b => String(b.gdid) === String(currentBoardFilter) || String(b.id) === String(currentBoardFilter));
  const board = current || boards[0];
  const boardId = String(board.gdid || board.id);
  guideDemoState = {
    extendedMode: localStorage.getItem('extendedMode'),
    fullscreen: !!(header && header.classList.contains('header-fullscreen')),
    prevFilter: (!current && currentBoardFilter !== 'all') ? currentBoardFilter : null
  };
  window.onGuideFinish = guideDemoFinish;
  // В специален изглед (кошче, календар...) бележката не се вижда - демото минава в борда и после се връща
  if (guideDemoState.prevFilter && typeof filterNotesByBoard === 'function') await filterNotesByBoard(boardId);
  const now = Date.now();
  const note = { id: GUIDE_DEMO_ID, gdid: GUIDE_DEMO_ID, boardid: board.gdid || board.id, notetxt: step.noteText || 'Demo', date: now, datemod: now, color: step.noteColor ?? 0, guideDemo: true };
  allNotesData.push(note);
  const el = await createNoteElement(note);
  if (!guideDemoState) { guideDemoDiscard(); return; } // водачът е спрян междувременно
  if (el) {
    notesContainer.prepend(el);
    applyFilters();
    el.scrollIntoView({ block: 'center' });
  }
}

// Маха демо бележката от паметта и от борда
function guideDemoDiscard() {
  if (typeof allNotesData === 'undefined') return;
  for (let i = allNotesData.length - 1; i >= 0; i--) if (allNotesData[i] && allNotesData[i].guideDemo) allNotesData.splice(i, 1);
  const els = document.querySelectorAll(`.note[data-i="${GUIDE_DEMO_ID}"]`);
  els.forEach(el => el.remove());
  if (els.length && typeof applyFilters === 'function') applyFilters();
}
window.guideDemoDiscard = guideDemoDiscard;

// Затваря/връща всичко, отворено от предишната демо стъпка
window.guideDemoReset = function () {
  if (!guideDemoState) return;
  const note = document.querySelector(`.note[data-i="${GUIDE_DEMO_ID}"]`);
  if (note) {
    note.querySelectorAll('.note-week-calendar').forEach(c => c.remove());
    const clock = note.querySelector('.clock');
    if (clock) clock.click(); // собственият клик на часовника връща текста и заглавния ред
  }
  const header = document.querySelector('header');
  if (header && header.classList.contains('header-fullscreen') !== guideDemoState.fullscreen && typeof toggleHeaderFullscreen === 'function') {
    toggleHeaderFullscreen();
  }
  if (guideDemoState.extendedMode === null) localStorage.removeItem('extendedMode');
  else localStorage.setItem('extendedMode', guideDemoState.extendedMode);
  const confirmPopup = document.getElementById('folderIdPromptPopup');
  if (confirmPopup && confirmPopup.classList.contains('show')) document.getElementById('prompt-no-btn')?.click();
  document.getElementById('new-board-modal')?.classList.remove('visible');
  document.getElementById('boards-menu-modal')?.classList.remove('visible');
};

function guideDemoFinish() {
  if (!guideDemoState) return;
  window.guideDemoReset();
  const prevFilter = guideDemoState.prevFilter;
  guideDemoState = null;
  guideDemoDiscard();
  if (prevFilter && typeof filterNotesByBoard === 'function') filterNotesByBoard(prevFilter);
}

// Global function to flip image
window.msmFlipImage = function () {
  if (!currentActiveStep || !container) {
    console.warn('No active step to flip image for');
    return;
  }
  const imgEl = container.querySelector('.guide-img');
  const imgRect = imgEl ? imgEl.getBoundingClientRect() : { width: currentActiveStep.height || 100, height: currentActiveStep.height || 100 };
  const oldWidth = imgRect.width;
  const oldHeight = imgRect.height;
  let src = currentActiveStep.image;
  let newSrc = src;
  // Cycle: r-up -> l-up -> l-down -> r-down -> r-up
  let transition = ''; // 'rl' (Right to Left), 'lr', 'tb' (Top to Bottom), 'bt'
  if (src.includes('r-up')) {
    newSrc = src.replace('r-up', 'l-up');
    transition = 'rl';
  } else if (src.includes('l-up')) {
    newSrc = src.replace('l-up', 'l-down');
    transition = 'tb'; // Top to Bottom (Left stays Left)
  } else if (src.includes('l-down')) {
    newSrc = src.replace('l-down', 'r-down');
    transition = 'lr';
  } else if (src.includes('r-down')) {
    newSrc = src.replace('r-down', 'r-up');
    transition = 'bt'; // Bottom to Top (Right stays Right)
  }
  if (newSrc !== src) {
    currentActiveStep.image = newSrc;
    if (imgEl) {
      const cleanSrc = newSrc.endsWith('!') ? newSrc.slice(0, -1) : newSrc;
      // Load new image
      imgEl.src = cleanSrc;
      // Handle the coordinate shift AFTER the new image dimensions are known
      imgEl.onload = () => {
        const newRect = imgEl.getBoundingClientRect();
        const newWidth = newRect.width;
        const newHeight = newRect.height;
        let xChange = 0;
        let yChange = 0;
        // Logic: Keep the pointer tip at the same screen location.
        // We adjust the Top-Left (x, y) of the image to make this happen.
        // Pointers:
        // l-up: (0, 10)
        // r-up: (W, 10)
        // l-down: (0, H-10)
        // r-down: (W, H-10)
        if (transition === 'rl') {
          // r-up (W, 10) -> l-up (0, 10)
          // Old Pointer X = OldX + OldW
          // New Pointer X = NewX + 0
          // NewX = OldX + OldW
          xChange = oldWidth;
          // Y: 10 -> 10 (No change)
        } else if (transition === 'tb') {
          // l-up (0, 10) -> l-down (0, H-10)
          // Old Pointer Y = OldY + 10
          // New Pointer Y = NewY + NewH - 10
          // OldY + 10 = NewY + NewH - 10  => NewY = OldY + 20 - NewH
          yChange = 20 - newHeight;
          // X: 0 -> 0 (No change)
        } else if (transition === 'lr') {
          // l-down (0, H-10) -> r-down (W, H-10)
          // Old Pointer X = OldX + 0
          // New Pointer X = NewX + NewW
          // NewX = OldX - NewW
          xChange = -newWidth;
          // Y: H-10 -> H-10 (Roughly no change if height is same? but let's be technically precise)
          // OldY + OldH - 10 = NewY + NewH - 10 => NewY = OldY + OldH - NewH
          yChange = oldHeight - newHeight;
        } else if (transition === 'bt') {
          // r-down (W, H-10) -> r-up (W, 10)
          // Old Pointer Y = OldY + OldH - 10
          // New Pointer Y = NewY + 10
          // NewY = OldY + OldH - 20
          yChange = oldHeight - 20;
          // X: W -> W. NewX = OldX + OldW - NewW
          xChange = oldWidth - newWidth;
        }
        currentActiveStep.x = Math.round((currentActiveStep.x || 0) + xChange);
        currentActiveStep.y = Math.round((currentActiveStep.y || 0) + yChange);
        const debugOverlay = document.getElementById('msm-debug-overlay');
        if (debugOverlay) {
          debugOverlay.innerText = `Flipped: ${transition}\nNew x: ${Math.round(currentActiveStep.x)}\nNew y: ${Math.round(currentActiveStep.y)}`;
        }
      };
    };
  }
};

// Функция за обновяване на езика на текущия балон
window.refreshGuideLanguage = function () {
  if (!container || !document.body.contains(container) || !currentActiveStep) return;

  // Взимаме новия език
  let newLang = localStorage.getItem('language') || 'en';
  let step = currentActiveStep;

  // Намираме текста за новия език
  let newText = '';
  if (step.text) {
    if (typeof step.text === 'object') {
      newText = step.text[newLang] || step.text['en'] || '';
    } else {
      newText = step.text;
    }
  } else if (typeof guideTexts !== 'undefined' && step.textKey) {
    newText = guideTexts[newLang] ? guideTexts[newLang][step.textKey] : '';
  }

  // Обновяваме текста в DOM
  const bubble = container.querySelector('.speech-bubble');
  if (bubble) {
    const span = bubble.querySelector('span');
    if (span) {
      span.innerHTML = newText;
    } else {
      // Ако span липсва, създаваме го (запазвайки resize handle ако има)
      const resizeHandle = bubble.querySelector('div'); // Handle е div
      bubble.innerHTML = `<span>${newText}</span>`;
      if (resizeHandle) bubble.appendChild(resizeHandle);
    }

    // Ако няма текст, може да искаме да скрием балона, или обратно
    if (!newText) {
      bubble.style.display = 'none';
    } else {
      bubble.style.display = 'block';
    }
  }
};

// Кликва клетка от таблицата в модала на временната бележка, щом тя е там; безопасно при липса на модал
// и при повторно извикване (ако бележката вече е в режим редакция, не прави нищо)
function openGuideNoteTable(step, tries = 0) {
  if (currentActiveStep !== step || !isTempNoteOpen) return; // водачът вече е на друга стъпка или е затворен
  const body = document.getElementById('modal-body');
  const cell = body && body.querySelector('.md-table-render td, .md-table-render th');
  if (!cell) {
    // модалът още не е изрисуван (или е в режим редакция от предишна стъпка, докато се пренарисува)
    if (tries < 60) requestAnimationFrame(() => openGuideNoteTable(step, tries + 1));
    else if (!(body && body.querySelector('textarea'))) console.warn('[Guide] editTable: no table in the modal');
    return;
  }
  cell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
}

function formatGuideStepClipboard(x, y, bx, by, bWidth, bHeight, target) {
  const safeTarget = String(target || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"x": ${Math.round(x || 0)},\n"y": ${Math.round(y || 0)},\n"bx": ${Math.round(bx || 0)},\n"by": ${Math.round(by || 0)},\n"bWidth": ${Math.round(bWidth || 0)},\n"bHeight": ${Math.round(bHeight || 0)},\n"target": "${safeTarget}"`;
}
function closeGuideNoteModal() {
  const modal = document.getElementById('content-modal');
  if (modal) modal.classList.remove('visible');
  isTempNoteOpen = false;
}
function showStep(stepOrIndex, nextStepIndex = null, single = false) {
  if (stepTimer) clearTimeout(stepTimer);
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  let step;
  let stepIndex = -1;
  if (typeof stepOrIndex === 'object') {
    step = stepOrIndex;
  } else {
    stepIndex = stepOrIndex;
    step = activeSteps[stepIndex];
  }
  if (!step) {
    window.removeGuide();
    return;
  }
  window.isGuideActive = true;
  if ((currentActiveStep && currentActiveStep.closeNote) || step.closeNote) {
    closeGuideNoteModal();
  }
  // Execute onStart hook
  if (step.onStart && typeof step.onStart === 'function') {
    try {
      step.onStart();
    } catch (e) {
      console.error('Error in step.onStart:', e);
    }
  }
  currentActiveStep = step;
  let isDragging = false; // Moved here to be accessible by startLongPress

  // Handle action: note (Create/Open temporary note)
  if (step.action === 'note') {
    if (typeof window.showModal === 'function') {
      const content = step.noteContent || step.note || "";
      window.showModal({
        raw: content,
        id: 'guide-temp-note',
        color: step.noteColor,
        width: step.noteWidth,
        height: step.noteHeight,
        fontSize: step.noteFontSize
      });
      isTempNoteOpen = true;
      // editTable: бележката се отваря направо в режим редакция с отворено поле на таблицата (▦ натиснат) -
      // водачът прави същия клик върху таблицата, който човекът би направил (клик за редакция)
      if (step.editTable) openGuideNoteTable(step);
    }
  }
  let imagePath = step.image;
  let stopAfter = !!step.guideStop;
  if (imagePath && imagePath.endsWith('!')) {
    stopAfter = true;
    imagePath = imagePath.slice(0, -1);
  }
  if (!container || !document.body.contains(container)) {
    container = document.createElement('div');
    container.className = 'guide-container';
    container.style.position = 'fixed'; // По-надеждно за дебъг и позициониране
    container.style.opacity = '0'; // Hide initially
    container.style.zIndex = '10500';
    container.style.pointerEvents = 'none'; // Pass clicks through
    container.style.transition = 'none';
    const stopOnCtrl = (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        window.removeGuide();
      }
    };
    container.addEventListener('mousedown', stopOnCtrl, true);
    container.addEventListener('click', stopOnCtrl, true);
    container.addEventListener('touchstart', stopOnCtrl, { capture: true, passive: false });
    container.addEventListener('touchend', stopOnCtrl, { capture: true, passive: false });
    document.body.appendChild(container);
  } else {
    // Reuse
    container.style.position = 'fixed';
    container.style.transition = 'none';
    container.style.opacity = '0';
  }
  // --- DEBUG OVERLAY ---
  let debugOverlay = document.getElementById('msm-debug-overlay');
  if (!debugOverlay) {
    debugOverlay = document.createElement('div');
    debugOverlay.id = 'msm-debug-overlay';
    debugOverlay.style.position = 'fixed';
    debugOverlay.style.top = '10px';
    debugOverlay.style.left = '10px';
    debugOverlay.style.background = 'rgba(0, 0, 0, 0.7)';
    debugOverlay.style.color = 'white';
    debugOverlay.style.padding = '5px 10px';
    debugOverlay.style.borderRadius = '5px';
    debugOverlay.style.zIndex = '10001';
    debugOverlay.style.pointerEvents = 'auto';
    debugOverlay.style.cursor = 'pointer';
    debugOverlay.style.fontFamily = 'monospace';
    debugOverlay.onclick = () => {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (stepTimer) clearTimeout(stepTimer);
      if (container) {
        container.style.left = '50%';
        container.style.top = '50%';
        container.style.transform = 'translate(-50%, -50%)';
        container.style.position = 'fixed';
        debugOverlay.innerText = "Centered (Auto-update stopped)";
      }
    };
    document.body.appendChild(debugOverlay);
  }
  debugOverlay.innerText = 'Debug info';
  // --- BUBBLE RESIZE LOGIC ---
  let isResizing = false;
  let isBubbleInteracting = false;
  container.innerHTML = ''; // Start clean for each step to re-attach events
  const img = document.createElement('img');
  img.src = imagePath;
  img.className = 'guide-img';
  img.style.cursor = "pointer";
  img.style.pointerEvents = "auto"; // Catch clicks on image
  // Задаване на височина, ако е дефинирана в стъпката
  if (step.height) {
    img.style.height = step.height + 'px';
    img.style.width = 'auto'; // Запазване на пропорциите
  }
  container.appendChild(img);
  // Create Bubble Text elements
  const bubble = document.createElement('div');
  bubble.className = 'speech-bubble';
  bubble.style.pointerEvents = "auto"; // Catch clicks on bubble
  // Език на балона (по подразбиране 'en', ако няма в localStorage)
  let currentBubbleLang = localStorage.getItem('language') || 'en';
  // Текстът
  let initialText = '';
  if (step.text) {
    if (typeof step.text === 'object') {
      initialText = step.text[currentBubbleLang] || step.text['en'] || '';
    } else {
      initialText = step.text;
    }
  } else if (typeof guideTexts !== 'undefined' && step.textKey) {
    initialText = (guideTexts[currentBubbleLang] && guideTexts[currentBubbleLang][step.textKey])
      ? guideTexts[currentBubbleLang][step.textKey]
      : (guideTexts['en'] ? guideTexts['en'][step.textKey] : '');
  }
  // Append innerHTML for bubble
  bubble.innerHTML = `<span>${initialText}</span>`;
  if (!initialText) {
    bubble.style.display = 'none';
  }
  container.appendChild(bubble);

  // --- PLAY/RESUME BUTTON (New) ---
  const playBtn = document.createElement('div');
  playBtn.className = 'msm-play-btn';
  playBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
  playBtn.style.position = 'absolute';
  playBtn.style.top = '-10px'; // Top Right
  playBtn.style.right = '-10px';
  playBtn.style.width = '32px';
  playBtn.style.height = '32px';
  playBtn.style.background = '#ffffff';
  playBtn.style.border = '2px solid #0078d7';
  playBtn.style.borderRadius = '50%';
  playBtn.style.cursor = 'pointer';
  playBtn.style.display = 'none'; // Hidden initially
  playBtn.style.alignItems = 'center';
  playBtn.style.justifyContent = 'center';
  playBtn.style.color = '#0078d7';
  playBtn.style.boxShadow = '0 2px 6px rgba(0,0,0,0.3)';
  playBtn.style.zIndex = '100';
  playBtn.title = 'Resume / Next';
  playBtn.style.transition = 'transform 0.2s, background 0.2s';

  playBtn.onmouseenter = () => {
    playBtn.style.transform = 'scale(1.1)';
    playBtn.style.background = '#f0f0f0';
  };
  playBtn.onmouseleave = () => {
    playBtn.style.transform = 'scale(1)';
    playBtn.style.background = '#ffffff';
  };

  // We attach onclick later when nextStep is defined, or define a proxy now
  playBtn.onclick = (e) => {
    e.stopPropagation();
    // wrappedNextStep will be defined below
    if (typeof wrappedNextStep === 'function') wrappedNextStep();
  };
  playBtn.ontouchstart = (e) => { e.stopPropagation(); };
  playBtn.ontouchend = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof wrappedNextStep === 'function') wrappedNextStep();
  };

  bubble.appendChild(playBtn);

  // Resize handle
  const resizeHandle = document.createElement('div');
  resizeHandle.style.width = '15px';
  resizeHandle.style.height = '15px';
  resizeHandle.style.background = 'gray'; // Visible handle
  resizeHandle.style.position = 'absolute';
  resizeHandle.style.bottom = '0';
  resizeHandle.style.right = '0';
  resizeHandle.style.cursor = 'se-resize';
  bubble.appendChild(resizeHandle);
  resizeHandle.onmousedown = (e) => {
    e.preventDefault();
    e.stopPropagation(); // Спираме влаченето на балона
    if (stepTimer) {
      clearTimeout(stepTimer);
      stepTimer = null;
      // Show resume button
      if (playBtn) playBtn.style.display = 'flex';
    }
    isBubbleInteracting = true;
    isResizing = true;
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidth = parseInt(getComputedStyle(bubble).width, 10);
    const startHeight = parseInt(getComputedStyle(bubble).height, 10);
    let newWidth = startWidth;
    let newHeight = startHeight;
    document.onmousemove = (moveEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      newWidth = Math.max(50, startWidth + dx); // Min width 50
      newHeight = Math.max(50, startHeight + dy); // Min height 50
      bubble.style.width = newWidth + 'px';
      bubble.style.height = newHeight + 'px';
      debugOverlay.innerText = `Size: w: ${newWidth}, h: ${newHeight} | bx: ${step.bx || 0}, by: ${step.by || 0}`;
    };
    document.onmouseup = () => {
      document.onmousemove = null;
      document.onmouseup = null;
      isResizing = false;
      isBubbleInteracting = false;

      const currentBx = step.bx || 0;
      const currentBy = step.by || 0;
      const clipboardText = formatGuideStepClipboard(step.x, step.y, currentBx, currentBy, newWidth, newHeight, step.target);
      navigator.clipboard.writeText(clipboardText);
      debugOverlay.innerText = `Copied: ${clipboardText}`;

      step.bWidth = Math.round(newWidth);
      step.bHeight = Math.round(newHeight);
    };
  };
  resizeHandle.ontouchstart = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (stepTimer) {
      clearTimeout(stepTimer);
      stepTimer = null;
      if (playBtn) playBtn.style.display = 'flex';
    }
    isResizing = true;
    isBubbleInteracting = true;
    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const startWidth = parseInt(getComputedStyle(bubble).width, 10);
    const startHeight = parseInt(getComputedStyle(bubble).height, 10);
    let newWidth = startWidth;
    let newHeight = startHeight;
    document.ontouchmove = (moveEvent) => {
      const moveTouch = moveEvent.touches[0];
      const dx = moveTouch.clientX - startX;
      const dy = moveTouch.clientY - startY;
      newWidth = Math.max(50, startWidth + dx);
      newHeight = Math.max(50, startHeight + dy);
      bubble.style.width = newWidth + 'px';
      bubble.style.height = newHeight + 'px';
      debugOverlay.innerText = `Size: w: ${newWidth}, h: ${newHeight} | bx: ${step.bx || 0}, by: ${step.by || 0}`;
    };
    document.ontouchend = () => {
      document.ontouchmove = null;
      document.ontouchend = null;
      isResizing = false;
      isBubbleInteracting = false;

      const currentBx = step.bx || 0;
      const currentBy = step.by || 0;
      const clipboardText = formatGuideStepClipboard(step.x, step.y, currentBx, currentBy, newWidth, newHeight, step.target);
      navigator.clipboard.writeText(clipboardText);
      debugOverlay.innerText = `Copied: ${clipboardText}`;

      step.bWidth = Math.round(newWidth);
      step.bHeight = Math.round(newHeight);
    };
  };
  // --- BUBBLE DRAG LOGIC ---
  let bubbleWasDragged = false;
  bubble.onmousedown = (e) => {
    if (e.target === resizeHandle || e.target === playBtn || playBtn.contains(e.target)) return; // Ignore resize handle & play button
    if (e.ctrlKey) {
      e.preventDefault();
      window.removeGuide();
      return;
    }
    e.preventDefault();
    if (stepTimer) {
      clearTimeout(stepTimer);
      stepTimer = null;
      if (playBtn) playBtn.style.display = 'flex';
    }
    isBubbleInteracting = true;
    bubbleWasDragged = false;
    const startX = e.clientX;
    const startY = e.clientY;
    const m = new DOMMatrix(getComputedStyle(bubble).transform);
    const initialBx = Math.round(m.m41) || 0;
    const initialBy = Math.round(m.m42) || 0;
    let finalBx = initialBx;
    let finalBy = initialBy;
    document.onmousemove = (moveEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        bubbleWasDragged = true;
      }
      if (bubbleWasDragged) {
        finalBx = Math.round(initialBx + dx);
        finalBy = Math.round(initialBy + dy);
        bubble.style.transform = `translate(${finalBx}px, ${finalBy}px)`;
        debugOverlay.innerText = `Bubble: bx: ${finalBx}, by: ${finalBy} | x: ${step.x || 0}, y: ${step.y || 0}`;
      }
    };
    document.onmouseup = () => {
      document.onmousemove = null;
      document.onmouseup = null;
      isBubbleInteracting = false;
      if (bubbleWasDragged) {
        // Copy to clipboard
        const currentBWidth = step.bWidth || parseInt(bubble.style.width, 10) || 0;
        const currentBHeight = step.bHeight || parseInt(bubble.style.height, 10) || 0;
        const clipboardText = formatGuideStepClipboard(step.x, step.y, finalBx, finalBy, currentBWidth, currentBHeight, step.target);
        navigator.clipboard.writeText(clipboardText);
        debugOverlay.innerText = `Copied: ${clipboardText}`;
        step.bx = finalBx;
        step.by = finalBy;
      } else if (!isResizing) {
        // Handle Click (Language Switch)
        currentBubbleLang = currentBubbleLang === 'en' ? 'bg' : 'en';
        // Обновяваме текста на балона
        let newText = '';
        if (step.text) {
          if (typeof step.text === 'object') {
            newText = step.text[currentBubbleLang] || step.text['en'] || '';
          } else {
            newText = step.text;
          }
        } else if (typeof guideTexts !== 'undefined' && step.textKey) {
          newText = guideTexts[currentBubbleLang] ? guideTexts[currentBubbleLang][step.textKey] : '';
        }
        // Запазваме resize handle ако съществува, но обновяваме текста в span-а
        const span = bubble.querySelector('span');
        if (span) {
          span.innerHTML = newText;
        } else {
          // Fallback ако случайно span липсва
          bubble.innerHTML = `<span>${newText}</span>`;
          if (resizeHandle) bubble.appendChild(resizeHandle);
        }
      }
    };
  };
  // --- BUBBLE TOUCH LOGIC (Added for "Tap -> Next Step") ---
  bubble.ontouchstart = (e) => {
    // Ignore if touching resize handle or play button
    if (e.target === resizeHandle || e.target === playBtn || playBtn.contains(e.target)) return;
    e.preventDefault();
    if (stepTimer) {
      clearTimeout(stepTimer);
      stepTimer = null;
      if (playBtn) playBtn.style.display = 'flex';
    }
    isBubbleInteracting = true; // Use same flag as mouse interaction
    bubbleWasDragged = false;
    const touch = e.touches[0];
    const startX = touch.clientX;
    const startY = touch.clientY;
    const m = new DOMMatrix(getComputedStyle(bubble).transform);
    const initialBx = Math.round(m.m41) || 0;
    const initialBy = Math.round(m.m42) || 0;
    let finalBx = initialBx;
    let finalBy = initialBy;
    document.ontouchmove = (moveEvent) => {
      const moveTouch = moveEvent.touches[0];
      const dx = moveTouch.clientX - startX;
      const dy = moveTouch.clientY - startY;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        bubbleWasDragged = true;
      }
      if (bubbleWasDragged) {
        finalBx = Math.round(initialBx + dx);
        finalBy = Math.round(initialBy + dy);
        bubble.style.transform = `translate(${finalBx}px, ${finalBy}px)`;
        debugOverlay.innerText = `Bubble: bx: ${finalBx}, by: ${finalBy} | x: ${step.x || 0}, y: ${step.y || 0}`;
      }
    };
    document.ontouchend = () => {
      document.ontouchmove = null;
      document.ontouchend = null;
      isBubbleInteracting = false;
      if (bubbleWasDragged) {
        // Copy to clipboard
        const currentBWidth = step.bWidth || parseInt(bubble.style.width, 10) || 0;
        const currentBHeight = step.bHeight || parseInt(bubble.style.height, 10) || 0;
        const clipboardText = formatGuideStepClipboard(step.x, step.y, finalBx, finalBy, currentBWidth, currentBHeight, step.target);
        navigator.clipboard.writeText(clipboardText);
        debugOverlay.innerText = `Copied: ${clipboardText}`;
        step.bx = finalBx;
        step.by = finalBy;
      }
    };
  };
  // Bubble styling and initial positioning
  bubble.style.position = 'absolute';
  // Apply initial dimensions if present
  if (step.bWidth) bubble.style.width = step.bWidth + 'px';
  if (step.bHeight) bubble.style.height = step.bHeight + 'px';
  const bx = step.bx || 0;
  const by = step.by || 0;
  bubble.style.transform = `translate(${bx}px, ${by}px)`;
  const nextStep = () => {
    if (stepTimer) clearTimeout(stepTimer);
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    // Ако е single режим или stopAfter, просто затваряме
    if (single || stopAfter) {
      window.removeGuide();
      return;
    }
    // Определяме следващата стъпка
    const nextIndex = nextStepIndex !== null ? nextStepIndex : (stepIndex !== -1 ? stepIndex + 1 : -1);
    if (nextIndex !== -1 && nextIndex < activeSteps.length) {
      showStep(nextIndex);
    } else {
      window.removeGuide();
    }
  };
  img.onclick = nextStep;
  // Добавяме поддръжка за клавиатура (Enter и Space)
  const handleKeyPress = (e) => {
    // Не реагираме, ако потребителят пише в поле за въвеждане
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) {
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      document.removeEventListener('keydown', handleKeyPress);
      nextStep();
    }
  };
  document.addEventListener('keydown', handleKeyPress);
  // Премахваме слушателя при преминаване към следваща стъпка
  const originalNextStep = nextStep;
  const wrappedNextStep = () => {
    document.removeEventListener('keydown', handleKeyPress);
    originalNextStep();
  };
  // Заменяме nextStep с обвитата версия (Support Ctrl+Click to stop)
  const imgClickHandler = (e) => {
    if (e.ctrlKey) {
      window.removeGuide();
    } else {
      wrappedNextStep();
    }
  };
  img.onclick = imgClickHandler;

  // Long press logic (for stopping the guide)
  let longPressTimer;
  const longPressDuration = 800; // 800ms for long press

  const startLongPress = (e) => {
    // Only start if not already dragging
    if (isDragging) return;

    longPressTimer = setTimeout(() => {
      window.removeGuide();
      // Vibrating feedback if available
      if (navigator.vibrate) navigator.vibrate(50);
    }, longPressDuration);
  };

  const endLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  img.addEventListener('mousedown', startLongPress);
  img.addEventListener('mouseup', endLongPress);
  img.addEventListener('mouseleave', endLongPress);

  img.addEventListener('touchstart', startLongPress, { passive: true });
  img.addEventListener('touchend', endLongPress);
  img.addEventListener('touchcancel', endLongPress);
  img.addEventListener('touchmove', endLongPress, { passive: true });

  // Автоматично преминаване след 10 секунди (само ако не е single режим)
  if (!single) {
    stepTimer = setTimeout(wrappedNextStep, stepTime);
  }
  // Позициониране спрямо елемент
  const safeQueryTarget = (sel) => {
    if (!sel) return null;
    try {
      const all = document.querySelectorAll(sel);
      for (const el of all) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) return el;
      }
      return all[0] || null;
    } catch (e) { return null; }
  };
  let targetEl = safeQueryTarget(step.target);
  let scrollDelay = 0;
  if (targetEl) {
    // Scroll element into view if needed
    if (targetEl !== document.body && targetEl !== document.documentElement) {
      const rect = targetEl.getBoundingClientRect();
      const isVisible = (
        rect.top >= 0 &&
        rect.left >= 0 &&
        rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
        rect.right <= (window.innerWidth || document.documentElement.clientWidth)
      );
      if (!isVisible) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        scrollDelay = 600;
      }
    }
  } else {
    targetEl = document.body;
  }
  if (targetEl) {
    // let isDragging = false; // Moved to top of function
    let warnedHiddenTarget = false;
    // Функция за непрекъснато обновяване на позицията
    const updatePosition = () => {
      if (!container || !document.body.contains(container)) return;
      // Update Loop
      if (!img.complete) {
        animationFrameId = requestAnimationFrame(updatePosition);
        return;
      }
      // Removed strict offsetParent check to avoid deadlock

      // Ако влачим, не обновяваме автоматично, за да не пречим на потребителя
      if (!isDragging && !isBubbleInteracting && !isResizing) {
        // Целта може да се появи или да се подмени след действието на стъпката (напр. нова/пререндирана бележка)
        if (step.target && (!targetEl.isConnected || targetEl === document.body)) {
          const fresh = safeQueryTarget(step.target);
          if (fresh) targetEl = fresh;
        }
        const imgOffsetLeft = img.offsetLeft;
        const imgOffsetTop = img.offsetTop;
        const rect = targetEl.getBoundingClientRect();

        // Check if target has 0 dimensions (hidden), unless it's body/html
        const isBodyOrHtml = targetEl.tagName === 'BODY' || targetEl.tagName === 'HTML';
        if (!isBodyOrHtml && rect.width === 0 && rect.height === 0) {
          // Fallback: If target is hidden but we want to show it, center on screen
          if (container.style.transform !== 'translate(-50%, -50%)') {
            container.style.left = "50%";
            container.style.top = "50%";
            container.style.transform = "translate(-50%, -50%)";
            container.style.opacity = '1';
          }
          if (!warnedHiddenTarget) {
            warnedHiddenTarget = true;
            console.warn("[MSM] Target element hidden, centering assistant.", step.target);
          }
          animationFrameId = requestAnimationFrame(updatePosition);
          return;
        }
        warnedHiddenTarget = false;
        // Reset transform if it was centered
        container.style.transform = 'none';
        // Since container is now position: fixed, we use viewport coordinates directly
        // without adding window.scrollX/Y
        container.style.left = (rect.left + (step.x || 0) - imgOffsetLeft) + "px";
        container.style.top = (rect.top + (step.y || 0) - imgOffsetTop) + "px";

        // Show container
        if (container.style.opacity === '0') {
          container.style.transition = 'opacity 0.3s ease';
          container.style.opacity = '1';
          console.log(`[MSM] Assistant visible at ${container.style.left}, ${container.style.top}`);
        }
        // Boundary Check for Bubble
        const vpW = window.visualViewport ? window.visualViewport.width : (window.innerWidth || document.documentElement.clientWidth);
        const vpH = window.visualViewport ? window.visualViewport.height : (window.innerHeight || document.documentElement.clientHeight);
        let curBx = step.bx || 0;
        let curBy = step.by || 0;
        const bRect = bubble.getBoundingClientRect();
        const m = new DOMMatrix(getComputedStyle(bubble).transform);
        // Calculate the theoretical absolute position of the bubble based on step params
        const baseLeft = (bRect.left - m.m41) + curBx;
        const baseTop = (bRect.top - m.m42) + curBy;
        const bW = bubble.offsetWidth;
        const bH = bubble.offsetHeight;
        const baseRight = baseLeft + bW;
        const baseBottom = baseTop + bH;
        let corrX = 0;
        let corrY = 0;
        const padding = 3;
        // Check horizontal
        if (baseLeft < padding) {
          corrX = -baseLeft + padding;
        } else if (baseRight > vpW - padding) {
          corrX = Math.max((vpW - padding) - baseRight, padding - baseLeft);
        }
        // Check vertical
        if (baseTop < padding) {
          corrY = -baseTop + padding;
        } else if (baseBottom > vpH - padding) {
          corrY = (vpH - padding) - baseBottom;
        }
        // Apply transform
        if (corrX !== 0 || corrY !== 0) {
          bubble.style.transform = `translate(${curBx + corrX}px, ${curBy + corrY}px)`;
        } else {
          // Reset to original if no correction needed
          bubble.style.transform = `translate(${curBx}px, ${curBy}px)`;
        }
      }
      animationFrameId = requestAnimationFrame(updatePosition);
    };
    // Изчакваме картинката да се зареди, за да имаме коректни размери (offsetLeft/Top)
    const startPositioning = () => {
      if (scrollDelay > 0) {
        setTimeout(updatePosition, scrollDelay);
      } else {
        updatePosition();
      }
    };
    if (img.complete) {
      startPositioning();
    } else {
      img.onload = startPositioning;
    }
    // --- DRAG LOGIC FOR DEBUGGING (IMAGE/CONTAINER) ---
    let startX, startY, initialLeft, initialTop;
    let finalRelX = 0;
    let finalRelY = 0;
    let wasDragged = false;
    img.onmousedown = (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        window.removeGuide();
        return;
      }
      e.preventDefault();
      if (stepTimer) {
        clearTimeout(stepTimer);
        stepTimer = null;
        if (playBtn) playBtn.style.display = 'flex';
      }
      isDragging = true; // Спираме автоматичното позициониране
      wasDragged = false;
      startX = e.clientX;
      startY = e.clientY;
      if (!container) return;
      // Fix for drag after centering (remove transform and set absolute px)
      const rect = container.getBoundingClientRect();
      container.style.transform = 'none';
      container.style.left = rect.left + 'px';
      container.style.top = rect.top + 'px';
      container.style.position = 'fixed'; // Ensure fixed if it was centered
      initialLeft = rect.left;
      initialTop = rect.top;
      let lastIdentifiedEl = null;
      document.onmousemove = (moveEvent) => {
        if (!container) return;
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;

        // КОРЕКЦИЯ: Изчистваме таймера за дълго натискане веднага при движение,
        // дори и да е малко, за да не изчезва асистента при бавно влачене.
        if (longPressTimer && (dx !== 0 || dy !== 0)) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }

        // Отчитаме влачене (за логиката на асистента) само ако има движение над 10 пиксела
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
          wasDragged = true;
        }
        if (wasDragged) {
          container.style.left = initialLeft + dx + "px";
          container.style.top = initialTop + dy + "px";
          // Identify element based on image direction
          const currentImgRect = img.getBoundingClientRect();
          let pX = currentImgRect.right - 10; // Default (r-up/down)
          if (img.src && (img.src.includes('l-up') || img.src.includes('l-down'))) {
            pX = currentImgRect.left;
          }
          let pY = currentImgRect.top + 10; // Default (up)
          if (img.src && (img.src.includes('l-down') || img.src.includes('r-down'))) {
            pY = currentImgRect.bottom - 10;
          }
          container.style.visibility = 'hidden';
          lastIdentifiedEl = document.elementFromPoint(pX, pY);
          container.style.visibility = 'visible';
          let elId = '';
          const currentImgRectForCalc = img.getBoundingClientRect();
          let currentTargetRectForCalc = targetEl.getBoundingClientRect(); // Default
          if (lastIdentifiedEl) {
            elId = lastIdentifiedEl.id ? '#' + lastIdentifiedEl.id : lastIdentifiedEl.tagName.toLowerCase();
            if (lastIdentifiedEl.className && typeof lastIdentifiedEl.className === 'string') {
              const classes = lastIdentifiedEl.className.split(' ').filter(c => c !== 'kb-highlight'); // Filter out highlight class
              if (classes.length > 0 && !lastIdentifiedEl.id) elId += '.' + classes[0];
            }
            // Use the new element's rect for calculation
            currentTargetRectForCalc = lastIdentifiedEl.getBoundingClientRect();
          }
          finalRelX = Math.round(currentImgRectForCalc.left - currentTargetRectForCalc.left);
          finalRelY = Math.round(currentImgRectForCalc.top - currentTargetRectForCalc.top);
          debugOverlay.innerText = `Target: ${elId || 'None'} | x: ${finalRelX}, y: ${finalRelY}`;
        }
      };
      document.onmouseup = () => {
        // Ensure visibility is restored
        if (container) container.style.visibility = 'visible';
        document.onmousemove = null;
        document.onmouseup = null;
        isDragging = false; // Разрешаваме отново автоматичното позициониране
        if (wasDragged) {
          // Use lastIdentifiedEl found during drag instead of recalculating
          const currentImgRect = img.getBoundingClientRect();
          const el = lastIdentifiedEl;
          let elId = '';
          let currentTargetRectForCalc = targetEl.getBoundingClientRect(); // Default
          if (el) {
            elId = el.id ? '#' + el.id : el.tagName.toLowerCase();
            if (el.className && typeof el.className === 'string') {
              const classes = el.className.split(' ').filter(c => c !== 'kb-highlight');
              if (classes.length > 0 && !el.id) elId += '.' + classes[0];
            }
            // Use the new element's rect for calculation
            currentTargetRectForCalc = el.getBoundingClientRect();
          }
          const isGeneric = !el || el.tagName === 'BODY' || el.tagName === 'HTML';
          if (!isGeneric) {
            finalRelX = Math.round(currentImgRect.left - currentTargetRectForCalc.left);
            finalRelY = Math.round(currentImgRect.top - currentTargetRectForCalc.top);
            step.x = finalRelX;
            step.y = finalRelY;
            if (elId && elId !== step.target) {
              step.target = elId;
              const newTarget = document.querySelector(elId);
              if (newTarget) targetEl = newTarget;
            }
            const currentBx = Math.round(step.bx || 0);
            const currentBy = Math.round(step.by || 0);
            const currentBWidth = Math.round(step.bWidth || 0);
            const currentBHeight = Math.round(step.bHeight || 0);
            const clipboardText = formatGuideStepClipboard(finalRelX, finalRelY, currentBx, currentBy, currentBWidth, currentBHeight, elId);
            navigator.clipboard.writeText(clipboardText);
            debugOverlay.innerText = `Copied: ${clipboardText}`;
          } else {
            debugOverlay.innerText = `Reverted (Target: ${elId || 'None'})`;
          }
          // Reset click handler
          img.onclick = null;
          setTimeout(() => { img.onclick = imgClickHandler; }, 100);
        }
      };
    };
    // Touch support for image drag
    img.ontouchstart = (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        window.removeGuide();
        return;
      }
      e.preventDefault();
      if (stepTimer) {
        clearTimeout(stepTimer);
        stepTimer = null;
        if (playBtn) playBtn.style.display = 'flex';
      }
      isDragging = true;
      wasDragged = false;
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      container.style.transform = 'none';
      container.style.left = rect.left + 'px';
      container.style.top = rect.top + 'px';
      container.style.position = 'fixed'; // Ensure fixed if it was centered
      initialLeft = rect.left;
      initialTop = rect.top;
      let lastIdentifiedEl = null;
      document.ontouchmove = (moveEvent) => {
        const moveTouch = moveEvent.touches[0];
        const dx = moveTouch.clientX - startX;
        const dy = moveTouch.clientY - startY;

        // КОРЕКЦИЯ: Изчистваме таймера веднага при тъч движение
        if (longPressTimer && (dx !== 0 || dy !== 0)) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }

        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
          wasDragged = true;
        }
        if (wasDragged) {
          container.style.left = initialLeft + dx + "px";
          container.style.top = initialTop + dy + "px";
          // Identify element (update lastIdentifiedEl)
          const currentImgRect = img.getBoundingClientRect();
          let pX = currentImgRect.right - 10; // Default (r-up)
          if (img.src && (img.src.includes('l-up') || img.src.includes('l-down'))) {
            pX = currentImgRect.left;
          }
          let pY = currentImgRect.top + 10; // Default (up)
          if (img.src && (img.src.includes('l-down') || img.src.includes('r-down'))) {
            pY = currentImgRect.bottom - 10;
          }
          container.style.visibility = 'hidden';
          lastIdentifiedEl = document.elementFromPoint(pX, pY);
          container.style.visibility = 'visible';
          if (lastIdentifiedEl) {
            const el = lastIdentifiedEl;
            let elId = el.id ? '#' + el.id : el.tagName.toLowerCase();
            if (el.className && typeof el.className === 'string') {
              const classes = el.className.split(' ').filter(c => c !== 'kb-highlight');
              if (classes.length > 0 && !el.id) elId += '.' + classes[0];
            }
            const currentImgRectForCalc = img.getBoundingClientRect();
            const currentTargetRectForCalc = el.getBoundingClientRect();
            const finalRelX = Math.round(currentImgRectForCalc.left - currentTargetRectForCalc.left);
            const finalRelY = Math.round(currentImgRectForCalc.top - currentTargetRectForCalc.top);
            const debugOverlay = document.getElementById('msm-debug-overlay');
            if (debugOverlay) debugOverlay.innerText = `Target: ${elId || 'None'} | x: ${finalRelX}, y: ${finalRelY}`;
          }
        }
      };
      document.ontouchend = () => {
        // Ensure visibility is restored
        if (container) container.style.visibility = 'visible';
        document.ontouchmove = null;
        document.ontouchend = null;
        isDragging = false;
        if (wasDragged) {
          // Use lastIdentifiedEl instead of recalculating
          const currentImgRect = img.getBoundingClientRect();
          const el = lastIdentifiedEl;
          let elId = '';
          let currentTargetRectForCalc = targetEl.getBoundingClientRect(); // Default
          if (el) {
            elId = el.id ? '#' + el.id : el.tagName.toLowerCase();
            if (el.className && typeof el.className === 'string') {
              const classes = el.className.split(' ').filter(c => c !== 'kb-highlight');
              if (classes.length > 0 && !el.id) elId += '.' + classes[0];
            }
            // Use the new element's rect for calculation
            currentTargetRectForCalc = el.getBoundingClientRect();
          }
          const isGeneric = !el || el.tagName === 'BODY' || el.tagName === 'HTML';
          if (!isGeneric) {
            finalRelX = Math.round(currentImgRect.left - currentTargetRectForCalc.left);
            finalRelY = Math.round(currentImgRect.top - currentTargetRectForCalc.top);
            step.x = finalRelX;
            step.y = finalRelY;
            if (elId && elId !== step.target) {
              step.target = elId;
              const newTarget = document.querySelector(elId);
              if (newTarget) targetEl = newTarget;
            }
            const currentBx = Math.round(step.bx || 0);
            const currentBy = Math.round(step.by || 0);
            const currentBWidth = Math.round(step.bWidth || 0);
            const currentBHeight = Math.round(step.bHeight || 0);
            const clipboardText = formatGuideStepClipboard(finalRelX, finalRelY, currentBx, currentBy, currentBWidth, currentBHeight, elId);
            navigator.clipboard.writeText(clipboardText);
            debugOverlay.innerText = `Copied: ${clipboardText}`;
          } else {
            debugOverlay.innerText = `Reverted (Target: ${elId || 'None'})`;
          }
          // Reset click handler
          img.onclick = null;
          setTimeout(() => { img.onclick = imgClickHandler; }, 100);
        } else if (e.ctrlKey) {
          window.removeGuide();
        } else {
          wrappedNextStep();
        }
      };
    };
  }
}
// Стартиране при клик върху заглавието или ако променливата msm е true
document.addEventListener('DOMContentLoaded', () => {
  const appTitle = document.querySelector('h1[data-key="appTitle"]');
  if (appTitle) {
    appTitle.style.cursor = 'pointer';
    appTitle.style.userSelect = 'none'; // Предотвратява избор на текст
    appTitle.style.webkitUserSelect = 'none'; // За Safari
    let clickTimer = null;
    // Single click - start guide
    appTitle.addEventListener('click', () => {
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(() => {
        showStep(0);
        clickTimer = null;
      }, 300);
    });
    // Double click - center guide on screen
    const handleDoubleClick = (e) => {
      if (clickTimer) {
        clearTimeout(clickTimer);
        clickTimer = null;
      }
      e.preventDefault(); // Предотвратява избор на текст
      if (container && document.body.contains(container)) {
        // Спираме автоматичното позициониране
        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        }
        // Скриваме контейнера временно
        container.style.visibility = 'hidden';
        // Изчисляваме центъра на екрана
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const containerRect = container.getBoundingClientRect();
        const centerX = (viewportWidth - containerRect.width) / 2;
        const centerY = (viewportHeight - containerRect.height) / 2;
        // Позиционираме контейнера в центъра
        container.style.left = centerX + window.scrollX + 'px';
        container.style.top = centerY + window.scrollY + 'px';
        // Показваме контейнера отново
        container.style.visibility = 'visible';
      }
    };
    appTitle.addEventListener('dblclick', handleDoubleClick);
    // Double tap detection for mobile
    let lastTap = 0;
    appTitle.addEventListener('touchend', (e) => {
      const currentTime = new Date().getTime();
      const tapLength = currentTime - lastTap;
      if (tapLength < 500 && tapLength > 0) {
        handleDoubleClick(e);
      }
      lastTap = currentTime;
    });
  }

  // --- AUTO-START LOGIC (Outside appTitle check) ---
  // Check both window property and local variable for msm/debug
  const shouldStart = (typeof msm !== 'undefined' && msm) ||
    (window.msm) ||
    (typeof debug !== 'undefined' && debug) ||
    (window.debug);

  if (shouldStart) {
    console.log("[MSM] Auto-start triggered (debug/msm flag found)");
    // Изчакваме малко, за да се заредят шрифтове, стилове и DOM елементи
    setTimeout(() => {
      if (typeof toggleHero === 'function') {
        // Използваме toggleHero, за да задействаме debug режима (буболечката)
        toggleHero();
      }
    }, 1200);
  }
});
