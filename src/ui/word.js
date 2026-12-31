import { renderAsync } from 'docx-preview';
import { h } from './util.js';
import { openZip, all, kid } from './zip.js';

// Word draws bullets with symbol fonts that most computers don't have.
const BULLETS = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '□', '\uf06f': '□', '\uf0e0': '→', '\uf02d': '–' };

export async function word(u8) {
  const zip = await openZip(u8), box = h('div.word');
  // It has to be on the page while it is drawn, because tab stops are measured.
  const hold = h('div', { style: 'position:absolute;visibility:hidden;left:0;top:0;width:1200px' }, box); document.body.append(hold);
  try {
    await renderAsync(u8, box, box, { renderAltChunks: false, ignoreLastRenderedPageBreak: true, className: 'dx', experimental: true });
    if (box.querySelector('.dx-tab-stop')) await new Promise(r => setTimeout(r, 550)); // the library places them half a second later
  } finally { hold.remove(); }
  for (const s of box.querySelectorAll('style')) if (/[\uf000-\uf0ff]/.test(s.textContent)) s.textContent = s.textContent.replace(/[\uf000-\uf0ff]/g, c => BULLETS[c] || '•');

  // Header rows and striped rows, which many programs leave for the reader to work out.
  for (const t of box.querySelectorAll('table')) {
    const has = c => t.classList.contains(c), rows = [...t.rows].filter(r => r.closest('table') === t);
    rows.forEach((r, i) => {
      const first = has('first-row') && i === 0, last = has('last-row') && i === rows.length - 1;
      if (first) r.classList.add('first-row'); else if (last) r.classList.add('last-row');
      else if (!has('no-hband')) r.classList.add((i - has('first-row')) % 2 ? 'even-row' : 'odd-row');
      if (has('first-col')) r.cells[0]?.classList.add('first-col');
      if (has('last-col')) r.cells[r.cells.length - 1]?.classList.add('last-col');
    });
  }

  // "Don't add space between paragraphs of the same style", which lists use.
  const styles = await zip.xml('word/styles.xml'), css = [];
  for (const s of styles ? all(styles, 'style') : []) {
    const c = kid(kid(s, 'pPr'), 'contextualSpacing'); if (!c || ['0', 'false'].includes([...c.attributes][0]?.value)) continue;
    const p = 'p.' + CSS.escape('dx_' + (s.getAttributeNS(s.namespaceURI, 'styleId') || '').replace(/[ .]+/g, '-').replace(/[&]+/g, 'and').toLowerCase());
    css.push(`${p}:has(+ ${p}){margin-bottom:0!important}${p} + ${p}{margin-top:0!important}`);
  }
  box.append(h('style', {}, css.join('')));
  return box;
}
