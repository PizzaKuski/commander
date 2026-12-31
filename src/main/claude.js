// Finds the person's own Claude Code, installs it when it is missing and signs in through it.
// Commander never sees the password or the sign-in token: all of that stays inside Claude Code.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFile } = require('child_process');
const { subscriptionEnv } = require('./limits');

const OLDEST = '2.1.345'; // older versions can skip the safety check on sandboxed commands
const run = (file, args, timeout) => new Promise(done => execFile(file, args, { timeout, env: subscriptionEnv() }, (e, out) => done(e ? '' : String(out))));

function newEnough(version) {
  const a = version.split('.').map(Number), b = OLDEST.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

// Apps opened from the desktop don't get the paths a terminal has, so the usual places are listed here.
function places() {
  const home = os.homedir();
  const dirs = [path.join(home, '.local/bin'), path.join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH || '').split(path.delimiter), '/usr/bin'];
  return [...new Set(dirs.filter(path.isAbsolute).map(d => path.join(d, 'claude')))];
}

async function check(file) {
  try { fs.accessSync(file, fs.constants.X_OK); } catch { return null; }
  const version = (await run(file, ['--version'], 15000)).match(/^(\d+\.\d+\.\d+)/)?.[1];
  return version ? { file, state: newEnough(version) ? 'ok' : 'update' } : null;
}

// { state: 'ok' | 'update' | 'install', file }
let found;
async function find() {
  if (found && fs.existsSync(found.file)) return found;
  found = null;
  let old;
  for (const p of places()) {
    const c = await check(p);
    if (c?.state === 'ok') return (found = c);
    old ||= c;
  }
  // Last try: ask the person's own shell, which knows about version managers.
  const said = await run(process.env.SHELL || '/bin/sh', ['-lc', 'command -v claude'], 10000);
  const c = path.isAbsolute(said.trim()) ? await check(said.trim()) : null;
  if (c?.state === 'ok') return (found = c);
  return old || c || { state: 'install' };
}

// Anthropic's own installer. It also brings an old version up to date.
async function install() {
  const ok = await new Promise(done => {
    const p = spawn('/bin/bash', ['-c', 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash'], { stdio: 'ignore', env: subscriptionEnv() });
    p.on('error', () => done(false)); p.on('exit', code => done(code === 0));
  });
  found = null;
  if (!ok || (await find()).state !== 'ok') throw new Error('Claude couldn\'t be installed. Check your internet connection and try again.');
}

// Claude Code opens the browser by itself and finishes when the person has signed in there.
let signing;
async function signIn() {
  const { file, state } = await find();
  if (state !== 'ok') throw new Error('Claude isn\'t installed yet.');
  cancelSignIn();
  const p = signing = spawn(file, ['auth', 'login', '--claudeai'], { stdio: 'ignore', env: subscriptionEnv() });
  const code = await new Promise(done => { p.on('error', () => done(1)); p.on('exit', done); });
  if (signing !== p) return false; // started again, or the app is closing
  signing = null;
  if (code !== 0) throw new Error('Signing in didn\'t finish. Try again.');
  return true;
}
function cancelSignIn() { const p = signing; signing = null; p?.kill(); }

module.exports = { find, install, signIn, cancelSignIn, newEnough };
