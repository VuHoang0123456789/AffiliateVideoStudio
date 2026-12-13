const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  openInExplorer: (targetPath) => ipcRenderer.invoke('studio:open-explorer', targetPath),
  openInVSCode: (targetPath) => ipcRenderer.invoke('studio:open-vscode', targetPath),
});
