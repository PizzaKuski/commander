// The same sign-in as the button in the app, for developers.
const { spawnSync } = require('child_process');
const { subscriptionEnv } = require('../src/main/limits');
require('../src/main/claude').find().then(({ file, state }) => {
  if (state !== 'ok') { console.error('Claude Code is missing or too old. Start the app to install it.'); process.exit(1); }
  process.exit(spawnSync(file, ['auth', ...(process.argv.includes('--status') ? ['status'] : ['login', '--claudeai'])], { stdio: 'inherit', env: subscriptionEnv() }).status ?? 1);
});
