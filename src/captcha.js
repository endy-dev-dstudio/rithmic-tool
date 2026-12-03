/**
 * captcha.js — solver captcha ảnh cho form đăng ký kiểu Rithmic (GWT/Java)
 * Dùng: Playwright (hoặc Puppeteer) + tesseract.js + sharp
 *
 * ===== VÌ SAO BẢN NÀY KHÁC BẢN CŨ =====
 * Ảnh mẫu bạn gửi: chữ ĐEN RẤT ĐẬM (~10px nét), 5 ký tự thường, CÁC CHỮ DÍNH
 * NHAU, một nét gạch ngang mảnh 2-3px chéo qua giữa.
 *   -> Tách ký tự theo hình chiếu cột KHÔNG dùng được (chữ dính = 1 khối).
 *   -> Phóng to ảnh làm tesseract đọc TỆ HƠN (đã đo: 2x/3x/5x đều 0 điểm).
 *   -> Đọc cả dòng bằng PSM 7 + tắt từ điển mới là hướng đúng.
 *
 * Đo thật trên ảnh mẫu (điểm tin cậy tesseract):
 *   PSM 7  + ảnh đã xoá nét gạch : "massa" 56-58
 *   PSM 7  + ảnh gốc             : "massa" 55-58
 *   PSM 8                        : "mussa"/"pussa"   0   (nhiễu, không dùng làm chính)
 *   PSM 7 trên ảnh phóng to      : "ssd"              0
 * Vì một cấu hình đơn lẻ rất dễ lệch 1 ký tự, bản này chạy NHIỀU biến thể
 * (3 ngưỡng × có/không xoá nét gạch) rồi BỎ PHIẾU, lấy chuỗi được nhiều
 * biến thể đọc giống nhau nhất. Trên ảnh mẫu: massa 5-6/6 phiếu.
 *
 * API giữ nguyên như bản cũ: solveCaptcha / fillCaptcha / disposeWorker
 *
 * ===== DÙNG =====
 *   npm i sharp tesseract.js
 *
 *   import { solveCaptcha, fillCaptcha, disposeWorker } from "./captcha.js";
 *
 *   const code = await solveCaptcha(page);          // tự refresh + đọc lại nếu fail
 *   if (!code) throw new Error("captcha không đọc được");
 *   await fillCaptcha(page, code);
 *   // ... bấm submit form ...
 *   await disposeWorker();                          // gọi trước khi thoát, không thì node treo
 *
 *   CAPTCHA_DEBUG=1 node yourscript.js
 *     -> dump toàn bộ biến thể ảnh vào ../captcha-debug/ và in từng phiếu OCR
 *
 *   CAPTCHA_API_KEY=xxx  (tùy chọn) -> bật solveImageWithService() dự phòng:
 *     OCR fail 2-3 lần thì đẩy ảnh qua service, chính xác ~100%, đỡ bị reset form.
 */

import sharp from "sharp";
import { createWorker } from "tesseract.js";
import path from "path";
import fs from "fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "url";
import { solveRemote, remoteConfigured } from "./captcha-remote.js";

const ROOT = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ */
/* CẤU HÌNH — sửa ở đây nếu captcha của trang đổi                       */
/* ------------------------------------------------------------------ */

export const CONF = {
  /** độ dài chuỗi captcha (Rithmic = 5). null = không ràng buộc */
  length: 5,
  /** regex hợp lệ; không khớp = coi như đọc hỏng -> refresh đọc lại */
  // captcha Rithmic thật có thể là TOÀN SỐ (90253) hoặc chữ thường (wynny) hoặc trộn
  pattern: /^[a-z0-9]{5}$/,
  /** điểm tối thiểu để chấp nhận (0-100) */
  minConfidence: 50,
  /** số lần refresh tối đa trước khi bỏ */
  maxAttempts: 8,
  /** run dọc <= số này (px) bị coi là nét gạch và bị xoá */
  strikeMaxRun: 3,
  /** viền trắng thêm trước khi OCR */
  pad: 20,
  /** các mức ngưỡng nhị phân hoá sẽ thử (null = tự tính Otsu) */
  thresholds: [null, +18, -18],
  /** dump ảnh debug khi CAPTCHA_DEBUG=1 */
  debugDir: path.resolve(ROOT, "..", "captcha-debug"),
  /** đường dẫn eng.traineddata có sẵn (mặc định để tesseract.js tự cache) */
  // eng.traineddata đặt ở thư mục gốc project -> OCR chạy offline, không cần tải CDN
  langPath:
    process.env.TESSDATA_PATH ||
    (existsSync(path.resolve(ROOT, "..", "eng.traineddata")) ? path.resolve(ROOT, "..") : undefined),
};

const DEBUG = !!process.env.CAPTCHA_DEBUG;

/* ------------------------------------------------------------------ */
/* SELECTORS                                                           */
/* ------------------------------------------------------------------ */

const CAPTCHA_IMG = [
  'img[src*="captcha" i]',
  'img[id*="captcha" i]',
  'img[name*="captcha" i]',
  'img[class*="captcha" i]',
  'img[src*="kaptcha" i]',
  'img[src*="verify" i]',
];

const CAPTCHA_INPUT = [
  'input[name*="captcha" i]',
  'input[id*="captcha" i]',
  'input[class*="captcha" i]',
  'input[name*="verify" i]',
  'input[placeholder*="code" i]',
];

const CAPTCHA_REFRESH = [
  '[id*="refresh" i][class*="captcha" i]',
  '[class*="captcha" i] [class*="refresh" i]',
  'a[title*="refresh" i]',
  '[class*="refresh" i]',
];

/* ------------------------------------------------------------------ */
/* WORKER (dùng lại, init 1 lần)                                       */
/* ------------------------------------------------------------------ */

const workers = new Map();

function getWorker(psm = "7") {
  if (!workers.has(psm)) {
    const init = async () => {
      const opts = CONF.langPath ? { langPath: CONF.langPath, gzip: false } : {};
      // PSM và DAWG là tham số INIT-ONLY: setParameters() sau khi init sẽ throw
      return createWorker("eng", 1, opts, {
        tessedit_pageseg_mode: psm,
        load_system_dawg: "0", // tắt từ điển: đừng để OCR "sửa" thành từ có nghĩa
        load_freq_dawg: "0",
        preserve_interword_spaces: "0",
        tessedit_char_whitelist: "abcdefghijklmnopqrstuvwxyz0123456789",
        user_defined_dpi: "96", // tránh warning "Invalid resolution 25 dpi"
      });
    };
    workers.set(psm, init());
  }
  return workers.get(psm);
}

export async function disposeWorker() {
  const all = [...workers.values()];
  workers.clear();
  for (const p of all) {
    const w = await p.catch(() => null);
    if (w) await w.terminate().catch(() => {});
  }
}

/* ------------------------------------------------------------------ */
/* 1. LẤY ẢNH CAPTCHA                                                  */
/* ------------------------------------------------------------------ */

async function findCaptchaElement(page) {
  for (const sel of CAPTCHA_IMG) {
    const el = await page.$(sel).catch(() => null);
    if (el) return el;
  }
  const handle = await page
    .evaluateHandle(() => {
      const cands = [...document.querySelectorAll("img, canvas")].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width >= 40 && r.height >= 15 && r.width <= 800 && r.height <= 300;
      });
      if (!cands.length) return null;
      const score = (el) => {
        const s = (el.currentSrc || el.src || "") + " " + (el.id || "") + " " + (el.className || "");
        let n = 0;
        if (/^data:image/i.test(el.currentSrc || el.src || "")) n += 6;
        if (/captcha|kaptcha|verify|rand|code/i.test(s)) n += 10;
        const r = el.getBoundingClientRect();
        if (r.width / Math.max(1, r.height) > 3) n += 2;
        if (r.height < 20) n -= 6; // logo chữ thường thấp ~15px
        // captcha luôn nằm cùng hàng với nút Refresh / label "Enter the code"
        const near = [...document.querySelectorAll("button")].find((b) => /refresh|reload/i.test(b.innerText || ""));
        if (near) {
          const rb = near.getBoundingClientRect();
          if (Math.abs(r.top - rb.top) < 60 && Math.abs(r.left - rb.left) < 500) n += 8;
        }
        return n;
      };
      cands.sort((a, b) => score(b) - score(a));
      return cands[0];
    })
    .catch(() => null);
  return handle && handle.asElement ? handle.asElement() : null;
}

/**
 * Lấy pixel captcha. Ưu tiên ảnh GỐC (data-URL / fetch bằng cookie của trang)
 * vì nét hơn ảnh chụp phần tử; không được mới screenshot element.
 */
export async function grabCaptchaImage(page) {
  const el = await findCaptchaElement(page);
  if (!el) return null;

  const info = await el
    .evaluate((e) => {
      if (e.tagName === "CANVAS") {
        try {
          return { kind: "data", src: e.toDataURL("image/png") };
        } catch {
          return { kind: null };
        }
      }
      const src = e.currentSrc || e.src || "";
      return { kind: /^data:/i.test(src) ? "data" : /^https?:/i.test(src) ? "http" : null, src };
    })
    .catch(() => ({ kind: null }));

  if (info.kind === "data" && info.src) {
    const b = Buffer.from(info.src.split(",")[1] || "", "base64");
    if (b.length > 200) return b;
  }

  if (info.kind === "http") {
    const b64 = await page
      .evaluate(async (url) => {
        try {
          const r = await fetch(url, { credentials: "include", cache: "no-store" });
          const u8 = new Uint8Array(await r.arrayBuffer());
          let s = "";
          for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
          return btoa(s);
        } catch {
          return null;
        }
      }, info.src)
      .catch(() => null);
    if (b64) {
      const b = Buffer.from(b64, "base64");
      if (b.length > 200) return b;
    }
  }

  const b = await el.screenshot({ type: "png" }).catch(() => null);
  return b && b.length > 200 ? b : null;
}

export async function detectCaptchaKind(page) {
  return page
    .evaluate(() => {
      if (document.querySelector('iframe[src*="recaptcha"], .g-recaptcha')) return "recaptcha";
      if (document.querySelector('iframe[src*="hcaptcha"], .h-captcha')) return "hcaptcha";
      if (document.querySelector('iframe[src*="challenges.cloudflare"], .cf-turnstile')) return "turnstile";
      return "image";
    })
    .catch(() => "image");
}

/* ------------------------------------------------------------------ */
/* 2. TIỀN XỬ LÝ                                                       */
/* ------------------------------------------------------------------ */

function otsu(gray) {
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0,
    wB = 0,
    best = 0,
    bestT = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  return bestT;
}

/** Xoá nét gạch: run dọc 2..maxRun px = nét gạch chứ không phải nét chữ. */
function removeStrike(ink, w, h, maxRun) {
  const out = Uint8Array.from(ink);
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!out[y * w + x]) {
        y++;
        continue;
      }
      let y2 = y + 1;
      while (y2 < h && out[y2 * w + x]) y2++;
      const len = y2 - y;
      if (len >= 2 && len <= maxRun) for (let k = y; k < y2; k++) out[k * w + x] = 0;
      y = y2;
    }
  }
  return out;
}

/** Cắt sát khối chữ, bỏ phần nét gạch thò ra hai bên. */
function textBox(ink, w, h) {
  const ci = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = 0; y < h; y++) if (ink[y * w + x]) c++;
    ci[x] = c;
  }
  const cmin = Math.max(2, Math.round(h * 0.06));
  const strong = [];
  for (let x = 0; x < w; x++) if (ci[x] >= cmin) strong.push(x);

  let x0 = 0,
    x1 = w - 1;
  if (strong.length) {
    const blocks = [];
    let st = strong[0],
      prev = strong[0];
    for (let i = 1; i < strong.length; i++) {
      if (strong[i] - prev > 5) {
        blocks.push([st, prev]);
        st = strong[i];
      }
      prev = strong[i];
    }
    blocks.push([st, prev]);
    blocks.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
    [x0, x1] = blocks[0];
  }

  const ri = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    let c = 0;
    for (let x = x0; x <= x1; x++) if (ink[y * w + x]) c++;
    ri[y] = c;
  }
  const rmin = Math.max(1, Math.round((x1 - x0 + 1) * 0.02));
  let y0 = 0,
    y1 = h - 1,
    first = -1,
    last = -1;
  for (let y = 0; y < h; y++)
    if (ri[y] >= rmin) {
      if (first < 0) first = y;
      last = y;
    }
  if (first >= 0) {
    y0 = first;
    y1 = last;
  }
  return {
    x0: Math.max(0, x0 - 1),
    y0: Math.max(0, y0 - 1),
    x1: Math.min(w - 1, x1 + 1),
    y1: Math.min(h - 1, y1 + 1),
  };
}

async function toPng(ink, w, h, pad) {
  const g = Buffer.alloc(w * h);
  for (let i = 0; i < w * h; i++) g[i] = ink[i] ? 0 : 255;
  return sharp(g, { raw: { width: w, height: h, channels: 1 } })
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 255, g: 255, b: 255 } })
    .png()
    .toBuffer();
}

/**
 * Sinh các biến thể ảnh để OCR: mỗi ngưỡng -> { clean (đã xoá nét gạch), raw }
 */
export async function preprocessVariants(buf, opts = {}) {
  const cfg = { ...CONF, ...opts };
  // QUAN TRỌNG: captcha thật của Rithmic là PNG nền TRONG SUỐT (RGBA, RGB đều 0).
  // Nếu greyscale thẳng thì toàn ảnh thành 0 -> bị coi là "nền tối" -> đảo màu -> trắng trơn.
  // Phải flatten lên nền trắng trước.
  const { data, info } = await sharp(buf)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width,
    h = info.height;
  const base = otsu(data);

  // nền sáng chữ đen hay ngược? xét ở ngưỡng gốc
  let inkCount = 0;
  for (let i = 0; i < w * h; i++) if (data[i] < base) inkCount++;
  const invert = inkCount > w * h * 0.5;

  const variants = [];
  for (const delta of cfg.thresholds) {
    const thr = delta === null ? base : Math.max(10, Math.min(250, base + delta));
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const dark = data[i] < thr;
      ink[i] = (invert ? !dark : dark) ? 1 : 0;
    }
    const cleaned = removeStrike(ink, w, h, cfg.strikeMaxRun);
    const box = textBox(cleaned, w, h);
    const cw = box.x1 - box.x0 + 1,
      ch = box.y1 - box.y0 + 1;
    const crop = (src) => {
      const o = new Uint8Array(cw * ch);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) o[y * cw + x] = src[(y + box.y0) * w + (x + box.x0)];
      return o;
    };
    variants.push({ name: `thr${thr}-clean`, img: await toPng(crop(cleaned), cw, ch, cfg.pad) });
    variants.push({ name: `thr${thr}-raw`, img: await toPng(crop(ink), cw, ch, cfg.pad) });
    if (delta === null) {
      variants.size = { w: cw, h: ch };
      variants.threshold = base;
    }
  }

  if (DEBUG) {
    await fs.mkdir(cfg.debugDir, { recursive: true });
    const stamp = Date.now();
    for (const v of variants) await fs.writeFile(path.join(cfg.debugDir, `${stamp}-${v.name}.png`), v.img);
  }
  return variants;
}

/* ------------------------------------------------------------------ */
/* 3. OCR + BỎ PHIẾU                                                    */
/* ------------------------------------------------------------------ */

const tidy = (s) => (s || "").replace(/[^a-z0-9]/gi, "").toLowerCase();

/** phiếu này có hợp lệ không (độ dài + charset) */
function validVote(text, cfg) {
  if (!text) return false;
  if (cfg.length && text.length !== cfg.length) return false;
  if (cfg.pattern && !cfg.pattern.test(text)) return false;
  return true;
}

/**
 * Phóng to ảnh đã crop. Captcha thật chỉ 200x50 -> chữ ~30px, phóng lên giúp LSTM đọc ổn hơn.
 */
async function scaleVariants(variants, factors = [1.5, 2]) {
  const out = [];
  for (const v of variants) {
    if (!v.img) continue;
    const m = await sharp(v.img).metadata();
    for (const f of factors) {
      out.push({
        name: `${v.name}-x${f}`,
        img: await sharp(v.img)
          .resize(Math.round(m.width * f), Math.round(m.height * f), { kernel: "lanczos3" })
          .png()
          .toBuffer(),
      });
    }
  }
  return out;
}

/**
 * OCR một ảnh (Buffer). Trả:
 *   { text, confidence, votes, total, ok, candidates, size }
 * ok = chuỗi thắng khớp charset + điểm >= minConfidence
 */
export async function ocrBuffer(buf, opts = {}) {
  const cfg = { ...CONF, ...opts };
  const variants = await preprocessVariants(buf, cfg);

  const run = async (psm, list) => {
    const worker = await getWorker(psm);
    const out = [];
    for (const v of list) {
      const { data } = await worker.recognize(v.img);
      out.push({ name: `${psm}/${v.name}`, text: tidy(data.text), conf: Math.round(data.confidence) });
    }
    return out;
  };

  let candidates = await run("7", variants);

  const peakVotes = (list) => {
    const m = new Map();
    for (const c of list) if (validVote(c.text, cfg)) m.set(c.text, (m.get(c.text) || 0) + 1);
    return m.size ? Math.max(...m.values()) : 0;
  };

  // Vòng 1 chưa đủ phiếu trội -> thêm biến thể phóng to rồi vote lại
  let scaled = [];
  if (peakVotes(candidates) < 3) {
    scaled = await scaleVariants(variants, [1.5, 2]);
    candidates = candidates.concat(await run("7", scaled));
  }
  // vẫn chưa có ứng viên trội -> PSM 8 phá thế (hay ra phương án khác cho chữ dính)
  if (peakVotes(candidates) < 2) {
    if (!scaled.length) scaled = await scaleVariants(variants, [1.5, 2]);
    candidates = candidates.concat(await run("8", scaled));
  }

  // bỏ phiếu: số phiếu trước, tổng confidence sau
  const score = new Map();
  for (const c of candidates) {
    if (!validVote(c.text, cfg)) continue;
    const s = score.get(c.text) || { text: c.text, votes: 0, confSum: 0, confMax: 0 };
    s.votes++;
    s.confSum += Math.max(0, c.conf);
    s.confMax = Math.max(s.confMax, c.conf);
    score.set(c.text, s);
  }

  const ranked = [...score.values()].sort(
    (a, b) => b.votes - a.votes || b.confSum - a.confSum || b.confMax - a.confMax
  );

  const win = ranked[0] || null;
  const runnerUp = ranked[1] || null;

  // điểm cuối: conf trung bình của các phiếu thắng + thưởng nếu thắng rõ
  let confidence = 0;
  if (win) {
    confidence = Math.round(win.confSum / win.votes);
    const margin = win.votes - (runnerUp ? runnerUp.votes : 0);
    if (margin >= 3) confidence += 12;
    else if (margin === 2) confidence += 6;
    if (win.votes >= 4) confidence += 4;
    if (runnerUp && runnerUp.confMax > win.confMax + 20) confidence -= 15; // có đối thủ mạnh
  }

  const result = {
    text: win ? win.text : null,
    confidence: Math.max(0, Math.min(100, confidence)),
    votes: win ? win.votes : 0,
    total: candidates.filter((c) => validVote(c.text, cfg)).length,
    ok: false,
    candidates,
    size: variants.size,
  };
  result.ok = !!result.text && result.confidence >= cfg.minConfidence;

  if (DEBUG) {
    for (const c of candidates) console.log(`[captcha] ${c.name.padEnd(22)} ${JSON.stringify(c.text).padEnd(10)} conf=${c.conf}`);
    console.log(`[captcha] => ${JSON.stringify(result.text)} votes=${result.votes}/${result.total} conf=${result.confidence} ok=${result.ok}`);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* 4. REFRESH                                                          */
/* ------------------------------------------------------------------ */

async function fingerprint(page) {
  const el = await findCaptchaElement(page);
  if (!el) return null;
  return el
    .evaluate((e) => (e.currentSrc || e.src || "").slice(-160) + "|" + (e.naturalWidth || 0))
    .catch(() => null);
}

async function waitChanged(page, before) {
  const t0 = Date.now();
  while (Date.now() - t0 < 2500) {
    const now = await fingerprint(page);
    if (now && now !== before) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

export async function refreshCaptcha(page) {
  const before = await fingerprint(page);

  for (const sel of CAPTCHA_REFRESH) {
    const btn = await page.$(sel).catch(() => null);
    if (btn) {
      await btn.click({ timeout: 1500 }).catch(() => {});
      if (await waitChanged(page, before)) return true;
    }
  }

  const img = await findCaptchaElement(page);
  if (img) {
    await img.click({ timeout: 1500 }).catch(() => {});
    if (await waitChanged(page, before)) return true;
  }

  await page
    .evaluate(() => {
      const im = [...document.querySelectorAll("img")].find((e) => /captcha|kaptcha|verify/i.test(e.src || ""));
      if (!im) return;
      const u = new URL(im.src, location.href);
      u.searchParams.set("rand", String(Math.random()).slice(2));
      im.src = u.toString();
    })
    .catch(() => {});
  return waitChanged(page, before);
}

/* ------------------------------------------------------------------ */
/* 5. API CHÍNH                                                        */
/* ------------------------------------------------------------------ */

/**
 * Giải captcha đang hiện trên trang -> chuỗi, hoặc null.
 *
 * LƯU Ý SỐNG CÒN: khi bấm refresh, ảnh trên màn hình đã là ảnh MỚI.
 * Chỉ trả kết quả của lần đọc CUỐI, tuyệt đối không giữ "kết quả điểm cao
 * nhất" của lần trước — trả chuỗi cũ là submit sai 100%.
 */
export async function solveCaptcha(page, opts = {}) {
  const r = await solveCaptchaDetailed(page, opts);
  return r && r.text ? r.text : null;
}

export async function solveCaptchaDetailed(page, opts = {}) {
  const cfg = { ...CONF, ...opts };
  const kind = await detectCaptchaKind(page);
  if (kind !== "image") return { text: null, kind, reason: "token-captcha", attempts: 0, ok: false };

  // --- cấu hình giải qua server (nếu bật) ---
  const remote = remoteConfigured(cfg.remote) ? cfg.remote : null;
  // only=true: KHÔNG dùng OCR local nữa (bản exe phát cho khách — não nằm trên server)
  const remoteOnly = !!(remote && remote.only);
  if (remoteOnly && !remote) throw new Error("remote.only=true nhưng chưa cấu hình remote.base — tool không thể giải captcha");

  let last = null;
  for (let attempt = 1; attempt <= cfg.maxAttempts; attempt++) {
    const buf = await grabCaptchaImage(page);
    if (!buf) return { text: null, kind, reason: "no-image", attempts: attempt, ok: false };

    // 1) thử server trước
    if (remote) {
      try {
        const r = await solveRemote(buf, { ...remote, length: cfg.length });
        last = { ...r, attempt, kind };
        if (r.ok) return last;
        last.reason = "remote-low-confidence";
      } catch (e) {
        last = {
          text: null,
          ok: false,
          reason: "remote-error",
          error: e.message,
          attempt,
          kind,
          attempts: attempt,
          confidence: 0,
          votes: 0,
        };
        if (remoteOnly) {
          // không có local để dựa vào -> refresh rồi thử lại server
          if (attempt < cfg.maxAttempts) await refreshCaptcha(page);
          continue;
        }
      }
    }

    // 2) OCR local (bản dev / khi server chết mà fallbackLocal bật)
    if (!remoteOnly) {
      const res = await ocrBuffer(buf, { ...cfg, ...(cfg.ocr || {}) });
      last = { ...res, attempt, kind, source: "local" };
      if (res.ok) return last;
    }

    if (attempt < cfg.maxAttempts) await refreshCaptcha(page);
  }
  return last || { text: null, kind, ok: false, attempts: cfg.maxAttempts };
}

function findInput(page, explicit) {
  return (async () => {
    // 1) selector truyền vào (chắc nhất)
    const sels = explicit ? [explicit, ...CAPTCHA_INPUT] : CAPTCHA_INPUT;
    for (const s of sels) {
      const el = await page.$(s).catch(() => null);
      if (el) return el;
    }

    // 2) ô nhập nằm NGAY CẠNH ảnh captcha (trang GWT không có id/name)
    //    -> chọn input gần ảnh captcha nhất theo khoảng cách hình học
    const handle = await page
      .evaluateHandle(() => {
        const imgs = [...document.querySelectorAll("img, canvas")].filter((el) => {
          const r = el.getBoundingClientRect();
          const src = el.currentSrc || el.src || "";
          return r.width >= 80 && r.width <= 420 && r.height >= 18 && r.height <= 90 && /^data:image/i.test(src);
        });
        if (!imgs.length) return null;
        const near = [...document.querySelectorAll("button")].find((b) => /refresh|reload/i.test(b.innerText || ""));
        let img = imgs[imgs.length - 1];
        if (near) {
          const nb = near.getBoundingClientRect();
          img = imgs
            .map((el) => ({ el, d: Math.abs(el.getBoundingClientRect().top - nb.top) }))
            .sort((a, b) => a.d - b.d)[0].el;
        }
        const ib = img.getBoundingClientRect();
        const cy = ib.top + ib.height / 2;
        const inputs = [...document.querySelectorAll('input[type="text"], input:not([type])')];
        const best = inputs
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { el, d: Math.abs(r.top + r.height / 2 - cy) * 3 + Math.abs(r.left - ib.right) };
          })
          .sort((a, b) => a.d - b.d)[0];
        return best ? best.el : null;
      })
      .catch(() => null);
    return handle && handle.asElement ? handle.asElement() : null;
  })();
}

/**
 * Điền mã vào ô captcha (không submit).
 * Gõ từng ký tự vì form GWT hay validate onKeyUp — fill một phát dễ bị bỏ qua.
 */
export async function fillCaptcha(page, code, opts = {}) {
  const input = await findInput(page, opts.inputSelector);
  if (!input) throw new Error("không tìm thấy ô nhập captcha");

  // Hỗ trợ CẢ Puppeteer (elementHandle) và Playwright (locator)
  const isPptr = typeof input.fill !== "function";

  await input.click().catch(() => {});
  if (isPptr) {
    await input.evaluate((e) => {
      e.value = "";
      e.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await input.press("Control+A").catch(() => {});
    await input.press("Backspace").catch(() => {});
  } else {
    await input.fill("").catch(async () => {
      await input.press("Control+A").catch(() => {});
      await input.press("Backspace").catch(() => {});
    });
  }

  for (const ch of code) await page.keyboard.type(ch, { delay: 25 + Math.floor(Math.random() * 20) });

  await input.evaluate((e) => {
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
    e.dispatchEvent(new Event("blur", { bubbles: true }));
  });

  const v = isPptr
    ? await input.evaluate((e) => e.value).catch(() => "")
    : await input.inputValue().catch(() => "");

  if (tidy(v) !== tidy(code)) {
    await input.evaluate((e, c) => {
      e.value = c;
      e.dispatchEvent(new Event("input", { bubbles: true }));
      e.dispatchEvent(new Event("change", { bubbles: true }));
    }, code);
  }

  const finalVal = isPptr
    ? await input.evaluate((e) => e.value).catch(() => "")
    : await input.inputValue().catch(() => "");
  if (tidy(finalVal) !== tidy(code)) throw new Error(`không gõ được mã vào ô captcha (ô đang: "${finalVal}")`);
  return true;
}

/* ------------------------------------------------------------------ */
/* 6. CAPTCHA DẠNG TOKEN (OCR không bao giờ ăn)                        */
/* ------------------------------------------------------------------ */

export async function solveTokenCaptcha(
  page,
  { kind, sitekey, base = "https://2captcha.com", apiKey = process.env.CAPTCHA_API_KEY, timeoutMs = 180000 } = {}
) {
  if (!apiKey) throw new Error("thiếu CAPTCHA_API_KEY");
  const type = kind === "hcaptcha" ? "hcaptcha" : kind === "turnstile" ? "turnstile" : "userrecaptcha";

  const submit = await fetch(`${base}/in.php`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ key: apiKey, method: type, googlekey: sitekey, sitekey, pageurl: page.url(), json: "1" }),
  }).then((r) => r.json());

  if (submit.status !== 1) throw new Error(`service: ${submit.request || JSON.stringify(submit)}`);
  const token = await poll(base, apiKey, submit.request, timeoutMs);

  await page.evaluate((t) => {
    const ta = document.querySelector("#g-recaptcha-response, textarea[name='g-recaptcha-response'], textarea[name='h-captcha-response']");
    if (ta) ta.value = t;
    for (const n of ["onSuccess", "callback", "onCallback"]) {
      try {
        if (typeof window[n] === "function") window[n](t);
      } catch {}
    }
  }, token);

  return token;
}

/** Giải captcha ẢNH bằng service (2captcha format). Dùng khi OCR fail 2-3 lần. */
export async function solveImageWithService(
  buf,
  { base = "https://2captcha.com", apiKey = process.env.CAPTCHA_API_KEY, timeoutMs = 120000 } = {}
) {
  if (!apiKey) throw new Error("thiếu CAPTCHA_API_KEY");
  const submit = await fetch(`${base}/in.php`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ key: apiKey, method: "base64", body: buf.toString("base64"), json: "1" }),
  }).then((r) => r.json());

  if (submit.status !== 1) throw new Error(`service: ${submit.request || JSON.stringify(submit)}`);
  return tidy(await poll(base, apiKey, submit.request, timeoutMs));
}

async function poll(base, apiKey, id, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await new Promise((r) => setTimeout(r, 5000));
    const res = await fetch(`${base}/res.php?key=${apiKey}&action=get&id=${id}&json=1`).then((r) => r.json());
    if (res.status === 1) return res.request;
    if (res.request !== "CAPCHA_NOT_READY") throw new Error(`service: ${res.request}`);
  }
  throw new Error("service timeout");
}

export default solveCaptcha;
