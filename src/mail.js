import { ImapFlow } from "imapflow";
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

/* -------------------------------- IMAP ------------------------------- */

export async function createMailbox(cfg = {}, log = console.log) {
  if (cfg?.provider && String(cfg.provider).toLowerCase() !== "imap") {
    throw new Error("Chỉ hỗ trợ IMAP. Kiểm tra cấu hình mail.imap.");
  }

  const { address: imapAddress, user, pass, auth, ...options } = cfg?.imap || {};
  const credentials = auth || { user, pass };
  const address = cfg?.address || imapAddress || credentials.user;
  if (!options.host || !credentials.user || !(credentials.pass || credentials.accessToken)) {
    throw new Error("Chưa cấu hình máy chủ, tài khoản hoặc mật khẩu IMAP trong mail.imap.");
  }

  const client = new ImapFlow({ ...options, auth: credentials, logger: false });
  client.on("error", (error) => log(`  lỗi kết nối IMAP: ${error.message}`));
  try {
    await client.connect();
    await client.mailboxOpen("INBOX");
  } catch (error) {
    client.close();
    throw error;
  }

  return {
    address,
    async messages() {
      const out = [];
      for await (const m of client.fetch({ seen: false }, { uid: true, envelope: true, internalDate: true })) {
        out.push({
          id: m.uid,
          subject: m.envelope?.subject || "",
          from: m.envelope?.from?.[0]?.address || "",
          intro: "",
          ts: new Date(m.internalDate || Date.now()).getTime(),
        });
      }
      return out.sort((a, b) => b.ts - a.ts);
    },
    async body(id) {
      const m = await client.fetchOne(id, { source: true, envelope: true }, { uid: true }).catch(() => null);
      if (!m) return { subject: "", text: "", html: "" };
      const raw = m.source ? m.source.toString("utf8") : "";
      const html = raw;
      return { subject: m.envelope?.subject || "", text: stripHtml(raw), html };
    },
    async close() {
      await client.logout().catch(() => {});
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
          seen.add(m.id);
          const body = await mailbox.body(m.id);
          const text = `${body.subject}\n${body.text}`;
          if (/rithmic/i.test(text) || /rithmic/i.test(m.from) || /rithmic/i.test(m.subject)) {
            return { ...body, subject: body.subject || m.subject, link: extractLink(text) };
          }
          log(`  (bỏ qua mail không liên quan: ${m.subject})`);
        }
      }
    } catch (e) {
      log(`  lỗi đọc hộp thư: ${e.message}`);
    }

    if (tick % 6 === 0) log(`  ...vẫn chờ mail (${Math.round((Date.now() - t0) / 1000)}s)`);
    await delay(5000, undefined, { signal });
  }
  return null;
}
