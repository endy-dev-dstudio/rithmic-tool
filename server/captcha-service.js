#!/usr/bin/env node
/**
 * captcha-service.js — server giải captcha + cấp license cho tool client.
 *
 * Không dùng Express (chỉ node:http) để chạy nhẹ trên VPS 512MB và dễ đóng gói.
 *
 * ============================ BIẾN MÔI TRƯỜNG ============================
 *   PORT=8787                cổng lắng nghe
 *   HOST=0.0.0.0             địa chỉ bind
 *   LICENSE_SECRET=<random>  khoá ký token — BẮT BUỘC, đổi thành chuỗi random dài
 *   TOKEN_TTL_HOURS=12       token sống bao lâu
 *   KEYS_FILE=./keys.json    file chứa license key (xem make-key.js)
 *   BIND_MACHINE=1           1 = mỗi key chỉ chạy trên 1 máy (mặc định)
 *   RATE_PER_MIN=60          số lần /solve mỗi key mỗi phút
 *   OCR_CONCURRENCY=1        số ảnh OCR song song (VPS 512MB để 1)
 *
 * ================================ API ===================================
 *   GET  /health
 *   POST /license   { machineId, key }        -> { token, exp }
 *   POST /solve     { image: base64 }         -> { code, confidence, votes, ok }
 *        header: Authorization: Bearer <token>
 *   POST /solve/batch { images: [base64] }    -> { results: [...] }
 *
 * Chạy:  LICENSE_SECRET=... node server/captcha-service.js
 */

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ocrBuffer } from "../src/captcha.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const SECRET = process.env.LICENSE_SECRET || "";
const TTL_H = Number(process.env.TOKEN_TTL_HOURS || 12);
const KEYS_FILE = process.env.KEYS_FILE || path.join(ROOT, "keys.json");
const BIND_FILE = path.join(ROOT, "bindings.json");
const BIND_MACHINE = process.env.BIND_MACHINE !== "0";
const RATE_PER_MIN = Number(process.env.RATE_PER_MIN || 60);
const MAX_BODY = 4 * 1024 * 1024; // 4MB / request

if (!SECRET || SECRET.length < 16) {
  console.error("[service] Thiếu LICENSE_SECRET (>=16 ký tự). Ví dụ:");
  console.error('  LICENSE_SECRET="' + crypto.randomBytes(32).toString("hex") + '" node server/captcha-service.js');
  process.exit(1);
}

/* ------------------------------- store ------------------------------- */

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}

function loadKeys() {
  // keys.json: { "ZK-XXXX-...": { note, active, createdAt, expires } }
  const fromFile = readJson(KEYS_FILE, null);
  if (fromFile && typeof fromFile === "object") return fromFile.keys || fromFile;

  // fallback: LICENSE_KEYS="key1,key2"
  const env = (process.env.LICENSE_KEYS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const out = {};
  for (const k of env) out[k] = { note: "env", active: true, createdAt: new Date().toISOString() };
  return out;
}

/* ------------------------------- token ------------------------------- */

const b64u = (buf) => Buffer.from(buf).toString("base64url");

function signToken(payload) {
  const body = b64u(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) throw httpError(401, "token sai định dạng");

  const good = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpError(401, "token không hợp lệ");

  let p;
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw httpError(401, "token hỏng");
  }
  if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) throw httpError(401, "token hết hạn");
  return p;
}

/* ----------------------------- rate limit ---------------------------- */

const hits = new Map(); // keyId -> { count, reset }

function rateOk(id) {
  const now = Date.now();
  const rec = hits.get(id);
  if (!rec || now > rec.reset) {
    hits.set(id, { count: 1, reset: now + 60_000 });
    return true;
  }
  rec.count++;
  return rec.count <= RATE_PER_MIN;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
}, 60_000).unref();

/* ------------------------------- helpers ----------------------------- */

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(httpError(413, "ảnh quá lớn (giới hạn 4MB)"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(httpError(400, "JSON không hợp lệ"));
      }
    });
    req.on("error", reject);
  });
}

const log = (...a) => console.log(new Date().toISOString(), ...a);

/* --------------------------- OCR queue (1) --------------------------- */

let chain = Promise.resolve();
const CONCURRENCY = Math.max(1, Number(process.env.OCR_CONCURRENCY || 1));
let running = 0;
const waiting = [];

function enqueue(fn) {
  return new Promise((resolve, reject) => {
    const task = async () => {
      running++;
      try {
        resolve(await fn());
      } catch (e) {
        reject(e);
      } finally {
        running--;
        const next = waiting.shift();
        if (next) next();
      }
    };
    if (running < CONCURRENCY) task();
    else waiting.push(task);
  });
}

/* ------------------------------- routes ------------------------------ */

async function handleLicense(req, res) {
  const { machineId, key } = await readBody(req);
  if (!machineId || !key) throw httpError(400, "thiếu machineId hoặc key");

  const keys = loadKeys();
  const rec = keys[key];
  if (!rec) throw httpError(403, "key không tồn tại");
  if (rec.active === false) throw httpError(403, "key đã bị khoá");
  if (rec.expires && new Date(rec.expires).getTime() < Date.now()) throw httpError(403, "key hết hạn");

  // gắn key với 1 máy
  if (BIND_MACHINE) {
    const bindings = readJson(BIND_FILE, {});
    const bound = bindings[key];
    if (bound && bound !== machineId) {
      throw httpError(403, "key này đã kích hoạt trên máy khác");
    }
    if (!bound) {
      bindings[key] = machineId;
      writeJson(BIND_FILE, bindings);
      log(`[license] gắn key ${key.slice(0, 10)}… -> máy ${machineId.slice(0, 8)}…`);
    }
  }

  const exp = Math.floor(Date.now() / 1000) + TTL_H * 3600;
  const token = signToken({ m: machineId, k: key.slice(-8), exp });
  log(`[license] cấp token cho máy ${machineId.slice(0, 8)}… (${TTL_H}h)`);
  send(res, 200, { token, exp, ttlHours: TTL_H });
}

function auth(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) throw httpError(401, "thiếu Authorization: Bearer <token>");
  return verifyToken(token);
}

async function solveOne(b64, tokenPayload, length = 5) {
  if (!b64 || typeof b64 !== "string") throw httpError(400, "thiếu image (base64)");
  if (!rateOk(tokenPayload.k)) throw httpError(429, "quá nhiều request, thử lại sau 1 phút");

  const buf = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ""), "base64");
  if (buf.length < 200) throw httpError(400, "ảnh rỗng / quá nhỏ");

  const t0 = Date.now();
  const r = await enqueue(() => ocrBuffer(buf, { length: length || 5, pattern: /^[a-z0-9]{5}$/ }));
  const ms = Date.now() - t0;
  log(`[solve] key …${tokenPayload.k} -> ${r.text || "?"} conf=${r.confidence} ${ms}ms`);
  return { code: r.text, confidence: r.confidence, votes: r.votes, ok: r.ok, ms };
}

async function handleSolve(req, res) {
  const payload = auth(req);
  const { image, length } = await readBody(req);
  send(res, 200, await solveOne(image, payload, length));
}

async function handleBatch(req, res) {
  const payload = auth(req);
  const { images, length } = await readBody(req);
  if (!Array.isArray(images) || !images.length) throw httpError(400, "thiếu images[]");
  if (images.length > 10) throw httpError(400, "tối đa 10 ảnh / lần");

  const results = [];
  for (const img of images) {
    try {
      results.push(await solveOne(img, payload, length));
    } catch (e) {
      results.push({ code: null, ok: false, error: e.message });
    }
  }
  send(res, 200, { results });
}

/* -------------------------------- serve ------------------------------ */

const started = Date.now();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const route = `${req.method} ${url.pathname}`;

  try {
    if (route === "GET /health") {
      return send(res, 200, {
        ok: true,
        service: "rithmic-captcha-service",
        version: "1.0.0",
        uptime: Math.round((Date.now() - started) / 1000),
      });
    }
    if (route === "POST /license") return await handleLicense(req, res);
    if (route === "POST /solve") return await handleSolve(req, res);
    if (route === "POST /solve/batch") return await handleBatch(req, res);

    send(res, 404, { error: "không có route này" });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error("[service] lỗi:", e);
    if (!res.headersSent) send(res, status, { error: e.message || "lỗi server" });
  }
});

server.listen(PORT, HOST, () => {
  log(`[service] nghe ${HOST}:${PORT} | TTL ${TTL_H}h | bind máy: ${BIND_MACHINE ? "có" : "không"} | keys: ${KEYS_FILE}`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    log("[service] tắt…");
    server.close(() => process.exit(0));
  });
}
