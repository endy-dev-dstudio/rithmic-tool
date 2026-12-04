import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

const stripHtml = (html) =>
  (html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Lấy link xác nhận trong nội dung mail (ưu tiên link rithmic / confirm) */
export function extractLink(text) {
  const urls = (text || "").match(/https?:\/\/[^\s"'<>\)\]]+/g) || [];
  const clean = urls.map((u) => u.replace(/[.,;]+$/, ""));
  return (
    clean.find((u) => /confirm|verif|activ|validat|rithmic/i.test(u)) ||
    clean.find((u) => !/unsubscribe|privacy|facebook|twitter|linkedin|instagram/i.test(u)) ||
    null
  );
}

const mailApi = "https://api.mail.tm";

async function mailRequest(path, { headers, signal, ...options } = {}) {
  const timeout = AbortSignal.timeout(10000);
  const response = await fetch(mailApi + path, {
    ...options,
    headers: { accept: "application/ld+json", ...headers },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`Mail.tm trả lỗi HTTP ${response.status}.`);
  return response.json();
}

export async function createMailbox({ signal } = {}) {
  const domains = await mailRequest("/domains", { signal });
  const domain = domains["hydra:member"]?.find((item) => item.isActive && !item.isPrivate)?.domain;
  if (!domain) throw new Error("Mail.tm chưa có tên miền khả dụng.");

  const address = `r${randomBytes(10).toString("hex")}@${domain}`;
  const password = randomBytes(24).toString("base64url");
  const credentials = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, password }),
    signal,
  };
  await mailRequest("/accounts", credentials);
  const { token } = await mailRequest("/token", credentials);
  if (!token) throw new Error("Mail.tm chưa cấp quyền đọc hộp thư.");
  const auth = { headers: { authorization: `Bearer ${token}` }, signal };

  return {
    address,
    async messages() {
      const list = await mailRequest("/messages", auth);
      return (list["hydra:member"] || []).map((message) => ({
        id: message.id,
        subject: message.subject || "",
        from: message.from?.address || "",
        ts: Date.parse(message.createdAt) || 0,
      }));
    },
    async body(id) {
      const message = await mailRequest(`/messages/${encodeURIComponent(id)}`, auth);
      const html = Array.isArray(message.html) ? message.html.join("\n") : message.html || "";
      return { subject: message.subject || "", text: `${message.text || ""}\n${stripHtml(html)}`.trim(), html };
    },
  };
}

/**
 * Chờ mail mới kể từ `since`. Trả về { subject, text, html } hoặc null.
 */
export async function waitForMail(mailbox, { since = Date.now(), timeoutMs = 300000, log = console.log, signal } = {}) {
  const t0 = Date.now();
  const seen = new Set();
  let tick = 0;

  while (Date.now() - t0 < timeoutMs) {
    signal?.throwIfAborted();
    tick++;
    try {
      const list = await mailbox.messages();
      const fresh = list
        .filter((m) => !seen.has(m.id) && m.ts >= since - 120000)
        .sort((a, b) => a.ts - b.ts);

      if (fresh.length) {
        for (const m of fresh) {
          const body = await mailbox.body(m.id);
          seen.add(m.id);
          const text = `${body.subject}\n${body.text}`;
          if (/rithmic/i.test(text) || /rithmic/i.test(m.from) || /rithmic/i.test(m.subject)) {
            const hrefs = [...(body.html || "").matchAll(/\bhref\s*=\s*["'](https?:\/\/[^"']+)["']/gi)]
              .map((match) => match[1].replace(/&amp;/gi, "&"));
            return { ...body, subject: body.subject || m.subject, link: extractLink([text, ...hrefs].join("\n")) };
          }
          log(`  (bỏ qua mail không liên quan: ${m.subject})`);
        }
      }
    } catch (e) {
      signal?.throwIfAborted();
      log(`  lỗi đọc hộp thư: ${e.message}`);
    }

    if (tick % 6 === 0) log(`  ...vẫn chờ mail (${Math.round((Date.now() - t0) / 1000)}s)`);
    await delay(5000, undefined, { signal });
  }
  return null;
}
