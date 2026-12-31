const { contextBridge, webFrame, ipcRenderer: ipc } = require('electron');
const call = name => (...a) => ipc.invoke(name, ...a);
const on = name => fn => ipc.on(name, (_, ...a) => fn(...a));
contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  boot: call('boot'), saveTabs: call('saveTabs'), chooseFolder: call('chooseFolder'), openFolder: call('openFolder'),
  status: call('status'), read: call('read'), pair: call('pair'),
  openOutside: call('openOutside'), openLink: call('openLink'),
  claudeState: call('claudeState'), installClaude: call('installClaude'), signIn: call('signIn'), installUpdate: call('installUpdate'),
  send: call('send'), stop: call('stop'), closeTab: call('closeTab'),
  onFiles: on('files'), onChat: on('chat'), onUpdate: on('update'),
  zoom: step => webFrame.setZoomLevel(step ? Math.max(-2, Math.min(4, webFrame.getZoomLevel() + step)) : 0)
});
