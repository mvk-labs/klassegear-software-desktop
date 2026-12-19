const { app, BrowserWindow, Menu, ipcMain, net, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const TARGET_URL = 'https://keyboard.klassegear.software/#/';
const ALLOWED_ORIGIN = 'https://keyboard.klassegear.software';
const APP_TITLE = 'Klassegear Software';
const BG_COLOR = '#0e1016';
const OFFLINE_SITE_DIR = path.join(__dirname, 'offline-site');
const VERIFY_MODE = process.argv.includes('--verify');
const VERIFY_OFFLINE_MODE = process.argv.includes('--verify-offline');

const gotTheLock = (VERIFY_MODE || VERIFY_OFFLINE_MODE) ? true : app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let activePickerCleanup = null;
let autoConnectInProgress = false;

function getGrantedFilePath() {
  return path.join(app.getPath('userData'), 'granted-devices.json');
}

function getProfileNamesFilePath() {
  return path.join(app.getPath('userData'), 'profile-names.json');
}

function loadProfileNames() {
  try {
    const raw = fs.readFileSync(getProfileNamesFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveProfileNames(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return;
  try {
    fs.writeFileSync(getProfileNamesFilePath(), JSON.stringify(map, null, 2), 'utf8');
  } catch {
    // Non-fatal if userData write fails
  }
}

function loadGrantedDevices() {
  try {
    const raw = fs.readFileSync(getGrantedFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let grantedDevices = [];

function deviceKey(deviceType, device) {
  const vid = device && typeof device.vendorId === 'number' ? device.vendorId : -1;
  const pid = device && typeof device.productId === 'number' ? device.productId : -1;
  return `${deviceType}:${vid}:${pid}`;
}

function isDeviceGranted(deviceType, device) {
  return grantedDevices.includes(deviceKey(deviceType, device));
}

function rememberDevice(deviceType, device) {
  const key = deviceKey(deviceType, device);
  if (!grantedDevices.includes(key)) {
    grantedDevices.push(key);
    try {
      fs.writeFileSync(getGrantedFilePath(), JSON.stringify(grantedDevices, null, 2), 'utf8');
    } catch {
      // Non-fatal if userData write fails
    }
  }
}

function clearGrantedDevices() {
  grantedDevices = [];
  try {
    fs.unlinkSync(getGrantedFilePath());
  } catch {
    // Ignore if missing
  }
}

function isAllowedOrigin(originOrUrl) {
  if (!originOrUrl || typeof originOrUrl !== 'string') return false;
  return originOrUrl === ALLOWED_ORIGIN || originOrUrl.startsWith(ALLOWED_ORIGIN + '/');
}

function getEventOrigin(details) {
  if (!details) return '';
  if (typeof details.origin === 'string' && details.origin) return details.origin;
  if (details.frame && typeof details.frame.origin === 'string' && details.frame.origin) return details.frame.origin;
  if (details.frame && typeof details.frame.url === 'string' && details.frame.url) return details.frame.url;
  if (typeof details.securityOrigin === 'string' && details.securityOrigin) return details.securityOrigin;
  if (typeof details.requestingUrl === 'string' && details.requestingUrl) return details.requestingUrl;
  return '';
}

function serializeDevice(kind, d) {
  const vid = typeof d.vendorId === 'number' ? '0x' + d.vendorId.toString(16).padStart(4, '0').toUpperCase() : '----';
  const pid = typeof d.productId === 'number' ? '0x' + d.productId.toString(16).padStart(4, '0').toUpperCase() : '----';
  const name = d.name || d.productName || (kind === 'hid' ? 'HID Keyboard Device' : 'USB Device');
  return {
    deviceId: d.deviceId,
    name,
    vendorId: vid,
    productId: pid,
    serialNumber: d.serialNumber || '',
  };
}

function openDevicePicker({ kind, initialDevices, ses, callback }) {
  if (activePickerCleanup) {
    activePickerCleanup();
    activePickerCleanup = null;
  }

  let settled = false;
  let devices = [...(initialDevices || [])];

  const finish = (selectedId) => {
    if (settled) return;
    settled = true;
    cleanupListeners();
    if (pickerWin && !pickerWin.isDestroyed()) {
      pickerWin.close();
    }
    activePickerCleanup = null;
    if (selectedId) {
      const match = devices.find((d) => d.deviceId === selectedId);
      if (match) rememberDevice(kind, match);
      callback(selectedId);
    } else {
      callback();
    }
  };

  const pickerWin = new BrowserWindow({
    width: 500,
    height: 430,
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    modal: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    backgroundColor: BG_COLOR,
    title: kind === 'hid' ? 'Cihaz Seç — Klassegear Software' : 'USB Cihazı Seç — Klassegear Software',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'picker-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const pushList = () => {
    if (!pickerWin.isDestroyed()) {
      pickerWin.webContents.send('picker:devices', {
        kind,
        devices: devices.map((d) => serializeDevice(kind, d)),
      });
    }
  };

  const addedEvent = kind === 'hid' ? 'hid-device-added' : 'usb-device-added';
  const removedEvent = kind === 'hid' ? 'hid-device-removed' : 'usb-device-removed';

  const onAdded = (_ev, details) => {
    if (details && details.device && !devices.some((d) => d.deviceId === details.device.deviceId)) {
      devices.push(details.device);
      pushList();
    }
  };

  const onRemoved = (_ev, details) => {
    if (details && details.device) {
      devices = devices.filter((d) => d.deviceId !== details.device.deviceId);
      pushList();
    }
  };

  const onSelectIpc = (_ev, deviceId) => finish(deviceId);
  const onCancelIpc = () => finish(null);
  const onReadyIpc = () => pushList();

  const cleanupListeners = () => {
    ses.removeListener(addedEvent, onAdded);
    ses.removeListener(removedEvent, onRemoved);
    ipcMain.removeListener('picker:select', onSelectIpc);
    ipcMain.removeListener('picker:cancel', onCancelIpc);
    ipcMain.removeListener('picker:ready', onReadyIpc);
  };

  ses.on(addedEvent, onAdded);
  ses.on(removedEvent, onRemoved);
  ipcMain.on('picker:select', onSelectIpc);
  ipcMain.on('picker:cancel', onCancelIpc);
  ipcMain.on('picker:ready', onReadyIpc);

  pickerWin.on('closed', () => finish(null));
  pickerWin.once('ready-to-show', () => {
    pushList();
    if (!(VERIFY_MODE || VERIFY_OFFLINE_MODE)) pickerWin.show();
  });

  activePickerCleanup = () => finish(null);
  pickerWin.loadFile(path.join(__dirname, 'picker.html'));
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

function getMimeType(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function resolveOfflineAsset(pathname) {
  let rel = '';
  try {
    rel = decodeURIComponent(pathname || '');
  } catch {
    rel = pathname || '';
  }
  rel = rel.replace(/^\/+/, '');
  if (!rel) rel = 'index.html';
  const resolved = path.resolve(OFFLINE_SITE_DIR, rel);
  const rootWithSep = OFFLINE_SITE_DIR.endsWith(path.sep) ? OFFLINE_SITE_DIR : OFFLINE_SITE_DIR + path.sep;
  if (resolved !== OFFLINE_SITE_DIR && !resolved.startsWith(rootWithSep)) {
    return null;
  }
  return resolved;
}

function configureOfflineProtocol(ses) {
  ses.protocol.handle('https', async (request) => {
    let urlObj;
    try {
      urlObj = new URL(request.url);
    } catch {
      return new Response('', { status: 400 });
    }

    if (
      urlObj.hostname === 'hm.baidu.com' ||
      urlObj.hostname === 'static.cloudflareinsights.com' ||
      (urlObj.hostname === 'keyboard.klassegear.software' && urlObj.pathname.startsWith('/cdn-cgi/'))
    ) {
      return new Response(null, { status: 204 });
    }

    if (
      urlObj.hostname === 'keyboard.klassegear.software' &&
      /^\/js\/version-switch(\.min)?\.js$/i.test(urlObj.pathname)
    ) {
      return new Response('window.__versionSwitchHidden = true;', {
        status: 200,
        headers: { 'content-type': 'application/javascript; charset=utf-8' },
      });
    }

    if (urlObj.hostname === 'keyboard.klassegear.software') {
      const localPath = resolveOfflineAsset(urlObj.pathname);
      if (localPath) {
        try {
          const stat = await fs.promises.stat(localPath);
          if (stat.isFile()) {
            const body = await fs.promises.readFile(localPath);
            return new Response(body, {
              status: 200,
              headers: {
                'content-type': getMimeType(localPath),
                'cache-control': 'no-store',
              },
            });
          }
        } catch {
          // Not bundled locally; fall through
        }
      }
      if (VERIFY_OFFLINE_MODE) {
        console.log('OFFLINE_MISS:' + request.url);
        return new Response('', { status: 404 });
      }
      try {
        return await net.fetch(request, { bypassCustomProtocolHandlers: true });
      } catch {
        return new Response('', { status: 404 });
      }
    }

    if (VERIFY_OFFLINE_MODE) {
      return new Response('', { status: 503 });
    }
    return net.fetch(request, { bypassCustomProtocolHandlers: true });
  });
}

function handleDeviceSelect({ kind, details, ses, callback }) {
  if (!details || !isAllowedOrigin(getEventOrigin(details))) {
    callback();
    return;
  }

  const devices = details.deviceList || [];
  const wasAuto = autoConnectInProgress;
  autoConnectInProgress = false;

  if (devices.length === 1) {
    rememberDevice(kind, devices[0]);
    callback(devices[0].deviceId);
    return;
  }

  if (wasAuto && devices.length === 0) {
    callback();
    return;
  }

  openDevicePicker({
    kind,
    initialDevices: devices,
    ses,
    callback,
  });
}

function configurePermissions(ses) {
  const allowedPermissions = new Set([
    'hid',
    'usb',
    'serial',
    'clipboard-read',
    'clipboard-sanitized-write',
  ]);

  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    if (!isAllowedOrigin(requestingOrigin) && !isAllowedOrigin(getEventOrigin(details))) return false;
    return allowedPermissions.has(permission);
  });

  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const origin = getEventOrigin(details);
    callback(isAllowedOrigin(origin) && allowedPermissions.has(permission));
  });

  ses.setDevicePermissionHandler((details) => {
    if (!details || !isAllowedOrigin(getEventOrigin(details))) return false;
    return isDeviceGranted(details.deviceType, details.device);
  });

  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    handleDeviceSelect({ kind: 'hid', details, ses, callback });
  });

  ses.on('select-usb-device', (event, details, callback) => {
    event.preventDefault();
    handleDeviceSelect({ kind: 'usb', details, ses, callback });
  });
}

function buildMenu() {
  const template = [
    {
      label: 'Klassegear',
      submenu: [
        {
          label: 'Yenile',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow && mainWindow.loadURL(TARGET_URL),
        },
        {
          label: 'Önbelleği Temizle ve Yenile',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: async () => {
            if (!mainWindow) return;
            await mainWindow.webContents.session.clearCache();
            mainWindow.loadURL(TARGET_URL);
          },
        },
        { type: 'separator' },
        {
          label: 'Kayıtlı Cihaz İzinlerini Sıfırla',
          click: () => clearGrantedDevices(),
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'resetZoom' },
        { type: 'separator' },
        {
          label: 'Geliştirici Araçları',
          accelerator: 'F12',
          click: () => mainWindow && mainWindow.webContents.toggleDevTools(),
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getProfileProtectScript() {
  return `(() => {
    if (window.__klassegearProfileProtectInstalled) return;
    const store = window.klassegearProfileStore;
    if (!store) return;
    window.__klassegearProfileProtectInstalled = true;

    let savedMap = {};
    try { savedMap = store.loadSync() || {}; } catch { savedMap = {}; }
    let manualClearIdx = null;
    let manualClearTimer = null;

    const markManualClear = (idx) => {
      manualClearIdx = String(idx);
      if (manualClearTimer) clearTimeout(manualClearTimer);
      manualClearTimer = setTimeout(() => { manualClearIdx = null; }, 800);
    };

    const origGet = Storage.prototype.getItem;
    const origSet = Storage.prototype.setItem;

    const isProfilePayload = (obj) =>
      Boolean(obj && typeof obj === 'object' && Array.isArray(obj.profiles) && typeof obj.curIndex === 'number');

    const processPayload = (key, raw, allowSave) => {
      if (typeof raw !== 'string' || raw.indexOf('"profiles"') === -1) return { raw, changed: false };
      let obj;
      try { obj = JSON.parse(raw); } catch { return { raw, changed: false }; }
      if (!isProfilePayload(obj)) return { raw, changed: false };

      let mapChanged = false;
      let jsonChanged = false;
      const keyMap = savedMap[key] && typeof savedMap[key] === 'object' ? { ...savedMap[key] } : {};

      for (const p of obj.profiles) {
        if (!p || typeof p.index !== 'number' || p.index < 1 || p.index > 4) continue;
        const idx = String(p.index);
        const curName = typeof p.name === 'string' ? p.name : '';
        if (curName.trim() !== '') {
          if (keyMap[idx] !== curName) {
            keyMap[idx] = curName;
            mapChanged = true;
          }
        } else if (allowSave && manualClearIdx === idx) {
          if (idx in keyMap) {
            delete keyMap[idx];
            mapChanged = true;
          }
          manualClearIdx = null;
        } else if (keyMap[idx]) {
          p.name = keyMap[idx];
          jsonChanged = true;
        }
      }

      if (mapChanged && allowSave) {
        if (Object.keys(keyMap).length) savedMap[key] = keyMap;
        else delete savedMap[key];
        try { store.save(savedMap); } catch {}
      }

      return { raw: jsonChanged ? JSON.stringify(obj) : raw, changed: jsonChanged };
    };

    Storage.prototype.getItem = function(key) {
      const val = origGet.call(this, key);
      if (this !== window.localStorage || !key) return val;
      return processPayload(String(key), val, false).raw;
    };

    Storage.prototype.setItem = function(key, value) {
      if (this === window.localStorage && key) {
        const res = processPayload(String(key), String(value), true);
        return origSet.call(this, key, res.raw);
      }
      return origSet.call(this, key, value);
    };

    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        const v = origGet.call(window.localStorage, k);
        const res = processPayload(k, v, true);
        if (res.changed) origSet.call(window.localStorage, k, res.raw);
      }
    } catch {}

    const onProfileInput = (ev) => {
      const el = ev && ev.target;
      if (!el || !el.id) return;
      const m = /^ProfileText([1-4])$/.exec(el.id);
      if (!m) return;
      if (typeof el.value === 'string' && el.value.trim() === '') {
        markManualClear(m[1]);
      }
    };
    document.addEventListener('blur', onProfileInput, true);
    document.addEventListener('change', onProfileInput, true);
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') onProfileInput(ev);
    }, true);
  })()`;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: APP_TITLE,
    backgroundColor: BG_COLOR,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    show: !(VERIFY_MODE || VERIFY_OFFLINE_MODE),
    webPreferences: {
      preload: path.join(__dirname, 'main-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (VERIFY_MODE || VERIFY_OFFLINE_MODE) {
    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        let info = null;
        for (let t = 0; t < 20; t++) {
          await new Promise((r) => setTimeout(r, 500));
          info = await mainWindow.webContents.executeJavaScript(`(() => {
            const btn = document.querySelector('button.permission-btn, #btnSearch');
            const r = btn ? btn.getBoundingClientRect() : null;
            const visible = Boolean(btn && getComputedStyle(btn).display !== 'none' && r && r.width > 0 && r.height > 0);
            return {
              url: location.href,
              title: document.title,
              hasHid: Boolean(navigator.hid),
              hasUsb: Boolean(navigator.usb),
              protectInstalled: Boolean(window.__klassegearProfileProtectInstalled),
              hasVersionSwitch: Boolean(document.getElementById('version-switch')),
              btnText: btn ? btn.innerText.trim() : null,
              btnVisible: visible,
              bodyHasKlasse: /KlasseGear/i.test(document.body ? document.body.innerText : '')
            };
          })()`);
          if (info.bodyHasKlasse && info.btnVisible) break;
        }
        console.log('VERIFY_OK:' + JSON.stringify(info));
        app.exit(info && info.hasHid && info.bodyHasKlasse ? 0 : 1);
      } catch (err) {
        console.error('VERIFY_ERR:' + err.message);
        app.exit(1);
      }
    });
    setTimeout(() => {
      console.error('VERIFY_TIMEOUT');
      app.exit(1);
    }, 15000);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedOrigin(url)) {
      mainWindow.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAllowedOrigin(url) || url.startsWith('file://')) return;
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (validatedURL && validatedURL.startsWith('file://')) return;
    mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
      query: { code: String(errorCode), desc: errorDescription || '' },
    });
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('dom-ready', () => {
    const url = mainWindow.webContents.getURL();
    if (!isAllowedOrigin(url)) return;
    mainWindow.webContents.executeJavaScript(`(() => {
      window.__versionSwitchHidden = true;
      try { localStorage.setItem('versionSwitch.current', 'v2'); } catch {}
    })()`).catch(() => {});
    mainWindow.webContents.executeJavaScript(getProfileProtectScript()).catch(() => {});
  });

  mainWindow.webContents.on('did-finish-load', () => {
    const url = mainWindow.webContents.getURL();
    if (!isAllowedOrigin(url)) return;

    mainWindow.webContents.executeJavaScript(getProfileProtectScript()).catch(() => {});

    // Eski v1 sürümüne geçilirse otomatik Türkçe seç
    mainWindow.webContents.executeJavaScript(`(() => {
      if (window.__klassegearAutoTurkishInstalled) return;
      window.__klassegearAutoTurkishInstalled = true;
      let userOverrode = false;
      let attached = false;

      const applyTurkish = () => {
        if (userOverrode) return false;
        const sel = document.getElementById('language');
        if (!sel || typeof sel.onchange !== 'function') return false;
        if (!attached) {
          attached = true;
          sel.addEventListener('change', (ev) => {
            if (ev && ev.isTrusted) userOverrode = true;
          });
        }
        if (sel.value !== 'tr') {
          try { localStorage.setItem('language', 'tr'); } catch {}
          sel.value = 'tr';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return sel.value === 'tr';
      };

      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        applyTurkish();
        if (userOverrode || tries >= 40) clearInterval(timer);
      }, 250);
    })()`).catch(() => {});

    // Açılışta izin butonu görünürse otomatik tıkla (1 cihaz varsa direkt geçer)
    if (!(VERIFY_MODE || VERIFY_OFFLINE_MODE)) {
      let autoTries = 0;
      const autoTimer = setInterval(async () => {
        autoTries += 1;
        if (!mainWindow || mainWindow.isDestroyed() || autoTries > 25) {
          clearInterval(autoTimer);
          return;
        }
        try {
          const state = await mainWindow.webContents.executeJavaScript(`(() => {
            if (document.readyState !== 'complete') return { ready: false };
            const btn = document.querySelector('button.permission-btn, #btnSearch');
            if (!btn) return { ready: false };
            if (btn.id === 'btnSearch') {
              const sel = document.getElementById('language');
              if (!window.__v1BootOk || !sel || typeof sel.onchange !== 'function') return { ready: false };
            }
            const cs = getComputedStyle(btn);
            const r = btn.getBoundingClientRect();
            const visible = cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
            return {
              ready: true,
              visible,
              x: Math.round(r.x + r.width / 2),
              y: Math.round(r.y + r.height / 2)
            };
          })()`);
          if (!state || !state.ready) return;
          clearInterval(autoTimer);
          if (state.visible) {
            setTimeout(() => {
              if (!mainWindow || mainWindow.isDestroyed()) return;
              autoConnectInProgress = true;
              setTimeout(() => { autoConnectInProgress = false; }, 3500);
              mainWindow.webContents.sendInputEvent({ type: 'mouseDown', x: state.x, y: state.y, button: 'left', clickCount: 1 });
              mainWindow.webContents.sendInputEvent({ type: 'mouseUp', x: state.x, y: state.y, button: 'left', clickCount: 1 });
            }, 250);
          }
        } catch {
          clearInterval(autoTimer);
        }
      }, 300);
    }
  });

  mainWindow.loadURL(TARGET_URL);
}

app.commandLine.appendSwitch('lang', 'tr');
app.setAppUserModelId('com.klassegear.software.desktop');

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  grantedDevices = loadGrantedDevices();
  ipcMain.on('profile-names:load', (ev) => {
    const frameUrl = ev.senderFrame && ev.senderFrame.url;
    ev.returnValue = isAllowedOrigin(frameUrl) ? loadProfileNames() : {};
  });
  ipcMain.on('profile-names:save', (ev, data) => {
    const frameUrl = ev.senderFrame && ev.senderFrame.url;
    if (isAllowedOrigin(frameUrl)) saveProfileNames(data);
  });
  configureOfflineProtocol(session.defaultSession);
  configurePermissions(session.defaultSession);
  buildMenu();
  createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
