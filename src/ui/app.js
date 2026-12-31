import { h, base, errText, MAC } from './util.js';
import { compare } from './extract.js';
import { show, showChanges, markdown } from './viewer.js';
import { Tree, folder } from './tree.js';
const { api } = window, $ = id => document.getElementById(id);
const MOD = MAC ? '⌘' : 'Ctrl+';
const spaces = new Map(); // folder id -> { id, name, root, files, dirs, counts }
let views = [], active = null, demo = false;
let setup = 'ok'; // or what is missing: 'install', 'update', 'signed_out', 'api_billing'

function toast(text, action, fn) {
  clearTimeout(toast.t);
  $('toast').replaceChildren(h('span', {}, text), action ? h('button', { onclick: () => { $('toast').classList.remove('on'); fn(); } }, action) : '');
  $('toast').classList.add('on'); toast.t = setTimeout(() => $('toast').classList.remove('on'), action ? 10000 : 5000);
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { console.error(e); toast(errText(e)); } };

// ---- folders -------------------------------------------------------------
async function refresh(id) {
  const ws = spaces.get(id); if (!ws) return;
  if (ws.busy) { ws.again = true; return ws.busy; }
  return ws.busy = (async () => {
    do {
      ws.again = false;
      const s = await api.status(id);
      s.files.sort((a, b) => a.path.localeCompare(b.path));
      Object.assign(ws, s);
      const old = ws.counts; ws.counts = new Map();
      for (const f of s.files) { const c = old.get(f.path); if (f.state && c?.key === f.before + ':' + f.hash) ws.counts.set(f.path, c); }
      const paint = () => views.filter(v => v.ws === ws).forEach(v => v.filesChanged());
      paint();
      for (const f of s.files.filter(f => f.state && !ws.counts.has(f.path)).slice(0, 200)) {
        const key = f.before + ':' + f.hash;
        try { const c = await compare(f.path, await api.pair(id, f.path), f.state); ws.counts.set(f.path, { key, add: c.add, del: c.del, unit: c.unit }); }
        catch (e) { console.warn(f.path, e); ws.counts.set(f.path, { key }); }
        if (ws.again) break;
      }
      paint();
    } while (ws.again);
  })().finally(() => { ws.busy = null; });
}
async function openWs(dir) {
  const i = await api.openFolder(dir);
  if (!spaces.has(i.id)) spaces.set(i.id, { ...i, files: [], dirs: [], counts: new Map() });
  await refresh(i.id);
  return spaces.get(i.id);
}

// ---- one tab ---------------------------------------------------------------
// New files open as they are. Edited and deleted ones open with the changes marked.
const marks = f => f.state === 'edited' || f.state === 'deleted' ? 'changes' : 'document';

class View {
  constructor(saved = {}) {
    this.id = 'tab' + crypto.randomUUID().slice(0, 8);
    this.title = saved.title; this.log = saved.log || []; this.session = saved.session; this.folder = saved.folder;
    this.open = saved.open || null; this.tools = new Map();
    this.tree = new Tree(this);
    this.el = h('section.view', { role: 'tabpanel', id: this.id });
    this.build();
  }
  get name() { return this.title || this.ws?.name || 'New tab'; }

  build() {
    this.msgs = h('div.msgs', { role: 'log', 'aria-label': 'Conversation', tabIndex: 0 });
    this.text = h('textarea', { rows: 1, placeholder: demo ? 'Demo, replies are scripted' : 'Ask Claude', 'aria-label': 'Message to Claude', oninput: () => this.fit(),
      onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(); } } });
    this.go = h('button.send', { onclick: () => this.busy ? api.stop(this.id) : this.send() }, 'Send');
    this.chat = h('div.pane.chat', {}, this.msgs, h('div.composer', {}, this.text, this.go));
    this.fname = h('button.folder', { onclick: () => pickFolder(this), title: `Open another folder (${MOD}O)` });
    this.files = h('div.pane.files', {}, this.fname, this.tree.el);
    this.dhead = h('div.dhead'); this.doc = h('div.doc', { tabIndex: 0, 'aria-label': 'Document' });
    this.docPane = h('div.pane.docpane', {}, this.dhead, this.doc);
    this.el.append(this.chat, divider(this.el, '--chat', 280, 1), this.files, divider(this.el, '--files', 200, 2), this.docPane);
    this.el.addEventListener('click', e => {
      const a = e.target.closest('a'); if (!a || !this.el.contains(a)) return;
      e.preventDefault(); if (a.dataset.file) this.openFile(a.dataset.file); else api.openLink(a.getAttribute('href') || '');
    });
    this.paintLog(); this.paintFiles(); this.paintDoc();
  }

  async setFolder(dir) {
    this.folder = dir; this.ws = await openWs(dir);
    this.filesChanged(); this.paintLog(); this.paintDoc(true); paintTabs(); save();
  }
  fit() { this.text.style.height = 'auto'; this.text.style.height = Math.min(this.text.scrollHeight, 160) + 'px'; }
  file(p) { return this.ws?.files.find(f => f.path === p); }

  // Turn mentions of real files into links.
  linkify(box, from) {
    const find = s => {
      s = s.trim().replace(/^\.\//, ''); if (!s || !this.ws) return null;
      if (s.startsWith(this.ws.root + '/')) s = s.slice(this.ws.root.length + 1);
      if (this.file(s)) return s;
      const hit = this.ws.files.filter(f => base(f.path) === s); return hit.length === 1 ? hit[0].path : null;
    };
    box.querySelectorAll('a').forEach(a => {
      const href = a.getAttribute('href') || ''; if (/^[a-z]+:/i.test(href)) return;
      let p; try { p = decodeURIComponent(new URL(href, 'doc://x/' + (from || '')).pathname.slice(1)); } catch { return; }
      const f = find(p) || find(decodeURIComponent(href)); if (f) { a.dataset.file = f; a.classList.add('file'); }
    });
    box.querySelectorAll('code').forEach(c => { if (c.closest('pre,a')) return; const f = find(c.textContent); if (f) c.replaceWith(h('a.file', { href: '#', 'data-file': f }, base(f))); });
  }

  // ---- chat
  send() {
    const t = this.text.value.trim(); if (!t || this.busy) return;
    if (!this.ws) return toast('Choose a folder first, so Claude knows which files to work on.');
    this.log.push({ who: 'me', text: t });
    if (!this.title) { this.title = t.length > 32 ? t.slice(0, 31).trimEnd() + '…' : t; paintTabs(); }
    this.text.value = ''; this.fit();
    this.deliver(t); save();
  }
  deliver(t) {
    this.setBusy(true); this.paintLog(true);
    api.send(this.id, this.ws.id, t, this.session)
      .catch(e => { this.chatEvent({ type: 'error', text: errText(e) }); this.chatEvent({ type: 'done' }); });
  }
  setBusy(b) { this.busy = b; this.go.textContent = b ? 'Stop' : 'Send'; paintTabs(); }
  async chatEvent(e) {
    const last = this.log.at(-1);
    if (e.type === 'text' && setup !== 'ok') setSetup('ok');
    if (e.type === 'show') { await refresh(this.ws.id); if (this.file(e.file)) this.openFile(e.file); return; }
    if (e.type === 'delta') { if (last?.live) last.text += e.text; else this.log.push({ who: 'claude', text: e.text, live: true }); }
    else if (e.type === 'text') { if (last?.live) { last.text = e.text; delete last.live; } else this.log.push({ who: 'claude', text: e.text }); }
    else if (e.type === 'tool') { const { type, ...keep } = e; this.log.push({ who: 'tool', ...keep }); this.tools.set(e.id, this.log.at(-1)); }
    else if (e.type === 'tool_done') { const t = this.tools.get(e.id); if (t) { t.done = true; t.failed = e.failed; } }
    else if (e.type === 'need') { this.unsent = this.log.findLast(m => m.who === 'me')?.text; setSetup(e.what); }
    else if (e.type === 'session') { this.session = e.id; return save(); }
    else if (e.type === 'notice') this.log.push({ who: 'notice', code: e.code });
    else if (e.type === 'error') this.log.push({ who: 'error', code: e.code, text: e.text });
    else if (e.type === 'done') {
      if (!this.busy) return;
      if (last?.live) delete last.live;
      this.log.forEach(m => { if (m.who === 'tool') m.done = true; });
      this.setBusy(false); await refresh(this.ws.id);
      save();
    }
    paintTabs(); this.paintLog();
  }
  paintLog(force) {
    if (this.raf) { this.force ||= force; return; } this.force = force;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.drawLog(); });
  }
  drawLog() {
    const m = this.msgs, stick = this.force || m.scrollHeight - m.scrollTop - m.clientHeight < 60, out = [];
    if (!this.log.length && (setup === 'ok' || !this.ws)) out.push(h('div.hello', {}, this.ws ? 'What would you like to work on?' : h('button', { onclick: () => pickFolder(this) }, 'Open folder')));
    for (let i = 0; i < this.log.length; i++) {
      const e = this.log[i];
      if (e.who === 'me') out.push(e.el ||= h('div.me', {}, e.text));
      else if (e.who === 'claude') { if (!e.el || e.nodeText !== e.text || e.nodeFiles !== this.ws?.files) { const node = markdown(e.text, b => this.linkify(b)); e.el ||= h('div.claude'); if (e.el.innerHTML !== node.outerHTML) e.el.replaceChildren(node); e.nodeText = e.text; e.nodeFiles = this.ws?.files; } out.push(e.el); }
      else if (e.who === 'notice') out.push(e.el ||= h('div.card', {}, h('p', {}, NOTICES[e.code])));
      else if (e.who === 'error') out.push(e.el ||= this.problem(e));
    }
    if (setup !== 'ok' && this.ws && !this.busy) out.push(setupCard());
    if (this.busy) { this.status ||= h('div.working', { role: 'status' }); const t = this.doing(); if (this.status.textContent !== t) this.status.textContent = t; out.push(this.status); }
    // Only touch what changed, so selected text stays selected while Claude writes.
    out.forEach((el, i) => { if (m.children[i] !== el) m.insertBefore(el, m.children[i] || null); });
    while (m.children.length > out.length) m.lastChild.remove();
    if (stick) m.scrollTop = m.scrollHeight;
  }
  // One line that says what Claude is doing right now.
  doing() {
    const t = this.log.findLast(m => m.who === 'tool' || m.who === 'me'), f = t?.file && base(t.file);
    return { read: `Reading ${f || 'a file'}…`, edit: `Changing ${f || 'a file'}…`, write: `Writing ${f || 'a file'}…`, search: 'Looking through the folder…', web: 'Looking on the web…', command: 'Running a command…' }[t?.done ? '' : t?.kind] || 'Working…';
  }
  problem(e) {
    const text = e.code === 'rate_limit' ? 'You\'ve reached the limit of your Claude plan for now. Try again later.' : e.code === 'overloaded' || e.code === 'server_error' ? 'Claude is busy right now. Wait a moment, then send your message again.' : 'Something went wrong, so Claude stopped. Send your message again to continue.';
    return h('div.card.bad', { role: 'alert' }, h('p', {}, text), e.text && h('details', {}, h('summary', {}, 'Details'), h('p', {}, e.text)));
  }
  // ---- files
  filesChanged() {
    this.paintFiles(); this.paintLog();
    if (!this.open) return;
    const f = this.file(this.open.path), k = f ? f.state + f.hash + f.before : 'gone';
    if (k !== this.docKey) { if (this.open.auto && f) this.open.mode = marks(f); this.paintDoc(true); }
  }
  paintFiles() {
    this.fname.replaceChildren(folder(true), h('span.nm', {}, this.ws?.name || 'Open folder'));
    if (this.ws) this.tree.render();
  }
  openFile(p, mode) {
    const f = this.file(p); if (!f) return toast(`${base(p)} is no longer in this folder.`);
    const same = this.open?.path === p;
    this.open = { path: p, mode: mode || marks(f), auto: true };
    this.tree.reveal(p); this.paintDoc(same); save();
  }
  setMode(m) { if (this.open) { this.open.mode = m; this.open.auto = false; this.paintDoc(); save(); } }
  closeDoc() { this.open = null; this.tree.cur = null; this.paintFiles(); this.paintDoc(); save(); }
  async paintDoc(keep) {
    const o = this.open, f = o && this.file(o.path), turn = this.turn = {}, top = keep ? this.doc.scrollTop : 0;
    this.docKey = f ? f.state + f.hash + f.before : 'gone';
    this.el.classList.toggle('nodoc', !o);
    const x = h('button.x', { 'aria-label': 'Close document', onclick: () => this.closeDoc() }, '×');
    if (!f) {
      this.dhead.replaceChildren(h('h2', {}, o ? base(o.path) : ''), x);
      return this.doc.replaceChildren(o ? h('div.empty', {}, h('p', {}, 'This file is no longer in the folder.')) : '');
    }
    if (!f.state) o.mode = 'document'; if (f.state === 'deleted') o.mode = 'changes';
    this.dhead.replaceChildren(h('h2', { title: f.path }, base(f.path)), x);
    delete this.doc.dataset.ready;
    if (!keep) this.doc.replaceChildren(h('p.loading', {}, 'Opening…'));
    let node;
    try {
      if (o.mode === 'changes') { const pair = await api.pair(this.ws.id, f.path); node = await showChanges(this.ws, f, await compare(f.path, pair, f.state), pair); }
      else node = await show(this.ws, f, (b, from) => this.linkify(b, from), () => this.turn === turn, this.doc.clientWidth - 48);
    } catch (e) { console.error(e); node = h('div.empty', {}, h('p', {}, 'This file couldn\'t be opened. It may be damaged or protected with a password.')); }
    if (this.turn !== turn) return node.closeDocument?.();
    this.doc.firstChild?.closeDocument?.();
    this.doc.replaceChildren(node); this.doc.scrollTop = top; this.doc.dataset.ready = f.path + ':' + o.mode;
  }
  dump() { return { title: this.title, folder: this.folder, session: this.session, open: this.open, log: this.log.slice(-300).map(({ el, nodeText, nodeFiles, live, ...m }) => m) }; }
}

// ---- getting Claude ready ----------------------------------------------------
const NOTICES = {
  no_commands: 'Claude can\'t run commands on this computer, so it may not be able to change Word and Excel files.' + (api.platform === 'linux' ? ' Installing Commander again with its installer usually fixes this.' : ''),
  no_auto: 'The safety check for commands isn\'t available for your account, so Claude can\'t run commands. It may not be able to change Word and Excel files.',
  forgot: 'This chat is old, so Claude no longer remembers what was said in it. Your files and their earlier versions are safe.'
};
const STEPS = {
  install: ['Commander works with Claude Code, which isn\'t on this computer yet.', 'Install Claude', 'Installing Claude…', () => api.installClaude()],
  update: ['Claude Code on this computer is too old for Commander.', 'Update Claude', 'Updating Claude…', () => api.installClaude()],
  signed_out: ['Sign in to start working with Claude.', 'Sign in with Claude', 'Finish signing in in your browser…', () => api.signIn()],
  api_billing: ['This sign-in would be billed as API usage, so nothing was sent. Sign in with your Claude subscription instead.', 'Sign in with Claude', 'Finish signing in in your browser…', () => api.signIn()]
};
let setupBusy = false, setupError = '';
function setSetup(state) { setup = state; setupError = ''; views.forEach(v => v.paintLog(true)); }
// One card with one button. When it is done, the message that was waiting is sent.
function setupCard() {
  const [why, label, doing, act] = STEPS[setup], signing = act === STEPS.signed_out[3];
  const go = async () => {
    setupBusy = true; setupError = ''; views.forEach(v => v.paintLog(true));
    try {
      if (await act() === false) return; // started again
      setupBusy = false; setSetup('ok');
      for (const v of views) if (v.unsent && v.ws) { const t = v.unsent; v.unsent = null; v.deliver(t); }
    } catch (e) { setupBusy = false; setupError = errText(e); views.forEach(v => v.paintLog(true)); }
  };
  return h('div.card.setup', { role: 'group', 'aria-label': 'Set up Claude' }, h('p', { role: 'status' }, setupBusy ? doing : setupError || why),
    h('div.btns', {}, setupBusy && !signing ? null : h('button' + (setupBusy ? '' : '.primary'), { onclick: go }, setupBusy ? 'Open the browser again' : label)));
}

function divider(root, v, min, col) {
  const set = w => root.style.setProperty(v, Math.max(min, Math.min(window.innerWidth * 0.5, w)) + 'px');
  const pane = () => root.children[(col - 1) * 2];
  return h('div.divider', { role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': col === 1 ? 'Resize the chat' : 'Resize the file tree',
    onpointerdown: e => { const el = e.currentTarget, x0 = e.clientX, w0 = pane().offsetWidth; el.setPointerCapture(e.pointerId); el.onpointermove = m => set(w0 + m.clientX - x0); el.onpointerup = () => { el.onpointermove = null; }; },
    onkeydown: e => { const d = { ArrowLeft: -24, ArrowRight: 24 }[e.key]; if (d) { e.preventDefault(); set(pane().offsetWidth + d); } } });
}

// ---- tabs and keys ---------------------------------------------------------
function paintTabs() {
  $('tabs').replaceChildren(...views.map((v, i) => h('div.tab' + (v === active ? '.on' : ''), {}, h('button.pick', { role: 'tab', 'aria-selected': String(v === active), 'aria-controls': v.id, title: v.name + (i < 9 ? ` (${MOD}${i + 1})` : ''), onclick: () => activate(v) },
    h('span', {}, v.name), v.busy ? h('i.dot', { title: 'Claude is working' }) : null),
    views.length > 1 ? h('button.x', { 'aria-label': 'Close ' + v.name, onclick: () => close(v) }, '×') : null)),
    h('button.plus', { 'aria-label': 'New tab', title: `New tab (${MOD}T)`, onclick: newTab }, '+'));
}
function activate(v) { if (!v) return; active = v; views.forEach(x => (x.el.hidden = x !== v)); paintTabs(); v.drawLog(); save(); }
function add(saved) { const v = new View(saved); views.push(v); $('stage').append(v.el); return v; }
async function newTab() { const f = active?.folder, v = add(); activate(v); if (f) await guard(() => v.setFolder(f))(); v.text.focus(); }
function close(v) {
  if (views.length < 2) return;
  const i = views.indexOf(v); if (v.busy && !confirm(`Claude is still working in “${v.name}”. Stop and close the tab?`)) return;
  api.closeTab(v.id); v.el.remove(); views.splice(i, 1); if (v === active) activate(views[Math.min(i, views.length - 1)]); else paintTabs(); save();
}
const pickFolder = guard(async v => {
  const dir = await api.chooseFolder(); if (!dir) return;
  if (v.log.length) { const n = add(); activate(n); await n.setFolder(dir); } else { v.open = null; await v.setFolder(dir); }
});
let st; function save() { clearTimeout(st); st = setTimeout(() => api.saveTabs({ active: views.indexOf(active), tabs: views.map(v => v.dump()) }), 400); }

const CMD = { new: newTab, open: () => pickFolder(active), close: () => close(active), 
  changes: () => { const o = active.open; if (o) active.setMode(o.mode === 'changes' ? 'document' : 'changes'); },
  outside: guard(async () => { if (active.open) await api.openOutside(active.ws.id, active.open.path); }) };
const run = c => { const n = c.match(/^tab(\d)$/); n ? activate(views[n[1] - 1]) : CMD[c]?.(); };
window.addEventListener('keydown', e => {
  let c;
  if ((MAC ? e.metaKey : e.ctrlKey) && !e.altKey) {
    const k = e.key.toLowerCase(), z = { '+': 0.5, '=': 0.5, '-': -0.5, 0: 0 }[k];
    if (z !== undefined) { e.preventDefault(); return api.zoom(z); }
    c = e.shiftKey ? { o: 'outside' }[k] : /^[1-9]$/.test(k) ? 'tab' + k : { t: 'new', o: 'open', w: 'close', d: 'changes' }[k];
  }
  if (c) { e.preventDefault(); run(c); }
});
api.onFiles(id => refresh(id).catch(console.error)); api.onChat((tab, e) => views.find(v => v.id === tab)?.chatEvent(e));
(async () => {
  const b = await api.boot(); demo = b.demo;
  api.claudeState().then(setSetup).catch(console.error);
  api.onUpdate(() => toast('A new version of Commander is ready.', 'Restart now', () => api.installUpdate()));
  const saved = b.saved?.tabs?.length ? b.saved.tabs : [{ folder: b.folder }];
  saved.forEach(add); activate(views[b.saved?.active] || views[0]);
  for (const v of views) if (v.folder) try { await v.setFolder(v.folder); } catch { toast('A folder you had open can\'t be found any more.'); }
  document.body.dataset.ready = '1';
})();
