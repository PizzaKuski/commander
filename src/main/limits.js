// The two promises this app makes:
//   1. Claude works freely inside the open folder and cannot reach outside it.
//   2. Claude runs on the person's Claude subscription, never on pay-per-use API billing.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');

// Anything in the environment that could switch billing away from the subscription is dropped.
function subscriptionEnv(from = process.env) {
  const env = Object.fromEntries(Object.entries(from).filter(([k]) => !/^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDE_CODE_SKIP_|CLAUDE_CODE_API_KEY)/i.test(k)));
  env.CLAUDE_AGENT_SDK_CLIENT_APP = 'commander/' + require('../../package.json').version;
  // Tests may point the app at a stand-in server, on this computer only.
  if (/^http:\/\/127\.0\.0\.1:\d+$/.test(from.COMMANDER_TEST_API || '')) env.ANTHROPIC_BASE_URL = from.COMMANDER_TEST_API;
  return env;
}

// Checked before the first message is sent. Returns null when fine, otherwise the reason.
function billingProblem(account = {}) {
  if (account.apiProvider && account.apiProvider !== 'firstParty') return 'api_billing';
  if (account.apiKeySource && !['none', 'oauth'].includes(account.apiKeySource)) return 'api_billing';
  if (account.subscriptionType || account.tokenSource === 'CLAUDE_CODE_OAUTH_TOKEN') return null;
  return 'signed_out';
}

// Commands only run when the operating system can hold them inside the folder.
let can;
function canSandbox() {
  if (can !== undefined) return can;
  if (process.platform === 'darwin') can = fs.existsSync('/usr/bin/sandbox-exec');
  else if (process.platform === 'linux') can = spawnSync('bwrap', ['--ro-bind', '/', '/', 'true']).status === 0 && spawnSync('socat', ['-V']).status === 0;
  else can = false;
  return can;
}

const COMMANDS = ['Bash', 'PowerShell', 'Monitor'];
const EDITS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'];

// Python with the Word, Excel, PowerPoint and PDF libraries comes with the app, so that Claude can
// change documents on any computer. Returns its folder, or nothing when running without it.
function documentTools() {
  const os = process.platform === 'darwin' ? 'mac' : 'linux';
  return [path.join(process.resourcesPath || '/none', 'python'), path.join(__dirname, `../../vendor/python-${os}-${process.arch}`)].find(d => fs.existsSync(path.join(d, 'bin/python3')));
}

// Commands may read programs and system files, but nobody's documents except those in the folder.
function hiddenFromCommands(root, home) {
  const places = [home, path.dirname(root), ...(process.platform === 'darwin' ? ['/Users', '/Volumes'] : ['/home', '/root', '/mnt', '/media', '/run/media'])];
  return [...new Set(places)].filter(p => p !== path.parse(p).root && fs.existsSync(p));
}

function folderOptions(root, home = os.homedir()) {
  const commands = canSandbox(), tools = documentTools();
  return {
    settingsDelivery: 'initialize', // keeps these settings off the command line, where others on the computer could read them
    permissionMode: 'auto', // a safety check reviews risky actions, so the person is never asked
    settingSources: [], // no settings, hooks or keys from this computer or from the opened folder
    strictMcpConfig: true, // no tools other than the app's own
    disallowedTools: ['AskUserQuestion', 'EnterWorktree', 'ExitWorktree', ...(commands ? [] : COMMANDS)],
    settings: {
      forceLoginMethod: 'claudeai',
      autoMemoryEnabled: false,
      disableClaudeAiConnectors: true,
      permissions: { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true, disableBypassPermissionsMode: 'disable' }
    },
    ...(commands && { sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false,
      filesystem: { denyRead: hiddenFromCommands(root, home), allowRead: [root, ...(tools ? [tools] : [])] } } })
  };
}

// True for a visible file or folder inside root, links followed.
function inside(root, p) {
  const full = path.resolve(root, p), rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some(s => s.startsWith('.'))) return false;
  let probe = full;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = fs.realpathSync(probe), realRoot = fs.realpathSync(root);
  return real === realRoot || real.startsWith(realRoot + path.sep);
}

// Runs before every tool, also when Auto mode would let it through.
function forbidden(root, tool, input = {}) {
  return EDITS.includes(tool) && !inside(root, input.file_path || input.notebook_path || '');
}

// What to do when Auto mode hands a decision back to the app, for example after blocking something
// several times. Commands and web pages are refused then, because their safety check didn't pass.
function decide(root, tool, input = {}) {
  if (tool === 'WebSearch') return 'allow';
  if ([...EDITS, 'Read', 'Glob', 'Grep'].includes(tool)) return inside(root, input.file_path || input.notebook_path || input.path || '.') ? 'allow' : 'deny';
  return 'deny';
}

module.exports = { subscriptionEnv, billingProblem, canSandbox, documentTools, folderOptions, inside, forbidden, decide };
