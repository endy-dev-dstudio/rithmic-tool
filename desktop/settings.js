import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export function createSettings(directory, encryption, licenseServer) {
  const file = path.join(directory, "settings.json");

  function publicSettings(stored) {
    return { licenseKeySet: Boolean(stored.vault?.licenseKey) };
  }

  async function read() {
    return publicSettings(await readJson(file, {}));
  }

  async function save(input) {
    const stored = await readJson(file, {});
    const key = String(input.licenseKey ?? "").trim();
    if (!key) return publicSettings(stored);
    if (!encryption.isEncryptionAvailable()) throw new Error("Hệ điều hành chưa hỗ trợ lưu license key an toàn.");
    const vault = { ...stored.vault, licenseKey: encryption.encryptString(key).toString("base64") };
    const next = { ...stored, vault };

    await fs.mkdir(directory, { recursive: true });
    const temp = path.join(directory, "settings-" + randomUUID() + ".tmp");
    try {
      await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }

    return publicSettings(next);
  }

  async function licenseConfig() {
    const stored = await readJson(file, {});
    const encrypted = stored.vault?.licenseKey;
    if (!encrypted) throw new Error("Nhập license key trong Cài đặt.");
    const key = encryption.decryptString(Buffer.from(encrypted, "base64"));
    return { base: licenseServer, key, fixed: true };
  }

  return { read, save, licenseConfig };
}
