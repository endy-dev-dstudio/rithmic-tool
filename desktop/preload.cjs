const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  settings: () => ipcRenderer.invoke("settings:read"),
  saveSettings: (data) => ipcRenderer.invoke("settings:save", data),
  accounts: () => ipcRenderer.invoke("accounts:list"),
  copyPassword: (offset, identity) => ipcRenderer.invoke("accounts:copy", offset, identity),
  openFolder: () => ipcRenderer.invoke("accounts:folder"),
  start: () => ipcRenderer.invoke("registration:start"),
  onProgress: (callback) => {
    ipcRenderer.on("registration:log", (_event, message) => callback(message));
  },
});
