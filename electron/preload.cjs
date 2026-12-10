const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("crewbaseDesktop", {
  isDesktop: true,
  platform: process.platform,
});
