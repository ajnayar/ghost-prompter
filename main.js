const {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  globalShortcut,
  dialog,
  Menu,
} = require('electron');
const path = require('path');
const fs = require('fs');
const {
  MIN_WIDTH,
  MIN_HEIGHT,
  TAB_THICKNESS,
  TAB_LENGTH,
  clamp,
  computeResizedBounds,
  detectDockEdge,
  findNearestEdge,
  computeDockedBounds,
  computeDockedSlideBounds,
  computeAnchoredExpandedBounds,
  computeDockedBoundsFromAnchored,
  clampBoundsToWorkArea,
  computeWebcamSnapBounds,
} = require('./lib/geometry');
const { DEFAULT_SCRIPT } = require('./lib/notes');

let mainWindow = null;

// Window interaction state
let isDocked = false;
let anchoredEdge = null; // 'left' | 'right' | 'top' | 'bottom' | null (persists across unhide for toggle)
let anchoredTabOffset = 0;
let savedShellBounds = null;
let dockedDisplayId = null;
let stealthEnabled = true;
let clickThroughEnabled = false;

// Active drag / resize sessions anchored to initial pointer & window bounds
let activeDrag = null;
let activeResize = null;
let activeTabDrag = null;

function getStateFilePath() {
  return path.join(app.getPath('userData'), 'ghost-prompter-state.json');
}

function getDefaultState() {
  return {
    scripts: [
      {
        id: 'default-demo',
        title: 'Product Walkthrough (Sample)',
        content: DEFAULT_SCRIPT,
        updatedAt: Date.now(),
      },
    ],
    activeScriptId: 'default-demo',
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
    bounds: null,
  };
}

function loadState() {
  try {
    const filePath = getStateFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const defaults = getDefaultState();
      return {
        ...defaults,
        ...parsed,
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
        scripts: Array.isArray(parsed.scripts) && parsed.scripts.length > 0
          ? parsed.scripts
          : defaults.scripts,
      };
    }
  } catch (err) {
    console.error('Failed to load state:', err.message);
  }
  return getDefaultState();
}

function saveState(nextState) {
  try {
    const filePath = getStateFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(nextState, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save state:', err.message);
  }
}

let appState = null;

function getCurrentDisplay(bounds = null) {
  const b = bounds || (mainWindow ? mainWindow.getBounds() : null);
  if (b) {
    return screen.getDisplayMatching(b);
  }
  return screen.getPrimaryDisplay();
}

function getDisplayList() {
  const primaryId = screen.getPrimaryDisplay().id;
  const currentId = mainWindow ? getCurrentDisplay().id : primaryId;
  return screen.getAllDisplays().map((d, idx) => ({
    id: d.id,
    label: d.label || (d.id === primaryId ? 'Primary Display' : `Display ${idx + 1}`),
    isPrimary: d.id === primaryId,
    isCurrent: d.id === currentId,
    bounds: d.bounds,
    workArea: d.workArea,
    scaleFactor: d.scaleFactor,
  }));
}

function extractShellBounds(windowBounds, edge) {
  if (!edge) return { ...windowBounds };
  if (edge === 'left') {
    return {
      x: windowBounds.x + TAB_THICKNESS,
      y: windowBounds.y,
      width: Math.max(MIN_WIDTH, windowBounds.width - TAB_THICKNESS),
      height: windowBounds.height,
    };
  }
  if (edge === 'right') {
    return {
      x: windowBounds.x,
      y: windowBounds.y,
      width: Math.max(MIN_WIDTH, windowBounds.width - TAB_THICKNESS),
      height: windowBounds.height,
    };
  }
  if (edge === 'top') {
    return {
      x: windowBounds.x,
      y: windowBounds.y + TAB_THICKNESS,
      width: windowBounds.width,
      height: Math.max(MIN_HEIGHT, windowBounds.height - TAB_THICKNESS),
    };
  }
  return {
    x: windowBounds.x,
    y: windowBounds.y,
    width: windowBounds.width,
    height: Math.max(MIN_HEIGHT, windowBounds.height - TAB_THICKNESS),
  };
}

function applyAlwaysOnTopAndStealth() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setContentProtection(stealthEnabled);
  // 'screen-saver' level floats above fullscreen PowerPoint/Keynote/Slides
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin') {
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mainWindow.setFullScreenable(false);
  }
}

function sendWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('window:state', {
    isDocked,
    dockedEdge: anchoredEdge,
    anchoredEdge,
    anchoredTabOffset,
    stealthEnabled,
    clickThroughEnabled,
    platform: process.platform,
    displays: getDisplayList(),
  });
}

function dockToEdge(edge) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const currentBounds = mainWindow.getBounds();
  const display = getCurrentDisplay(currentBounds);

  let targetBounds;
  if (!isDocked && anchoredEdge === edge) {
    // Re-hiding to the exact same anchored edge: keep chevron at 0px drift!
    savedShellBounds = extractShellBounds(currentBounds, anchoredEdge);
    appState.bounds = { ...savedShellBounds };
    saveState(appState);
    targetBounds = computeDockedBoundsFromAnchored(
      currentBounds,
      anchoredTabOffset,
      edge,
      display.workArea,
      TAB_THICKNESS,
      TAB_LENGTH
    );
  } else {
    if (!isDocked) {
      savedShellBounds = extractShellBounds(currentBounds, anchoredEdge);
      appState.bounds = { ...savedShellBounds };
      saveState(appState);
    }
    targetBounds = computeDockedBounds(
      savedShellBounds || currentBounds,
      edge,
      display.workArea,
      TAB_THICKNESS,
      TAB_LENGTH
    );
  }

  // Turn off click-through when docking so user can always click the chevron tab
  if (clickThroughEnabled) {
    clickThroughEnabled = false;
    mainWindow.setIgnoreMouseEvents(false);
  }

  isDocked = true;
  anchoredEdge = edge;
  dockedDisplayId = display.id;

  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(TAB_THICKNESS, TAB_THICKNESS);
  mainWindow.setBounds(targetBounds, false);
  mainWindow.setResizable(false);
  applyAlwaysOnTopAndStealth();
  sendWindowState();
}

function expandFromEdge() {
  if (!mainWindow || mainWindow.isDestroyed() || !isDocked || !anchoredEdge) return;
  const dockedBounds = mainWindow.getBounds();
  const displays = screen.getAllDisplays();
  const targetDisplay =
    displays.find((d) => d.id === dockedDisplayId) || getCurrentDisplay(dockedBounds);

  const fallback = {
    x: targetDisplay.workArea.x + Math.round((targetDisplay.workArea.width - 620) / 2),
    y: targetDisplay.workArea.y + 12,
    width: 620,
    height: 300,
  };
  const { bounds, tabOffset } = computeAnchoredExpandedBounds(
    savedShellBounds || fallback,
    dockedBounds,
    anchoredEdge,
    targetDisplay.workArea,
    TAB_THICKNESS
  );

  isDocked = false;
  anchoredTabOffset = tabOffset;

  const minW = anchoredEdge === 'left' || anchoredEdge === 'right' ? MIN_WIDTH + TAB_THICKNESS : MIN_WIDTH;
  const minH = anchoredEdge === 'top' || anchoredEdge === 'bottom' ? MIN_HEIGHT + TAB_THICKNESS : MIN_HEIGHT;

  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(minW, minH);
  mainWindow.setBounds(bounds, false);
  applyAlwaysOnTopAndStealth();
  sendWindowState();
}

function detachFromEdge() {
  if (!mainWindow || mainWindow.isDestroyed() || !anchoredEdge) return;
  const current = mainWindow.getBounds();
  const shellBounds = isDocked
    ? (savedShellBounds || current)
    : extractShellBounds(current, anchoredEdge);

  isDocked = false;
  anchoredEdge = null;
  anchoredTabOffset = 0;
  dockedDisplayId = null;

  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(MIN_WIDTH, MIN_HEIGHT);
  mainWindow.setBounds(shellBounds, false);
  savedShellBounds = { ...shellBounds };
  applyAlwaysOnTopAndStealth();
  sendWindowState();
}

function toggleEdgeVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (isDocked) {
    expandFromEdge();
  } else if (anchoredEdge) {
    dockToEdge(anchoredEdge);
  } else {
    const b = mainWindow.getBounds();
    const display = getCurrentDisplay(b);
    const edge = findNearestEdge(b, display.workArea);
    dockToEdge(edge);
  }
}

function toggleDockNearest() {
  toggleEdgeVisibility();
}

function setClickThrough(enabled) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  clickThroughEnabled = Boolean(enabled);
  if (clickThroughEnabled) {
    // Allow hovering to forward events while passing clicks straight through to slides
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    mainWindow.setIgnoreMouseEvents(false);
  }
  sendWindowState();
}

function createWindow() {
  appState = loadState();
  stealthEnabled = appState.settings.stealthEnabled !== false;

  const primary = screen.getPrimaryDisplay();
  const defaultBounds = computeWebcamSnapBounds(
    { x: 0, y: 0, width: 640, height: 300 },
    primary.workArea
  );

  let initialBounds = defaultBounds;
  if (appState.bounds && appState.bounds.width >= MIN_WIDTH && appState.bounds.height >= MIN_HEIGHT) {
    const matching = screen.getDisplayMatching(appState.bounds);
    initialBounds = clampBoundsToWorkArea(appState.bounds, matching.workArea);
  }
  savedShellBounds = { ...initialBounds };

  mainWindow = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    alwaysOnTop: true,
    resizable: true,
    skipTaskbar: false,
    title: 'GhostPrompter',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  applyAlwaysOnTopAndStealth();
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.webContents.on('did-finish-load', () => {
    sendWindowState();
  });

  mainWindow.on('moved', () => {
    if (!isDocked && mainWindow && !mainWindow.isDestroyed()) {
      const shell = extractShellBounds(mainWindow.getBounds(), anchoredEdge);
      savedShellBounds = { ...shell };
      appState.bounds = { ...shell };
      saveState(appState);
    }
  });

  mainWindow.on('resized', () => {
    if (!isDocked && mainWindow && !mainWindow.isDestroyed()) {
      const shell = extractShellBounds(mainWindow.getBounds(), anchoredEdge);
      savedShellBounds = { ...shell };
      appState.bounds = { ...shell };
      saveState(appState);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // React to HDMI/USB-C display plug/unplug events
  const handleDisplayChange = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (isDocked && anchoredEdge) {
      const displays = screen.getAllDisplays();
      const target = displays.find((d) => d.id === dockedDisplayId) || screen.getPrimaryDisplay();
      dockedDisplayId = target.id;
      const b = computeDockedBounds(
        savedShellBounds || mainWindow.getBounds(),
        anchoredEdge,
        target.workArea,
        TAB_THICKNESS,
        TAB_LENGTH
      );
      mainWindow.setBounds(b, false);
    }
    sendWindowState();
  };

  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);
  screen.on('display-metrics-changed', handleDisplayChange);
}

function registerGlobalShortcuts() {
  const shortcuts = [
    ['CommandOrControl+Shift+Space', () => mainWindow?.webContents.send('shortcut:action', 'toggle-play')],
    ['CommandOrControl+Shift+H', () => toggleDockNearest()],
    ['CommandOrControl+Shift+G', () => setClickThrough(!clickThroughEnabled)],
    ['CommandOrControl+Shift+Up', () => mainWindow?.webContents.send('shortcut:action', 'speed-up')],
    ['CommandOrControl+Shift+Down', () => mainWindow?.webContents.send('shortcut:action', 'speed-down')],
    ['CommandOrControl+Shift+[', () => mainWindow?.webContents.send('shortcut:action', 'prev-section')],
    ['CommandOrControl+Shift+]', () => mainWindow?.webContents.send('shortcut:action', 'next-section')],
    ['CommandOrControl+Shift+Left', () => dockToEdge('left')],
    ['CommandOrControl+Shift+Right', () => dockToEdge('right')],
  ];

  for (const [accel, handler] of shortcuts) {
    try {
      globalShortcut.register(accel, handler);
    } catch (err) {
      console.warn(`Could not register shortcut ${accel}:`, err.message);
    }
  }
}

function setupIPC() {
  ipcMain.handle('state:load', () => {
    return appState || loadState();
  });

  ipcMain.handle('state:save', (_event, partial) => {
    appState = {
      ...appState,
      ...partial,
      settings: {
        ...(appState.settings || {}),
        ...(partial.settings || {}),
      },
    };
    saveState(appState);
    return { ok: true };
  });

  // Stealth capture protection toggle
  ipcMain.handle('window:set-stealth', (_event, enabled) => {
    stealthEnabled = Boolean(enabled);
    if (appState && appState.settings) {
      appState.settings.stealthEnabled = stealthEnabled;
      saveState(appState);
    }
    applyAlwaysOnTopAndStealth();
    sendWindowState();
    return { stealthEnabled };
  });

  // Click-through toggle
  ipcMain.handle('window:set-click-through', (_event, enabled) => {
    setClickThrough(enabled);
    return { clickThroughEnabled };
  });

  // Dock / Expand / Toggle controls
  ipcMain.handle('window:dock', (_event, edge) => {
    if (['left', 'right', 'top', 'bottom'].includes(edge)) {
      dockToEdge(edge);
    }
    return { isDocked, dockedEdge: anchoredEdge, anchoredEdge };
  });

  ipcMain.handle('window:expand', () => {
    expandFromEdge();
    return { isDocked, dockedEdge: anchoredEdge, anchoredEdge };
  });

  ipcMain.handle('window:toggle-edge', () => {
    toggleEdgeVisibility();
    return { isDocked, dockedEdge: anchoredEdge, anchoredEdge };
  });

  // Move to display & snap under webcam
  ipcMain.handle('window:move-to-display', (_event, displayId) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    const target = screen.getAllDisplays().find((d) => d.id === displayId);
    if (!target) return { ok: false };
    if (anchoredEdge) detachFromEdge();
    const current = mainWindow.getBounds();
    const snapped = computeWebcamSnapBounds(current, target.workArea);
    mainWindow.setBounds(snapped, false);
    savedShellBounds = { ...snapped };
    appState.bounds = { ...snapped };
    saveState(appState);
    applyAlwaysOnTopAndStealth();
    sendWindowState();
    return { ok: true };
  });

  ipcMain.handle('window:snap-webcam', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    if (anchoredEdge) detachFromEdge();
    const current = mainWindow.getBounds();
    const display = getCurrentDisplay(current);
    const snapped = computeWebcamSnapBounds(current, display.workArea);
    mainWindow.setBounds(snapped, false);
    savedShellBounds = { ...snapped };
    appState.bounds = { ...snapped };
    saveState(appState);
    return { ok: true };
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  // --- Custom Smooth Window Drag (enables 4-edge drag-to-hide detection) ---
  ipcMain.on('window:drag-start', () => {
    if (!mainWindow || mainWindow.isDestroyed() || isDocked) return;
    if (anchoredEdge) {
      // Detach cleanly when user drags the floater away from its anchored edge
      detachFromEdge();
    }
    activeDrag = {
      startCursor: screen.getCursorScreenPoint(),
      startBounds: mainWindow.getBounds(),
      previewEdge: null,
    };
  });

  ipcMain.on('window:drag-move', () => {
    if (!activeDrag || !mainWindow || mainWindow.isDestroyed() || isDocked) return;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - activeDrag.startCursor.x;
    const dy = cursor.y - activeDrag.startCursor.y;
    const nextBounds = {
      x: Math.round(activeDrag.startBounds.x + dx),
      y: Math.round(activeDrag.startBounds.y + dy),
      width: activeDrag.startBounds.width,
      height: activeDrag.startBounds.height,
    };
    mainWindow.setBounds(nextBounds, false);

    // Determine active monitor under cursor so dragging between HDMI/laptop displays works naturally
    const display = screen.getDisplayNearestPoint(cursor);
    const edge = detectDockEdge(nextBounds, display.workArea, cursor, {
      cursorEdgeThreshold: 12,
      overhangThreshold: 56,
    });

    if (edge !== activeDrag.previewEdge) {
      activeDrag.previewEdge = edge;
      mainWindow.webContents.send('window:dock-preview', { edge });
    }
  });

  ipcMain.on('window:drag-end', () => {
    if (!activeDrag || !mainWindow || mainWindow.isDestroyed()) {
      activeDrag = null;
      return;
    }
    const edge = activeDrag.previewEdge;
    activeDrag = null;
    mainWindow.webContents.send('window:dock-preview', { edge: null });

    if (edge && !isDocked) {
      // Save clean in-bounds coordinates before docking so restore returns smoothly
      const current = mainWindow.getBounds();
      const display = getCurrentDisplay(current);
      savedShellBounds = clampBoundsToWorkArea(current, display.workArea);
      dockToEdge(edge);
    } else if (!isDocked) {
      const current = mainWindow.getBounds();
      savedShellBounds = { ...current };
      appState.bounds = { ...current };
      saveState(appState);
      sendWindowState();
    }
  });

  // --- Custom 8-Direction Resizing (N, S, E, W, NE, NW, SE, SW) ---
  ipcMain.on('window:resize-start', (_event, { direction }) => {
    if (!mainWindow || mainWindow.isDestroyed() || isDocked) return;
    activeResize = {
      direction,
      startCursor: screen.getCursorScreenPoint(),
      startBounds: mainWindow.getBounds(),
    };
  });

  ipcMain.on('window:resize-move', () => {
    if (!activeResize || !mainWindow || mainWindow.isDestroyed() || isDocked) return;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - activeResize.startCursor.x;
    const dy = cursor.y - activeResize.startCursor.y;
    const minW = anchoredEdge === 'left' || anchoredEdge === 'right' ? MIN_WIDTH + TAB_THICKNESS : MIN_WIDTH;
    const minH = anchoredEdge === 'top' || anchoredEdge === 'bottom' ? MIN_HEIGHT + TAB_THICKNESS : MIN_HEIGHT;
    const nextBounds = computeResizedBounds(
      activeResize.startBounds,
      activeResize.direction,
      dx,
      dy,
      { minWidth: minW, minHeight: minH }
    );
    mainWindow.setBounds(nextBounds, false);
  });

  ipcMain.on('window:resize-end', () => {
    if (!activeResize || !mainWindow || mainWindow.isDestroyed()) {
      activeResize = null;
      return;
    }
    activeResize = null;
    const current = mainWindow.getBounds();
    const shell = extractShellBounds(current, anchoredEdge);
    if (anchoredEdge === 'left' || anchoredEdge === 'right') {
      anchoredTabOffset = clamp(anchoredTabOffset, 0, Math.max(0, shell.height - TAB_LENGTH));
    } else if (anchoredEdge === 'top' || anchoredEdge === 'bottom') {
      anchoredTabOffset = clamp(anchoredTabOffset, 0, Math.max(0, shell.width - TAB_LENGTH));
    }
    savedShellBounds = { ...shell };
    appState.bounds = { ...shell };
    saveState(appState);
    if (anchoredEdge) sendWindowState();
  });

  // --- Edge Chevron Tab: Click toggles Hide/Unhide; Drag slides along edge or pulls out ---
  ipcMain.on('tab:drag-start', () => {
    if (!mainWindow || mainWindow.isDestroyed() || !anchoredEdge) return;
    activeTabDrag = {
      startCursor: screen.getCursorScreenPoint(),
      startBounds: mainWindow.getBounds(),
      movedDistance: 0,
      pulledOut: false,
      startedDocked: isDocked,
    };
  });

  ipcMain.on('tab:drag-move', () => {
    if (!activeTabDrag || !mainWindow || mainWindow.isDestroyed() || !anchoredEdge) return;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - activeTabDrag.startCursor.x;
    const dy = cursor.y - activeTabDrag.startCursor.y;
    activeTabDrag.movedDistance = Math.hypot(dx, dy);

    if (!activeTabDrag.startedDocked) return;

    // Pull inward > 36px from the hidden edge to pop it right back out
    const pullThreshold = 36;
    const pulledInward =
      (anchoredEdge === 'left' && dx > pullThreshold) ||
      (anchoredEdge === 'right' && dx < -pullThreshold) ||
      (anchoredEdge === 'top' && dy > pullThreshold) ||
      (anchoredEdge === 'bottom' && dy < -pullThreshold);

    if (pulledInward) {
      activeTabDrag.pulledOut = true;
      activeTabDrag = null;
      expandFromEdge();
      return;
    }

    const display = getCurrentDisplay(activeTabDrag.startBounds);
    const nextBounds = computeDockedSlideBounds(
      activeTabDrag.startBounds,
      anchoredEdge,
      dx,
      dy,
      display.workArea
    );
    mainWindow.setPosition(nextBounds.x, nextBounds.y, false);
  });

  ipcMain.on('tab:drag-end', () => {
    if (!activeTabDrag) return;
    const wasClick = activeTabDrag.movedDistance < 6 && !activeTabDrag.pulledOut;
    activeTabDrag = null;
    if (wasClick && anchoredEdge) {
      toggleEdgeVisibility();
    }
  });

  // --- Native Import / Export Speaker Notes (.md / .txt) ---
  ipcMain.handle('notes:import', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Speaker Notes',
      properties: ['openFile'],
      filters: [
        { name: 'Notes (Markdown & Text)', extensions: ['md', 'txt', 'markdown'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || !result.filePaths.length) return null;
    const filePath = result.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    const title = path.basename(filePath, path.extname(filePath));
    return { title, content };
  });

  ipcMain.handle('notes:export', async (_event, { title, content }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    const safeName = (title || 'speaker-notes').replace(/[^a-z0-9-_ ]/gi, '').trim() || 'speaker-notes';
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Speaker Notes',
      defaultPath: `${safeName}.md`,
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Plain Text', extensions: ['txt'] },
      ],
    });
    if (result.canceled || !result.filePath) return { ok: false };
    fs.writeFileSync(result.filePath, content || '', 'utf8');
    return { ok: true, filePath: result.filePath };
  });
}

app.whenReady().then(() => {
  // Keep default macOS edit shortcuts (Copy/Paste/Undo) working in the notes editor
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }

  setupIPC();
  createWindow();
  registerGlobalShortcuts();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else if (isDocked) {
      expandFromEdge();
    }
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
