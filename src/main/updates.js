// New versions of the app. They download quietly and the person decides when to restart.
// Only installed copies that were built with a download address update themselves.
const { app } = require('electron');
const fs = require('fs'), path = require('path');

let updater;
function start(ready) {
  if (!app.isPackaged || !fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;
  updater = require('electron-updater').autoUpdater;
  updater.autoInstallOnAppQuit = process.platform === 'darwin'; // Linux would ask for a password while closing
  updater.logger = null;
  updater.on('update-downloaded', i => ready(i.version));
  updater.on('error', e => console.error('update', e.message));
  updater.checkForUpdates().catch(() => {});
}
const install = () => updater?.quitAndInstall();
module.exports = { start, install };
