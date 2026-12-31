import { h, base } from './util.js';
// A small folder, drawn open or closed.
export function folder(open) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'dirico' + (open ? '' : ' shut')); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', open ? 'M1.5 13V3.5h4.5l1.5 2h5.5V7.5M1.5 13l2-5.5h11.5l-2 5.5z' : 'M1.5 13V3.5h4.5l1.5 2h7V13z');
  svg.append(path); return svg;
}

export function counts(f, c) {
  if (!f.state) return null;
  const title = c?.unit ? `${c.add} ${c.unit}${c.add === 1 ? '' : 's'} added or changed, ${c.del} removed or changed` : { new: 'New file', edited: 'Changed', deleted: 'Deleted' }[f.state];
  return h('span.cnt', { title }, c?.add ? h('b.plus', {}, '+' + c.add) : null, c?.del ? h('b.minus', {}, '−' + c.del) : null,
    !c?.unit && h('b.' + { new: 'plus', edited: 'mod', deleted: 'minus' }[f.state], {}, { new: 'New', edited: 'Edited', deleted: 'Gone' }[f.state]));
}

export class Tree {
  constructor(view) { this.v = view; this.closed = new Set(); this.el = h('div.tree', { role: 'tree', 'aria-label': 'Files', tabIndex: 0, onkeydown: e => this.key(e) }); this.cur = null; }
  render() {
    const { ws, open } = this.v, root = { dirs: new Map(), files: [] };
    const dir = p => { let n = root, at = ''; for (const s of p ? p.split('/') : []) { at = at ? at + '/' + s : s; if (!n.dirs.has(s)) n.dirs.set(s, { path: at, dirs: new Map(), files: [] }); n = n.dirs.get(s); } return n; };
    ws.dirs.forEach(dir);
    for (const f of ws.files) dir(f.path.split('/').slice(0, -1).join('/')).files.push(f);
    const sum = n => n.files.filter(f => f.state).length + [...n.dirs.values()].reduce((s, d) => s + sum(d), 0);
    const sort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    const rows = []; this.rows = [];
    // lines: for each level above, whether that branch continues further down. last: ends its own branch.
    const row = (item, lines, last, ...kids) => {
      const i = this.rows.push(item) - 1;
      const el = h('div.item' + (item.cls || ''), { role: 'treeitem', id: `${this.v.id}-r${i}`, title: item.path, 'aria-level': lines.length + 1, 'aria-expanded': item.dir ? String(!this.closed.has(item.path)) : null, 'aria-selected': String(item.path === open?.path && !item.dir),
        onclick: () => { this.cur = item.path; this.act(item); this.el.focus({ preventScroll: true }); } }, ...lines.map(on => h('i.line' + (on ? '.on' : ''))), h('i.branch' + (last ? '.last' : '')), h('span.label', {}, ...kids));
      if (item.path === this.cur) { el.classList.add('cur'); this.el.setAttribute('aria-activedescendant', el.id); }
      rows.push(el);
    };
    const walk = (n, lines) => {
      const dirs = [...n.dirs].sort((a, b) => sort(a[0], b[0])), files = n.files.sort((a, b) => sort(base(a.path), base(b.path)));
      let left = dirs.length + files.length;
      for (const [name, c] of dirs) {
        const last = !--left, shut = this.closed.has(c.path), k = sum(c);
        row({ path: c.path, dir: true, cls: '.dir' }, lines, last, folder(!shut), h('span.nm', {}, name), k && shut ? h('span.cnt', {}, `${k} changed`) : null);
        if (!shut) walk(c, [...lines, !last]);
      }
      for (const f of files) row({ path: f.path, file: f, cls: f.state ? '.' + f.state : '' }, lines, !--left, h('span.nm', {}, base(f.path)), counts(f, ws.counts.get(f.path)));
    };
    walk(root, []);
    if (!rows.length) rows.push(h('p.none', {}, 'This folder is empty.'));
    if (ws.truncated) rows.push(h('p.none', {}, 'This folder is very large, so only the first 5,000 files are shown.'));
    const top = this.el.scrollTop; this.el.replaceChildren(...rows); this.el.scrollTop = top;
  }
  act(item) { if (item.dir) { this.closed.has(item.path) ? this.closed.delete(item.path) : this.closed.add(item.path); this.render(); } else this.v.openFile(item.path); }
  key(e) {
    const i = this.rows.findIndex(r => r.path === this.cur), it = this.rows[i];
    const to = n => { const r = this.rows[Math.max(0, Math.min(this.rows.length - 1, n))]; if (r) { this.cur = r.path; this.render(); this.el.querySelector('.cur')?.scrollIntoView({ block: 'nearest' }); } };
    const k = { ArrowDown: () => to(i + 1), ArrowUp: () => to(i - 1), Home: () => to(0), End: () => to(1e9), Enter: () => it && this.act(it), ' ': () => it && this.act(it),
      ArrowRight: () => it?.dir && this.closed.has(it.path) ? this.act(it) : to(i + 1),
      ArrowLeft: () => it?.dir && !this.closed.has(it.path) ? this.act(it) : it && to(this.rows.findIndex(r => r.path === it.path.split('/').slice(0, -1).join('/'))) }[e.key];
    if (k && !e.metaKey && !e.ctrlKey) { e.preventDefault(); k(); }
  }
  reveal(p) { const s = p.split('/'); for (let i = 1; i < s.length; i++) this.closed.delete(s.slice(0, i).join('/')); this.cur = p; this.render(); this.el.querySelector('.cur')?.scrollIntoView({ block: 'nearest' }); }
}
