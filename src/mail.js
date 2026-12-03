import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


const jsonFetch = async (url, opts = {}) => {
  const r = await fetch(url, opts);
  const raw = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} — ${raw.slice(0, 120) || "body rỗng"}`);
  if (!raw) throw new Error("response rỗng");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`JSON không hợp lệ: ${raw.slice(0, 120)}`);
  }
};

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

/* ------------------------------ mail.tm ------------------------------ */

async function createMailTm() {
  const dom = await jsonFetch("https://api.mail.tm/domains");
  const domain = dom?.["hydra:member"]?.[0]?.domain;
  if (!domain) throw new Error("mail.tm không trả về domain");

  const user = "zk" + Math.random().toString(36).slice(2, 10);
  const address = `${user}@${domain}`;
  const password = "Zk" + Math.random().toString(36).slice(2, 12) + "!9a";

  await jsonFetch("https://api.mail.tm/accounts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, password }),
  });

  const tok = await jsonFetch("https://api.mail.tm/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ address, password }),
  });
  const token = tok.token;

  const auth = { authorization: `Bearer ${token}` };

  return {
    address,
    provider: "mailtm",
    note: "hộp thư tạm — Rithmic có thể chặn domain dạng này",
    async messages() {
      const list = await jsonFetch("https://api.mail.tm/messages", { headers: auth });
      return (list?.["hydra:member"] || []).map((m) => ({
        id: m.id,
        subject: m.subject || "",
        from: m.from?.address || "",
        intro: m.intro || "",
        ts: Date.parse(m.createdAt) || 0,
      }));
    },
    async body(id) {
      const m = await jsonFetch(`https://api.mail.tm/messages/${id}`, { headers: auth });
      const html = Array.isArray(m.html) ? m.html.join("\n") : m.html || "";
      return { subject: m.subject || "", text: `${m.text || ""}\n${stripHtml(html)}`.trim(), html };
    },
  };
}

/* --------------------------- guerrillamail --------------------------- */

async function createGuerrilla() {
  const r = await jsonFetch("https://api.guerrillamail.com/ajax.php?f=get_email_address&lang=en");
  const { email_addr, sid_token } = r || {};
  if (!email_addr) throw new Error("guerrillamail không tạo được hộp thư");

  const api = (qs) => `https://api.guerrillamail.com/ajax.php?${qs}&sid_token=${encodeURIComponent(sid_token)}`;

  return {
    address: email_addr,
    provider: "guerrilla",
    note: "hộp thư tạm — Rithmic có thể chặn domain dạng này",
    async messages() {
      const list = await jsonFetch(api("f=check_email&seq=0"));
      return (list?.list || []).map((m) => ({
        id: m.mail_id,
        subject: m.mail_subject || "",
        from: m.mail_from || "",
        intro: m.mail_excerpt || "",
        ts: (Number(m.mail_timestamp) || 0) * 1000,
      }));
    },
    async body(id) {
      const m = await jsonFetch(api(`f=fetch_email&email_id=${encodeURIComponent(id)}`));
      const html = m.mail_body || "";
      return { subject: m.mail_subject || "", text: stripHtml(html), html };
    },
  };
}

/* -------------------------------- IMAP ------------------------------- */

async function createImap(cfg) {
  let ImapFlow;
  try {
    ({ ImapFlow } = await import("imapflow"));
  } catch {
    throw new Error("Provider imap cần gói imapflow. Chạy: npm i imapflow");
  }
  const client = new ImapFlow({ ...cfg, logger: false });
  await client.connect();
  await client.mailboxOpen("INBOX");

  const address = cfg.address || cfg.user;

  return {
    address,
    provider: "imap",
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
      const m = await client.fetchOne(id, { source: true, envelope: true }, {}).catch(() => null);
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

/* ------------------------------- manual ------------------------------ */

async function createManual(cfg) {
  return {
    address: cfg.address,
    provider: "manual",
    note: "nhập tay: script sẽ dừng lại chờ bạn dán nội dung/link từ email",
    async messages() {
      return [];
    },
    async body() {
      return { subject: "", text: "", html: "" };
    },
  };
}

/* -------------------------------- API -------------------------------- */

export async function createMailbox(cfg = {}, log = console.log) {
  const provider = (cfg.provider || "auto").toLowerCase();

  if (provider === "imap") return createImap(cfg.imap || {});
  if (provider === "manual") return createManual(cfg);
  if (provider === "guerrilla" || provider === "guerrillamail") return createGuerrilla();
  if (provider === "mailtm") return createMailTm();

  // auto: thử mail.tm trước (API sạch nhất), hỏng/429 thì sang guerrillamail
  try {
    return await createMailTm();
  } catch (e) {
    log(`  (hộp thư mail.tm không dùng được: ${e.message} — chuyển sang guerrillamail)`);
    return createGuerrilla();
  }
}

/**
 * Chờ mail mới kể từ `since`. Trả về { subject, text, html } hoặc null.
 */
export async function waitForMail(mailbox, { since = Date.now(), timeoutMs = 300000, log = console.log } = {}) {
  if (mailbox.provider === "manual") {
    const rl = readline.createInterface({ input: stdin, output: stdout });
    log("→ Mở hộp thư của bạn, dán link xác nhận (hoặc toàn bộ nội dung mail) rồi Enter:");
    const answer = (await rl.question("> ")).trim();
    rl.close();
    if (!answer) return null;
    return { subject: "", text: answer, html: answer, link: extractLink(answer) };
  }

  const t0 = Date.now();
  const seen = new Set();
  let tick = 0;

  while (Date.now() - t0 < timeoutMs) {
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
    await sleep(5000);
  }
  return null;
}
