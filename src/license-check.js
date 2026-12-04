import { machineId } from "./license.js";

export function licenseUrl(cfg = {}) {
  const server = new URL(process.env.LICENSE_SERVER_URL || cfg.base || "https://license.example.invalid");
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(server.hostname);
  const secure = server.protocol === "https:" || (local && server.protocol === "http:");
  if (!secure || server.username || server.password || server.search || server.hash || server.hostname === "license.example.invalid") {
    throw new Error("Cấu hình URL HTTPS của máy chủ license trong license.base hoặc LICENSE_SERVER_URL.");
  }
  return server.href.replace(/\/+$/, "");
}

export async function checkLicense(cfg = {}, signal) {
  const key = process.env.LICENSE_KEY || cfg.key;
  if (!key) throw new Error("Chưa nhập license key trong license.key hoặc LICENSE_KEY.");
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch(`${licenseUrl(cfg)}/license/check`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key, machineId: machineId() }),
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) throw new Error(result?.error || `Không kiểm tra được license (HTTP ${response.status}).`);
}
