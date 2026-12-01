'use strict';

const fs = require('node:fs');
const path = require('node:path');
const settings = require('./settings');
const { t: tr } = require('./i18n');
const { app, BrowserWindow, Menu, Notification, nativeTheme, session } = require('electron');
const { registerScheme, handleAppProtocol, setServerPort, APP_ORIGIN } = require('./protocol');
const vscode = require('./vscode');
const { registerIpc } = require('./ipc');
const { Setup } = require('./setup');
const { Monitor } = require('./monitor');

// Must run before `ready` so userData resolves to "%APPDATA%\Nakhla AI".
app.setName('Nakhla AI');
// Development and tests: a separate data folder, so the installed app's
// chats and settings are never touched.
if (process.env.BLAZMA_USER_DATA) app.setPath('userData', path.resolve(process.env.BLAZMA_USER_DATA));
else {
  // Installed before the rename (Blazma AI 1.0.x): keep using that folder as
  // it is. It holds the models and the engine (engine/current.json stores
  // absolute paths), so moving it would mean downloading gigabytes again.
  const old = path.join(app.getPath('appData'), 'Blazma AI');
  const now = path.join(app.getPath('appData'), 'Nakhla AI');
  if (fs.existsSync(old) && !fs.existsSync(now)) app.setPath('userData', old);
}
const crashLog = require('./crashlog');
// Windows only shows notifications for apps with an AppUserModelID.
if (process.platform === 'win32') app.setAppUserModelId('com.blazma.ai');
registerScheme();

let mainWindow = null;
const setup = new Setup();
const monitor = new Monitor(setup);

// System notifications are only for when the window is not in view; the
// page shows its own banner otherwise.
const NOTIFY_TEXT = {
  'gpu-temp': (a) => tr('gpuTemp')(a.value),
  'thermal-slowdown': () => tr('thermalSlowdown'),
  'hw-slowdown': () => tr('hwSlowdown'),
};

function onAlerts(alerts) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('monitor:alerts', alerts);
  const visible = mainWindow && mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused();
  if (visible || process.env.BLAZMA_OFFSCREEN || !Notification.isSupported()) return;
  const worst = alerts.find((a) => a.level === 'danger') || alerts[0];
  if (worst && NOTIFY_TEXT[worst.code]) new Notification({ title: 'Nakhla AI', body: NOTIFY_TEXT[worst.code](worst) }).show();
}

function sendState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('setup:state', state);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    title: 'Nakhla AI',
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0c' : '#f3f3f0',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  // BLAZMA_OFFSCREEN (screenshots, tests): the window is never shown (pages
  // are captured with capturePage), so a run does not get in the user's way.
  if (process.env.BLAZMA_OFFSCREEN) {
    mainWindow.setSkipTaskbar(true);
    mainWindow.setPosition(-32000, -32000);
    mainWindow.webContents.setBackgroundThrottling(false);
  } else mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('render-process-gone', (_e, d) => crashLog.write('page stopped', `${d.reason} (exit ${d.exitCode})`));
  mainWindow.on('closed', () => {
    mainWindow = null;
    // The hidden quick-assistant window must not keep the app alive.
    app.quit();
  });
  // A reloaded page starts without the programming page shown.
  mainWindow.webContents.on('did-start-loading', () => vscode.hideView());
  mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
}

function hardenWebContents() {
  app.on('web-contents-created', (_event, contents) => {
    // The app's pages stay on app://blazma; the VS Code view (vscode.js)
    // stays on its local server and keeps its own frames (webviews).
    contents.on('will-navigate', (event, url) => {
      if (!url.startsWith(`${APP_ORIGIN}/`) && !vscode.allowsNavigation(contents, url)) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.on('will-frame-navigate', (details) => {
      // Sub-frames: VS Code's own, and the live preview (app://preview).
      if (!details.isMainFrame && !vscode.ownsContents(contents) && !String(details.url).startsWith('app://preview/')) details.preventDefault();
    });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });

  // Only the microphone, only for the app's own page, and only audio (the
  // chat's voice input). No camera, notifications, location, etc.
  const audioOnly = (types) => Array.isArray(types) && types.length > 0 && types.every((t) => t === 'audio');
  session.defaultSession.setPermissionRequestHandler((_wc, perm, callback, details) =>
    callback(perm === 'media' && String(details.requestingUrl || '').startsWith(`${APP_ORIGIN}/`) && audioOnly(details.mediaTypes)),
  );
  session.defaultSession.setPermissionCheckHandler((_wc, perm, origin, details) => perm === 'media' && origin === APP_ORIGIN && details.mediaType === 'audio');
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    // Start with Windows was turned on in Blazma AI: the entry still points at
    // the old "Blazma AI.exe", which the update removed. Point it here.
    if (app.isPackaged && process.platform === 'win32') {
      try {
        const login = app.getLoginItemSettings();
        const stale = (login.launchItems || []).some((i) => /Blazma AI\.exe/i.test(i.path || ''));
        if (stale && !login.openAtLogin) app.setLoginItemSettings({ openAtLogin: true });
      } catch {}
    }
    hardenWebContents();
    handleAppProtocol();
    registerIpc({ setup, monitor, getWindow: () => mainWindow });

    // The CSP served with the page names the server port, so pick it first.
    setServerPort(await setup.choosePort());
    setup.on('state', sendState);
    setup.on('port-changed', (port) => {
      setServerPort(port);
      if (mainWindow) mainWindow.webContents.reload();
    });

    monitor.on('sample', (sample) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('monitor:sample', sample));
    monitor.on('alerts', onAlerts);
    monitor.startBackground();

    nativeTheme.themeSource = settings.get().theme;
    createWindow();
    setup.init();
    // Read the card's limits and the computer's details once in the
    // background, so Settings and My device open without a 2 s wait.
    setTimeout(() => monitor.info().catch(() => {}), 4000);
    // 1.0: look for a new version once, a little after start (Settings ›
    // Updates can turn it off). Only the version number is asked from GitHub.
    setTimeout(async () => {
      if (!settings.get().autoUpdateCheck || !app.isPackaged) return;
      try {
        const res = await require('./updates').checkApp();
        if (res.newer && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updates:available', { latest: res.latest, current: res.current, canInstall: res.canInstall, url: res.url });
      } catch {
        /* offline: asked again next start */
      }
    }, Number(process.env.BLAZMA_UPDATE_DELAY_MS) || 20000);
    // Quick assistant shortcut and scheduled tasks (0.2.0).
    try {
      require('./quick').apply();
    } catch (err) {
      crashLog.write('quick assistant', err);
    }
    require('./tasks').start({ setup, getWindow: () => mainWindow });
    // "عقل جهازك" (brain.js), when turned on.
    try {
      require('./brain').start((st) => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('brain:changed', st));
    } catch (err) {
      crashLog.write('brain', err);
    }
  });

  app.on('window-all-closed', () => app.quit());

  // Never leave llama-server running (and holding GPU memory) after we exit.
  // Every helper program started by the app ends with it: the embedding
  // server (مكتبتي), whisper-server (voice), sd-server (drawing) and llama-server.
  const stopHelpers = () => {
    for (const mod of ['./knowledge', './voice', './images', './vscode', './coder', './quick', './tasks', './mcp', './brain']) {
      try {
        require(mod).stop();
      } catch {
        /* already stopped */
      }
    }
  };
  app.on('will-quit', () => {
    stopHelpers();
    monitor.shutdown();
    setup.shutdownSync();
  });
  process.on('exit', () => {
    stopHelpers();
    setup.shutdownSync();
  });
  app.on('child-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit' && d.reason !== 'killed') crashLog.write(`${d.type} stopped`, `${d.reason} (exit ${d.exitCode})${d.name ? ` ${d.name}` : ''}`);
  });
  process.on('unhandledRejection', (err) => crashLog.write('unhandled rejection', err));
  process.on('uncaughtException', (err) => {
    console.error(err);
    crashLog.write('crash', err);
    stopHelpers();
    setup.shutdownSync();
    app.exit(1);
  });
}
