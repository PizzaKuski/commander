import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from '@aiden0z/pptx-renderer';
import { h } from './util.js';
import { openZip, all, one, relId } from './zip.js';

export async function slides(u8, width) {
  const box = h('div.slides'), inner = h('div'); box.append(inner);
  // It has to be on the page while it is drawn, because it measures text.
  const hold = h('div', { style: `position:absolute;visibility:hidden;left:0;top:0;width:${Math.max(200, width)}px` }, box); document.body.append(hold);
  try {
    const v = await PptxViewer.open(u8.slice().buffer, inner, { zipLimits: RECOMMENDED_ZIP_LIMITS, pdfjs: false, fitMode: 'contain', lazySlides: true, lazyMedia: true, listOptions: { windowed: false } });
    box.closeDocument = () => v.destroy();
  } finally { hold.remove(); }
  return box;
}

// The words on each slide, in order, for comparing two versions.
export async function slideText(u8) {
  const zip = await openZip(u8), main = [...(await zip.rels('')).values()].find(r => r.type === 'officeDocument')?.path || 'ppt/presentation.xml';
  const rels = await zip.rels(main), out = [];
  for (const s of all(await zip.xml(main), 'sldId')) {
    const d = await zip.xml(rels.get(relId(s))?.path || ''); if (!d) continue;
    for (const p of all(one(d, 'spTree') || d, 'p')) { const t = all(p, 't').map(x => x.textContent).join('').trim(); if (t) out.push(t); }
  }
  return out;
}
