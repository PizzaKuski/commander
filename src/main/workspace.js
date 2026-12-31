// One Workspace per open folder. Lists files and remembers how the folder looked before each
// request to Claude, so the latest changes can be shown and earlier versions brought back without git.
const fs = require('fs'), fsp = fs.promises, path = require('path'), crypto = require('crypto');
const { EventEmitter } = require('events');

const SKIP = new Set(['node_modules', '__pycache__', '$RECYCLE.BIN']);
const MAX_FILES = 5000, MAX_FILE = 25e6, MAX_TOTAL = 1e9, MAX_VIEW = 60e6, MAX_HISTORY = 20;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const skip = name => name.startsWith('.') || name.startsWith('~$') || SKIP.has(name);

class Workspace extends EventEmitter {
  constructor(id, root, storeDir) {
    super();
    this.id = id;
    this.root = fs.realpathSync(root);
    this.store = path.join(storeDir, sha(this.root).slice(0, 24));
    this.cache = new Map();
    this.queue = Promise.resolve();
  }

  // Serialise anything that touches the manifest.
  run(fn) { const p = this.queue.then(fn); this.queue = p.catch(() => {}); return p; }

  async open() {
    await fsp.mkdir(path.join(this.store, 'blobs'), { recursive: true });
    try {
      const m = JSON.parse(await fsp.readFile(path.join(this.store, 'manifest.json'), 'utf8'));
      if (!m.history) throw new Error('older format');
      this.base = m.base; this.history = m.history;
    }
    catch {
      this.base = {}; this.history = [];
      const { files } = await this.walk();
      let total = 0;
      for (const f of files) {
        total += f.size;
        this.base[f.path] = await this.remember(f, total < MAX_TOTAL);
      }
      await this.save();
    }
    const { default: chokidar } = await import('chokidar').then(m => ({ default: m.default || m }));
    this.watcher = chokidar.watch(this.root, {
      ignoreInitial: true, followSymlinks: false,
      ignored: p => p !== this.root && path.relative(this.root, p).split(path.sep).some(skip),
      awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 50 }
    });
    this.watcher.on('all', () => { clearTimeout(this.t); this.t = setTimeout(() => this.emit('changed'), 150); });
    this.watcher.on('error', e => console.error('watch', e.message));
    return this;
  }

  close() { clearTimeout(this.t); return this.watcher?.close(); }

  async save() {
    const f = path.join(this.store, 'manifest.json');
    await fsp.writeFile(f + '.tmp', JSON.stringify({ base: this.base, history: this.history }));
    await fsp.rename(f + '.tmp', f);
  }

  // Delete copies that no remaining version needs.
  async tidy() {
    const used = new Set([this.base, ...this.history.map(h => h.files)].flatMap(files => Object.values(files).map(f => f.hash)));
    const dir = path.join(this.store, 'blobs');
    for (const name of await fsp.readdir(dir)) if (!used.has(name)) await fsp.rm(path.join(dir, name), { force: true });
  }

  async walk() {
    const files = [], dirs = [];
    let truncated = false;
    const go = async rel => {
      let list;
      try { list = await fsp.readdir(path.join(this.root, rel), { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        if (skip(e.name)) continue;
        const p = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) { dirs.push(p); await go(p); }
        else if (e.isFile()) {
          if (files.length >= MAX_FILES) { truncated = true; return; }
          try { const s = await fsp.stat(path.join(this.root, p)); files.push({ path: p, size: s.size, mtime: s.mtimeMs }); } catch {}
        }
      }
    };
    await go('');
    return { files, dirs, truncated };
  }

  async hash(f) {
    const c = this.cache.get(f.path);
    if (c && c.size === f.size && c.mtime === f.mtime) return c.hash;
    const hash = f.size > MAX_FILE ? `big-${f.size}-${f.mtime}` : sha(await fsp.readFile(path.join(this.root, f.path)));
    this.cache.set(f.path, { size: f.size, mtime: f.mtime, hash });
    return hash;
  }

  // Written under another name first, so a crash can't leave half a copy that looks complete.
  async keep(buf) {
    const h = sha(buf), f = path.join(this.store, 'blobs', h);
    if (!fs.existsSync(f)) { await fsp.writeFile(f + '.tmp', buf); await fsp.rename(f + '.tmp', f); }
    return h;
  }

  async remember(f, withCopy = true) {
    if (!withCopy || f.size > MAX_FILE) return { hash: await this.hash(f), size: f.size, copy: false };
    const hash = await this.keep(await fsp.readFile(path.join(this.root, f.path)));
    this.cache.set(f.path, { size: f.size, mtime: f.mtime, hash });
    return { hash, size: f.size, copy: true };
  }

  status() {
    return this.run(async () => {
      const { files, dirs, truncated } = await this.walk();
      const seen = new Set(), out = [];
      for (const f of files) {
        seen.add(f.path);
        const b = this.base[f.path];
        let hash;
        try { hash = await this.hash(f); } catch { continue; }
        const state = !b ? 'new' : b.hash !== hash ? 'edited' : '';
        out.push({ path: f.path, size: f.size, hash, before: b?.hash, state });
      }
      if (!truncated) for (const p of Object.keys(this.base)) if (!seen.has(p))
        out.push({ path: p, size: this.base[p].size, state: 'deleted', before: this.base[p].hash });
      return { files: out, dirs, truncated };
    });
  }

  // Resolve a relative path and refuse anything that leaves the folder, links included.
  abs(rel) {
    if (typeof rel !== 'string' || rel.includes('\0')) throw new Error('Bad path');
    const p = path.resolve(this.root, rel);
    const inside = q => q.startsWith(this.root + path.sep);
    if (!inside(p)) throw new Error('That file is outside this folder');
    let probe = p;
    while (!fs.existsSync(probe)) probe = path.dirname(probe);
    const real = fs.realpathSync(probe);
    if (real !== this.root && !inside(real)) throw new Error('That file is outside this folder');
    return p;
  }

  async read(rel) {
    const p = this.abs(rel);
    if ((await fsp.stat(p)).size > MAX_VIEW) throw new Error('This file is too large to show here');
    return fsp.readFile(p);
  }

  async pair(rel) {
    const b = Object.hasOwn(this.base, rel) ? this.base[rel] : null;
    const before = b?.copy ? await fsp.readFile(path.join(this.store, 'blobs', b.hash)).catch(() => null) : null;
    const after = fs.existsSync(this.abs(rel)) ? await this.read(rel) : null;
    return { before, after };
  }

  // Called just before a request goes to Claude. Marks then show only what that request changes.
  checkpoint(request, clearMarks) {
    return this.run(async () => {
      const { files, truncated } = await this.walk(), now = {};
      for (const f of files) {
        const old = Object.hasOwn(this.base, f.path) ? this.base[f.path] : null;
        try { now[f.path] = old && old.hash === await this.hash(f) ? old : await this.remember(f); }
        catch { now[f.path] = { hash: 'unreadable', size: f.size, copy: false }; }
      }
      this.history.push({ version: (this.history.at(-1)?.version || 0) + 1, time: new Date().toISOString(), request: request.slice(0, 300), truncated, files: now });
      this.history.splice(0, this.history.length - MAX_HISTORY);
      if (clearMarks) this.base = now;
      await this.save();
      await this.tidy();
      this.emit('changed');
    });
  }

  // For Claude: each version is the folder as it was just before that request.
  versions() {
    return this.run(async () => {
      const { files } = await this.walk(), current = {};
      for (const f of files) current[f.path] = { hash: await this.hash(f) };
      return this.history.map((h, i) => {
        const next = this.history[i + 1]?.files || current;
        const changed = [...new Set([...Object.keys(h.files), ...Object.keys(next)])].filter(p => h.files[p]?.hash !== next[p]?.hash);
        return { version: h.version, time: h.time, before_request: h.request, files_changed_by_request: changed.slice(0, 200) };
      });
    });
  }

  restore(version, rels) {
    return this.run(async () => {
      const h = this.history.find(x => x.version === version);
      if (!h) throw new Error('There is no version ' + version);
      const out = [], now = (await this.walk()).files.map(f => f.path), then = Object.keys(h.files);
      // Claude may write the same file as ./a.txt, a full path, or with ä stored differently.
      const known = (list, name) => list.find(x => x === name) ?? list.find(x => x.normalize() === name.normalize());
      for (const r of rels) {
        const name = path.relative(this.root, this.abs(r)).split(path.sep).join('/');
        const old = known(then, name), here = known(now, name), f = old && h.files[old];
        if (f && !f.copy) out.push(`${r}: not restored, no copy of it was kept`);
        else if (f) { await this.put(this.abs(here ?? old), f.hash); out.push(`${r}: restored`); }
        else if (!here) out.push(`${r}: not changed, it isn't a file this app keeps versions of`);
        else if (h.truncated) out.push(`${r}: not changed, it is unclear whether it existed in that version`);
        else { await this.put(this.abs(here)); out.push(`${r}: removed, it did not exist in that version`); }
      }
      this.emit('changed');
      return out;
    });
  }

  async put(p, hash) {
    if (!hash) return fsp.rm(p, { force: true });
    await fsp.mkdir(path.dirname(p), { recursive: true });
    await fsp.copyFile(path.join(this.store, 'blobs', hash), p);
  }
}
module.exports = { Workspace };
