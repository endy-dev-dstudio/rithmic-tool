import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

const initial = {
  licenseBase: "",
  imapHost: "imap.gmail.com",
  imapPort: "993",
  imapUser: "",
  address: "",
  firstName: "",
  lastName: "",
  phone: "",
  street: "",
  city: "",
  state: "",
  zip: "",
  country: "VN",
};
const secrets = ["licenseKey", "imapPassword"];

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export function createSettings(directory, encryption) {
  const file = path.join(directory, "settings.json");

  function publicSettings(stored) {
    const result = { ...initial, ...stored.fields };
    for (const field of secrets) result[field + "Set"] = Boolean(stored.vault?.[field]);
    return result;
  }

  async function read() {
    return publicSettings(await readJson(file, {}));
  }

  async function save(input) {
    const stored = await readJson(file, {});
    const fields = Object.fromEntries(Object.keys(initial).map((key) => [key, String(input[key] ?? "").trim()]));
    const server = new URL(fields.licenseBase);
    if (server.protocol !== "https:" || server.username || server.password || server.search || server.hash) {
      throw new Error("Nhập địa chỉ HTTPS của máy chủ license.");
    }
    if (!/^[\w.-]+$/.test(fields.imapHost) || !/^\d+$/.test(fields.imapPort) ||
        Number(fields.imapPort) < 1 || Number(fields.imapPort) > 65535 || !fields.imapUser) {
      throw new Error("Kiểm tra máy chủ, cổng và tên đăng nhập IMAP.");
    }

    const vault = { ...stored.vault };
    for (const field of secrets) {
      const value = String(input[field] ?? "").trim();
      if (!value) continue;
      if (!encryption.isEncryptionAvailable()) throw new Error("Hệ điều hành chưa hỗ trợ lưu thông tin đăng nhập an toàn.");
      vault[field] = encryption.encryptString(value).toString("base64");
    }

    await fs.mkdir(directory, { recursive: true });
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temp, JSON.stringify({ fields, vault }, null, 2), { mode: 0o600 });
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
    return publicSettings({ fields, vault });
  }

  async function registrationConfig() {
    const stored = await readJson(file, {});
    const fields = publicSettings(stored);
    const secret = (name) => stored.vault?.[name] ?
      encryption.decryptString(Buffer.from(stored.vault[name], "base64")) : "";
    const key = secret("licenseKey");
    const pass = secret("imapPassword");
    if (!fields.licenseBase || !fields.imapUser || !key || !pass) {
      throw new Error("Điền địa chỉ server, license key và thông tin IMAP trong mục Cấu hình.");
    }
    const { firstName, lastName, phone, street, city, state, zip, country } = fields;
    if (![firstName, lastName, phone, street, city, zip].every(Boolean)) {
      throw new Error("Điền đầy đủ hồ sơ đăng ký trong mục Cấu hình.");
    }
    return {
      license: { base: fields.licenseBase, key },
      mail: {
        address: fields.address,
        imap: { host: fields.imapHost, port: Number(fields.imapPort), secure: true, user: fields.imapUser, pass },
      },
      profile: { firstName, lastName, phone, street, city, state, zip },
      country,
    };
  }

  return { read, save, registrationConfig };
}
