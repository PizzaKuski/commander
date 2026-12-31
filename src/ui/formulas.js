// Works out formulas whose results are missing from the file.
import FormulaParser from 'fast-formula-parser';
import { position } from './xlsx.js';

const MAX_RANGE = 200000;
export function calculate(sheets, names) {
  const byName = new Map(sheets.map(s => [s.name.toLowerCase(), s])), busy = new Set();
  const missing = c => c && c.formula && c.value == null && !c.failed;
  let depth = 0;
  const value = (sheet, row, col) => {
    const s = byName.get(String(sheet).toLowerCase()), c = s?.get(row, col);
    if (missing(c)) work(s, c);
    if (c?.failed) throw new Error('No result');
    return c?.value ?? null;
  };
  const parser = new FormulaParser({
    onCell: r => value(r.sheet, r.row, r.col),
    onRange: r => {
      const s = byName.get(String(r.sheet).toLowerCase()), out = [];
      const bottom = Math.min(r.to.row, s?.maxRow || 0), right = Math.min(r.to.col, s?.maxCol || 0);
      if ((bottom - r.from.row + 1) * (right - r.from.col + 1) > MAX_RANGE) throw new Error('Too large');
      for (let y = r.from.row; y <= bottom; y++) { const line = []; for (let x = r.from.col; x <= right; x++) line.push(value(r.sheet, y, x)); out.push(line); }
      return out.length ? out : [[null]];
    },
    onVariable: (name, sheet) => {
      const n = names.find(x => x.name.toLowerCase() === name.toLowerCase()), m = /^(?:'?([^'!]+)'?!)?([$A-Z0-9]+)(?::([$A-Z0-9]+))?$/i.exec(n?.ref || ''), a = position(m?.[2]), b = position(m?.[3]);
      if (!a) return null;
      return b ? { sheet: m[1] || sheet, from: a, to: b } : { sheet: m[1] || sheet, ...a };
    }
  });
  function work(s, c) {
    const id = s.name + '\n' + c.row + ',' + c.col;
    if (busy.has(id) || depth > 400) { c.failed = true; return; }
    busy.add(id); depth++;
    try {
      const r = parser.parse(c.formula, { sheet: s.name, row: c.row, col: c.col }), v = r?.name && r?.message !== undefined ? r.name : r;
      if (['number', 'string', 'boolean'].includes(typeof v) && !Number.isNaN(v) && !(typeof v === 'string' && /^#(NAME|ERROR)/.test(v))) c.value = v; else c.failed = true;
    } catch { c.failed = true; }
    busy.delete(id); depth--;
  }
  const stop = Date.now() + 3000; // a very heavy workbook shows its remaining formulas as text
  for (const s of sheets) for (const c of s.cells.values()) { if (Date.now() > stop) return; if (missing(c)) work(s, c); }
}
