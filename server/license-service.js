import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLicenseStore } from "./license-store.js";
import { pollTelegram } from "./telegram-admin.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const { TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_IDS } = process.env;
const admins = new Set((TELEGRAM_ADMIN_IDS || "").split(",").map((id) => id.trim()).filter((id) => /^[1-9]\d*$/.test(id)));
if (Boolean(TELEGRAM_BOT_TOKEN) !== Boolean(admins.size)) {
  throw new Error("Cần cấu hình cả TELEGRAM_BOT_TOKEN và TELEGRAM_ADMIN_IDS.");
}

const store = createLicenseStore(
  process.env.LICENSE_DATA_FILE || path.join(root, "license-data.json"),
  process.env.KEYS_FILE || path.join(root, "keys.json"),
  path.join(root, "bindings.json"),
);

function reply(res, code, body) {
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 2048) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") return reply(res, 200, { ok: true });
  if (req.method !== "POST" || req.url !== "/license/check") return reply(res, 404, { error: "Không tìm thấy đường dẫn." });
  try {
    const body = await readBody(req);
    const { key, machineId } = body || {};
    if (typeof key !== "string" || !/^[A-Za-z0-9_-]{12,128}$/.test(key) ||
        typeof machineId !== "string" || !/^[a-f0-9]{32}$/.test(machineId)) {
      return reply(res, 400, { error: "Key hoặc mã thiết bị không hợp lệ." });
    }
    const result = store.check(key, machineId);
    reply(res, result.ok ? 200 : 403, result);
  } catch {
    console.error("Không thể xử lý lượt kiểm tra license.");
    if (!res.headersSent && !res.destroyed) reply(res, 500, { error: "Lỗi máy chủ license." });
  }
});

const stop = new AbortController();
server.listen(Number(process.env.PORT || 8787), process.env.HOST || "127.0.0.1", () => {
  console.log("Máy chủ license đang chạy.", server.address());
  if (TELEGRAM_BOT_TOKEN) void pollTelegram({ token: TELEGRAM_BOT_TOKEN, adminIds: admins, store, signal: stop.signal });
});
for (const event of ["SIGINT", "SIGTERM"]) {
  process.once(event, () => {
    stop.abort();
    server.close();
  });
}
