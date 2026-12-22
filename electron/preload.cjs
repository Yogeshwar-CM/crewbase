const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("crewbaseDesktop", {
  isDesktop: true,
  platform: process.platform,
  pickFolder: () => ipcRenderer.invoke("crewbase:pick-folder"),
});
