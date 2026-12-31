// Opens each kind of file the viewer supports and checks what is shown. Pictures go to test/shots.
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), shots = path.join(__dirname, 'shots'), t = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-')), dir = path.join(t, 'Docs'), data = path.join(t, 'data');
const ok = m => console.log('ok  ' + m), put = (n, d) => fs.writeFileSync(path.join(dir, n), d);
(async () => {
  fs.cpSync(path.join(__dirname, 'files'), dir, { recursive: true }); fs.mkdirSync(data); fs.mkdirSync(shots, { recursive: true });
  put('old.csv', Buffer.from('Määrä;Yhteensä\n1;2,5\n', 'latin1')); put('tabs.tsv', 'Name\tCity\nAino\tTurku, FI\n'); put('wide.txt', Buffer.from('\ufeffHyvää päivää', 'utf16le'));
  put('app.html', '<h1>Report</h1><script>document.title="x"</script>'); put('broken.pptx', 'not a presentation'); put('memo.doc', 'x');
  put('letter.eml', 'From: Aino <aino@example.com>\r\nTo: Mikko <mikko@example.com>\r\nSubject: =?utf-8?Q?P=C3=A4iv=C3=A4?=\r\nDate: Mon, 15 Jun 2026 10:00:00 +0300\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hello <b>Mikko</b></p><script>parent.hacked=1</script><img src="https://example.com/track.png">');
  fs.writeFileSync(path.join(data, 'tabs.json'), JSON.stringify({ active: 0, tabs: [{ folder: dir }] }));
  const args = [...(process.env.COMMANDER_APP ? [] : [root]), ...(process.env.HEADLESS ? ['--ozone-platform=headless'] : []), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])];
  const app = await _electron.launch({ ...(process.env.COMMANDER_APP && { executablePath: process.env.COMMANDER_APP }), args, env: { ...process.env, COMMANDER_DATA: data } }), p = await app.firstWindow(); p.setDefaultTimeout(15000);
  await p.setViewportSize({ width: 1500, height: 900 }); await p.waitForSelector('body[data-ready]');
  const open = async n => { await p.locator('.item', { hasText: n }).click(); await p.waitForSelector(`.doc[data-ready^="${n}"]`); await p.waitForTimeout(400); await p.screenshot({ path: path.join(shots, '9-' + n + '.png') }); return p.locator('.doc').innerText(); };

  let text = await open('styled.xlsx');
  for (const want of ['Quarterly report', '1,200.50 €', '-300.00 €', '999.50 €', '120.1%', '15.6.2026', 'Over', '2401']) assert.ok(text.includes(want), want + ' missing in ' + text);
  const css = await p.locator('.grid td').first().evaluate(e => { const c = getComputedStyle(e); return [c.fontStyle, c.color, c.textAlign, e.colSpan, Math.round(parseFloat(c.fontSize))]; }); assert.deepEqual(css, ['italic', 'rgb(192, 0, 0)', 'center', 4, 27]);
  assert.equal(await p.locator('.grid td', { hasText: '-300' }).evaluate(e => getComputedStyle(e).color), 'rgb(255, 0, 0)'); assert.ok(!text.includes('Secret')); assert.equal(await p.locator('.grid thead th', { hasText: /^E$/ }).count(), 0);
  await p.click('.sheets >> text=Notes'); assert.match(await p.locator('.doc').innerText(), /charts or pictures/); ok('Excel shows formatting, dates and formula results');
  assert.match(await open('old.csv'), /Määrä\s+Yhteensä/); assert.match(await open('wide.txt'), /Hyvää päivää/); assert.match(await open('tabs.tsv'), /Turku, FI/); ok('older text files and TSV');
  assert.match(await open('app.html'), /uses scripts/);
  text = await open('letter.eml'); assert.match(text, /Päivä[\s\S]*Aino <aino@example.com>/); assert.equal(await p.frameLocator('.mailbody').locator('b').innerText(), 'Mikko'); assert.equal(await p.frameLocator('.mailbody').locator('script').count(), 0); ok('email, without scripts');
  text = await open('contract.docx'); for (const want of ['Commander Oy', 'Page footer', 'merged', 'Landscape page']) assert.ok(text.includes(want), want); assert.ok(await p.locator('.doc section.dx').count() >= 3); assert.ok(await p.locator('.doc img').evaluate(e => e.naturalWidth)); ok('Word shows headers, tables, pictures and pages');
  await open('photo.heic'); assert.equal(await p.locator('.doc img').evaluate(e => e.naturalWidth), 320); ok('iPhone photo');
  await open('clip.mov'); assert.equal(await p.locator('.doc video').evaluate(e => new Promise(r => { const f = () => e.readyState ? r(e.videoWidth) : setTimeout(f, 100); f(); })), 160); ok('video');
  assert.match(await open('broken.pptx'), /couldn't be read/); assert.match(await open('memo.doc'), /can't be shown here yet/); ok('damaged and unsupported files say so');
  // A second copy must not open on the same data.
  const second = require('child_process').spawnSync(process.env.COMMANDER_APP || require('electron'), args, { env: { ...process.env, COMMANDER_DATA: data }, timeout: 15000 }); assert.equal(second.status, 0); assert.equal(second.error, undefined); ok('the app opens only once');
  await app.close(); fs.rmSync(t, { recursive: true, force: true }); process.exit(0);
})().catch(e => { console.error('FAILED', e); process.exit(1); });
