import fs from "node:fs";
import puppeteer from "puppeteer-core";

/**
 * Tìm Chrome/Chromium trên máy. Có thể ép bằng biến môi trường CHROME_PATH.
 */
const CANDIDATES = {
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ],
  linux: [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/local/bin/chromium",
    "/usr/local/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ],
};

export function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const list = CANDIDATES[process.platform] || [];
  const found = list.find((p) => fs.existsSync(p));
  if (found) return found;
  throw new Error(
    "Không tìm thấy Chrome/Edge. Cài Google Chrome rồi chạy lại, hoặc đặt biến môi trường CHROME_PATH trỏ tới file chrome.\n" +
      "Đã tìm ở:\n  " +
      list.join("\n  ")
  );
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/**
 * Chế độ cửa sổ:
 *   "headless"  — Chrome headless (mặc định, nhanh, nhẹ)
 *   "hidden"    — Chrome HEADED nhưng đẩy cửa sổ ra ngoài màn hình:
 *                 trang vẫn thấy môi trường trình duyệt thật (WebGL, font, screen size…)
 *                 nhưng người dùng không thấy gì trên desktop.
 *   "headed"    — hiện cửa sổ bình thường (để xem nó làm việc)
 */
export function resolveWindowMode(cfg = {}) {
  if (cfg.hidden) return "hidden";
  if (cfg.headless === false) return "headed";
  return "headless";
}

export async function launch(cfg = {}) {
  const mode = resolveWindowMode(cfg);
  const args = [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-blink-features=AutomationControlled",
    "--window-size=1360,1000",
    "--lang=en-US",
  ];

  if (mode === "hidden") {
    // Đẩy cửa sổ ra ngoài vùng nhìn thấy. Dùng -32000 để Windows không "kéo" nó lại.
    args.push("--window-position=-32000,-32000");
    // Không cho Chrome tiết kiệm pin / throttle tab khi cửa sổ ngoài màn hình
    args.push("--disable-background-timer-throttling");
    args.push("--disable-backgrounding-occluded-windows");
    args.push("--disable-renderer-backgrounding");
    args.push("--disable-features=CalculateNativeWinOcclusion");
  }

  if (cfg.proxy) args.push(`--proxy-server=${cfg.proxy}`);
  if (cfg.userDataDir) args.push(`--user-data-dir=${cfg.userDataDir}`);

  const browser = await puppeteer.launch({
    executablePath: findChrome(),
    headless: mode === "headless" ? "new" : false,
    args,
    defaultViewport: { width: 1360, height: 1000 },
  });

  const page = await browser.newPage();
  await page.setUserAgent(UA);
  await page.setExtraHTTPHeaders({ "accept-language": "en-US,en;q=0.9" });
  // giấu dấu hiệu automation tối thiểu — trang GWT đơn giản, không cần stealth nặng
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    // @ts-ignore
    window.chrome = window.chrome || { runtime: {} };
    Object.defineProperty(navigator, "languages", { get: () => ["en-US", "en"] });
    Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3] });
  });

  return { browser, page };
}
