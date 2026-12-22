import electron from "electron";
const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, screen, shell } = electron;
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
let tray = null;
let quitting = false;
let toldAboutTray = false;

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

// ---- never miss an approval or a result ---------------------------------

function notificationsOn() {
  return readState().notifications !== false;
}

async function showWindow() {
  if (!mainWindow) {
    await createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function pendingApprovals() {
  return server ? server.crew.listApprovals().length : 0;
}

function updateTrayAndBadge() {
  const pending = pendingApprovals();
  // Dock badge on macOS, launcher badge on Linux desktops that support it.
  app.setBadgeCount?.(pending);
  if (!tray) return;
  tray.setToolTip(pending ? `Crewbase: ${pending} waiting for your OK` : "Crewbase: your crew is running");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: pending ? `${pending} waiting for your OK` : "Your crew is running", enabled: false },
      { label: "Open Crewbase", click: () => void showWindow() },
      { type: "separator" },
      {
        label: "Notifications",
        type: "checkbox",
        checked: notificationsOn(),
        click: (item) => writeState({ notifications: item.checked }),
      },
      { type: "separator" },
      {
        label: "Quit Crewbase",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function buildTray() {
  const image = nativeImage.createFromPath(join(__dirname, "assets", "icon.png"));
  if (image.isEmpty()) return;
  tray = new Tray(image.resize({ width: 18, height: 18 }));
  tray.on("click", () => void showWindow());
  updateTrayAndBadge();
}

function notify(title, body) {
  if (!notificationsOn() || !Notification.isSupported()) return;
  const n = new Notification({ title, body: body.length > 160 ? `${body.slice(0, 157)}…` : body, silent: false });
  n.on("click", () => void showWindow());
  n.show();
}

/** True when the user can't see the app right now, so a result would otherwise go unnoticed. */
function userAway() {
  return !mainWindow || !mainWindow.isVisible() || mainWindow.isMinimized() || !mainWindow.isFocused();
}

function watchCrew(srv) {
  const { crew } = srv;
  crew.bus.on((event) => {
    if (event.type === "approval.updated") {
      updateTrayAndBadge();
      if (event.approval.status === "pending") {
        const bot = crew.store.getBot(event.approval.botId);
        // Approvals deny themselves after a couple of minutes, so always say so, even when focused on another thread.
        notify(`${bot?.name ?? "A bot"} needs your OK`, event.approval.summary || event.approval.tool);
      }
      return;
    }
    if (event.type === "run.updated" && userAway()) {
      const run = event.run;
      if (run.status !== "succeeded" && run.status !== "failed") return;
      const bot = crew.store.getBot(run.botId);
      const name = bot?.name ?? "A bot";
      if (run.status === "failed") {
        notify(`${name}'s run failed`, run.error ?? "Open Crewbase to see what happened.");
      } else {
        const reply = run.messageId ? crew.store.getMessage(run.messageId)?.text : "";
        notify(`${name} ${run.routineId ? "finished a routine" : "replied"}`, (reply || "Done.").replace(/\s+/g, " ").trim());
      }
    }
  });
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
  mainWindow.on("close", (event) => {
    if (!mainWindow) return;
    // On Windows and Linux, closing the window keeps the crew (and its routines) running in the tray.
    if (process.platform !== "darwin" && tray && !quitting) {
      event.preventDefault();
      mainWindow.hide();
      if (!toldAboutTray) {
        toldAboutTray = true;
        notify("Crewbase is still running", "Your routines keep going. Use the tray icon to open it again or quit.");
      }
    }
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
    // Also covers macOS after the window was closed: open it again instead of doing nothing.
    void showWindow();
  });

  app.whenReady().then(async () => {
    hydratePath();
    buildMenu();
    registerIpc();
    await createWindow();
    if (server) watchCrew(server);
    buildTray();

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
    quitting = true;
    if (server) {
      const s = server;
      server = null;
      await s.close().catch(() => {});
    }
  });
}
