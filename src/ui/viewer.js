import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { h, ext, base, typeOf, docUrl, errText } from './util.js';
import { openPdf, parseCsv, decode, isBinary } from './extract.js';
import { openXlsx, colName, position } from './xlsx.js';
const { api } = window;

export function markdown(text, fix) {
  const box = h('div.prose');
  box.innerHTML = DOMPurify.sanitize(marked.parse(text, { gfm: true }), { FORBID_TAGS: ['style', 'form', 'iframe'], FORBID_ATTR: ['style'] });
  fix?.(box);
  return box;
}

const ROWS = 1000, COLS = 60;

// Replaces the content of a cell with what was there before and what is there now.
function mark(td, m) {
  td.classList.add('hit');
  td.replaceChildren(...[m.before != null && h('del', {}, m.before), m.before != null && m.after != null && ' ', m.after != null && h('ins', {}, m.after)].filter(Boolean));
}
const corner = () => h('th', {}, '');
const wrap = (table, cut) => h('div', {}, h('div.gridwrap', { tabIndex: 0 }, table), cut && h('p.note', {}, `Showing the first ${ROWS} rows and ${COLS} columns.`));

function csvGrid(rows, marks) {
  const all = rows.reduce((m, r) => Math.max(m, r.length), 1), C = Math.min(all, COLS), names = Array.from({ length: C }, (_, i) => colName(i + 1));
  const body = rows.slice(0, ROWS).map((r, y) => h('tr', {}, h('th', { scope: 'row' }, String(y + 1)), ...names.map((c, x) => {
    const t = r[x] || '', td = h('td' + (t.trim() && !isNaN(t.replace(',', '.')) ? '.num' : ''), { title: t }, t), m = marks?.get('Sheet\n' + c + (y + 1));
    if (m) mark(td, m); return td;
  })));
  return wrap(h('table.grid', {}, h('thead', {}, h('tr', {}, corner(), ...names.map(c => h('th', { scope: 'col' }, c)))), h('tbody', {}, ...body)), rows.length > ROWS || all > COLS);
}

// An Excel sheet with its own fonts, colours, borders, widths and heights.
function sheetGrid(s, marks) {
  const mine = [...(marks || [])].filter(([k]) => k.slice(0, k.lastIndexOf('\n')) === s.name).map(([k, m]) => [position(k.slice(k.lastIndexOf('\n') + 1)), m]);
  const hits = new Map(mine.map(([p, m]) => [p.row + ',' + p.col, m]));
  const allRows = Math.max(s.maxRow, 12, ...mine.map(([p]) => p.row)), allCols = Math.max(s.maxCol, 6, ...mine.map(([p]) => p.col)), R = Math.min(allRows, ROWS), C = Math.min(allCols, COLS);
  const col = c => s.cols.find(x => c >= x.from && c <= x.to), px = c => Math.round((col(c)?.width ?? s.width) * 7 + 5);
  const cols = Array.from({ length: C }, (_, i) => i + 1).filter(c => !col(c)?.hidden), hiddenRow = r => s.rows.get(r)?.hidden;
  const spans = new Map(), covered = new Set();
  for (const m of s.merges) {
    if (m.top > R || m.left > C) continue;
    const bottom = Math.min(m.bottom, R), right = Math.min(m.right, C);
    let rowSpan = 0, colSpan = 0;
    for (let r = m.top; r <= bottom; r++) if (!hiddenRow(r)) rowSpan++;
    for (const c of cols) if (c >= m.left && c <= right) colSpan++;
    for (let r = m.top; r <= bottom; r++) for (let c = m.left; c <= right; c++) covered.add(r + ',' + c);
    covered.delete(m.top + ',' + m.left); spans.set(m.top + ',' + m.left, { rowSpan, colSpan, end: s.get(m.bottom, m.right) });
  }
  const body = h('tbody');
  for (let r = 1; r <= R; r++) {
    if (hiddenRow(r)) continue;
    const tr = h('tr', { style: `height:${s.rows.get(r)?.height || s.height}px` }, h('th', { scope: 'row' }, String(r)));
    for (const c of cols) {
      const at = r + ',' + c; if (covered.has(at)) continue;
      const cell = s.get(r, c), span = spans.get(at), css = cell?.style.css, td = h('td', { rowSpan: span?.rowSpan || 1, colSpan: span?.colSpan || 1, title: cell?.formula ? '=' + cell.formula : null });
      if (cell) {
        td.append(...(cell.runs ? cell.runs.map(x => { const e = h('span', {}, x.text); Object.assign(e.style, x.css); return e; }) : [cell.text || '']));
        Object.assign(td.style, css); if (cell.color) td.style.color = cell.color;
        if (span?.end) for (const side of ['borderRight', 'borderBottom']) if (span.end.style.css[side]) td.style[side] = span.end.style.css[side];
        if (typeof cell.value === 'number') td.classList.add('num'); else if (typeof cell.value === 'boolean') td.classList.add('mid');
        // Like Excel, long text runs over the empty cells next to it.
        else if (cell.text && !css.whiteSpace && !css.textAlign && !span && !s.get(r, c + 1)?.text) td.classList.add('spill');
      }
      if (hits.has(at)) mark(td, hits.get(at));
      tr.append(td);
    }
    body.append(tr);
  }
  const wide = 46 + cols.reduce((n, c) => n + px(c), 0);
  return wrap(h('table.grid.real' + (s.lines ? '' : '.nolines'), { style: `width:${wide}px` }, h('colgroup', {}, h('col', { style: 'width:46px' }), ...cols.map(c => h('col', { style: `width:${px(c)}px` }))),
    h('thead', {}, h('tr', {}, corner(), ...cols.map(c => h('th', { scope: 'col' }, colName(c))))), body), s.more || allRows > R || allCols > C);
}

export async function sheet(u8, type, marks) {
  if (type === 'csv') return csvGrid(parseCsv(decode(u8)), marks);
  const box = h('div.book'), bar = h('div.sheets', { role: 'tablist', 'aria-label': 'Sheets' }), area = h('div.sheetarea');
  const sheets = (await openXlsx(u8)).filter(s => !s.hidden);
  const show = s => {
    [...bar.children].forEach(b => b.setAttribute('aria-selected', b.textContent === s.name));
    area.replaceChildren(...[s.extra.includes('drawing') && h('p.note', {}, 'This sheet also has charts or pictures, which aren\'t shown here.'), sheetGrid(s, marks)].filter(Boolean));
  };
  sheets.forEach(s => bar.append(h('button', { role: 'tab', onclick: () => show(s) }, s.name)));
  box.append(area, bar);
  if (sheets.length) show(marks && sheets.find(s => [...marks.keys()].some(k => k.startsWith(s.name + '\n'))) || sheets[0]);
  return box;
}

async function pdf(u8, alive) {
  const doc = await openPdf(u8), box = h('div.pages');
  const draw = async (cv, n) => {
    const page = await doc.getPage(n), w = Math.min(box.clientWidth - 48, 900), v0 = page.getViewport({ scale: 1 }), dpr = window.devicePixelRatio || 1;
    const v = page.getViewport({ scale: w / v0.width * dpr });
    cv.width = v.width; cv.height = v.height; cv.style.width = w + 'px'; cv.style.aspectRatio = `${v.width}/${v.height}`;
    await page.render({ canvas: cv, canvasContext: cv.getContext('2d'), viewport: v }).promise;
  };
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && alive()) { io.unobserve(e.target); draw(e.target, +e.target.dataset.n).catch(console.error); } }), { rootMargin: '600px' });
  for (let i = 1; i <= doc.numPages; i++) { const c = h('canvas.page', { role: 'img', 'aria-label': `Page ${i} of ${doc.numPages}` }); c.dataset.n = i; box.append(c); io.observe(c); }
  return box;
}

export async function show(ws, file, linkify, alive, width) {
  const p = file.path, type = typeOf(p), url = docUrl(ws.id, p) + '?v=' + (file.hash || '').slice(0, 12);
  const other = why => h('div.empty', {}, h('p', {}, why), h('button.primary', { onclick: () => api.openOutside(ws.id, p) }, 'Open in its own app'));
  if (type === 'image') return h('div.picture', {}, h('img', { src: url, alt: base(p) }));
  if (type === 'media') {
    const box = h('div.picture', {}, h(/mp3|m4a|ogg|wav/.test(ext(p)) ? 'audio' : 'video', { src: url, controls: true, onerror: () => box.replaceWith(other('This recording can\'t be played here.')) }));
    return box;
  }
  if (/^(doc|xls|ppt|od[tsp]|pages|numbers|key|rtf|msg)$/.test(ext(p))) return other('This format can\'t be shown here yet.');
  let u8;
  try { u8 = await api.read(ws.id, p); } catch (e) { return other(errText(e)); }
  try {
    if (type === 'pdf') return await pdf(u8, alive);
    if (type === 'xlsx' || type === 'csv') return await sheet(u8, type);
    if (type === 'pptx') return await (await import('./pptx.js')).slides(u8, width);
    if (type === 'mail') return await (await import('./mail.js')).mail(u8);
    if (type === 'heic') { const jpeg = await (await import('heic-to/csp')).heicTo({ blob: new Blob([u8]), type: 'image/jpeg', quality: .92 }); return h('div.picture', {}, h('img', { src: URL.createObjectURL(jpeg), alt: base(p) })); }
    if (type === 'docx') return await (await import('./word.js')).word(u8);
  } catch (e) { console.error(e); return other('This file couldn\'t be read. It may be damaged or protected with a password.'); }
  if (type === 'md') return h('div.sheetpaper', {}, markdown(decode(u8), box => {
    box.querySelectorAll('img').forEach(i => { const s = i.getAttribute('src') || ''; if (!/^[a-z]+:/i.test(s)) { try { i.src = new URL(s, docUrl(ws.id, p)).href; } catch {} } });
    linkify(box, p);
  }));
  if (type === 'html') return h('div.webpage', {}, /<script\b/i.test(decode(u8)) && h('p.note', {}, 'This page uses scripts, which are turned off here for safety. Some parts may be missing.'), h('iframe.web', { sandbox: '', src: url, title: base(p) }));
  if (isBinary(u8)) return other('This kind of file can\'t be shown here.');
  const t = decode(u8);
  return h('div.sheetpaper', {}, h('pre' + (/^(txt|text|)$/.test(ext(p)) ? '.plain' : '.code'), {}, t.slice(0, 1e6)), t.length > 1e6 && h('p.note', {}, 'Showing the first part of this file.'));
}

const styled = (row, code) => {
  let kids = row.words ? row.words.map(w => w.added ? h('ins', {}, w.value) : w.removed ? [h('del', {}, w.value), ' '] : w.value).flat() : [row.text];
  const el = h('div.row.' + row.kind, {}, h('span.sign', { 'aria-label': { add: 'Added', del: 'Removed', mix: 'Changed' }[row.kind] }, { add: '+', del: '−', mix: '±' }[row.kind] || ''));
  const cell = h('div.txt', {}, row.kind === 'add' ? h('ins', {}, ...kids) : row.kind === 'del' ? h('del', {}, ...kids) : kids);
  if (!code) { const s = row.text ?? row.words.map(w => w.value).join(''); if (/^#{1,6} /.test(s)) cell.classList.add('head'); }
  el.append(cell); return el;
};

export async function showChanges(ws, file, cmp, pair) {
  if (cmp.none) return h('div.empty', {}, h('p', {}, cmp.none));
  if (cmp.images) {
    const pic = (u8, label) => h('figure', {}, h('figcaption', {}, label), u8 ? h('img', { alt: label, src: URL.createObjectURL(new Blob([u8], { type: ext(file.path) === 'svg' ? 'image/svg+xml' : 'image/' + ext(file.path) })) }) : h('p.note', {}, label === 'Before' ? 'This picture is new.' : 'This picture was deleted.'));
    return h('div.compare', {}, pic(pair.before, 'Before'), pic(pair.after, 'Now'));
  }
  if (cmp.cells) {
    const marks = new Map(cmp.cells.map(c => [c.sheet + '\n' + c.ref, c]));
    return h('div', {}, await sheet(pair.after || pair.before, typeOf(file.path), marks));
  }
  const box = h('div.redline' + (cmp.code ? '.code' : ''));
  if (cmp.note) box.append(h('p.note', {}, cmp.note));
  const near = i => cmp.rows.slice(Math.max(0, i - 2), i + 3).some(r => r.kind !== 'same');
  for (let i = 0; i < cmp.rows.length;) {
    if (cmp.rows[i].kind !== 'same' || near(i)) { box.append(styled(cmp.rows[i], cmp.code)); i++; continue; }
    const from = i; while (i < cmp.rows.length && cmp.rows[i].kind === 'same' && !near(i)) i++;
    const hidden = cmp.rows.slice(from, i);
    const b = h('button.fold', { onclick: () => b.replaceWith(...hidden.map(r => styled(r, cmp.code))) }, `Show ${hidden.length} unchanged ${cmp.unit}${hidden.length > 1 ? 's' : ''}`);
    box.append(b);
  }
  return box;
}
