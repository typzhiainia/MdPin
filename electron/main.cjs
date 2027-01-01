const { app, BrowserWindow, ipcMain, globalShortcut, shell, Tray, Menu, nativeImage } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let tray = null;
let store = null;
let config = null;
let isCompactMode = false;
let normalBounds = { width: 1200, height: 780 };

const COMPACT_SIZE = { width: 400, height: 640 };

async function loadCoreModules() {
  const root = path.resolve(__dirname, '..');
  const [remoteMod, configMod] = await Promise.all([
    import(pathToFileURL(path.join(root, 'core', 'remote-store.mjs')).href),
    import(pathToFileURL(path.join(root, 'core', 'config.mjs')).href),
  ]);
  return { remoteMod, configMod };
}

function updateTrayMenu() {
  if (!tray) return;
  const pinned = mainWindow ? mainWindow.isAlwaysOnTop() : false;
  const menu = Menu.buildFromTemplate([
    {
      label: mainWindow && mainWindow.isVisible() ? '隐藏窗口' : '显示 MdPin',
      click: () => toggleWindowVisibility(),
    },
    {
      label: pinned ? '✓ 已置顶（点击取消）' : '窗口置顶',
      click: () => toggleAlwaysOnTop(),
    },
    {
      label: isCompactMode ? '切换为完整视图' : '切换为迷你便签模式',
      click: () => toggleCompactMode(),
    },
    { type: 'separator' },
    { label: '退出 MdPin', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

function toggleWindowVisibility() {
  if (!mainWindow) return;
  if (mainWindow.isVisible() && mainWindow.isFocused()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
  updateTrayMenu();
}

function toggleAlwaysOnTop(explicit) {
  if (!mainWindow) return false;
  const next = typeof explicit === 'boolean' ? explicit : !mainWindow.isAlwaysOnTop();
  mainWindow.setAlwaysOnTop(next, 'floating');
  mainWindow.webContents.send('mdpin:pin-changed', next);
  updateTrayMenu();
  return next;
}

function toggleCompactMode(explicit) {
  if (!mainWindow) return false;
  const next = typeof explicit === 'boolean' ? explicit : !isCompactMode;
  if (next === isCompactMode) return isCompactMode;

  if (next) {
    normalBounds = mainWindow.getBounds();
    mainWindow.setMinimumSize(320, 420);
    mainWindow.setSize(COMPACT_SIZE.width, COMPACT_SIZE.height, true);
  } else {
    mainWindow.setMinimumSize(320, 420);
    mainWindow.setSize(normalBounds.width || 1200, normalBounds.height || 780, true);
  }
  isCompactMode = next;
  mainWindow.webContents.send('mdpin:compact-changed', isCompactMode);
  updateTrayMenu();
  return isCompactMode;
}

function createWindow(initialConfig) {
  mainWindow = new BrowserWindow({
    width: normalBounds.width,
    height: normalBounds.height,
    minWidth: 320,
    minHeight: 420,
    title: 'MdPin · 云端 Markdown 置顶知识库',
    alwaysOnTop: Boolean(initialConfig.alwaysOnTop),
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (typeof initialConfig.opacity === 'number') {
    mainWindow.setOpacity(Math.max(0.45, Math.min(1, initialConfig.opacity)));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('MdPin · 云端 Markdown 置顶知识库');
  tray.on('click', () => toggleWindowVisibility());
  updateTrayMenu();
}

app.whenReady().then(async () => {
  const { remoteMod, configMod } = await loadCoreModules();
  config = await configMod.loadAppConfig();
  store = new remoteMod.RemoteBoardStore(config.remote);

  ipcMain.handle('mdpin:get-window-state', () => ({
    alwaysOnTop: mainWindow ? mainWindow.isAlwaysOnTop() : false,
    compact: isCompactMode,
    opacity: mainWindow ? mainWindow.getOpacity() : 1,
  }));
  ipcMain.handle('mdpin:set-always-on-top', async (_e, value) => {
    const next = toggleAlwaysOnTop(Boolean(value));
    config = await configMod.saveAppConfig({ alwaysOnTop: next });
    return next;
  });
  ipcMain.handle('mdpin:set-opacity', async (_e, value) => {
    const clamped = Math.max(0.45, Math.min(1, Number(value) || 1));
    if (mainWindow) mainWindow.setOpacity(clamped);
    config = await configMod.saveAppConfig({ opacity: clamped });
    return clamped;
  });
  ipcMain.handle('mdpin:set-compact', (_e, value) => toggleCompactMode(Boolean(value)));

  // Pure remote storage IPC (zero local data files)
  ipcMain.handle('mdpin:get-board', (_e, opts = {}) =>
    store.listBoard({ forceRefresh: Boolean(opts.forceRefresh) }),
  );
  ipcMain.handle('mdpin:create-card', (_e, input) => store.createCard(input));
  ipcMain.handle('mdpin:update-card', (_e, id, patch) => store.updateCard(id, patch));
  ipcMain.handle('mdpin:move-card', (_e, id, col) => store.moveCard(id, col));
  ipcMain.handle('mdpin:delete-card', (_e, id) => store.deleteCard(id));
  ipcMain.handle('mdpin:add-column', (_e, input) => store.addColumn(input));
  ipcMain.handle('mdpin:get-raw-markdown', (_e, id) => store.getRawMarkdown(id));
  ipcMain.handle('mdpin:save-asset', (_e, payload) => store.saveAsset(payload));
  ipcMain.handle('mdpin:read-asset', async (_e, fileName) => {
    const asset = await store.readAsset(fileName);
    return {
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      dataUrl: `data:${asset.mimeType};base64,${asset.buffer.toString('base64')}`,
    };
  });

  // Encrypted config & remote connection test
  ipcMain.handle('mdpin:get-config', () => configMod.sanitizeConfigForClient(config));
  ipcMain.handle('mdpin:save-config', async (_e, body) => {
    config = await configMod.saveAppConfig(body);
    store.configure(config.remote);
    return configMod.sanitizeConfigForClient(config);
  });
  ipcMain.handle('mdpin:remote-test', (_e, payload = {}) => store.testConnection(payload));

  // One-click in-app updater (electron-updater + GitHub Releases)
  const sendUpdateStatus = (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('mdpin:update-status', payload);
    }
  };

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdateStatus({ state: 'checking' }));
  autoUpdater.on('update-available', (info) =>
    sendUpdateStatus({ state: 'available', version: info.version, releaseNotes: info.releaseNotes || '' }),
  );
  autoUpdater.on('update-not-available', (info) =>
    sendUpdateStatus({ state: 'up-to-date', version: info?.version || app.getVersion() }),
  );
  autoUpdater.on('download-progress', (p) =>
    sendUpdateStatus({ state: 'downloading', percent: Math.round(p.percent || 0) }),
  );
  autoUpdater.on('update-downloaded', (info) =>
    sendUpdateStatus({ state: 'downloaded', version: info.version }),
  );
  autoUpdater.on('error', (err) =>
    sendUpdateStatus({ state: 'error', message: err?.message || '检查更新失败' }),
  );

  ipcMain.handle('mdpin:get-app-version', () => app.getVersion());
  ipcMain.handle('mdpin:check-update', async () => {
    if (!app.isPackaged) {
      return { state: 'dev', version: app.getVersion(), message: '开发模式不检查安装包更新，打包后生效' };
    }
    try {
      const res = await autoUpdater.checkForUpdates();
      return { state: 'checking', version: res?.updateInfo?.version || app.getVersion() };
    } catch (err) {
      return { state: 'error', message: err?.message || '检查更新失败' };
    }
  });
  ipcMain.handle('mdpin:download-update', () => autoUpdater.downloadUpdate());
  ipcMain.handle('mdpin:install-update', () => autoUpdater.quitAndInstall(false, true));

  createWindow(config);
  try {
    createTray();
  } catch {
    // Tray optional on minimal desktop environments
  }

  globalShortcut.register('CommandOrControl+Shift+M', () => toggleWindowVisibility());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(config);
  });
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
