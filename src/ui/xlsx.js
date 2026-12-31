// Reads an Excel file: values, formulas, number formats and the look of each cell.
import { format, formatColor, getFormatFromId } from 'numfmt';
import { openZip, all, one, kids, kid, relId } from './zip.js';

const MAX_CELLS = 500000;
export const colName = n => { let s = ''; for (; n > 0; n = (n - 1) / 26 | 0) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
export const position = ref => {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(ref || ''); if (!m) return null;
  return { row: +m[2], col: [...m[1].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) };
};
const num = (el, name) => { const v = el?.getAttribute(name); return v == null || v === '' ? null : +v; };
const on = (el, name) => { const e = kid(el, name); return !!e && !['0', 'false', 'none'].includes(e.getAttribute('val')); };

// ---- colours ---------------------------------------------------------------
const BASIC = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF'];
const INDEXED = [...BASIC, ...BASIC, ...'800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ')];
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];

function tint(hex, t) {
  const f = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  // Excel changes the lightness only.
  const max = Math.max(...f), min = Math.min(...f), l = (max + min) / 2, d = max - min;
  const l2 = t < 0 ? l * (1 + t) : l * (1 - t) + t;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0; if (d) h = max === f[0] ? ((f[1] - f[2]) / d + 6) % 6 : max === f[1] ? (f[2] - f[0]) / d + 2 : (f[0] - f[1]) / d + 4;
  return `hsl(${Math.round(h * 60)} ${Math.round(s * 100)}% ${Math.round(l2 * 100)}%)`;
}
function colour(el, theme) {
  if (!el) return null;
  const rgb = el.getAttribute('rgb'), th = num(el, 'theme'), ix = num(el, 'indexed');
  const hex = rgb ? rgb.slice(-6) : th != null ? theme[th] : ix != null ? INDEXED[ix] : null;
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
  const t = num(el, 'tint');
  return t ? tint(hex, t) : '#' + hex;
}
async function readTheme(zip, path) {
  const scheme = path && one(await zip.xml(path), 'clrScheme');
  if (!scheme) return THEME;
  const get = n => { const c = kid(scheme, n)?.firstElementChild; return c?.getAttribute('lastClr') || c?.getAttribute('val'); };
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((n, i) => get(n) || THEME[i]);
}

// ---- styles, as CSS ----------------------------------------------------------
const quote = s => '"' + s.replace(/["\\;{}]/g, '') + '"';
function font(el, theme) {
  const css = {}; if (!el) return css;
  if (on(el, 'b')) css.fontWeight = '700';
  if (on(el, 'i')) css.fontStyle = 'italic';
  const line = [on(el, 'u') && 'underline', on(el, 'strike') && 'line-through'].filter(Boolean).join(' '); if (line) css.textDecoration = line;
  const size = num(kid(el, 'sz'), 'val'); if (size) css.fontSize = Math.min(size, 200) * 4 / 3 + 'px';
  const name = (kid(el, 'name') || kid(el, 'rFont'))?.getAttribute('val'); if (name) css.fontFamily = `${quote(name)}, Carlito, "Helvetica Neue", Arial, "Liberation Sans", sans-serif`;
  const c = colour(kid(el, 'color'), theme); if (c) css.color = c;
  return css;
}
const LINES = { thin: '1px solid', hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', dashDot: '1px dashed', dashDotDot: '1px dashed', slantDashDot: '2px dashed', medium: '2px solid', mediumDashed: '2px dashed', mediumDashDot: '2px dashed', mediumDashDotDot: '2px dashed', thick: '3px solid', double: '3px double' };
function border(el, theme) {
  const css = {};
  for (const side of ['Left', 'Right', 'Top', 'Bottom']) {
    const b = kid(el, side.toLowerCase()), line = LINES[b?.getAttribute('style')];
    if (line) css['border' + side] = `${line} ${colour(kid(b, 'color'), theme) || '#000'}`;
  }
  return css;
}
function fill(el, theme) {
  const p = kid(el, 'patternFill'), type = p?.getAttribute('patternType');
  if (p && type && type !== 'none') return colour(kid(p, type === 'solid' ? 'fgColor' : 'bgColor'), theme) || (type === 'solid' ? null : '#eee');
  const stop = one(kid(el, 'gradientFill'), 'color'); return stop ? colour(stop, theme) : null;
}
function align(el) {
  const css = {}; if (!el) return css;
  const h = el.getAttribute('horizontal'), v = el.getAttribute('vertical'), indent = num(el, 'indent');
  if (['left', 'right', 'center', 'justify'].includes(h)) css.textAlign = h; else if (h === 'centerContinuous') css.textAlign = 'center';
  if (v === 'top') css.verticalAlign = 'top'; else if (v === 'center') css.verticalAlign = 'middle';
  if (el.getAttribute('wrapText') === '1' || el.getAttribute('wrapText') === 'true') css.whiteSpace = 'pre-wrap';
  if (indent) css[h === 'right' ? 'paddingRight' : 'paddingLeft'] = 3 + indent * 9 + 'px';
  return css;
}
async function readStyles(zip, path, theme) {
  const d = path && await zip.xml(path); if (!d) return [{ css: {}, format: 'General' }];
  const root = d.documentElement, formats = new Map(kids(kid(root, 'numFmts'), 'numFmt').map(f => [num(f, 'numFmtId'), f.getAttribute('formatCode')]));
  const fonts = kids(kid(root, 'fonts'), 'font').map(f => font(f, theme)), fills = kids(kid(root, 'fills'), 'fill').map(f => fill(f, theme)), borders = kids(kid(root, 'borders'), 'border').map(b => border(b, theme));
  return kids(kid(root, 'cellXfs'), 'xf').map(x => {
    const id = num(x, 'numFmtId') || 0, bg = fills[num(x, 'fillId')];
    return { css: { ...fonts[num(x, 'fontId')], ...borders[num(x, 'borderId')], ...(bg && { background: bg }), ...align(kid(x, 'alignment')) }, format: formats.get(id) || getFormatFromId(id) || 'General' };
  });
}

// ---- text ----------------------------------------------------------------------
const plain = v => typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? String(+v.toPrecision(12)) : String(v);
function shown(value, style, date1904) {
  if (value == null) return { text: '' };
  if (typeof value === 'boolean') return { text: plain(value) };
  try { return { text: format(style.format, date1904 && typeof value === 'number' && /[dmy]/i.test(style.format) ? value + 1462 : value), color: formatColor(style.format, value) }; }
  catch { return { text: plain(value) }; }
}
const text = el => kids(el, 't').map(t => t.textContent).join('') + kids(el, 'r').flatMap(r => kids(r, 't')).map(t => t.textContent).join('');
const rich = (el, theme) => { const runs = kids(el, 'r'); return runs.some(r => kid(r, 'rPr')) ? runs.map(r => ({ text: text({ children: r.children }), css: font(kid(r, 'rPr'), theme) })) : null; };

// Moves the cells in a formula that Excel stores once for a whole block.
export function shift(f, dr, dc) {
  return f.split(/("[^"]*"|'[^']*')/).map((part, i) => i % 2 ? part : part.replace(/(?<![\w.$])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\w(.])/g, (_, a, c, b, r) => {
    const p = position(c + r); return a + (a ? c : colName(Math.max(1, p.col + dc))) + b + (b ? r : Math.max(1, p.row + dr));
  })).join('');
}

function readSheet(d, name, strings, styles) {
  const root = d.documentElement, cells = new Map(), rows = new Map(), cols = [], shared = new Map();
  let maxRow = 0, maxCol = 0, row = 0, more = false;
  for (const c of kids(kid(root, 'cols'), 'col')) cols.push({ from: num(c, 'min'), to: num(c, 'max'), width: num(c, 'width'), hidden: c.getAttribute('hidden') === '1' });
  for (const r of kids(kid(root, 'sheetData'), 'row')) {
    row = num(r, 'r') || row + 1; let col = 0;
    const height = num(r, 'ht'), hidden = r.getAttribute('hidden') === '1';
    if (height || hidden) rows.set(row, { height: height && height * 4 / 3, hidden });
    for (const c of kids(r, 'c')) {
      const at = position(c.getAttribute('r')); col = at?.col || col + 1;
      const type = c.getAttribute('t'), raw = kid(c, 'v')?.textContent, style = styles[num(c, 's') || 0] || styles[0], cell = { row, col, style, value: null };
      if (type === 's') { const s = strings[+raw]; cell.value = s?.text ?? ''; cell.runs = s?.runs; }
      else if (type === 'inlineStr') cell.value = text(kid(c, 'is') || c);
      else if (raw != null && raw !== '') cell.value = type === 'b' ? raw === '1' : ['str', 'e', 'd'].includes(type) ? raw : +raw;
      const f = kid(c, 'f');
      if (f) {
        const id = f.getAttribute('si');
        if (f.textContent) { cell.formula = f.textContent; if (id) shared.set(id, cell); }
        else if (shared.has(id)) { const m = shared.get(id); cell.formula = shift(m.formula, row - m.row, col - m.col); }
      }
      if (cell.value == null && !cell.formula && !Object.keys(style.css).some(k => k === 'background' || k.startsWith('border'))) continue;
      if (cells.size >= MAX_CELLS) { more = true; break; }
      cells.set(row + ',' + col, cell); maxRow = Math.max(maxRow, row); maxCol = Math.max(maxCol, col);
    }
    if (more) break;
  }
  const merges = kids(kid(root, 'mergeCells'), 'mergeCell').map(m => { const [a, b] = m.getAttribute('ref').split(':').map(position); return a && b && { top: a.row, left: a.col, bottom: b.row, right: b.col }; }).filter(Boolean);
  const base = kid(root, 'sheetFormatPr'), extra = ['conditionalFormatting', 'drawing', 'legacyDrawingHF'].filter(n => kid(root, n));
  return { name, cells, rows, cols, merges, maxRow, maxCol, more, extra, width: num(base, 'defaultColWidth') || num(base, 'baseColWidth') && num(base, 'baseColWidth') + .71 || 8.71, height: (num(base, 'defaultRowHeight') || 15) * 4 / 3,
    lines: one(kid(root, 'sheetViews'), 'sheetView')?.getAttribute('showGridLines') !== '0', get: (r, c) => cells.get(r + ',' + c) };
}

export async function openXlsx(u8) {
  const zip = await openZip(u8), main = [...(await zip.rels('')).values()].find(r => r.type === 'officeDocument')?.path || 'xl/workbook.xml';
  const wb = await zip.xml(main); if (!wb) throw new Error('Damaged file');
  const rels = await zip.rels(main), part = type => [...rels.values()].find(r => r.type === type)?.path;
  const theme = await readTheme(zip, part('theme')), styles = await readStyles(zip, part('styles'), theme), sst = part('sharedStrings') && await zip.xml(part('sharedStrings'));
  const strings = sst ? kids(sst.documentElement, 'si').map(s => ({ text: text(s), runs: rich(s, theme) })) : [];
  const date1904 = ['1', 'true'].includes(one(wb, 'workbookPr')?.getAttribute('date1904')), sheets = [];
  for (const s of all(wb, 'sheet')) {
    const path = rels.get(relId(s)); if (path?.type !== 'worksheet') continue;
    const sheet = readSheet(await zip.xml(path.path), s.getAttribute('name'), strings, styles);
    sheet.hidden = (s.getAttribute('state') || 'visible') !== 'visible'; sheets.push(sheet);
  }
  // Programs other than Excel often save formulas without their results. Work those out here.
  if (sheets.some(s => [...s.cells.values()].some(c => c.formula && c.value == null))) {
    const { calculate } = await import('./formulas.js');
    calculate(sheets, all(wb, 'definedName').map(n => ({ name: n.getAttribute('name'), ref: n.textContent })));
  }
  for (const s of sheets) for (const c of s.cells.values()) {
    if (c.value == null && c.formula) { c.text = '=' + c.formula; continue; }
    Object.assign(c, shown(c.value, c.style, date1904));
  }
  return sheets;
}
