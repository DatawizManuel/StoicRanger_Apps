/* window.SRDN for the dashboard page: the few things only the Windows side can do (read the file, pick it, open it
   in Excel, keep the settings, the app lock). Nothing here can write database.xlsx. */
const { ipcRenderer } = require('electron');
const sync = m => (...a) => ipcRenderer.sendSync('srd', m, a);
window.SRDN = {
  version: sync('version'), platform: sync('platform'), getCfg: sync('getCfg'), setCfg: sync('setCfg'), setTheme: sync('setTheme'),
  read: () => ipcRenderer.invoke('srd:read'),
  choose: () => ipcRenderer.invoke('srd:choose'),
  openExcel: () => ipcRenderer.invoke('srd:excel'),
  showFolder: () => ipcRenderer.invoke('srd:folder'),
  onChanged: cb => ipcRenderer.on('srd:changed', () => cb()),
  // app lock (0.3.0, applock.js): the checks happen on the native side; the page only shows the screens
  lockInfo: () => ipcRenderer.sendSync('srd:lockInfo'),
  lock: (m, ...a) => ipcRenderer.invoke('srd:lock', m, a),
  onLockOff: cb => ipcRenderer.on('srd:lockoff', () => cb()),
};
