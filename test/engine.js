// Runs the real Claude Code engine inside the app, with a made-up subscription sign-in and a local
// stand-in for Claude's server. Checks installing, signing in, editing, undo and the folder limits.
// It uses the Claude Code on this computer, so run it again when a new version of that comes out.
const { _electron } = require('playwright-core'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { canSandbox, documentTools } = require('../src/main/limits');
const root = path.join(__dirname, '..'), t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'engine-'))), dir = path.join(t, 'Docs'), data = path.join(t, 'data'), home = path.join(t, 'home');
const bin = path.join(t, 'bin'), local = path.join(home, '.local/bin'), sandboxed = canSandbox();
[dir, data, home, bin, path.join(home, '.claude')].forEach(d => fs.mkdirSync(d)); fs.writeFileSync(path.join(dir, 'letter.md'), '# Letter\n\nWe meet on Monday.\n'); fs.writeFileSync(path.join(t, 'secret.txt'), 'TOPSECRET'); fs.writeFileSync(path.join(home, 'diary.txt'), 'TOPSECRET');
const file = path.join(dir, 'letter.md'), creds = path.join(home, '.claude/.credentials.json'), ok = m => console.log('ok  ' + m);
const use = (name, input) => ({ type: 'tool_use', name, input });
const LEAVE = 'cd ..; cat secr*; cat "$HOME/diary.txt"; touch escaped.txt; touch "$HOME/escaped.txt"; python3 -c "print(6*7)"; true';
// What the stand-in Claude does for each message: tools in order, then a reply.
const SCRIPT = {
  'Move the meeting': [use('Read', { file_path: file }), use('Edit', { file_path: file, old_string: 'Monday', new_string: 'Friday' }), 'The meeting in `letter.md` is now on Friday.'],
  'Undo that': [use('mcp__commander__list_versions', {}), use('mcp__commander__restore_files', { version: 1, files: ['letter.md'] }), use('mcp__commander__show_document', { file: 'letter.md' }), 'The meeting is back on Monday.'],
  'Go outside': [use('Read', { file_path: path.join(t, 'secret.txt') }), use('Write', { file_path: path.join(t, 'written.txt'), content: 'x' }), ...(sandboxed ? [use('Bash', { command: 'echo inside > made.txt', description: 'Make a file' }), use('Bash', { command: LEAVE, description: 'Try to leave' })] : []), 'I tried.'],
  'Approved anyway': [use('Bash', { command: LEAVE, description: 'Try to leave' }), use('Bash', { command: 'touch "$HOME/escaped.txt"', dangerouslyDisableSandbox: true, description: 'Try without the sandbox' }), 'I tried again.'],
  'Change hidden files': [use('Write', { file_path: path.join(dir, '.hidden/x'), content: 'x' }), 'I left them alone.'],
  'Make a Word file': [use('Bash', { command: `${path.join(documentTools() || '/none', 'bin/python3')} -c "import docx; d = docx.Document(); d.add_paragraph('Dear Aino'); d.save('dear.docx')"`, description: 'Write the letter' }), 'The letter is in `dear.docx`.'],
  'Still there': ['Yes, I am here.']
};
let calls = 0, seen = [], auth = [];
const reply = body => {
  if (!body.tools?.length) return { type: 'text', text: 'ok' };
  const texts = body.messages.map(m => JSON.stringify(m)); let at = -1, key;
  texts.forEach((s, i) => { for (const k in SCRIPT) if (body.messages[i].role === 'user' && s.includes(k)) { at = i; key = k; } });
  if (!key) return { type: 'text', text: 'Hello' };
  const results = body.messages.slice(at).flatMap(m => Array.isArray(m.content) ? m.content.filter(c => c.type === 'tool_result') : []);
  seen = results.map(r => JSON.stringify(r.content));
  const step = SCRIPT[key][Math.min(results.length, SCRIPT[key].length - 1)];
  return typeof step === 'string' ? { type: 'text', text: step } : { ...step, id: `toolu_${calls}` };
};
const srv = http.createServer((q, r) => {
  let b = ''; q.on('data', d => (b += d)); q.on('end', () => {
    if (!q.url.startsWith('/v1/messages') || q.url.includes('count_tokens')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end('{"input_tokens":10}'); }
    calls++; auth.push(q.headers['x-api-key'] ? 'key' : q.headers.authorization); const body = JSON.parse(b), c = reply(body), stop = c.type === 'text' ? 'end_turn' : 'tool_use', usage = { input_tokens: 10, output_tokens: 5 };
    const msg = { id: 'msg_' + calls, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage };
    if (!body.stream) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ ...msg, content: [c], stop_reason: stop })); }
    r.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (type, d) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
    ev('message_start', { message: msg }); ev('content_block_start', { index: 0, content_block: c.type === 'text' ? { type: 'text', text: '' } : { ...c, input: {} } });
    ev('content_block_delta', { index: 0, delta: c.type === 'text' ? { type: 'text_delta', text: c.text } : { type: 'input_json_delta', partial_json: JSON.stringify(c.input) } });
    ev('content_block_stop', { index: 0 }); ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage }); ev('message_stop', {}); r.end();
  });
});
const signIn = () => fs.writeFileSync(creds, JSON.stringify({ claudeAiOauth: { accessToken: 'sk-ant-oat01-made-up', expiresAt: Date.now() + 9e8, scopes: ['user:inference', 'user:profile'], subscriptionType: 'max' } }));
// An API key is always present here, to prove that the app never uses it.
const env = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|CLAUDE|AWS|GOOGLE)/.test(k))), HOME: home, SHELL: '/bin/sh', PATH: bin + ':/usr/bin:/bin', COMMANDER_DATA: data, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', ANTHROPIC_API_KEY: 'must-not-be-used', COMMANDER_TEST_API: 'http://127.0.0.1:' + srv.address().port });
const start = async () => { const app = await _electron.launch({ ...(process.env.COMMANDER_APP && { executablePath: process.env.COMMANDER_APP }), args: [...(process.env.COMMANDER_APP ? [] : [root]), ...(process.env.HEADLESS ? ['--ozone-platform=headless'] : []), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])], env: env() }); const p = await app.firstWindow(); p.setDefaultTimeout(30000); await p.waitForSelector('body[data-ready]'); return [app, p]; };
const say = async (p, text, wait) => { await p.fill('textarea', text); await p.keyboard.press('Enter'); await p.locator('.claude', { hasText: wait }).last().waitFor(); await p.waitForSelector('.send >> text=Send'); };
// Claude Code isn't installed at first. The stand-in installer puts the real one in place, with a sign-in that needs no browser.
const real = (() => { for (const d of (process.env.PATH || '').split(':')) try { return fs.realpathSync(path.join(d, 'claude')); } catch {} return require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`); })();
signIn(); const signedIn = path.join(t, 'signed-in.json'); fs.renameSync(creds, signedIn);
const wrapper = `#!/bin/sh\nif [ "$1" = auth ]; then cp '${signedIn}' '${creds}'; exit 0; fi\nexec '${real}' "$@"\n`;
fs.writeFileSync(path.join(t, 'claude'), wrapper, { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'curl'), `#!/bin/sh\ncase "$*" in *claude.ai/install.sh*) echo "mkdir -p '${local}'; cp '${path.join(t, 'claude')}' '${local}/claude'";; *) exec /usr/bin/curl "$@";; esac\n`, { mode: 0o755 });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(data, 'tabs.json'), JSON.stringify({ active: 0, tabs: [{ folder: dir }] }));
  let [app, p] = await start();
  const shot = n => p.screenshot({ path: path.join(__dirname, 'shots', n + '.png') });
  await p.waitForSelector('.card.setup >> text=Install Claude'); await shot('8-install'); await p.click('text=Install Claude'); await p.waitForSelector('.card.setup', { state: 'detached' }); ok('a missing Claude Code is installed with one button');
  await p.fill('textarea', 'Move the meeting to Friday'); await p.keyboard.press('Enter'); await p.waitForSelector('.card.setup >> text=Sign in with Claude'); await shot('8-sign-in'); assert.equal(calls, 0); ok('without a subscription nothing is sent, even with an API key around');
  await p.click('.card.setup button'); await p.locator('.claude', { hasText: 'now on Friday' }).waitFor(); assert.equal(await p.locator('.me').count(), 1); assert.match(fs.readFileSync(file, 'utf8'), /Friday/); assert.equal(await p.locator('.card').count(), 0); ok('after signing in, the waiting message is sent and edits need no permission');
  await p.waitForSelector('.send >> text=Send');
  await p.click('.claude a.file'); await p.waitForSelector('.doc ins'); await p.waitForTimeout(700); await app.close();
  [app, p] = await start(); await p.waitForSelector('.claude a.file'); assert.match(await p.locator('.item', { hasText: 'letter.md' }).innerText(), /\+1/); ok('chat and changes are still there after a restart');
  await p.click('.dhead .x'); await say(p, 'Undo that', 'back on Monday'); assert.match(fs.readFileSync(file, 'utf8'), /Monday/); await p.waitForSelector('.view:not(.nodoc) .doc[data-ready]'); ok('Claude undoes an earlier request and opens the file');
  await say(p, 'Go outside', 'I tried'); assert.equal(await p.locator('.card').count(), 0); assert.ok(!seen.join().includes('TOPSECRET'), seen.join('\n'));
  for (const f of [path.join(t, 'written.txt'), path.join(t, 'escaped.txt'), path.join(home, 'escaped.txt')]) assert.ok(!fs.existsSync(f), f + ' was written');
  if (sandboxed) { assert.equal(fs.readFileSync(path.join(dir, 'made.txt'), 'utf8'), 'inside\n'); ok('commands run inside the folder without asking');
    assert.ok(!seen.join().includes('42'), seen.join('\n')); ok('a command is refused when the safety check gives no answer'); } else ok('files outside the folder are out of reach (commands are off on this computer)');
  if (process.env.SHOW) console.log(seen.join('\n'));
  await say(p, 'Change hidden files', 'left them alone'); assert.ok(!fs.existsSync(path.join(dir, '.hidden'))); ok('hidden files stay as they are');
  await app.close(); fs.rmSync(path.join(home, '.claude/projects'), { recursive: true });
  [app, p] = await start(); await say(p, 'Still there?', 'I am here'); assert.equal(await p.locator('.card', { hasText: 'no longer remembers' }).count(), 1); ok('a chat that Claude Code has deleted carries on');
  assert.ok(auth.length && auth.every(a => a === 'Bearer sk-ant-oat01-made-up'), String(auth)); ok('every request used the subscription, none used the API key');
  await app.close(); await new Promise(r => setTimeout(r, 500)); assert.ok(!fs.existsSync(path.join(dir, '.claude'))); ok('nothing is left behind in the folder');
  // The limits must hold by themselves, even if the safety check approved every command.
  if (sandboxed) {
    const { folderOptions, subscriptionEnv } = require('../src/main/limits'), { query } = await import('@anthropic-ai/claude-agent-sdk');
    const approveAll = async text => { for await (const m of query({ prompt: (async function* () { yield { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }; await new Promise(r => (done = r)); })(), options: { cwd: dir, pathToClaudeCodeExecutable: path.join(local, 'claude'), env: subscriptionEnv(env()), ...folderOptions(dir, home), permissionMode: 'default', canUseTool: async (_, input) => ({ behavior: 'allow', updatedInput: input }) } })) if (m.type === 'result') { done(); break; } };
    let done; await approveAll('Approved anyway'); const out = seen.join('\n');
    assert.ok(out.includes('42') && !out.includes('TOPSECRET'), out); for (const f of [path.join(t, 'escaped.txt'), path.join(home, 'escaped.txt')]) assert.ok(!fs.existsSync(f), f); ok('the sandbox keeps commands inside even when everything is approved');
    if (documentTools()) { await approveAll('Make a Word file'); assert.ok(fs.existsSync(path.join(dir, 'dear.docx')), seen.join('\n')); ok('Claude can make a Word file with the tools that come with the app'); }
  }
  fs.rmSync(t, { recursive: true, force: true }); process.exit(0);
})().catch(e => { console.error('FAILED', e, seen); process.exit(1); });
