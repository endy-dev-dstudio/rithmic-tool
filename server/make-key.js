#!/usr/bin/env node
/**
 * make-key.js — quản lý license key (chạy trên server / máy bạn, không phát cho khách).
 *
 *   node server/make-key.js "khách A - 3 tháng"        tạo key mới
 *   node server/make-key.js --list                    xem tất cả key
 *   node server/make-key.js --revoke ZK-XXXX-...      khoá key
 *   node server/make-key.js --unrevoke ZK-XXXX-...    mở lại
 *   node server/make-key.js --expire ZK-... 90        hết hạn sau 90 ngày
 *   node server/make-key.js --reset-machine ZK-...    bỏ gắn máy (khách đổi máy)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const KEYS_FILE = process.env.KEYS_FILE || path.join(ROOT, "keys.json");
const BIND_FILE = path.join(ROOT, "bindings.json");

const readJson = (f, d) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return d;
  }
};
const writeJson = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 2));

function load() {
  const raw = readJson(KEYS_FILE, { keys: {} });
  return raw.keys ? raw : { keys: raw };
}
const save = (db) => writeJson(KEYS_FILE, db);

/** ZK-XXXX-XXXX-XXXX — dễ đọc qua điện thoại, không ký tự dễ nhầm */
function newKey() {
  const alphabet = "ACDEFGHJKLMNPQRSTUVWXYZ23456789";
  const block = () =>
    Array.from({ length: 4 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
  return `ZK-${block()}-${block()}-${block()}`;
}

const args = process.argv.slice(2);
const db = load();

if (!args.length || args[0] === "--help" || args[0] === "-h") {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]);
  process.exit(0);
}

if (args[0] === "--list") {
  const rows = Object.entries(db.keys);
  if (!rows.length) {
    console.log("(chưa có key nào — tạo bằng: node server/make-key.js \"khách A\")");
    process.exit(0);
  }
  for (const [k, v] of rows) {
    const state = v.active === false ? "KHOÁ" : v.expires && new Date(v.expires) < new Date() ? "HẾT HẠN" : "OK";
    console.log(`${k}  ${state.padEnd(8)}  ${(v.note || "").padEnd(28)}  tạo ${v.createdAt || "?"}`);
  }
  process.exit(0);
}

if (args[0] === "--revoke" || args[0] === "--unrevoke") {
  const k = args[1];
  if (!db.keys[k]) {
    console.error("không thấy key:", k);
    process.exit(1);
  }
  db.keys[k].active = args[0] === "--unrevoke";
  save(db);
  console.log(`${args[0] === "--revoke" ? "Đã khoá" : "Đã mở"} ${k}`);
  process.exit(0);
}

if (args[0] === "--expire") {
  const [, k, days] = args;
  if (!db.keys[k]) {
    console.error("không thấy key:", k);
    process.exit(1);
  }
  db.keys[k].expires = new Date(Date.now() + Number(days) * 86400000).toISOString();
  save(db);
  console.log(`Key ${k} hết hạn: ${db.keys[k].expires}`);
  process.exit(0);
}

if (args[0] === "--reset-machine") {
  const k = args[1];
  const bindings = readJson(BIND_FILE, {});
  if (!bindings[k]) {
    console.log("Key này chưa gắn máy nào.");
    process.exit(0);
  }
  delete bindings[k];
  writeJson(BIND_FILE, bindings);
  console.log(`Đã bỏ gắn máy cho ${k} — khách kích hoạt lại được trên máy mới.`);
  process.exit(0);
}

// tạo key mới
const note = args.join(" ");
const key = newKey();
db.keys[key] = { note, active: true, createdAt: new Date().toISOString(), expires: null };
save(db);

console.log(`Đã tạo key:  ${key}`);
console.log(`Ghi chú:     ${note}`);
console.log(`Đưa key này vào config.json của khách:  "remote": { "key": "${key}" }`);
console.log(`Hoặc đặt biến môi trường:               LICENSE_KEY=${key}`);
