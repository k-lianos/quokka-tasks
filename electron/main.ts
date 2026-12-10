import { app, BrowserWindow, dialog, ipcMain, net, powerMonitor, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { IPC } from '../src/shared/api';
import type { DataFile } from '../src/shared/types';
import { openInBrowser } from './links';
import { createStore, type Store } from './storage';
import { createUpdater, FIRST_DELAY_MS, GITHUB_FEED_URL, type Updater } from './updates';

const DEV_URL = 'http://localhost:4200';
const FLUSH_TIMEOUT_MS = 2000;
const isDev = !app.isPackaged && process.argv.includes('--dev');
const isMac = process.platform === 'darwin';
let quitting = false;

// Keep data in <appData>/quokka-tasks regardless of productName.
// An explicit --user-data-dir (used for isolated test runs) wins.
if (!app.commandLine.hasSwitch('user-data-dir')) {
    app.setPath('userData', path.join(app.getPath('appData'), 'quokka-tasks'));
}

let mainWindow: BrowserWindow | null = null;

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (!mainWindow) return;
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
    });
    app.whenReady().then(start);
}

function start(): void {
    const store = createStore(app.getPath('userData'));
    ipcMain.handle(IPC.load, () => store.load());
    ipcMain.handle(IPC.save, (_e, data: DataFile) => store.save(data));

    // Window controls for the frameless window (the UI draws its own title bar).
    const senderWindow = (e: IpcMainEvent | IpcMainInvokeEvent): BrowserWindow | null => BrowserWindow.fromWebContents(e.sender);
    ipcMain.on(IPC.windowMinimize, e => senderWindow(e)?.minimize());
    ipcMain.on(IPC.windowToggleMaximize, e => {
        const win = senderWindow(e);
        if (!win) return;
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
    });
    ipcMain.on(IPC.windowClose, e => senderWindow(e)?.close()); // goes through handleCloseFlush
    ipcMain.handle(IPC.windowIsMaximized, e => senderWindow(e)?.isMaximized() ?? false);

    // Export: the user picks where the file goes. Only the base name of the suggested name is used,
    // so the renderer can't steer the folder. A failed write rejects, and the UI shows an error.
    ipcMain.handle(IPC.exportCsv, async (e, fileName: string, content: string) => {
        const options = { defaultPath: path.basename(fileName), filters: [{ name: 'CSV', extensions: ['csv'] }] };
        const win = senderWindow(e);
        const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
        if (result.canceled || !result.filePath) return 'cancelled';
        await fs.writeFile(result.filePath, content, 'utf8');
        return 'saved';
    });

    const updater = createAppUpdater();
    ipcMain.handle(IPC.updateGetState, () => updater?.state() ?? { kind: 'none' });
    ipcMain.on(IPC.updateAction, () => updater?.act());
    updater?.start();
    app.on('will-quit', () => updater?.dispose());

    mainWindow = createWindow(store);
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow(store);
    });
}

/**
 * The update checker, or null when checks are off. They run in the packaged app against GitHub. An
 * unpackaged app (npm start, npm run dev) doesn't check, unless the e2e tests pass --update-feed=<url>:
 * then it checks that URL at once, may download over http, and saves into <userData>/downloads.
 */
function createAppUpdater(): Updater | null {
    const testFeed = app.isPackaged ? '' : app.commandLine.getSwitchValue('update-feed');
    if (!app.isPackaged && !testFeed) return null;
    return createUpdater({
        feedUrl: testFeed || GITHUB_FEED_URL,
        currentVersion: app.getVersion(),
        platform: process.platform,
        arch: process.arch,
        downloadsDir: testFeed ? path.join(app.getPath('userData'), 'downloads') : app.getPath('downloads'),
        firstDelayMs: testFeed ? 0 : FIRST_DELAY_MS,
        allowHttp: !!testFeed,
        fetch: (input, init) => net.fetch(input instanceof URL ? input.href : input, init),
        isOnline: () => net.isOnline(),
        onResume: cb => powerMonitor.on('resume', cb),
        openExternal: url => openInBrowser(url, u => shell.openExternal(u)),
        showItemInFolder: p => shell.showItemInFolder(p),
        send: state => {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.updateState, state);
        },
    });
}

function createWindow(store: Store): BrowserWindow {
    const win = new BrowserWindow({
        width: 1400,
        height: 800,
        minWidth: 900,
        title: 'Quokka Tasks',
        // The UI draws its own title bar (AppHeader). On Linux/Windows the window is frameless and the UI
        // also draws the window buttons (WindowControls); macOS keeps its native traffic lights instead.
        ...(isMac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 18, y: 24 } } : { frame: false }),
        icon: path.join(app.getAppPath(), 'dist/renderer/browser/icon.png'),
        backgroundColor: '#070b12', // matches --color-bg in src/styles.css, so no white flash on launch
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });

    const indexFile = path.join(app.getAppPath(), 'dist/renderer/browser/index.html');
    const ownUrl = isDev ? DEV_URL : pathToFileURL(indexFile).href;

    // Lock-down: no new app windows and no navigation away from the app. An http(s) link opened from
    // the UI (target="_blank") goes to the system browser; anything else is dropped.
    win.webContents.setWindowOpenHandler(({ url }) => {
        openInBrowser(url, u => shell.openExternal(u));
        return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith(ownUrl)) event.preventDefault();
    });

    handleCloseFlush(win, store);
    win.on('maximize', () => win.webContents.send(IPC.windowMaximizedChange, true));
    win.on('unmaximize', () => win.webContents.send(IPC.windowMaximizedChange, false));

    if (isDev) void win.loadURL(DEV_URL);
    else void win.loadFile(indexFile);
    return win;
}

/**
 * Before closing, let the UI save pending edits and wait until every queued save
 * has reached the disk (the whole sequence is bounded by a timeout).
 */
function handleCloseFlush(win: BrowserWindow, store: Store): void {
    let flushed = false;
    let flushing = false;

    win.on('close', event => {
        if (flushed) return;
        event.preventDefault();
        if (flushing) return;
        flushing = true;

        const finish = (): void => {
            if (flushed) return;
            flushed = true;
            clearTimeout(timer);
            ipcMain.removeListener(IPC.flushDone, onDone);
            win.close();
        };
        const onDone = (e: IpcMainEvent): void => {
            if (e.sender === win.webContents) void store.whenIdle().then(finish);
        };
        const timer = setTimeout(finish, FLUSH_TIMEOUT_MS);
        ipcMain.on(IPC.flushDone, onDone);
        win.webContents.send(IPC.flushRequest);
    });

    win.on('closed', () => {
        if (mainWindow === win) mainWindow = null;
    });
}

// Cmd+Q closes the window through handleCloseFlush, which cancels that first close, so the quit
// itself gets cancelled. Remember it and quit once the window has gone.
app.on('before-quit', () => {
    quitting = true;
});

app.on('window-all-closed', () => {
    if (!isMac || quitting) app.quit();
});
