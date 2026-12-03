/**
 * license.js — gắn máy + token ngắn hạn cho tool client.
 *
 * Luồng:
 *   1. Tính machineId từ phần cứng (hostname + CPU + MAC + platform)
 *   2. Có token còn hạn (> 5 phút) trong .license.json -> dùng luôn
 *   3. Hết hạn / chưa có -> POST /license { machineId, key } lấy token mới (TTL 12h)
 *   4. Server giữ token đó, mọi request /solve phải kèm Authorization: Bearer
 *
 * Token KHÔNG chứa thuật toán gì — chỉ là chữ ký HMAC của server.
 * Copy .license.json sang máy khác -> machineId khác -> server trả 403.
 */

import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

/* --------------------------- nơi lưu token --------------------------- */

/** Khi đóng gói bằng pkg: lưu cạnh file .exe. Khi chạy source: lưu ở gốc project. */
const IS_PKG = typeof process.pkg !== "undefined";

function appDir() {
  if (IS_PKG) return path.dirname(process.execPath);
  // src/license.js -> ..
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

const TOKEN_FILE = path.join(appDir(), ".license.json");

/* ----------------------------- machine id ---------------------------- */

let cachedMachineId = null;

/**
 * Hash các đặc điểm phần cứng. Không lấy gì nhạy cảm, chỉ để phân biệt máy.
 * Đổi RAM/ổ cứng không ảnh hưởng; đổi mainboard/CPU/MAC thì đổi ID.
 */
export function machineId() {
  if (cachedMachineId) return cachedMachineId;

  const macs = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n && !n.internal && n.mac && n.mac !== "00:00:00:00:00:00") macs.push(n.mac);
    }
  }
  macs.sort();

  const parts = [
    os.hostname(),
    process.platform,
    process.arch,
    (os.cpus()[0] || {}).model || "",
    macs.slice(0, 2).join(","),
  ];

  cachedMachineId = crypto.createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
  return cachedMachineId;
}

/* ------------------------------- token ------------------------------- */

function readToken() {
  try {
    return JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8"));
  } catch {
    return null;
  }
}

function writeToken(obj) {
  try {
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(obj, null, 2), { mode: 0o600 });
  } catch {
    // máy không cho ghi (thư mục read-only) -> vẫn chạy bằng token trong RAM
  }
}

/** Đọc exp của token (không verify — server mới verify chữ ký) */
function tokenExp(token) {
  try {
    const body = String(token).split(".")[0];
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return p.exp || 0;
  } catch {
    return 0;
  }
}

const baseUrl = (cfg = {}) =>
  String(cfg.base || process.env.CAPTCHA_SERVICE_URL || "").replace(/\/+$/, "");

/**
 * Lấy token còn hạn. Tự activate nếu chưa có / sắp hết hạn.
 * cfg: { base, key, machineId?, timeoutMs? }
 */
export async function ensureToken(cfg = {}) {
  const base = baseUrl(cfg);
  if (!base) throw new Error("chưa cấu hình remote.base (URL server)");

  const mid = cfg.machineId || machineId();
  const now = Math.floor(Date.now() / 1000);

  // token còn hơn 5 phút thì dùng lại
  const cached = readToken();
  if (cached && cached.token && cached.machine === mid && tokenExp(cached.token) - now > 300) {
    return cached.token;
  }

  const key = cfg.key || process.env.LICENSE_KEY || "";
  if (!key) throw new Error("chưa có license key (config.remote.key hoặc LICENSE_KEY)");

  const res = await fetch(`${base}/license`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ machineId: mid, key }),
    signal: AbortSignal.timeout(cfg.timeoutMs || 15000),
  });

  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}

  if (!res.ok || !data?.token) {
    const reason = data?.error || `HTTP ${res.status}`;
    throw new Error(`kích hoạt license thất bại: ${reason}`);
  }

  writeToken({ token: data.token, exp: data.exp, machine: mid, savedAt: new Date().toISOString() });
  return data.token;
}

/** Xoá token trên máy (đổi sang key khác thì gọi cái này) */
export function clearToken() {
  try {
    fs.unlinkSync(TOKEN_FILE);
  } catch {}
}

export const LICENSE_FILE = TOKEN_FILE;
