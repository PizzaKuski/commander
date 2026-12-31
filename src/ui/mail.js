import PostalMime from 'postal-mime';
import DOMPurify from 'dompurify';
import { h } from './util.js';

const people = l => (l || []).flatMap(p => p.group || [p]).map(p => p.name && p.address ? `${p.name} <${p.address}>` : p.name || p.address).join(', ');
export const readMail = u8 => new PostalMime().parse(u8);
export const mailText = m => [m.subject || '', people([m.from].filter(Boolean)), people(m.to), ...(m.text || new DOMParser().parseFromString(m.html || '', 'text/html').body.textContent).split('\n')].map(s => s.trim()).filter(Boolean);

export async function mail(u8) {
  const m = await readMail(u8), date = m.date && new Date(m.date), files = (m.attachments || []).filter(a => a.disposition !== 'inline' && a.filename).map(a => a.filename);
  const line = (label, value) => value ? [h('dt', {}, label), h('dd', {}, value)] : [];
  // Messages come from strangers: no scripts, no network and no pictures loaded from the web.
  const body = m.html && !m.text?.trim() || /<(table|img|b|strong|a|ul|ol|h\d)\b/i.test(m.html || '')
    ? h('iframe.mailbody', { sandbox: '', title: 'Message', srcdoc: `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{font:15px/1.6 sans-serif;margin:16px 0;overflow-wrap:anywhere}img{max-width:100%}img:not([src^="data:"]){display:none}</style>` + DOMPurify.sanitize(m.html, { FORBID_TAGS: ['form', 'iframe', 'link', 'meta'] }) })
    : h('pre.plain', {}, m.text || '');
  return h('div.mail', {}, h('h1', {}, m.subject || '(No subject)'),
    h('dl', {}, ...line('From', people([m.from].filter(Boolean))), ...line('To', people(m.to)), ...line('Cc', people(m.cc)), ...line('Date', date && !isNaN(date) ? date.toLocaleString() : m.date), ...line('Attached', files.join(', '))), body);
}
