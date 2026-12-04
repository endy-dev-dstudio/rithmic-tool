import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const DAY = 86_400_000;
const hashKey = (key) => crypto.createHash("sha256").update(key).digest("hex");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export function createLicenseStore(file, legacyKeys, legacyBindings) {
  let data = readJson(file, null);
  if (!data) {
    const keys = readJson(legacyKeys, {});
    const bindings = readJson(legacyBindings, {});
    data = { defaults: { days: 30, devices: 1 }, licenses: {} };
    for (const [key, record] of Object.entries(keys.keys ?? keys)) {
      const digest = hashKey(key);
      const devices = bindings[key] ? [{ id: bindings[key], lastSeenAt: null }] : [];
      data.licenses[digest] = {
        customer: record.note || "Khách đã có",
        label: key.slice(-8), active: record.active !== false,
        expiresAt: record.expires || null, maxDevices: 1, devices,
      };
    }
  }

  function update(change) {
    const next = structuredClone(data);
    const result = change(next);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600, flag: "wx" });
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    data = next;
    return result;
  }

  function check(key, machine) {
    const digest = hashKey(key);
    const record = data.licenses[digest];
    const now = Date.now();
    if (!record?.active) return { error: "License không hợp lệ hoặc đã khóa." };
    if (record.expiresAt && Date.parse(record.expiresAt) <= now) return { error: "License đã hết hạn." };
    const device = record.devices.find((item) => item.id === machine);
    if (!device && record.devices.length >= record.maxDevices) return { error: "License đã đủ số máy." };
    const result = { ok: true, expiresAt: record.expiresAt };
    if (device?.lastSeenAt && now - Date.parse(device.lastSeenAt) < 30_000) return result;
    return update((next) => {
      const devices = next.licenses[digest].devices;
      const seenAt = new Date(now).toISOString();
      if (device) devices.find((item) => item.id === machine).lastSeenAt = seenAt;
      else devices.push({ id: machine, lastSeenAt: seenAt });
      return result;
    });
  }

  function issue(customer) {
    const { days, devices } = data.defaults;
    const key = crypto.randomBytes(24).toString("base64url");
    const digest = hashKey(key);
    const expiresAt = new Date(Date.now() + days * DAY).toISOString();
    update((next) => {
      next.licenses[digest] = { customer, label: key.slice(-8), active: true, expiresAt, maxDevices: devices, devices: [] };
    });
    return { key, expiresAt, id: digest.slice(0, 12) };
  }

  function edit(id, action, days) {
    if (!/^[a-f0-9]{12}$/.test(id)) return false;
    const digest = Object.keys(data.licenses).find((key) => key.startsWith(id));
    if (!digest) return false;
    update((next) => {
      const record = next.licenses[digest];
      if (action === "lock") record.active = false;
      if (action === "unlock") record.active = true;
      if (action === "reset") record.devices = [];
      if (action === "extend") {
        const start = Math.max(Date.now(), Date.parse(record.expiresAt || "") || 0);
        record.expiresAt = new Date(start + days * DAY).toISOString();
      }
    });
    return true;
  }

  function list() {
    return Object.entries(structuredClone(data.licenses)).map(([digest, record]) => ({
      ...record, id: digest.slice(0, 12),
    }));
  }

  return {
    check, issue, edit, list,
    defaults: () => ({ ...data.defaults }),
    configure: (days, devices) => update((next) => { next.defaults = { days, devices }; }),
  };
}
