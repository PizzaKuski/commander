const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell, net } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');
const { pathToFileURL } = require('url');
const { Workspace } = require('./workspace');
const { Agent } = require('./agent');
const { DemoAgent } = require('./demo-agent');
const claude = require('./claude');
const updates = require('./updates');

const DEMO = process.argv.includes('--demo');
app.setName('Commander');
if (process.env.COMMANDER_DATA) app.setPath('userData', process.env.COMMANDER_DATA);
else if (DEMO) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'commander-demo-')));

// One copy at a time: two would overwrite each other's tabs and versions.
if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus(); });

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'doc', privileges: { standard: true, secure: true, stream: true } }
]);

let win;
const spaces = new Map(), agents = new Map(), allowed = new Set();
const UI = path.join(__dirname, '../../dist');
const tabsFile = () => path.join(app.getPath('userData'), 'tabs.json');
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
const space = id => { const w = spaces.get(id); if (!w) throw new Error('That folder is not open'); return w; };
const loadTabs = () => { try { return JSON.parse(fs.readFileSync(tabsFile(), 'utf8')); } catch { return null; } };

function serve() {
  protocol.handle('app', req => {
    const p = path.join(UI, path.normalize(decodeURIComponent(new URL(req.url).pathname)));
    return p.startsWith(UI + path.sep) ? net.fetch(pathToFileURL(p).toString()) : new Response('', { status: 403 });
  });
  // Files from the open folder. Web pages get no scripts and no network.
  protocol.handle('doc', async req => {
    try {
      const u = new URL(req.url), self = 'doc://' + u.host;
      const r = await net.fetch(pathToFileURL(space(u.host).abs(decodeURIComponent(u.pathname).slice(1))).toString());
      const h = new Headers(r.headers);
      h.set('Content-Security-Policy', `default-src 'none'; style-src ${self} 'unsafe-inline'; img-src ${self} data:; font-src ${self} data:; media-src ${self}; form-action 'none'`);
      h.set('Cache-Control', 'no-store');
      return new Response(r.body, { status: r.status, headers: h });
    } catch { return new Response('', { status: 404 }); }
  });
}

const handle = (name, fn) => ipcMain.handle(name, (e, ...a) => {
  if (e.senderFrame !== win?.webContents.mainFrame) throw new Error('Not allowed');
  return fn(...a);
});

const opening = new Map(); let folders = 0;
function openFolder(dir) {
  if (!allowed.has(dir)) throw new Error('Choose this folder with the Open folder button first');
  const root = fs.realpathSync(dir);
  if (!opening.has(root)) {
    const id = 'w' + ++folders;
    const w = new Workspace(id, root, path.join(app.getPath('userData'), 'history'));
    opening.set(root, w.open().then(() => {
      spaces.set(id, w);
      w.on('changed', () => send('files', id));
      return { id, root, name: path.basename(root) };
    }).catch(e => { opening.delete(root); throw e; }));
  }
  return opening.get(root);
}

handle('boot', () => {
  if (DEMO) {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'commander-')), 'Summer campaign');
    fs.cpSync(path.join(__dirname, '../../sample/before'), dir, { recursive: true });
    allowed.add(dir);
    return { demo: true, folder: dir };
  }
  const saved = loadTabs();
  saved?.tabs?.forEach(t => t.folder && allowed.add(t.folder));
  return { demo: false, saved };
});
handle('saveTabs', s => { if (!DEMO) { fs.writeFileSync(tabsFile() + '.tmp', JSON.stringify(s)); fs.renameSync(tabsFile() + '.tmp', tabsFile()); } });
handle('chooseFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a folder to work in' });
  if (r.canceled) return null;
  allowed.add(r.filePaths[0]);
  return r.filePaths[0];
});
handle('openFolder', openFolder);
handle('status', id => space(id).status());
handle('read', (id, p) => space(id).read(p));
handle('pair', (id, p) => space(id).pair(p));
handle('openOutside', async (id, p) => {
  const f = space(id).abs(p);
  // Only documents are opened directly; anything that could run is shown in its folder.
  if (/\.(docx?|xlsx?|csv|pptx?|pdf|md|txt|png|jpe?g|gif|webp|od[tsp]|rtf)$/i.test(f)) { const err = await shell.openPath(f); if (err) throw new Error(err); }
  else shell.showItemInFolder(f);
});
handle('openLink', u => { if (/^(https?|mailto):/i.test(u)) return shell.openExternal(u); });

const busy = new Map(); // tab -> folder id
handle('send', async (tab, id, text, sessionId) => {
  // Keep the marks while Claude is still working on the same folder in another tab.
  await space(id).checkpoint(text, ![...busy].some(([t, w]) => t !== tab && w === id));
  busy.set(tab, id);
  let a = agents.get(tab);
  if (!a) agents.set(tab, a = new (DEMO ? DemoAgent : Agent)(space(id), ev => { if (ev.type === 'done') busy.delete(tab); send('chat', tab, ev); }, sessionId));
  a.send(text);
});
handle('stop', tab => agents.get(tab)?.stop());
handle('closeTab', tab => { agents.get(tab)?.close(); agents.delete(tab); busy.delete(tab); });

// Setting up Claude: which step is missing, if any, and the two buttons that fix it.
handle('claudeState', async () => DEMO ? 'ok' : (await claude.find()).state);
handle('installClaude', () => claude.install());
handle('signIn', () => claude.signIn());
handle('installUpdate', () => updates.install());

// No menus. macOS always shows one for the app, and copy and paste only work there if they are listed in it.
function menu() {
  Menu.setApplicationMenu(process.platform !== 'darwin' ? null : Menu.buildFromTemplate([{ label: 'Commander', submenu: [
    { role: 'undo' }, { role: 'redo' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' }, { role: 'quit' }] }]));
}

app.whenReady().then(() => {
  serve(); menu();
  win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 560, backgroundColor: '#ffffff', title: 'Commander',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: process.platform === 'darwin' } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadURL('app://commander/index.html');
  if (!DEMO) updates.start(version => send('update', version));
});
app.on('window-all-closed', () => { claude.cancelSignIn(); for (const a of agents.values()) a.close(); app.quit(); });
