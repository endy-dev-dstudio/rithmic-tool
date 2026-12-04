import { mkdirSync, watch } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, safeStorage, shell } from "electron";
import { runRegistration, save } from "../src/signup.js";
import { checkLicense } from "../src/license-check.js";
import { machineId } from "../src/license.js";
import { createSettings, readJson } from "./settings.js";
import manifest from "../package.json" with { type: "json" };

const root = path.dirname(fileURLToPath(import.meta.url));
const indexFile = path.join(root, "index.html");
const registrationConfigFile = path.join(root, "..", "config.json");
const indexUrl = pathToFileURL(indexFile).href;
const appIcon = path.join(root, "icon.png");
const externalLinks = new Set(["https://t.me/phandinhvang", "https://mail.tm/"]);
const licenseServer = app.isPackaged
  ? manifest.licenseServer
  : process.env.LICENSE_SERVER_URL || "http://127.0.0.1:8787";
let running = false;
let controller;
let manualType;
const providerUrls = {
  finamark: "https://www.finamarksys.com/",
  amp: "https://demo.ampfutures.com/rithmic-demo-registration-form",
};

const liveFiles = new Set(["index.html", "styles.css", "renderer.js", "preload.cjs", "icon.png"]);
if (!app.isPackaged && !app.commandLine.hasSwitch("user-data-dir")) {
  const directory = path.join(app.getPath("appData"), "Rithmic Tool Dev");
  mkdirSync(directory, { recursive: true });
  app.setPath("userData", directory);
}

function reloadOnChange(window) {
  let pending;
  const refresh = () => {
    if (running || manualType) {
      pending = setTimeout(refresh, 300);
      return;
    }
    window.webContents.reloadIgnoringCache();
  };
  const watcher = watch(root, { persistent: false }, (_event, filename) => {
    if (!liveFiles.has(filename)) return;
    clearTimeout(pending);
    pending = setTimeout(refresh, 160);
  });
  watcher.on("error", (error) => console.error("Không theo dõi được thay đổi giao diện:", error.message));
  window.once("closed", () => {
    clearTimeout(pending);
    watcher.close();
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1080, height: 780, minWidth: 690, minHeight: 550,
    title: app.isPackaged ? "Rithmic Tool" : "Rithmic Tool (Dev)", autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1c1d20" : "#ffffff",
    icon: appIcon,
    webPreferences: {
      preload: path.join(root, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (externalLinks.has(url)) {
      void shell.openExternal(url).catch((error) => console.error("Không mở được liên kết:", error.message));
    }
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  window.on("close", (event) => {
    if (!running) return;
    event.preventDefault();
    void dialog.showMessageBox(window, {
      type: "info", buttons: ["OK"],
      message: "Một lượt đăng ký đang chạy.",
      detail: "Hãy đợi hoàn tất hoặc đóng cửa sổ Rithmic để kết thúc bước xác minh.",
    });
  });
  window.on("closed", () => { manualType = undefined; });
  if (!app.isPackaged) {
    window.on("page-title-updated", (event) => event.preventDefault());
    reloadOnChange(window);
  }
  void window.loadFile(indexFile);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const [window] = BrowserWindow.getAllWindows();
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  app.whenReady().then(() => {
    if (!app.isPackaged) app.dock?.setIcon(appIcon);
    const directory = app.getPath("userData");
    const settings = createSettings(directory, safeStorage, licenseServer);
    const readAccounts = () => readJson(path.join(directory, "accounts.json"), []);

    function handle(channel, action) {
      ipcMain.handle(channel, (event, ...args) => {
        if (event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== indexUrl) {
          throw new Error("Yêu cầu không hợp lệ.");
        }
        return action(event, ...args);
      });
    }

    handle("settings:read", () => settings.read());
    handle("settings:save", (_event, input) => settings.save(input));
    handle("license:check", async () => checkLicense(await settings.licenseConfig()));
    handle("device:id", () => machineId());
    handle("accounts:list", async () => (await readAccounts()).slice(-200).map(({ email, status, createdAt, password, type }, index, rows) => ({
      email, status, createdAt, type, canCopy: Boolean(password) && Boolean(email), offset: rows.length - index,
    })).reverse());
    handle("accounts:copy", async (_event, offset, expected) => {
      if (!Number.isInteger(offset) || offset < 1) return false;
      const account = (await readAccounts()).at(-offset);
      if (!account?.password || account.email !== expected.email || account.createdAt !== expected.createdAt) return false;
      clipboard.writeText(account.password);
      return true;
    });
    handle("accounts:folder", async () => {
      const error = await shell.openPath(directory);
      if (error) throw new Error(error);
    });

    handle("registration:start", async (_event, type) => {
      const url = Object.hasOwn(providerUrls, type) ? providerUrls[type] : null;
      if (type !== "rithmic" && !url) throw new Error("Loại tài khoản không hợp lệ.");
      if (running || manualType) throw new Error("Một lượt đăng ký đang chạy.");
      running = true;
      controller = new AbortController();
      const { signal } = controller;
      try {
        if (url) {
          await checkLicense(await settings.licenseConfig(), signal);
          signal.throwIfAborted();
          await shell.openExternal(url);
          signal.throwIfAborted();
          manualType = type;
          return { external: true };
        }
        const license = await settings.licenseConfig();
        const { profile = {}, country, state, mailTimeoutMs } = await readJson(registrationConfigFile, {});
        const cfg = { license, profile, country, state: state ?? profile.state, mailTimeoutMs };
        const results = await runRegistration(cfg, { count: 1, dir: directory, accountType: type, signal }, () => {});
        const result = results[0];
        return { email: result.email, status: result.status, type };
      } finally {
        running = false;
        controller = undefined;
      }
    });
    handle("registration:stop", () => {
      controller?.abort();
      manualType = undefined;
    });
    handle("registration:store", async (_event, email) => {
      if (!manualType || running || typeof email !== "string" ||
          email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        throw new Error("Nhập email hợp lệ sau khi đã xác nhận tài khoản.");
      }
      running = true;
      try {
        const result = {
          email: email.trim(), password: "", type: manualType,
          status: "confirmed", createdAt: new Date().toISOString().slice(0, 19).replace("T", " "),
        };
        await save([result], directory);
        manualType = undefined;
        return { email: result.email, status: result.status, type: result.type };
      } finally {
        running = false;
      }
    });

    createWindow();
    app.on("activate", () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
