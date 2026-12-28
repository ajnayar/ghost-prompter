/* GhostPrompter Renderer Controller */
(() => {
  const api = window.prompterAPI;

  const els = {
    body: document.body,
    shell: document.getElementById('prompter-shell'),
    edgeTab: document.getElementById('edge-tab'),
    dockPreview: document.getElementById('dock-preview'),
    dockPreviewLabel: document.getElementById('dock-preview-label'),
    dragStrip: document.getElementById('drag-strip'),
    gearBtn: document.getElementById('gear-btn'),
    controlPanel: document.getElementById('control-panel'),
    stealthBtn: document.getElementById('stealth-btn'),
    stealthLabel: document.getElementById('stealth-label'),
    clickthroughBadge: document.getElementById('clickthrough-badge'),
    modeToggleBtn: document.getElementById('mode-toggle-btn'),
    closeBtn: document.getElementById('close-btn'),
    displayList: document.getElementById('display-list'),
    snapWebcamBtn: document.getElementById('snap-webcam-btn'),
    prevSectionBtn: document.getElementById('prev-section-btn'),
    nextSectionBtn: document.getElementById('next-section-btn'),
    slideIndicator: document.getElementById('slide-indicator'),
    promptView: document.getElementById('prompt-view'),
    editorView: document.getElementById('editor-view'),
    eyeLine: document.getElementById('eye-line'),
    prompterScroll: document.getElementById('prompter-scroll'),
    prompterContent: document.getElementById('prompter-content'),
    controlsBar: document.getElementById('prompt-controls'),
    playBtn: document.getElementById('play-btn'),
    playIcon: document.getElementById('play-icon'),
    resetBtn: document.getElementById('reset-btn'),
    speedDownBtn: document.getElementById('speed-down-btn'),
    speedUpBtn: document.getElementById('speed-up-btn'),
    wpmDisplay: document.getElementById('wpm-display'),
    fontDownBtn: document.getElementById('font-down-btn'),
    fontUpBtn: document.getElementById('font-up-btn'),
    timerDisplay: document.getElementById('timer-display'),
    estDisplay: document.getElementById('est-display'),
    clickthroughBtn: document.getElementById('clickthrough-btn'),
    progressFill: document.getElementById('progress-fill'),
    // Editor controls
    scriptSelect: document.getElementById('script-select'),
    newScriptBtn: document.getElementById('new-script-btn'),
    deleteScriptBtn: document.getElementById('delete-script-btn'),
    importBtn: document.getElementById('import-btn'),
    exportBtn: document.getElementById('export-btn'),
    scriptTitleInput: document.getElementById('script-title-input'),
    notesTextarea: document.getElementById('notes-textarea'),
    editorStats: document.getElementById('editor-stats'),
    startPresentingBtn: document.getElementById('start-presenting-btn'),
    // Settings
    opacitySlider: document.getElementById('opacity-slider'),
    opacityVal: document.getElementById('opacity-val'),
    lineheightSlider: document.getElementById('lineheight-slider'),
    lineheightVal: document.getElementById('lineheight-val'),
    eyelineToggle: document.getElementById('eyeline-toggle'),
    textStyleSelect: document.getElementById('textstyle-select'),
    mirrorToggle: document.getElementById('mirror-toggle'),
  };

  let state = {
    scripts: [],
    activeScriptId: null,
    settings: {
      fontSize: 15,
      lineHeight: 1.55,
      opacity: 0,
      wpm: 145,
      showEyeLine: true,
      stealthEnabled: true,
      mirrorHorizontal: false,
      textStyle: 'subtitle',
    },
  };

  let windowState = {
    isDocked: false,
    dockedEdge: null,
    anchoredEdge: null,
    anchoredTabOffset: 0,
    stealthEnabled: true,
    clickThroughEnabled: false,
    platform: 'darwin',
    displays: [],
  };

  let currentMode = 'prompt'; // 'prompt' | 'edit'
  let sections = [];
  let activeSectionIndex = 0;

  let isPlaying = false;
  let rafId = null;
  let lastFrameTime = null;
  let subPixelScroll = 0;
  let elapsedSeconds = 0;
  let saveTimer = null;

  function setPanelOpen(open) {
    els.controlPanel.hidden = !open;
    els.gearBtn.setAttribute('aria-expanded', String(Boolean(open)));
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      api.saveState({
        scripts: state.scripts,
        activeScriptId: state.activeScriptId,
        settings: state.settings,
      });
    }, 250);
  }

  function getActiveScript() {
    return (
      state.scripts.find((s) => s.id === state.activeScriptId) ||
      state.scripts[0]
    );
  }

  function applySettingsToDOM() {
    const s = state.settings;
    const opacity = typeof s.opacity === 'number' ? s.opacity : 0;
    document.documentElement.style.setProperty('--bg-opacity', String(opacity));
    document.documentElement.style.setProperty('--font-size', `${s.fontSize}px`);
    document.documentElement.style.setProperty('--line-height', String(s.lineHeight));

    els.opacitySlider.value = String(opacity);
    const pct = Math.round(opacity * 100);
    els.opacityVal.textContent = pct === 0 ? '0% (Clear)' : `${pct}%`;

    els.lineheightSlider.value = String(s.lineHeight);
    els.lineheightVal.textContent = Number(s.lineHeight).toFixed(2);

    els.eyelineToggle.checked = Boolean(s.showEyeLine);
    els.eyeLine.hidden = !s.showEyeLine;

    const textStyle = s.textStyle || 'subtitle';
    els.textStyleSelect.value = textStyle;
    els.body.dataset.textStyle = textStyle;

    els.mirrorToggle.checked = Boolean(s.mirrorHorizontal);
    els.prompterScroll.classList.toggle('mirrored', Boolean(s.mirrorHorizontal));

    els.wpmDisplay.textContent = String(s.wpm);
    updateEstimates();
  }

  function updateShortcutLabels(platform) {
    const mod = platform === 'darwin' ? '⌘⇧' : 'Ctrl+Shift+';
    document.getElementById('sc-play').textContent = `${mod}Space`;
    document.getElementById('sc-hide').textContent = `${mod}H`;
    document.getElementById('sc-ghost').textContent = `${mod}G`;
    document.getElementById('sc-speed').textContent = `${mod}↑ / ↓`;
    document.getElementById('sc-slides').textContent = `${mod}[ / ]`;
    els.clickthroughBadge.textContent = `Pass (${mod}G)`;
  }

  function renderWindowState(next) {
    windowState = { ...windowState, ...next };
    const edge = windowState.anchoredEdge || windowState.dockedEdge || '';
    const docked = Boolean(windowState.isDocked);
    els.body.dataset.docked = String(docked);
    els.body.dataset.dockEdge = edge;

    if (typeof windowState.anchoredTabOffset === 'number') {
      document.documentElement.style.setProperty('--tab-offset', `${windowState.anchoredTabOffset}px`);
    }

    els.shell.hidden = docked;
    els.edgeTab.hidden = !edge;
    if (docked) setPanelOpen(false);

    if (edge) {
      els.edgeTab.setAttribute(
        'aria-label',
        docked ? `Unhide teleprompter from ${edge} edge` : `Hide teleprompter behind ${edge} edge`
      );
      els.edgeTab.title = docked
        ? 'Click or pull inward to unhide • Drag along edge to reposition'
        : 'Click to hide back behind screen edge';
    }

    // Stealth indicator on both gear dot and H/V button
    const stealthOn = Boolean(windowState.stealthEnabled);
    els.stealthBtn.classList.toggle('stealth-on', stealthOn);
    els.stealthBtn.classList.toggle('stealth-off', !stealthOn);
    els.gearBtn.classList.toggle('stealth-on', stealthOn);
    els.gearBtn.classList.toggle('stealth-off', !stealthOn);
    els.stealthLabel.textContent = stealthOn ? 'H' : 'V';

    // Click-through indicator
    els.clickthroughBadge.hidden = !windowState.clickThroughEnabled;
    els.clickthroughBtn.classList.toggle('active', Boolean(windowState.clickThroughEnabled));

    updateShortcutLabels(windowState.platform);
    renderDisplays(windowState.displays || []);
  }

  function renderDisplays(displays) {
    els.displayList.textContent = '';
    displays.forEach((d) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `display-item${d.isCurrent ? ' current' : ''}`;

      const left = document.createElement('div');
      const title = document.createElement('div');
      title.textContent = d.label + (d.isPrimary ? ' (Primary)' : '');
      const meta = document.createElement('div');
      meta.className = 'display-meta';
      meta.textContent = `${d.bounds.width}×${d.bounds.height}`;
      left.append(title, meta);

      const badge = document.createElement('span');
      badge.className = 'display-meta';
      badge.textContent = d.isCurrent ? 'Active' : 'Move →';

      btn.append(left, badge);
      btn.addEventListener('click', () => {
        setPanelOpen(false);
        api.moveToDisplay(d.id);
      });
      els.displayList.appendChild(btn);
    });
  }

  function renderScriptSelector() {
    els.scriptSelect.textContent = '';
    state.scripts.forEach((script) => {
      const opt = document.createElement('option');
      opt.value = script.id;
      opt.textContent = script.title || 'Untitled Script';
      if (script.id === state.activeScriptId) opt.selected = true;
      els.scriptSelect.appendChild(opt);
    });
    const active = getActiveScript();
    if (active) {
      els.scriptTitleInput.value = active.title || '';
      els.notesTextarea.value = active.content || '';
    }
    els.deleteScriptBtn.disabled = state.scripts.length <= 1;
  }

  function appendTokenizedText(container, text) {
    const tokens = api.notes.tokenizeLine(text);
    for (const token of tokens) {
      if (token.type === 'strong') {
        const strong = document.createElement('span');
        strong.className = 'note-strong';
        strong.textContent = token.value;
        container.appendChild(strong);
      } else if (token.type === 'cue') {
        container.appendChild(document.createTextNode(`[${token.value}]`));
      } else {
        container.appendChild(document.createTextNode(token.value));
      }
    }
  }

  function updateSlideIndicator() {
    const total = Math.max(1, sections.length);
    activeSectionIndex = Math.max(0, Math.min(total - 1, activeSectionIndex));
    els.slideIndicator.textContent = `Slide ${activeSectionIndex + 1}`;
    els.prevSectionBtn.disabled = activeSectionIndex <= 0;
    els.nextSectionBtn.disabled = activeSectionIndex >= total - 1;
  }

  function renderPrompter() {
    const active = getActiveScript();
    sections = api.notes.parseSpeakerNotes(active ? active.content : '');
    updateSlideIndicator();

    els.prompterContent.textContent = '';
    sections.forEach((sec, idx) => {
      const sectionEl = document.createElement('article');
      sectionEl.className = 'note-section';
      sectionEl.dataset.sectionIndex = String(idx);

      const heading = document.createElement('div');
      heading.className = 'note-section-heading';
      heading.textContent = sec.title;
      sectionEl.appendChild(heading);

      let paragraphBuffer = [];
      const flushParagraph = () => {
        if (paragraphBuffer.length === 0) return;
        const p = document.createElement('p');
        p.className = 'note-paragraph';
        appendTokenizedText(p, paragraphBuffer.join(' '));
        sectionEl.appendChild(p);
        paragraphBuffer = [];
      };

      for (const rawLine of sec.lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          flushParagraph();
        } else if (/^[-*•]\s+/.test(trimmed)) {
          flushParagraph();
          const bullet = document.createElement('div');
          bullet.className = 'note-bullet';
          appendTokenizedText(bullet, trimmed.replace(/^[-*•]\s+/, ''));
          sectionEl.appendChild(bullet);
        } else {
          paragraphBuffer.push(trimmed);
        }
      }
      flushParagraph();

      els.prompterContent.appendChild(sectionEl);
    });

    updateEstimates();
    updateScrollProgress();
  }

  function updateEstimates() {
    const totalWords = sections.reduce((sum, s) => sum + (s.wordCount || 0), 0);
    const estSec = api.notes.estimateDurationSeconds(totalWords, state.settings.wpm);
    const formatted = api.notes.formatDuration(estSec);
    els.estDisplay.textContent = `/ ${formatted}`;
    els.editorStats.textContent = `${totalWords} spoken words • Est. ${formatted} at ${state.settings.wpm} WPM`;
  }

  function updateScrollProgress() {
    const scroller = els.prompterScroll;
    const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const pct = Math.max(0, Math.min(100, (scroller.scrollTop / maxScroll) * 100));
    els.progressFill.style.width = `${pct.toFixed(1)}%`;

    const sectionNodes = els.prompterContent.querySelectorAll('.note-section');
    const eyeY = scroller.scrollTop + scroller.clientHeight * 0.25;
    let nextActive = 0;
    sectionNodes.forEach((node, idx) => {
      if (node.offsetTop <= eyeY + 12) {
        nextActive = idx;
      }
    });
    if (nextActive !== activeSectionIndex) {
      activeSectionIndex = nextActive;
      updateSlideIndicator();
    }
  }

  function jumpToSection(index) {
    if (sections.length === 0) return;
    const clamped = Math.max(0, Math.min(sections.length - 1, index));
    activeSectionIndex = clamped;
    const target = els.prompterContent.querySelector(`[data-section-index="${clamped}"]`);
    if (target) {
      const offset = Math.max(0, target.offsetTop - els.prompterScroll.clientHeight * 0.2);
      els.prompterScroll.scrollTo({ top: offset, behavior: 'smooth' });
      subPixelScroll = offset;
    }
    updateSlideIndicator();
  }

  function computePixelsPerSecond() {
    const totalWords = sections.reduce((sum, s) => sum + (s.wordCount || 0), 0);
    const totalDuration = api.notes.estimateDurationSeconds(totalWords, state.settings.wpm);
    const maxScroll = Math.max(0, els.prompterScroll.scrollHeight - els.prompterScroll.clientHeight);
    if (totalDuration > 0 && maxScroll > 20) {
      return maxScroll / totalDuration;
    }
    return (state.settings.wpm / 140) * (state.settings.fontSize * 1.4);
  }

  function setPlaying(nextPlaying) {
    isPlaying = Boolean(nextPlaying);
    els.playBtn.classList.toggle('playing', isPlaying);
    els.playIcon.textContent = isPlaying ? '❚❚' : '▶';

    if (isPlaying) {
      if (currentMode !== 'prompt') setMode('prompt');
      lastFrameTime = performance.now();
      subPixelScroll = els.prompterScroll.scrollTop;
      const tick = (now) => {
        if (!isPlaying) return;
        const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
        lastFrameTime = now;

        elapsedSeconds += dt;
        els.timerDisplay.textContent = api.notes.formatDuration(elapsedSeconds);

        const maxScroll = els.prompterScroll.scrollHeight - els.prompterScroll.clientHeight;
        if (els.prompterScroll.scrollTop < maxScroll) {
          subPixelScroll += computePixelsPerSecond() * dt;
          els.prompterScroll.scrollTop = subPixelScroll;
        } else {
          setPlaying(false);
          return;
        }

        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function resetPrompter() {
    setPlaying(false);
    elapsedSeconds = 0;
    subPixelScroll = 0;
    els.timerDisplay.textContent = '00:00';
    els.prompterScroll.scrollTo({ top: 0, behavior: 'smooth' });
    updateScrollProgress();
  }

  function setMode(mode) {
    currentMode = mode;
    els.body.dataset.mode = mode;
    const isEdit = mode === 'edit';
    els.promptView.hidden = isEdit;
    els.editorView.hidden = !isEdit;
    els.controlsBar.hidden = isEdit;
    els.modeToggleBtn.textContent = isEdit ? 'Prompt' : 'Edit';
    els.modeToggleBtn.classList.toggle('active', isEdit);
    setPanelOpen(false);
    if (isEdit) {
      setPlaying(false);
      els.notesTextarea.focus();
    } else {
      renderPrompter();
    }
  }

  function adjustWpm(delta) {
    state.settings.wpm = Math.max(40, Math.min(260, state.settings.wpm + delta));
    applySettingsToDOM();
    scheduleSave();
  }

  function adjustFontSize(delta) {
    state.settings.fontSize = Math.max(11, Math.min(36, state.settings.fontSize + delta));
    applySettingsToDOM();
    scheduleSave();
  }

  // =========================================================
  // CUSTOM POINTER-CAPTURED DRAG, 8-WAY RESIZE & EDGE TAB
  // =========================================================
  function bindWindowInteractions() {
    // 1. Invisible top drag strip (drag anywhere along top edge; pull past any edge to hide)
    let draggingWindow = false;
    els.dragStrip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, input, select, label')) return;
      draggingWindow = true;
      els.dragStrip.setPointerCapture(e.pointerId);
      api.dragStart();
    });

    els.dragStrip.addEventListener('pointermove', () => {
      if (!draggingWindow) return;
      api.dragMove();
    });

    const endDrag = (e) => {
      if (!draggingWindow) return;
      draggingWindow = false;
      try { els.dragStrip.releasePointerCapture(e.pointerId); } catch (_) {}
      api.dragEnd();
    };
    els.dragStrip.addEventListener('pointerup', endDrag);
    els.dragStrip.addEventListener('pointercancel', endDrag);

    // 2. 8-direction resize handles
    document.querySelectorAll('.resize-handle').forEach((handle) => {
      let resizing = false;
      const direction = handle.dataset.resize;

      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        resizing = true;
        handle.setPointerCapture(e.pointerId);
        api.resizeStart(direction);
      });

      handle.addEventListener('pointermove', () => {
        if (!resizing) return;
        api.resizeMove();
      });

      const endResize = (e) => {
        if (!resizing) return;
        resizing = false;
        try { handle.releasePointerCapture(e.pointerId); } catch (_) {}
        api.resizeEnd();
      };
      handle.addEventListener('pointerup', endResize);
      handle.addEventListener('pointercancel', endResize);
    });

    // 3. Edge chevron tab (click toggles Hide <-> Unhide; drag slides along edge while hidden)
    let draggingTab = false;
    els.edgeTab.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      draggingTab = true;
      els.edgeTab.setPointerCapture(e.pointerId);
      api.tabDragStart();
    });

    els.edgeTab.addEventListener('pointermove', () => {
      if (!draggingTab) return;
      api.tabDragMove();
    });

    const endTabDrag = (e) => {
      if (!draggingTab) return;
      draggingTab = false;
      try { els.edgeTab.releasePointerCapture(e.pointerId); } catch (_) {}
      api.tabDragEnd();
    };
    els.edgeTab.addEventListener('pointerup', endTabDrag);
    els.edgeTab.addEventListener('pointercancel', endTabDrag);

    els.edgeTab.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        api.toggleEdge();
      }
    });
  }

  function bindUIEvents() {
    // Gear button toggles the single unified control drawer
    els.gearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPanelOpen(els.controlPanel.hidden);
    });

    // Clicking outside the control panel closes it cleanly back to pure clear notes
    document.addEventListener('pointerdown', (e) => {
      if (els.controlPanel.hidden) return;
      if (e.target.closest('#control-panel, #gear-btn')) return;
      setPanelOpen(false);
    });

    els.stealthBtn.addEventListener('click', () => {
      const next = !windowState.stealthEnabled;
      state.settings.stealthEnabled = next;
      api.setStealth(next);
    });

    els.modeToggleBtn.addEventListener('click', () => {
      setMode(currentMode === 'prompt' ? 'edit' : 'prompt');
    });

    els.startPresentingBtn.addEventListener('click', () => setMode('prompt'));
    els.closeBtn.addEventListener('click', () => api.closeWindow());

    // 4-piece rectangular edge-dock block buttons
    document.querySelectorAll('[data-dock]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setPanelOpen(false);
        api.dock(btn.dataset.dock);
      });
    });

    els.snapWebcamBtn.addEventListener('click', () => {
      setPanelOpen(false);
      api.snapWebcam();
    });

    // Playback & controls
    els.playBtn.addEventListener('click', () => setPlaying(!isPlaying));
    els.resetBtn.addEventListener('click', resetPrompter);
    els.prevSectionBtn.addEventListener('click', () => jumpToSection(activeSectionIndex - 1));
    els.nextSectionBtn.addEventListener('click', () => jumpToSection(activeSectionIndex + 1));
    els.speedDownBtn.addEventListener('click', () => adjustWpm(-5));
    els.speedUpBtn.addEventListener('click', () => adjustWpm(5));
    els.fontDownBtn.addEventListener('click', () => adjustFontSize(-2));
    els.fontUpBtn.addEventListener('click', () => adjustFontSize(2));
    els.clickthroughBtn.addEventListener('click', () => {
      setPanelOpen(false);
      api.setClickThrough(!windowState.clickThroughEnabled);
    });

    els.prompterScroll.addEventListener('scroll', () => {
      if (isPlaying) {
        if (Math.abs(els.prompterScroll.scrollTop - subPixelScroll) > 3) {
          subPixelScroll = els.prompterScroll.scrollTop;
        }
      }
      updateScrollProgress();
    });

    // Settings controls
    els.opacitySlider.addEventListener('input', (e) => {
      state.settings.opacity = parseFloat(e.target.value);
      applySettingsToDOM();
      scheduleSave();
    });

    els.lineheightSlider.addEventListener('input', (e) => {
      state.settings.lineHeight = parseFloat(e.target.value);
      applySettingsToDOM();
      scheduleSave();
    });

    els.eyelineToggle.addEventListener('change', (e) => {
      state.settings.showEyeLine = e.target.checked;
      applySettingsToDOM();
      scheduleSave();
    });

    els.textStyleSelect.addEventListener('change', (e) => {
      state.settings.textStyle = e.target.value;
      applySettingsToDOM();
      scheduleSave();
    });

    els.mirrorToggle.addEventListener('change', (e) => {
      state.settings.mirrorHorizontal = e.target.checked;
      applySettingsToDOM();
      scheduleSave();
    });

    // Script editor events
    els.scriptSelect.addEventListener('change', (e) => {
      state.activeScriptId = e.target.value;
      renderScriptSelector();
      renderPrompter();
      scheduleSave();
    });

    els.scriptTitleInput.addEventListener('input', (e) => {
      const active = getActiveScript();
      if (!active) return;
      active.title = e.target.value;
      active.updatedAt = Date.now();
      const opt = els.scriptSelect.querySelector(`option[value="${active.id}"]`);
      if (opt) opt.textContent = active.title || 'Untitled Script';
      scheduleSave();
    });

    els.notesTextarea.addEventListener('input', (e) => {
      const active = getActiveScript();
      if (!active) return;
      active.content = e.target.value;
      active.updatedAt = Date.now();
      sections = api.notes.parseSpeakerNotes(active.content);
      updateEstimates();
      scheduleSave();
    });

    document.querySelectorAll('.cue-insert-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snippet = btn.dataset.insert.replace(/\\n/g, '\n');
        const ta = els.notesTextarea;
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = start + snippet.length;
        ta.focus();
        ta.dispatchEvent(new Event('input'));
      });
    });

    els.newScriptBtn.addEventListener('click', () => {
      const id = `script-${Date.now()}`;
      state.scripts.unshift({
        id,
        title: `Presentation ${state.scripts.length + 1}`,
        content: '## Slide 1\nStart typing your speaker notes here.\n',
        updatedAt: Date.now(),
      });
      state.activeScriptId = id;
      renderScriptSelector();
      renderPrompter();
      scheduleSave();
    });

    els.deleteScriptBtn.addEventListener('click', () => {
      if (state.scripts.length <= 1) return;
      state.scripts = state.scripts.filter((s) => s.id !== state.activeScriptId);
      state.activeScriptId = state.scripts[0].id;
      renderScriptSelector();
      renderPrompter();
      scheduleSave();
    });

    els.importBtn.addEventListener('click', async () => {
      const imported = await api.importNotes();
      if (!imported) return;
      const id = `script-${Date.now()}`;
      state.scripts.unshift({
        id,
        title: imported.title,
        content: imported.content,
        updatedAt: Date.now(),
      });
      state.activeScriptId = id;
      renderScriptSelector();
      renderPrompter();
      scheduleSave();
    });

    els.exportBtn.addEventListener('click', async () => {
      const active = getActiveScript();
      if (!active) return;
      await api.exportNotes({ title: active.title, content: active.content });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.controlPanel.hidden) {
        setPanelOpen(false);
        return;
      }
      if (currentMode === 'edit') return;
      if (e.target.closest('input, textarea, select')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying(!isPlaying);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        adjustWpm(5);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        adjustWpm(-5);
      } else if (e.key === '[') {
        jumpToSection(activeSectionIndex - 1);
      } else if (e.key === ']') {
        jumpToSection(activeSectionIndex + 1);
      }
    });

    api.onWindowState(renderWindowState);

    api.onDockPreview(({ edge }) => {
      if (edge) {
        els.shell.dataset.dockPreview = edge;
        els.dockPreview.hidden = false;
        const labels = {
          left: 'Release to hide behind Left Edge ›',
          right: '‹ Release to hide behind Right Edge',
          top: '⌄ Release to hide behind Top Edge',
          bottom: '⌃ Release to hide behind Bottom Edge',
        };
        els.dockPreviewLabel.textContent = labels[edge] || 'Release to hide';
      } else {
        delete els.shell.dataset.dockPreview;
        els.dockPreview.hidden = true;
      }
    });

    api.onShortcutAction((action) => {
      switch (action) {
        case 'toggle-play':
          setPlaying(!isPlaying);
          break;
        case 'speed-up':
          adjustWpm(5);
          break;
        case 'speed-down':
          adjustWpm(-5);
          break;
        case 'prev-section':
          jumpToSection(activeSectionIndex - 1);
          break;
        case 'next-section':
          jumpToSection(activeSectionIndex + 1);
          break;
      }
    });
  }

  async function init() {
    const loaded = await api.loadState();
    state = {
      ...state,
      ...loaded,
      settings: { ...state.settings, ...(loaded.settings || {}) },
    };

    bindWindowInteractions();
    bindUIEvents();
    applySettingsToDOM();
    renderScriptSelector();
    renderPrompter();
  }

  init();
})();
