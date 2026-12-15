const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  openInExplorer: (targetPath) => ipcRenderer.invoke('studio:open-explorer', targetPath),
  openInVSCode: (targetPath) => ipcRenderer.invoke('studio:open-vscode', targetPath),
  fetchVideo: (url) => ipcRenderer.invoke('studio:fetch-video', url),
  saveDouyinStream: (payload) => ipcRenderer.invoke('studio:save-douyin-stream', payload),
  getDouyinCookies: () => ipcRenderer.invoke('studio:get-douyin-cookies'),
});
