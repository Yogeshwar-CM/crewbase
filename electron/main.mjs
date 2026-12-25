import electron from "electron";
const { app, BrowserWindow, Menu, dialog, ipcMain, screen, shell } = electron;
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePaths } from "../dist/core/paths.js";
import { startServer } from "../dist/server/app.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * When launched from Finder/Dock on macOS or a desktop launcher on Linux,
 * PATH is minimal and misses Homebrew, nvm, volta, npm global, etc.
 * Hydrate PATH so claude, codex, gemini, and opencode CLIs are always found.
 */
function hydratePath() {
  if (process.platform === "win32") return;
  const home = homedir();
  const extra = [
    "/opt/homebrew/bin",
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    join(home, ".local/bin"),
    join(home, ".npm-global/bin"),
    join(home, ".bun/bin"),
    join(home, ".volta/bin"),
    join(home, ".cargo/bin"),
  ];

  let shellPath = "";
  try {
    const userShell = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh");
    shellPath = execFileSync(userShell, ["-ilc", 'printf "%s" "$PATH"'], {
      timeout: 2500,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // Fall back to existing PATH + common locations
  }

  const parts = [...shellPath.split(":"), ...(process.env.PATH ?? "").split(":"), ...extra].filter(Boolean);
  process.env.PATH = [...new Set(parts)].join(":");
}

let mainWindow = null;
let server = null;

/** Small desktop-only state (port, window bounds) kept next to Electron's own data. */
function statePath() {
  return join(app.getPath("userData"), "desktop-state.json");
}

function readState() {
  try {
    return JSON.parse(readFileSync(statePath(), "utf8"));
  } catch {
    return {};
  }
}

function writeState(patch) {
  try {
    writeFileSync(statePath(), JSON.stringify({ ...readState(), ...patch }, null, 2));
  } catch {
    // best effort: losing this only costs a remembered window size or port
  }
}

// The dashboard keeps theme, layouts and sidebar state in localStorage, which is scoped to the
// page's origin (host + port). A random port every launch would reset all of it, so the desktop
// app reuses the same port whenever it's free.
const PREFERRED_PORT = 47470;

async function ensureServer() {
  if (server) return server;
  const paths = resolvePaths();
  const saved = readState().port;
  const candidates = [...new Set([saved, PREFERRED_PORT, PREFERRED_PORT + 1, PREFERRED_PORT + 2])].filter(
    (n) => Number.isInteger(n) && n > 1024 && n < 65536,
  );
  for (const port of candidates) {
    try {
      server = await startServer(paths, { port });
      writeState({ port: server.port });
      return server;
    } catch (e) {
      if (e?.code !== "EADDRINUSE") throw e;
    }
  }
  server = await startServer(paths, { port: 0 });
  return server;
}

/** Saved bounds, if they still fit on a connected display. */
function restoredBounds() {
  const b = readState().bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return null;
  const area = screen.getDisplayMatching(b).workArea;
  const visible =
    b.x < area.x + area.width - 100 && b.x + b.width > area.x + 100 && b.y >= area.y - 20 && b.y < area.y + area.height - 100;
  return visible ? b : null;
}

async function createWindow() {
  const srv = await ensureServer();
  const isMac = process.platform === "darwin";

  const bounds = restoredBounds();
  mainWindow = new BrowserWindow({
    width: bounds?.width ?? 1280,
    height: bounds?.height ?? 840,
    ...(bounds ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 900,
    minHeight: 600,
    title: "crewbase",
    backgroundColor: "#09090b",
    show: false,
    ...(isMac
      ? {
          titleBarStyle: "hiddenInset",
          trafficLightPosition: { x: 16, y: 16 },
        }
      : {
          autoHideMenuBar: true,
        }),
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (readState().maximized) mainWindow?.maximize();
    mainWindow?.show();
  });

  let saveTimer = null;
  const saveBounds = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const maximized = mainWindow.isMaximized();
      writeState(maximized ? { maximized } : { maximized, bounds: mainWindow.getBounds() });
    }, 400);
  };
  mainWindow.on("resize", saveBounds);
  mainWindow.on("move", saveBounds);
  mainWindow.on("close", () => {
    if (!mainWindow) return;
    const maximized = mainWindow.isMaximized();
    writeState(maximized ? { maximized } : { maximized, bounds: mainWindow.getBounds() });
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(srv.url)) {
      event.preventDefault();
      if (url.startsWith("https://") || url.startsWith("http://")) {
        void shell.openExternal(url);
      }
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(`${srv.url}/#token=${srv.token}`);
}

/** Requests the renderer may make. Only the app's own window can call these. */
function registerIpc() {
  ipcMain.handle("crewbase:pick-folder", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win !== mainWindow || event.senderFrame !== win.webContents.mainFrame) return null;
    const result = await dialog.showOpenDialog(win, {
      title: "Choose a project folder",
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac ? [{ type: "separator" }, { role: "front" }] : [{ role: "close" }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    hydratePath();
    buildMenu();
    registerIpc();
    await createWindow();

    app.on("activate", async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createWindow();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("before-quit", async () => {
    if (server) {
      const s = server;
      server = null;
      await s.close().catch(() => {});
    }
  });
}
