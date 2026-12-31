// Opens Office files, which are zip files with XML inside. Files made to fill up the memory are refused.
import JSZip from 'jszip';
const MAX = 300e6;

export async function openZip(u8) {
  const zip = await JSZip.loadAsync(u8);
  let total = 0;
  zip.forEach((_, f) => { total += f._data?.uncompressedSize || 0; });
  if (total > MAX) throw new Error('This file is too large to show here');
  const xml = async p => {
    const f = zip.file(p); if (!f) return null;
    const d = new DOMParser().parseFromString(await f.async('string'), 'application/xml');
    if (d.querySelector('parsererror')) throw new Error('Damaged file');
    return d;
  };
  // Links from one part of the file to others: id -> { type, path }
  const rels = async p => {
    const at = p.lastIndexOf('/') + 1, d = await xml(p.slice(0, at) + '_rels/' + p.slice(at) + '.rels'), out = new Map();
    for (const r of d ? all(d, 'Relationship') : []) if (r.getAttribute('TargetMode') !== 'External')
      out.set(r.getAttribute('Id'), { type: r.getAttribute('Type').split('/').pop(), path: new URL(r.getAttribute('Target'), 'x://x/' + p).pathname.slice(1) });
    return out;
  };
  return { xml, rels };
}

// Tag names are matched without their prefix, because programs use different ones.
export const all = (el, name) => [...el.getElementsByTagNameNS('*', name)];
export const one = (el, name) => el?.getElementsByTagNameNS('*', name)[0] || null;
export const kids = (el, name) => el ? [...el.children].filter(c => c.localName === name) : [];
export const kid = (el, name) => kids(el, name)[0] || null;
// The id that points into rels, whatever its prefix.
export const relId = el => [...el.attributes].find(a => a.localName === 'id' && a.prefix)?.value;
