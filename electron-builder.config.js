// How the installers are made. They land in release/.
const fs = require('fs'), path = require('path');

// The usual Linux set-up steps, plus ours.
const usual = fs.readFileSync(require.resolve('app-builder-lib/package.json').replace('package.json', 'templates/linux/after-install.tpl'), 'utf8');
const afterInstall = path.join(__dirname, 'vendor/after-install.sh');
fs.mkdirSync(path.dirname(afterInstall), { recursive: true });
fs.writeFileSync(afterInstall, usual + fs.readFileSync(path.join(__dirname, 'build/linux-after-install.sh'), 'utf8'));

// On GitHub this is the repository the installers are published in. The app looks there for new versions.
const [owner, repo] = (process.env.GITHUB_REPOSITORY || '').split('/');

module.exports = {
  appId: 'app.commander.desktop',
  productName: 'Commander',
  directories: { output: 'release' },
  artifactName: 'Commander-${os}-${arch}.${ext}',
  publish: repo ? { provider: 'github', owner, repo } : null,
  extraMetadata: { desktopName: 'commander.desktop', homepage: repo ? `https://github.com/${owner}/${repo}` : 'https://localhost', author: { name: 'Commander', email: 'commander@localhost' } },
  electronLanguages: ['en-US', 'en'],
  // The person's own Claude Code is used, so the copy that comes with the SDK is left out.
  files: ['package.json', 'src/main/**', 'dist/**', '!**/node_modules/@anthropic-ai/claude-agent-sdk-*/**', '!**/*.{map,d.ts,d.mts,d.cts}'],
  extraResources: [{ from: 'vendor/python-${os}-${arch}', to: 'python' }],
  mac: { target: ['dmg', 'zip'], category: 'public.app-category.productivity', icon: 'build/icon.png', hardenedRuntime: true, notarize: !!process.env.APPLE_API_KEY || !!process.env.APPLE_ID, ...(process.env.CSC_LINK ? {} : { identity: '-' }) },
  linux: { target: ['deb', 'rpm', 'pacman'], category: 'Office', icon: 'build/icon.png', executableName: 'commander', maintainer: 'Commander <commander@localhost>', vendor: 'Commander', synopsis: 'Work on documents with Claude' },
  deb: { afterInstall, depends: ['libgtk-3-0', 'libnotify4', 'libnss3', 'libxss1', 'libxtst6', 'xdg-utils', 'libatspi2.0-0', 'libuuid1', 'libsecret-1-0', 'libasound2t64 | libasound2', 'bubblewrap', 'socat', 'curl'] },
  rpm: { afterInstall, depends: ['(gtk3 or libgtk-3-0)', '(libnotify or libnotify4)', '(nss or mozilla-nss)', '(libXScrnSaver or libXss1)', '(libXtst or libXtst6)', 'xdg-utils', '(at-spi2-core or libatspi0)', '(libuuid or libuuid1)', '(alsa-lib or libasound2)', 'bubblewrap', 'socat', 'curl'] },
  pacman: { afterInstall, depends: ['gtk3', 'libnotify', 'nss', 'libxss', 'libxtst', 'xdg-utils', 'at-spi2-core', 'util-linux-libs', 'libsecret', 'alsa-lib', 'bubblewrap', 'socat', 'curl'] }
};
