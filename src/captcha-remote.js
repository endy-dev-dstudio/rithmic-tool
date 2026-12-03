/**
 * captcha-remote.js — gửi ảnh captcha lên server của bạn để giải.
 *
 * Client chỉ là "tay chân": chụp ảnh -> gửi -> nhận mã -> điền.
 * Thuật toán (xoá nét gạch, ngưỡng, voting, OCR) nằm trên server.
 * Bóc .exe cũng không thấy thuật toán, và server chính là license luôn:
 * không có token hợp lệ -> không giải được -> tool vô dụng.
 */

import { ensureToken, clearToken } from "./license.js";

const tidy = (s) => (s || "").replace(/[^a-z0-9]/gi, "").toLowerCase();

export function remoteConfigured(cfg = {}) {
  if (!cfg || !cfg.enabled || cfg.only === "off") return false;
  return !!(cfg.base || process.env.CAPTCHA_SERVICE_URL);
}

/**
 * Giải một ảnh qua server.
 * cfg: { base, key, timeoutMs, length }
 * trả { text, confidence, votes, ok, source: "remote" }
 */
export async function solveRemote(buf, cfg = {}) {
  const base = String(cfg.base || process.env.CAPTCHA_SERVICE_URL || "").replace(/\/+$/, "");
  if (!base) throw new Error("remote: thiếu base URL");

  const post = async (token) => {
    const res = await fetch(`${base}/solve`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ image: buf.toString("base64"), length: cfg.length ?? 5 }),
      signal: AbortSignal.timeout(cfg.timeoutMs || 25000),
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {}
    return { res, text, data };
  };

  let { res, text, data } = await post(await ensureToken({ ...cfg, base }));

  // Token trong máy có thể đã chết: server đổi LICENSE_SECRET, key bị revoke,
  // hoặc .license.json copy từ máy khác -> xin token mới rồi thử lại 1 lần.
  if (res.status === 401 || res.status === 403) {
    clearToken();
    ({ res, text, data } = await post(await ensureToken({ ...cfg, base })));
  }

  if (!res.ok) {
    throw new Error(`remote: HTTP ${res.status} ${data?.error || text.slice(0, 120)}`);
  }
  if (!data?.code) throw new Error("remote: server không trả mã");

  return {
    text: tidy(data.code),
    confidence: Math.round(data.confidence ?? 0),
    votes: data.votes ?? 0,
    ok: data.ok !== false,
    size: data.size || null,
    source: "remote",
  };
}
