const { contextBridge, ipcRenderer } = require('electron');
const {
  parseSpeakerNotes,
  tokenizeLine,
  estimateDurationSeconds,
  formatDuration,
} = require('./lib/notes');

contextBridge.exposeInMainWorld('prompterAPI', {
  // Persistence
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (partial) => ipcRenderer.invoke('state:save', partial),

  // Window capabilities
  setStealth: (enabled) => ipcRenderer.invoke('window:set-stealth', enabled),
  setClickThrough: (enabled) => ipcRenderer.invoke('window:set-click-through', enabled),
  dock: (edge) => ipcRenderer.invoke('window:dock', edge),
  expand: () => ipcRenderer.invoke('window:expand'),
  toggleEdge: () => ipcRenderer.invoke('window:toggle-edge'),
  moveToDisplay: (displayId) => ipcRenderer.invoke('window:move-to-display', displayId),
  snapWebcam: () => ipcRenderer.invoke('window:snap-webcam'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),

  // Dragging (supports edge-docking)
  dragStart: () => ipcRenderer.send('window:drag-start'),
  dragMove: () => ipcRenderer.send('window:drag-move'),
  dragEnd: () => ipcRenderer.send('window:drag-end'),

  // 8-direction resizing
  resizeStart: (direction) => ipcRenderer.send('window:resize-start', { direction }),
  resizeMove: () => ipcRenderer.send('window:resize-move'),
  resizeEnd: () => ipcRenderer.send('window:resize-end'),

  // Collapsed edge chevron tab drag/click
  tabDragStart: () => ipcRenderer.send('tab:drag-start'),
  tabDragMove: () => ipcRenderer.send('tab:drag-move'),
  tabDragEnd: () => ipcRenderer.send('tab:drag-end'),

  // Import / Export .md / .txt notes
  importNotes: () => ipcRenderer.invoke('notes:import'),
  exportNotes: (payload) => ipcRenderer.invoke('notes:export', payload),

  // Event listeners from main process
  onWindowState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('window:state', handler);
    return () => ipcRenderer.removeListener('window:state', handler);
  },
  onDockPreview: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('window:dock-preview', handler);
    return () => ipcRenderer.removeListener('window:dock-preview', handler);
  },
  onShortcutAction: (callback) => {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on('shortcut:action', handler);
    return () => ipcRenderer.removeListener('shortcut:action', handler);
  },

  // Pure parsing helpers exposed safely to renderer
  notes: {
    parseSpeakerNotes,
    tokenizeLine,
    estimateDurationSeconds,
    formatDuration,
  },
});
