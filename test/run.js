// Runs the demo end to end. Pictures go to test/shots. On a Linux server: xvfb-run -a npm test
const { _electron } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { Workspace } = require('../src/main/workspace');
const root = path.join(__dirname, '..'), shots = path.join(__dirname, 'shots');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const ok = m => console.log('ok  ' + m);
(async () => {
  fs.rmSync(shots, { recursive: true, force: true }); fs.mkdirSync(shots);
  // Billing: anything but a subscription is refused.
  const L = require('../src/main/limits');
  assert.equal(L.billingProblem({ subscriptionType: 'Claude Max', apiProvider: 'firstParty' }), null);
  assert.equal(L.billingProblem({ tokenSource: 'claude.ai', apiKeySource: 'ANTHROPIC_API_KEY' }), 'api_billing'); assert.equal(L.billingProblem({ apiKeySource: '/login managed key' }), 'api_billing');
  assert.equal(L.billingProblem({ apiProvider: 'bedrock' }), 'api_billing'); assert.equal(L.billingProblem({ tokenSource: 'none', apiProvider: 'firstParty' }), 'signed_out');
  assert.deepEqual(Object.keys(L.subscriptionEnv({ PATH: 'x', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 'k', ANTHROPIC_BASE_URL: 'http://evil', CLAUDE_CODE_USE_BEDROCK: '1', COMMANDER_TEST_API: 'http://evil' })), ['PATH', 'COMMANDER_TEST_API', 'CLAUDE_AGENT_SDK_CLIENT_APP']); ok('only a subscription is accepted');
  // Files outside the folder must stay out of reach.
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'cmd-')), f = path.join(t, 'in'); fs.mkdirSync(f); fs.writeFileSync(path.join(t, 'secret'), 'x'); fs.writeFileSync(path.join(f, 'a.txt'), 'one');
  fs.symlinkSync(path.join(t, 'secret'), path.join(f, 'link'));
  for (const [tool, p, want] of [['Write', 'new/x.txt', 'allow'], ['Write', '../x.txt', 'deny'], ['Read', 'link', 'deny'], ['Edit', '.git/config', 'deny'], ['Read', '/etc/passwd', 'deny']]) assert.equal(L.decide(f, tool, { file_path: p }), want, tool + ' ' + p);
  const w = await new Workspace('w1', f, path.join(t, 'store')).open();
  for (const p of ['../secret', path.join(t, 'secret'), 'link']) assert.throws(() => w.abs(p), /outside/);
  fs.writeFileSync(path.join(f, 'a.txt'), 'two'); assert.equal((await w.status()).files.find(x => x.path === 'a.txt').state, 'edited');
  await w.checkpoint('first', true); fs.writeFileSync(path.join(f, 'a.txt'), 'one'); await w.checkpoint('second', true); fs.writeFileSync(path.join(f, 'a.txt'), 'three'); fs.writeFileSync(path.join(f, 'b.txt'), 'new');
  assert.deepEqual((await w.versions()).map(v => v.files_changed_by_request), [['a.txt'], ['a.txt', 'b.txt']]);
  await assert.rejects(w.restore(2, ['../secret']), /outside/); await w.restore(2, ['a.txt', 'b.txt']); assert.ok(!fs.existsSync(path.join(f, 'b.txt'))); assert.equal(fs.readFileSync(path.join(f, 'a.txt'), 'utf8'), 'one'); 
  // However Claude writes a name, undo finds the right file, and never removes one it has no copy of.
  fs.writeFileSync(path.join(f, 'P\u00e4iv\u00e4.txt'), 'kept'); fs.writeFileSync(path.join(f, '.env'), 'hidden'); await w.checkpoint('third', true);
  for (const n of ['./a.txt', path.join(f, 'a.txt')]) { fs.writeFileSync(path.join(f, 'a.txt'), 'changed'); await w.restore(3, [n]); assert.equal(fs.readFileSync(path.join(f, 'a.txt'), 'utf8'), 'one', n); }
  fs.rmSync(path.join(f, 'P\u00e4iv\u00e4.txt')); await w.restore(3, ['Pa\u0308iva\u0308.txt']); assert.equal(fs.readFileSync(path.join(f, 'P\u00e4iv\u00e4.txt'), 'utf8'), 'kept');
  await w.restore(3, ['.env']); assert.ok(fs.existsSync(path.join(f, '.env')));
  for (let i = 0; i < 30; i++) { fs.writeFileSync(path.join(f, 'a.txt'), 'rev' + i); await w.checkpoint('r' + i, true); }
  assert.ok(fs.readdirSync(path.join(w.store, 'blobs')).length <= 22, 'old copies are deleted');
  await w.close(); ok('tracking, earlier versions and folder limits');
  const C = require('../src/main/claude'); assert.deepEqual(['2.1.345', '2.1.344', '2.2.0', '3.0.0', '1.9.999'].map(C.newEnough), [true, false, true, true, false]);

  const app = await _electron.launch({ args: [root, '--demo', ...(process.env.HEADLESS ? ['--ozone-platform=headless'] : []), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env: { ...process.env } });
  const p = await app.firstWindow(), errs = []; p.setDefaultTimeout(15000);
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.waitForSelector('body[data-ready]'); const V = '.view:not([hidden]) ';
  const item = n => p.locator(V + '.item', { hasText: n }), ready = s => p.waitForSelector(`${V}.doc[data-ready$="${s}"]`), shot = n => p.screenshot({ path: path.join(shots, n + '.png') });
  await shot('1-start');
  for (const [n, sel] of [['proposal.docx', '.dx-wrapper'], ['budget.xlsx', '.grid'], ['owner-slides.pptx', '.slides'], ['flyer-quote.pdf', 'canvas'], ['landing.html', 'iframe'], ['campaign-plan.md', '.prose h1']]) { await item(n).click(); await ready(n + ':document'); await p.waitForSelector(V + '.doc ' + sel); await p.waitForTimeout(500); await shot('2-' + n); }
  ok('opens docx, xlsx, pptx, pdf, html and md');
  await p.fill(V + 'textarea', 'Move the launch to 15 June and raise the marketing budget by 10%'); await p.keyboard.press('Enter'); await shot('3-working'); await p.locator(V + '.me').evaluate(e => getSelection().selectAllChildren(e)); await p.waitForSelector(V + '.send >> text=Send'); await p.waitForTimeout(900);
  assert.match(await p.evaluate(() => String(getSelection())), /^Move the launch/); ok('selected text stays selected while Claude writes');
  assert.match(await item('budget.xlsx').innerText(), /\+\d/); assert.match(await item('checklist.md').innerText(), /\+6/); assert.match(await item('old-notes.txt').innerText(), /−2/); ok('tree shows + and −');
  await p.click(V + '.claude a.file >> text=proposal.docx'); await ready('proposal.docx:changes'); await shot('4-word-changes'); assert.ok(await p.locator(V + '.doc ins').count()); ok('chat link opens Word changes');
  await item('Meetings').click(); assert.equal(await item('kickoff-notes.md').count(), 0); await item('Plan').first().click(); await shot('4b-closed-folders'); await item('Plan').first().click(); await item('Meetings').click(); await item('kickoff-notes.md').waitFor(); ok('folders open and close');
  for (const n of ['budget.xlsx', 'owner-slides.pptx', 'campaign-plan.md', 'landing.html', 'old-notes.txt']) { await item(n).click(); await ready(n + ':changes'); await shot('5-changes-' + n); }
  assert.equal(await p.locator(V + '.card').count(), 0); assert.equal(await app.evaluate(({ Menu }) => Menu.getApplicationMenu()?.items.length ?? 0), process.platform === 'darwin' ? 1 : 0); ok('no questions and no menus');
  assert.equal(await p.locator(V + '.dhead button').count(), 1); ok('no editing buttons');
  // Text box stays put while the chat scrolls.
  const y = () => p.locator(V + '.composer').boundingBox().then(b => b.y); const y0 = await y(); await p.locator(V + '.msgs').evaluate(e => (e.scrollTop = 0)); assert.equal(await y(), y0); ok('text box stays still');
  await p.keyboard.press(MOD + '+t'); await p.waitForFunction(() => document.querySelectorAll('.tab').length === 2); await item('flyer-quote.pdf').click(); await ready('flyer-quote.pdf:document'); await p.waitForTimeout(500); await shot('6-second-tab');
  await p.keyboard.press(MOD + '+1'); assert.equal(await p.locator(V + '.dhead h2').innerText(), 'old-notes.txt'); await p.keyboard.press(MOD + '+2'); assert.equal(await p.locator(V + '.dhead h2').innerText(), 'flyer-quote.pdf'); ok('number keys switch tabs and keep each view');
  await p.keyboard.press(MOD + '+1'); await p.fill(V + 'textarea', 'Undo that'); await p.keyboard.press('Enter'); await p.locator(V + '.item.deleted', { hasText: 'checklist.md' }).waitFor(); await p.locator(V + '.item.new', { hasText: 'old-notes.txt' }).waitFor(); await item('budget.xlsx').click(); await p.waitForTimeout(600); await shot('7-undone'); assert.match(await p.locator(V + '.doc').innerText(), /5,000 €/); ok('asking to undo brings everything back');
  await p.click(V + '.dhead .x'); await p.waitForSelector('.view.nodoc:not([hidden])');
  await app.close(); assert.deepEqual(errs, []); ok('no errors in the window');
  process.exit(0);
})().catch(e => { console.error('FAILED', e); process.exit(1); });
