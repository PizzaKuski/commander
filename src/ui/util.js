// Build an element. Text always goes in as text, never as HTML.
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'role' && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
export const ext = p => (p.match(/\.([^./]+)$/)?.[1] || '').toLowerCase();
export const base = p => p.split('/').pop();
export const TYPES = {
  md: 'md', markdown: 'md', docx: 'docx', docm: 'docx', dotx: 'docx', xlsx: 'xlsx', xlsm: 'xlsx', xltx: 'xlsx', pptx: 'pptx', pptm: 'pptx', ppsx: 'pptx', potx: 'pptx', csv: 'csv', tsv: 'csv', eml: 'mail', heic: 'heic', heif: 'heic', pdf: 'pdf', html: 'html', htm: 'html',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', bmp: 'image', avif: 'image',
  mp4: 'media', webm: 'media', mov: 'media', m4v: 'media', mp3: 'media', m4a: 'media', ogg: 'media', wav: 'media'
};
export const typeOf = p => TYPES[ext(p)] || 'text';
export const MAC = window.api.platform === 'darwin';
export const errText = e => String(e.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
export const docUrl = (ws, p) => `doc://${ws}/${p.split('/').map(encodeURIComponent).join('/')}`;
