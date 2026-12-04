#!/usr/bin/env node
/**
 * Rithmic 14-day trial auto signup
 * ------------------------------------------------------------------
 * Flow: mở form -> điền hồ sơ -> khách tự xác minh và gửi form -> chờ mail
 *       -> mở link xác nhận (nếu có) -> lưu email + mật khẩu vào accounts.*
 */
import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launch, findChrome } from "./browser.js";
import { machineId } from "./license.js";
import { checkLicense, licenseUrl } from "./license-check.js";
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
  const { signal } = opts;
  signal?.throwIfAborted();
  const mailbox = await createMailbox({ signal });
  const email = mailbox.address;
  let browser;
  let page;
  const closeBrowser = () => { void browser?.close().catch(() => {}); };
  signal?.addEventListener("abort", closeBrowser, { once: true });

  try {
    signal?.throwIfAborted();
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

    log(`→ Email đăng ký: ${email}`);

    ({ browser, page } = await launch({ ...cfg.browser, hidden: false, headless: false }));
    signal?.throwIfAborted();
    const startedAt = Date.now();

    await page.goto(SIGNUP_URL, { waitUntil: "networkidle2", timeout: 90000 });
    await sleep(4000 + Math.floor(Math.random() * 2000));

    await fillForm(page, cfg, creds, log);

    if (opts.dryRun) {
      const shot = path.resolve(opts.dir || ".", "debug");
      await fs.mkdir(shot, { recursive: true });
      await page.screenshot({ path: path.join(shot, "dry-run.png"), fullPage: true });
      log("  DRY-RUN: đã điền form.");
      return { email, password: creds.password, status: "dry-run" };
    }

    const originalText = await bodyText(page);
    log("→ Hoàn thành xác minh trên trang Rithmic và tự bấm đăng ký trong cửa sổ trình duyệt.");
    const deadline = Date.now() + 300_000;
    while (Date.now() < deadline && !page.isClosed()) {
      signal?.throwIfAborted();
      await sleep(1000);
      const text = await bodyText(page).catch(() => "");
      if (!text || text === originalText) continue;
      const verdict = classifyOutcome(text);
      if (verdict === "success") {
        log("  ✓ form đã gửi thành công, đi tiếp các trang thoả thuận...");
        await advanceAgreement(page, log);
        const msg = await waitForMail(mailbox, {
          since: startedAt,
          timeoutMs: cfg.mailTimeoutMs || 300000,
          log,
          signal,
        });
        signal?.throwIfAborted();

        if (!msg) {
          log("  ✗ không thấy mail xác nhận trong thời gian chờ");
          return { email, password: creds.password, status: "no-mail" };
        }

        log(`  ✓ nhận mail: ${msg.subject || "(không tiêu đề)"}`);
        let confirmed = false;
        if (msg.link) {
          log("  → Mở link xác nhận.");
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

      if (verdict === "email_used") return { email, password: creds.password, status: "email-used" };
    }

    log("  ✗ Hết thời gian xác minh hoặc cửa sổ đăng ký đã đóng.");
    return { email, password: creds.password, status: "verification-timeout" };
  } finally {
    signal?.removeEventListener("abort", closeBrowser);
    await page?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }
}

/* ------------------------------- lưu file ---------------------------- */

export async function save(results, dir = ".") {
  const jsonPath = path.join(dir, "accounts.json");
  let all = [];
  try {
    all = JSON.parse(await fs.readFile(jsonPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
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
  await fs.appendFile(csvPath, exists ? "\n" + rows : head + rows);
}

export async function runRegistration(cfg, opts, log) {
  const results = [];
  const session = new AbortController();
  let checking = false;
  let heartbeat;
  try {
    for (let i = 1; i <= opts.count; i++) {
      await checkLicense(cfg.license, opts.signal);
      heartbeat ??= setInterval(async () => {
        if (checking) return;
        checking = true;
        try {
          await checkLicense(cfg.license, session.signal);
        } catch (error) {
          if (!session.signal.aborted) log(`  Kiểm tra phiên license: ${error.message}`);
        } finally {
          checking = false;
        }
      }, 300_000).unref();

      log(`════ tài khoản ${i}/${opts.count} ════`);
      try {
        const result = await runOne(cfg, log, opts);
        results.push({ ...result, ...(opts.accountType ? { type: opts.accountType } : {}), createdAt: stamp() });
        log(`  kết quả: ${result.status} | ${result.email}`);
      } catch (error) {
        opts.signal?.throwIfAborted();
        log(`  ✗ lỗi: ${error.message}`);
        results.push({
          email: "", password: "", status: "error: " + error.message, createdAt: stamp(),
          ...(opts.accountType ? { type: opts.accountType } : {}),
        });
      }
    }
  } finally {
    clearInterval(heartbeat);
    session.abort();
    if (results.length) await save(results, opts.dir);
  }

  return results;
}

/* ------------------------------ self test ---------------------------- */

async function selftest(opts) {
  console.log(`Machine ID   : ${machineId()}`);
  try {
    console.log(`Chrome       : ${findChrome()}`);
  } catch (error) {
    console.log(`Chrome       : ${error.message}`);
  }
  const cfg = JSON.parse(await fs.readFile(opts.config, "utf8"));
  const response = await fetch(`${licenseUrl(cfg.license)}/health`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Máy chủ license phản hồi HTTP ${response.status}.`);
  console.log("License server : OK");
}

/* --------------------------------- CLI ------------------------------- */

function parseArgs(argv) {
  const out = { config: "config.json", count: 1, dryRun: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--config") out.config = argv[++i];
    else if (a === "--count") out.count = Math.max(1, parseInt(argv[++i], 10) || 1);
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--selftest") out.selftest = true;
    else if (a === "--help" || a === "-h") out.help = true;
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log(`Cách dùng:
  rithmic-tool [--count 1] [--dry-run] [--config config.json]
  rithmic-tool --selftest

  --count N     mở N lượt đăng ký liên tiếp, mỗi lượt khách tự xác minh
  --dry-run     chỉ điền form
  --selftest    kiểm tra Chrome và máy chủ license`);
    return;
  }

  if (opts.selftest) {
    await selftest(opts);
    return;
  }

  const cfg = JSON.parse(await fs.readFile(opts.config, "utf8"));
  const log = makeLog(true);

  const results = await runRegistration(cfg, opts, log);

  console.log("\n===== TỔNG KẾT =====");
  for (const r of results) console.log(`${r.status.padEnd(10)} ${r.email}  ${r.password}`);
  console.log("Đã lưu: accounts.json + accounts.csv");
}

const IS_ENTRY = !!process.pkg || (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);

if (IS_ENTRY) {
  main().catch(async (e) => {
    console.error("LỖI:", e.message);
    process.exit(1);
  });
}

export { runOne };
