// Turns a document into comparable pieces, so a Word file can be reviewed like a text file.
import { openXlsx, colName } from './xlsx.js';
import * as pdfjs from 'pdfjs-dist';
import { diffArrays } from 'diff';
import { typeOf } from './util.js';
pdfjs.GlobalWorkerOptions.workerSrc = 'pdf.worker.js';

const copy = u8 => new Uint8Array(u8).slice();
export const openPdf = u8 => pdfjs.getDocument({ data: copy(u8), isEvalSupported: false, standardFontDataUrl: 'fonts/', cMapUrl: 'cmaps/', cMapPacked: true, wasmUrl: 'wasm/' }).promise;
// Files saved by older programs, such as CSV from Excel, aren't always UTF-8.
const wide = u8 => u8[0] === 0xff && u8[1] === 0xfe ? 'utf-16le' : u8[0] === 0xfe && u8[1] === 0xff ? 'utf-16be' : null;
export const isBinary = u8 => !wide(u8) && u8.subarray(0, 4000).includes(0);
export function decode(u8) {
  try { return new TextDecoder(wide(u8) || 'utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); }
}

export function parseCsv(t) {
  const first = t.split('\n', 1)[0], sep = [',', ';', '\t'].map(c => [c, first.split(c).length]).reduce((a, b) => b[1] > a[1] ? b : a)[0];
  const rows = [[]]; let cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  return rows;
}
async function cells(u8, type) {
  const m = new Map();
  if (type === 'csv') parseCsv(decode(u8)).forEach((r, y) => r.forEach((t, x) => t && m.set(`Sheet\n${colName(x + 1)}${y + 1}`, t)));
  else for (const s of await openXlsx(u8)) if (!s.hidden) for (const c of s.cells.values()) if (c.text) m.set(s.name + '\n' + colName(c.col) + c.row, c.text);
  return m;
}

async function lines(u8, type) {
  if (!u8) return [];
  let t;
  if (type === 'pptx') return (await import('./pptx.js')).slideText(u8);
  if (type === 'mail') { const m = await import('./mail.js'); return m.mailText(await m.readMail(u8)); }
  if (type === 'docx') t = (await (await import('mammoth/mammoth.browser.js')).default.extractRawText({ arrayBuffer: copy(u8).buffer })).value;
  else if (type === 'pdf') {
    const pdf = await openPdf(u8), out = [];
    try {
      for (let i = 1; i <= pdf.numPages; i++) {
        const c = await (await pdf.getPage(i)).getTextContent();
        out.push(...c.items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('').split('\n'));
      }
    } finally { pdf.destroy?.(); }
    return out.map(s => s.trim()).filter(Boolean);
  } else if (type === 'html') {
    const d = new DOMParser().parseFromString(decode(u8), 'text/html');
    d.querySelectorAll('script,style,noscript').forEach(e => e.remove());
    d.querySelectorAll('p,div,h1,h2,h3,h4,h5,h6,li,tr,section,article,header,footer,br,td,th,button').forEach(e => e.after('\n'));
    t = [d.title, d.body.textContent].join('\n').split('\n').map(s => s.replace(/\s+/g, ' ').trim()).join('\n');
  } else {
    if (isBinary(u8)) return null;
    const all = decode(u8).replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
    return type === 'md' ? all.filter(s => s.trim()) : all; // blank lines aren't changes a reader cares about
  }
  return t.split('\n').filter(s => s.trim());
}

// Whole words only, so 1 → 15 reads as two numbers and not as an inserted digit.
const diffWords = (a, b) => diffArrays(a.split(/(\s+)/), b.split(/(\s+)/)).map(p => ({ ...p, value: p.value.join('') }));

function pairUp(a, b) {
  const out = [], parts = diffArrays(a, b);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.added && !p.removed) { out.push(...p.value.map(text => ({ kind: 'same', text }))); continue; }
    const next = parts[i + 1];
    if (next && (next.added || next.removed) && next.added !== p.added) {
      const del = p.removed ? p.value : next.value, add = p.added ? p.value : next.value; i++;
      for (let j = 0; j < Math.max(del.length, add.length); j++) {
        if (del[j] == null) out.push({ kind: 'add', text: add[j] });
        else if (add[j] == null) out.push({ kind: 'del', text: del[j] });
        else {
          const words = diffWords(del[j], add[j]);
          const kept = words.filter(w => !w.added && !w.removed).reduce((n, w) => n + w.value.length, 0);
          if (kept > 0.35 * Math.min(del[j].length, add[j].length)) out.push({ kind: 'mix', words });
          else out.push({ kind: 'del', text: del[j] }, { kind: 'add', text: add[j] });
        }
      }
    } else out.push(...p.value.map(text => ({ kind: p.added ? 'add' : 'del', text })));
  }
  return out;
}

// { unit, rows | cells, add, del } or { none: reason }
export async function compare(path, { before, after }, state) {
  let type = typeOf(path);
  if (!before && state !== 'new') return { none: 'No earlier copy of this file was kept because it is too large.' };
  if (type === 'image') return { images: true };
  if (type === 'media' || type === 'heic') return { none: 'Changes inside this kind of file can\'t be shown.' };
  if (type === 'xlsx' || type === 'csv') {
    const a = before ? await cells(before, type) : new Map(), b = after ? await cells(after, type) : new Map(), out = [];
    for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) {
      const [sheet, ref] = k.split('\n'); out.push({ sheet, ref, before: a.get(k), after: b.get(k) });
    }
    const add = out.filter(c => c.after != null).length, del = out.filter(c => c.before != null).length;
    return out.length ? { unit: 'cell', cells: out, add, del } : { none: 'Only the formatting changed. The values are the same.' };
  }
  const total = (before?.length || 0) + (after?.length || 0);
  if (total > 8e6 && type === 'text') return { none: 'This file is too large to compare here.' };
  let a = await lines(before, type), b = await lines(after, type);
  if (!a || !b) return { none: 'Changes inside this kind of file can\'t be shown.' };
  let note;
  if (type === 'html' && a.join('\n') === b.join('\n')) { type = 'text'; note = 'The visible text is the same. These are changes to the page code.'; a = await lines(before, type); b = await lines(after, type); }
  const rows = pairUp(a, b);
  const add = rows.filter(r => r.kind !== 'same' && r.kind !== 'del').length, del = rows.filter(r => r.kind !== 'same' && r.kind !== 'add').length;
  if (!add && !del) return { none: 'The text is the same. Only the formatting or layout changed.' };
  return { unit: ['docx', 'pptx', 'mail', 'md', 'html'].includes(type) ? 'paragraph' : 'line', rows, add, del, note, code: type === 'text' && !/\.(txt|text)$/i.test(path) };
}
