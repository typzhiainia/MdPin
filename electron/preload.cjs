const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mdpinDesktop', {
  isDesktop: true,
  getWindowState: () => ipcRenderer.invoke('mdpin:get-window-state'),
  setAlwaysOnTop: (value) => ipcRenderer.invoke('mdpin:set-always-on-top', value),
  setOpacity: (value) => ipcRenderer.invoke('mdpin:set-opacity', value),
  setCompact: (value) => ipcRenderer.invoke('mdpin:set-compact', value),

  getBoard: (opts) => ipcRenderer.invoke('mdpin:get-board', opts),
  createCard: (input) => ipcRenderer.invoke('mdpin:create-card', input),
  updateCard: (id, patch) => ipcRenderer.invoke('mdpin:update-card', id, patch),
  moveCard: (id, col) => ipcRenderer.invoke('mdpin:move-card', id, col),
  deleteCard: (id) => ipcRenderer.invoke('mdpin:delete-card', id),
  addColumn: (input) => ipcRenderer.invoke('mdpin:add-column', input),
  getRawMarkdown: (id) => ipcRenderer.invoke('mdpin:get-raw-markdown', id),
  saveAsset: (payload) => ipcRenderer.invoke('mdpin:save-asset', payload),
  readAsset: (fileName) => ipcRenderer.invoke('mdpin:read-asset', fileName),

  getConfig: () => ipcRenderer.invoke('mdpin:get-config'),
  saveConfig: (body) => ipcRenderer.invoke('mdpin:save-config', body),
  remoteTest: (payload) => ipcRenderer.invoke('mdpin:remote-test', payload),

  getAppVersion: () => ipcRenderer.invoke('mdpin:get-app-version'),
  checkUpdate: () => ipcRenderer.invoke('mdpin:check-update'),
  downloadUpdate: () => ipcRenderer.invoke('mdpin:download-update'),
  installUpdate: () => ipcRenderer.invoke('mdpin:install-update'),
  onUpdateStatus: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('mdpin:update-status', handler);
    return () => ipcRenderer.removeListener('mdpin:update-status', handler);
  },

  onPinChanged: (cb) => {
    const handler = (_e, value) => cb(value);
    ipcRenderer.on('mdpin:pin-changed', handler);
    return () => ipcRenderer.removeListener('mdpin:pin-changed', handler);
  },
  onCompactChanged: (cb) => {
    const handler = (_e, value) => cb(value);
    ipcRenderer.on('mdpin:compact-changed', handler);
    return () => ipcRenderer.removeListener('mdpin:compact-changed', handler);
  },
});
