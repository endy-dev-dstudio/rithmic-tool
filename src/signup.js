#!/usr/bin/env node
/**
 * Rithmic 14-day trial auto signup
 * ------------------------------------------------------------------
 * Flow: mở form -> điền hồ sơ -> giải captcha ảnh -> submit -> chờ mail
 *       -> mở link xác nhận (nếu có) -> lưu email + mật khẩu vào accounts.*
 */
import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch, findChrome } from "./browser.js";
import { solveCaptchaDetailed, fillCaptcha, refreshCaptcha, disposeWorker, detectCaptchaKind, ocrBuffer, CONF } from "./captcha.js";
import { machineId } from "./license.js";
import { remoteConfigured, solveRemote } from "./captcha-remote.js";
import { createMailbox, waitForMail } from "./mail.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SIGNUP_URL = "https://signup.rithmic.com/demo.html#sign-up";

/* ----------------------------- tiện ích ----------------------------- */

const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const makeLog = (debug) => (msg) => console.log(`[${stamp()}] ${msg}`);

function rnd(n) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  return Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function randomPassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digit = "23456789";
  const sym = "!@#$%*";
  const pick = (s) => s[Math.floor(Math.random() * s.length)];
  const core = rnd(4) + pick(upper) + pick(digit) + pick(sym) + rnd(4) + pick(upper) + pick(digit);
  return core.slice(0, 12);
}

const randomPhone = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

/* --------------------------- map các field --------------------------- */

/**
 * Trang GWT không đặt id/name, thứ tự DOM lại cố định:
 * 0 first | 1 last | 2 email | 3 password | 4 confirm | 5 phone
 * 6 country(select) | 7 street | 8 city | 9 state(select) | 10 zip | 11 captcha
 */
const ORDER = {
  first: 0,
  last: 1,
  email: 2,
  password: 3,
  password2: 4,
  phone: 5,
  country: 6,
  street: 7,
  city: 8,
  state: 9,
  zip: 10,
  captcha: 11,
};

async function tagFields(page) {
  return page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.disabled;
    };
    const all = [...document.querySelectorAll("input, select")].filter(visible);
    all.forEach((el, i) => el.setAttribute("data-zk-idx", String(i)));
    return all.map((el, i) => {
      const r = el.getBoundingClientRect();
      return {
        i,
        tag: el.tagName,
        type: el.type || "",
        box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
        optionCount: el.tagName === "SELECT" ? el.options.length : 0,
      };
    });
  });
}

/** kiểm tra thứ tự field có đúng như khảo sát không; sai thì trả cảnh báo */
function sanity(fields, log) {
  const f = (i) => fields[i] || {};
  const ok =
    f(3).type === "password" &&
    f(4).type === "password" &&
    f(6).tag === "SELECT" &&
    f(9).tag === "SELECT" &&
    fields.length >= 12;
  if (!ok) {
    log("⚠ Thứ tự field trên trang khác lần khảo sát — kiểm tra lại mapping:");
    log(JSON.stringify(fields));
  }
  return ok;
}

const handle = (page, key) => page.$(`[data-zk-idx="${ORDER[key]}"]`);

async function typeInto(el, value, log) {
  const current = await el.evaluate((e) => e.value);
  if (current === String(value)) return;
  await el.click({ clickCount: 3 }).catch(() => {});
  await el.evaluate((e) => {
    e.value = "";
    e.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // GWT validate onKeyUp -> gõ từng ký tự, có delay
  await el.type(String(value), { delay: 12 + Math.floor(Math.random() * 18) });
  await el.evaluate((e) => {
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const after = await el.evaluate((e) => e.value);
  if (after !== String(value)) {
    await el.evaluate((e, v) => {
      e.value = v;
      e.dispatchEvent(new Event("input", { bubbles: true }));
      e.dispatchEvent(new Event("change", { bubbles: true }));
    }, String(value));
  }
}

async function pickSelect(el, wanted, log, label) {
  const picked = await el.evaluate((e, want) => {
    const w = String(want || "").trim().toLowerCase();
    if (!e.options.length) return null;
    if (!w) return null;
    const opt =
      [...e.options].find((o) => (o.value || "").toLowerCase() === w) ||
      [...e.options].find((o) => (o.text || "").toLowerCase() === w) ||
      [...e.options].find((o) => (o.text || "").toLowerCase().includes(w));
    if (!opt) return null;
    e.value = opt.value;
    e.dispatchEvent(new Event("change", { bubbles: true }));
    return opt.text;
  }, wanted);
  if (!picked && label) log(`  (không thấy lựa chọn "${wanted}" cho ${label}, để mặc định)`);
  return picked;
}

export async function fillForm(page, cfg, creds, log) {
  const fields = await tagFields(page);
  sanity(fields, log);

  const map = [
    ["first", creds.firstName],
    ["last", creds.lastName],
    ["email", creds.email],
    ["password", creds.password],
    ["password2", creds.password],
    ["phone", creds.phone],
    ["street", creds.street],
    ["city", creds.city],
    ["zip", creds.zip],
  ];

  for (const [key, val] of map) {
    const el = await handle(page, key);
    if (!el) {
      log(`⚠ không thấy ô ${key}`);
      continue;
    }
    await typeInto(el, val, log);
  }

  const country = await handle(page, "country");
  if (country) {
    const picked = await pickSelect(country, cfg.country || "VN", log, "country");
    if (picked) log(`  country = ${picked}`);
    // đổi country có thể nạp lại danh sách State -> đợi 1 nhịp
    await sleep(600);
  }

  const state = await handle(page, "state");
  if (state) {
    const count = await state.evaluate((e) => e.options.length);
    if (count > 1) {
      await pickSelect(state, cfg.state || "", log, "state");
    } else {
      // một số nước không có state -> ô text hoặc bỏ trống
      const tag = await state.evaluate((e) => e.tagName);
      if (tag === "INPUT" && cfg.state) await typeInto(state, cfg.state, log);
    }
  }

  log("  đã điền xong hồ sơ");
}

/* ------------------------------- submit ------------------------------ */

async function submit(page, log = () => {}) {
  const info = await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => /sign\s*up|14-day|trial/i.test(b.innerText || ""));
    if (!btn) return null;
    btn.scrollIntoView({ block: "center" });
    const r = btn.getBoundingClientRect();
    return { text: (btn.innerText || "").trim().slice(0, 60), disabled: btn.disabled, cls: btn.className, box: [r.x, r.y, r.width, r.height] };
  });
  if (!info) throw new Error("không tìm thấy nút đăng ký");
  log(`  nút: "${info.text}" disabled=${info.disabled} box=${info.box.map(Math.round).join(",")}`);

  // click thật bằng chuột (GWT đôi khi bỏ qua .click() của JS)
  const btn = await page.evaluateHandle(() =>
    [...document.querySelectorAll("button")].find((b) => /sign\s*up|14-day|trial/i.test(b.innerText || ""))
  );
  const el = btn.asElement();
  if (el) {
    await el.click().catch(async () => {
      await page.mouse.click(info.box[0] + info.box[2] / 2, info.box[1] + info.box[3] / 2);
    });
  }
}

const bodyText = (page) =>
  page.evaluate(() => (document.body.innerText || "").replace(/\s+/g, " ").trim().slice(0, 5000));

function classifyOutcome(text) {
  const t = (text || "").toLowerCase();
  if (/welcome to rithmic|your rithmic user id|thank you|check your (e-?mail|inbox)|confirmation (e-?mail|link)|verify your (e-?mail|account)|we('| ha)?ve sent|success/.test(t))
    return "success";
  if (/already (been )?(registered|used|exists)|email.*(exist|in use)/.test(t)) return "email_used";
  if (/invalid|incorrect|wrong|does not match|doesn'?t match|not valid|please enter|required|captcha code|try again/.test(t))
    return "retry";
  return "unknown";
}


/* ------------------- các bước agreement sau khi đăng ký ------------------- */

async function clickButton(page, re) {
  const box = await page.evaluate((src) => {
    const r = new RegExp(src, "i");
    const b = [...document.querySelectorAll("button")].find(
      (x) => r.test(x.innerText || "") && x.getBoundingClientRect().width > 0
    );
    if (!b) return null;
    b.scrollIntoView({ block: "center" });
    const rr = b.getBoundingClientRect();
    return [rr.x + rr.width / 2, rr.y + rr.height / 2, (b.innerText || "").trim()];
  }, re.source);
  if (!box) return null;
  await page.mouse.click(box[0], box[1]);
  return box[2];
}

/** chọn radio Non-Professional bằng chuột thật (GWT bỏ qua .click()) */
async function pickNonProfessional(page) {
  const box = await page.evaluate(() => {
    const el = [...document.querySelectorAll("img,input,span,div,td")]
      .filter((e) => /non-?professional/i.test((e.innerText || e.value || e.className || "").toString()))
      .map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && x.r.height > 0 && x.r.width < 400)
      .sort((a, b) => a.r.width * a.r.height - b.r.width * b.r.height)[0];
    if (!el) return null;
    el.e.scrollIntoView({ block: "center" });
    const r = el.e.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  });
  if (!box) return false;
  await page.mouse.click(box[0], box[1]);
  await sleep(900);
  return true;
}

/**
 * Đi hết các trang: Welcome -> Next -> Subscription Agreement -> I Agree
 * -> Self-Certification -> Non-Professional -> Submit -> Document Status
 */
async function advanceAgreement(page, log) {
  for (let step = 1; step <= 8; step++) {
    const text = await bodyText(page);

    if (/email has been sent|please follow the instructions to activate/i.test(text)) {
      log("  ✓ hoàn tất hồ sơ — Rithmic báo đã gửi mail kích hoạt");
      return true;
    }

    if (/self-certification/i.test(text)) {
      const picked = await pickNonProfessional(page);
      if (picked) log("  chọn Non-Professional");
      const label = await clickButton(page, /submit/);
      log(`  bấm ${label || "(không thấy nút Submit)"}`);
    } else if (/market data subscription agreement/i.test(text)) {
      const label = await clickButton(page, /i agree/);
      log(`  bấm ${label || "(không thấy nút I Agree)"}`);
    } else if (/welcome to rithmic|your rithmic user id/i.test(text)) {
      const label = await clickButton(page, /next/);
      log(`  bấm ${label || "(không thấy nút Next)"}`);
    } else {
      const label = await clickButton(page, /next|continue|agree|accept|finish/);
      if (!label) {
        log("  ⚠ không nhận ra bước tiếp theo, dừng ở: " + text.slice(0, 160));
        return false;
      }
      log(`  bấm ${label}`);
    }
    await sleep(3000);
  }
  log("  ⚠ chạy quá số bước agreement cho phép");
  return false;
}

/* ------------------------------ 1 account ---------------------------- */

async function runOne(cfg, log, opts) {
  const mailbox = await createMailbox(cfg.mail, log);
  const email =
    cfg.mail?.provider === "imap" || cfg.mail?.provider === "manual"
      ? cfg.mail.address
      : mailbox.address;

  if (!email) throw new Error("chưa có địa chỉ email (kiểm tra config.mail.address)");

  const creds = {
    firstName: cfg.profile.firstName || "David",
    lastName: cfg.profile.lastName || "Nguyen",
    email,
    password: cfg.profile.password || randomPassword(),
    phone: cfg.profile.phone || randomPhone(),
    street: cfg.profile.street || "123 Main Street",
    city: cfg.profile.city || "Ho Chi Minh",
    zip: cfg.profile.zip || "700000",
  };

  log(`→ email: ${email}  |  pass: ${creds.password}`);
  if (mailbox.note) log(`  (${mailbox.note})`);

  const { browser, page } = await launch({
    ...cfg.browser,
    // --headed thắng --hidden: người dùng muốn xem thì phải thấy
    hidden: !opts.headed && (opts.hidden || cfg.browser?.hidden),
    headless: opts.headed ? false : cfg.browser?.headless,
  });
  // cấu hình dùng chung cho mọi lần giải captcha
  const capOpts = { length: 5, pattern: /^[a-z0-9]{5}$/, remote: cfg.remote, ocr: cfg.ocr };
  const startedAt = Date.now();

  try {
    page.on("request", (r) => {
      if (r.method() !== "GET") log(`  → ${r.method()} ${r.url().slice(0, 120)}`);
    });
    page.on("response", (r) => {
      if (r.request().method() !== "GET") log(`  ← ${r.status()} ${r.url().slice(0, 120)}`);
    });

    await page.goto(SIGNUP_URL, { waitUntil: "networkidle2", timeout: 90000 });
    await sleep(4000 + Math.floor(Math.random() * 2000));

    const kind = await detectCaptchaKind(page);
    log(`  captcha kiểu: ${kind}`);
    if (kind !== "image") {
      log("⚠ trang dùng reCAPTCHA/hCaptcha/Turnstile — OCR không dùng được, cần CAPTCHA_API_KEY (xem README)");
      return { email, password: creds.password, status: "token-captcha-required" };
    }

    await fillForm(page, cfg, creds, log);

    if (opts.dryRun) {
      const shot = path.resolve("debug");
      await fs.mkdir(shot, { recursive: true });
      const cap = await solveCaptchaDetailed(page, capOpts);
      const snapshot = await page.evaluate(() =>
        [...document.querySelectorAll("[data-zk-idx]")].map((e) => ({
          i: e.getAttribute("data-zk-idx"),
          tag: e.tagName,
          val: (e.value || "").slice(0, 40),
        }))
      );
      log("  field sau khi điền: " + JSON.stringify(snapshot));
      await page.screenshot({ path: path.join(shot, "dry-run.png"), fullPage: true });
      log(`  DRY-RUN: captcha đọc được = ${cap.text} (conf ${cap.confidence}) — không submit`);
      return { email, password: creds.password, status: "dry-run", captcha: cap.text };
    }

    const maxAttempts = cfg.maxSubmitAttempts || 6;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const cap = await solveCaptchaDetailed(page, { ...capOpts, maxAttempts: 3 });
      if (!cap.text || !cap.ok) {
        log(`  [${attempt}] captcha chưa đọc chắc (${cap.text || "?"} conf ${cap.confidence}) -> refresh`);
        await refreshCaptcha(page);
        await sleep(700);
        continue;
      }

      log(`  [${attempt}] captcha = ${cap.text} (conf ${cap.confidence}, ${cap.votes} phiếu)`);
      await fillCaptcha(page, cap.text);
      const before = await page.evaluate(() => {
        const im = [...document.querySelectorAll("img")].find((i) => (i.currentSrc || i.src || "").startsWith("data:image") && i.height > 20);
        return im ? im.src.slice(-60) + "|" + im.height : null;
      });
      await submit(page);
      await sleep(3500);

      const text = await bodyText(page);
      const verdict = classifyOutcome(text);
      const after = await page.evaluate(() => {
        const im = [...document.querySelectorAll("img")].find((i) => (i.currentSrc || i.src || "").startsWith("data:image") && i.height > 20);
        return im ? im.src.slice(-60) + "|" + im.height : null;
      });
      log(`  [${attempt}] ảnh captcha ${before === after ? "KHÔNG đổi" : "đã đổi"} | trang: ${text.slice(0, 220)}`);

      if (verdict === "success") {
        log("  ✓ form đã gửi thành công, đi tiếp các trang thoả thuận...");
        await advanceAgreement(page, log);
        const msg = await waitForMail(mailbox, {
          since: startedAt,
          timeoutMs: cfg.mailTimeoutMs || 300000,
          log,
        });

        if (!msg) {
          log("  ✗ không thấy mail xác nhận trong thời gian chờ");
          return { email, password: creds.password, status: "no-mail" };
        }

        log(`  ✓ nhận mail: ${msg.subject || "(không tiêu đề)"}`);
        let confirmed = false;
        if (msg.link) {
          log(`  → mở link xác nhận: ${msg.link.slice(0, 90)}...`);
          await page.goto(msg.link, { waitUntil: "networkidle2", timeout: 90000 }).catch(() => {});
          await sleep(3000);
          const pageText = await bodyText(page);
          confirmed = /verified|confirmed|success|activated|thank you/i.test(pageText);
          log(`  link xác nhận: ${confirmed ? "OK" : "mở được nhưng không thấy xác nhận rõ ràng"}`);
        } else {
          log("  mail không có link — nội dung mail thường đã chứa thông tin đăng nhập");
        }

        return {
          email,
          password: creds.password,
          status: confirmed ? "confirmed" : "submitted",
          confirmLink: msg.link || null,
          mailSubject: msg.subject || "",
          mailBody: (msg.text || "").slice(0, 4000),
        };
      }

      if (verdict === "email_used") {
        log("  ✗ email đã được dùng — đổi email/domain khác");
        return { email, password: creds.password, status: "email-used" };
      }

      log(`  [${attempt}] chưa qua (${verdict}) — captcha mới, thử lại`);
      await refreshCaptcha(page);
      await sleep(800);
      // một số lần sai GWT reset form -> điền lại nếu ô trống
      const emailEl = await handle(page, "email");
      const val = emailEl ? await emailEl.evaluate((e) => e.value) : "x";
      if (!val) await fillForm(page, cfg, creds, log);
    }

    await fs.mkdir("debug", { recursive: true });
    await page.screenshot({ path: `debug/fail-${Date.now()}.png`, fullPage: true });
    return { email, password: creds.password, status: "failed" };
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    if (mailbox.close) await mailbox.close().catch(() => {});
  }
}

/* ------------------------------- lưu file ---------------------------- */

async function save(results, dir = ".") {
  const jsonPath = path.join(dir, "accounts.json");
  let all = [];
  try {
    all = JSON.parse(await fs.readFile(jsonPath, "utf8"));
  } catch {}
  all.push(...results);
  await fs.writeFile(jsonPath, JSON.stringify(all, null, 2));

  const csvPath = path.join(dir, "accounts.csv");
  const head = "email,password,status,createdAt,mailSubject,confirmLink\n";
  let exists = true;
  try {
    await fs.access(csvPath);
  } catch {
    exists = false;
  }
  const rows = results
    .map((r) =>
      [r.email, r.password, r.status, r.createdAt, r.mailSubject || "", r.confirmLink || ""]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    )
    .join("\n");
  await fs.writeFile(csvPath, exists ? "\n" + rows : head + rows);
}

/* ------------------------------ self test ---------------------------- */

const APP_DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const ROOT_DIR = path.resolve(APP_DIR, "..");

/** Ảnh mẫu để tự kiểm tra: ưu tiên file khách truyền vào, rồi ảnh đi kèm */
async function pickSelftestImage(explicit) {
  const tries = explicit
    ? [explicit]
    : [
        path.join(path.dirname(process.execPath), "selftest-captcha.png"),
        path.join(ROOT_DIR, "assets", "selftest-captcha.png"),
        path.join(process.cwd(), "selftest-captcha.png"),
      ];
  for (const p of tries) {
    try {
      const buf = await fs.readFile(p);
      if (buf.length) return { buf, path: p };
    } catch {}
  }
  return null;
}

/**
 * --selftest: kiểm tra máy đã đủ điều kiện chạy chưa (Chrome, OCR, server, license).
 * Không mở trình duyệt, không đăng ký gì -> an toàn để chạy thử.
 */
async function selftest(opts) {
  const explicit = typeof opts.selftest === "string" ? opts.selftest : null;
  console.log("===== KIỂM TRA MÁY =====");

  try {
    console.log(`Chrome       : OK — ${findChrome()}`);
  } catch (e) {
    console.log(`Chrome       : LỖI — ${String(e.message).split("\n")[0]}`);
  }

  console.log(`Machine ID   : ${machineId()}`);

  let cfgRemote = null;
  try {
    const cfg = JSON.parse(await fs.readFile(opts.config, "utf8"));
    cfgRemote = cfg.remote || null;
    if (remoteConfigured(cfgRemote)) {
      const base = String(cfgRemote.base || "").replace(/\/+$/, "");
      try {
        const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(8000) });
        console.log(`Server       : ${r.ok ? "OK" : "LỖI"} — ${base}/health → HTTP ${r.status}`);
      } catch (e) {
        console.log(`Server       : KHÔNG KẾT NỐI ĐƯỢC — ${base} (${e.message})`);
      }
    } else {
      console.log("Server       : tắt — đang giải captcha local");
    }
  } catch {
    console.log(`Config       : không đọc được ${opts.config} (bỏ qua phần server)`);
  }

  // Nếu bật server: thử giải thật 1 ảnh qua server (kiểm tra cả key + license)
  let remoteCfg = null;
  try {
    const cfg = JSON.parse(await fs.readFile(opts.config, "utf8"));
    remoteCfg = remoteConfigured(cfg.remote) ? cfg.remote : null;
  } catch {}

  const img = await pickSelftestImage(explicit);
  if (remoteCfg && img) {
    const t = Date.now();
    try {
      const r = await solveRemote(img.buf, { ...remoteCfg, length: 5 });
      console.log(`Server solve  : OK — ${JSON.stringify(r.text)}  conf=${r.confidence}  ${Date.now() - t}ms`);
    } catch (e) {
      console.log(`Server solve  : LỖI — ${e.message}`);
    }
  }

  if (!img) {
    console.log("OCR local    : bỏ qua — không tìm thấy ảnh mẫu (truyền đường dẫn: --selftest anh.png)");
    return;
  }

  const t = Date.now();
  const r = await ocrBuffer(img.buf, { ...CONF, ...(cfgRemote ? { remote: cfgRemote } : {}) });
  console.log(
    `OCR local    : ${r.text ? `"${r.text}"` : "(không đọc được)"}  conf=${r.confidence ?? 0}  ` +
      `votes=${r.votes ?? 0}/${r.total ?? "?"}  ${Date.now() - t}ms  → ${r.ok ? "OK" : "THẤP (sẽ tự refresh khi chạy thật)"}`
  );
  console.log(`Ảnh test     : ${img.path}`);
  console.log("===== XONG =====");
}

/* --------------------------------- CLI ------------------------------- */

function parseArgs(argv) {
  const out = { config: "config.json", count: 1, headed: false, hidden: false, dryRun: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--config") out.config = argv[++i];
    else if (a === "--count") out.count = Math.max(1, parseInt(argv[++i], 10) || 1);
    else if (a === "--headed") out.headed = true;
    else if (a === "--hidden") out.hidden = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--selftest") {
      const next = argv[i + 1];
      out.selftest = next && !next.startsWith("-") ? argv[++i] : true;
    } else if (a === "--help" || a === "-h") out.help = true;
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log(`Cách dùng:
  rithmic-tool [--count 1] [--headed] [--hidden] [--dry-run] [--config config.json]
  rithmic-tool --selftest [anh-captcha.png]

  --count N     tạo N tài khoản liên tiếp
  --headed      hiện cửa sổ trình duyệt để xem nó làm việc
  --hidden      chạy HEADED nhưng đẩy cửa sổ ra ngoài màn hình (không thấy gì,
                nhưng trang vẫn thấy trình duyệt thật — tốt hơn headless khi bị captcha nặng)
  --dry-run     chỉ điền form + giải captcha, KHÔNG bấm đăng ký
  --selftest    kiểm tra máy: Chrome, OCR, server, license (không đăng ký gì)`);
    return;
  }

  if (opts.selftest) {
    await selftest(opts);
    await disposeWorker().catch(() => {});
    return;
  }

  const cfg = JSON.parse(await fs.readFile(opts.config, "utf8"));
  const log = makeLog(true);

  const results = [];
  for (let i = 1; i <= opts.count; i++) {
    log(`════ tài khoản ${i}/${opts.count} ════`);
    try {
      const r = await runOne(cfg, log, opts);
      r.createdAt = stamp();
      results.push(r);
      log(`  kết quả: ${r.status} | ${r.email} / ${r.password}`);
    } catch (e) {
      log(`  ✗ lỗi: ${e.message}`);
      results.push({ email: "", password: "", status: "error: " + e.message, createdAt: stamp() });
    }
    if (i < opts.count) await sleep(5000);
  }

  await save(results);
  await disposeWorker();

  console.log("\n===== TỔNG KẾT =====");
  for (const r of results) console.log(`${r.status.padEnd(10)} ${r.email}  ${r.password}`);
  console.log("Đã lưu: accounts.json + accounts.csv");
}

const IS_ENTRY = !!process.pkg || (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);

if (IS_ENTRY) {
  main().catch(async (e) => {
    console.error("LỖI:", e.message);
    await disposeWorker().catch(() => {});
    process.exit(1);
  });
}

export { runOne };
