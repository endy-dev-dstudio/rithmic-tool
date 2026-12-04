const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  settings: () => ipcRenderer.invoke("settings:read"),
  saveSettings: (data) => ipcRenderer.invoke("settings:save", data),
  accounts: () => ipcRenderer.invoke("accounts:list"),
  copyPassword: (offset, identity) => ipcRenderer.invoke("accounts:copy", offset, identity),
  openFolder: () => ipcRenderer.invoke("accounts:folder"),
  checkLicense: () => ipcRenderer.invoke("license:check"),
  machineId: () => ipcRenderer.invoke("device:id"),
  start: (type) => ipcRenderer.invoke("registration:start", type),
  stop: () => ipcRenderer.invoke("registration:stop"),
  storeConfirmed: (email) => ipcRenderer.invoke("registration:store", email),
});
