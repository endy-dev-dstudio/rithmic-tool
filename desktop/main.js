import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, shell } from "electron";
import { runRegistration } from "../src/signup.js";
import { createSettings, readJson } from "./settings.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const indexFile = path.join(root, "index.html");
const indexUrl = pathToFileURL(indexFile).href;
let running = false;

function createWindow() {
  const window = new BrowserWindow({
    width: 1080, height: 780, minWidth: 690, minHeight: 550,
    title: "Rithmic Tool", backgroundColor: "#f4f5f1", autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(root, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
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
    const directory = app.getPath("userData");
    const settings = createSettings(directory, safeStorage);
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
    handle("accounts:list", async () => (await readAccounts()).slice(-200).map(({ email, status, createdAt, password }, index, rows) => ({
      email, status, createdAt, canCopy: Boolean(password) && Boolean(email), offset: rows.length - index,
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

    handle("registration:start", async ({ sender }) => {
      if (running) throw new Error("Một lượt đăng ký đang chạy.");
      running = true;
      try {
        const cfg = await settings.registrationConfig();
        const results = await runRegistration(cfg, { count: 1, dir: directory }, (message) => {
          if (!sender.isDestroyed()) sender.send("registration:log", message);
        });
        const result = results[0];
        return { email: result.email, status: result.status };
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
