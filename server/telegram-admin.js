import { setTimeout as delay } from "node:timers/promises";

const HELP = [
  "/issue Tên khách", "/list [trang]", "/active [trang]", "/show MÃ",
  "/extend MÃ SỐ_NGÀY", "/lock MÃ CONFIRM", "/unlock MÃ",
  "/reset MÃ CONFIRM", "/config [SỐ_NGÀY SỐ_MÁY]",
].join("\n");

const integer = (value, max) => /^\d+$/.test(value || "") && Number(value) >= 1 && Number(value) <= max;
const time = (value) => value ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "chưa có";
const recentlySeen = (record) => record.devices.some((item) => item.lastSeenAt && Date.now() - Date.parse(item.lastSeenAt) < 600_000);

function summary(record) {
  const state = !record.active ? "đã khóa" : record.expiresAt && Date.parse(record.expiresAt) <= Date.now() ? "hết hạn" : "còn hiệu lực";
  return `${record.id} · ${record.customer} · ${state} · ${record.devices.length}/${record.maxDevices} máy`;
}

export function handleTelegramMessage(message, adminIds, store) {
  if (message?.chat?.type !== "private" || !adminIds.has(String(message.from?.id))) return null;
  const [command, ...args] = (message.text ?? "").trim().split(/\s+/);
  const [id, value] = args;
  switch (command.split("@")[0]) {
    case "/start":
    case "/help":
      return HELP;
    case "/issue": {
      const customer = args.join(" ");
      if (!customer || customer.length > 100) return "Dùng /issue Tên khách (tối đa 100 ký tự).";
      const result = store.issue(customer);
      return `Mã quản trị ${result.id}\nKey ${result.key}\nHết hạn ${time(result.expiresAt)}\nLưu key để gửi riêng cho khách. Bot chỉ hiển thị key khi cấp.`;
    }
    case "/list":
    case "/active": {
      if (id && !integer(id, 1e6)) return "Số trang phải là số nguyên dương.";
      const page = Number(id || 1);
      const rows = store.list().filter((record) => command.startsWith("/list") || recentlySeen(record));
      const start = (page - 1) * 15;
      return rows.slice(start, start + 15).map(summary).join("\n") || "Trang này chưa có khách.";
    }
    case "/show": {
      const record = store.list().find((item) => item.id === id);
      if (!record) return "Không tìm thấy mã quản trị.";
      const devices = record.devices.map((item) => `${item.id.slice(0, 8)}… · ${time(item.lastSeenAt)}`).join("\n");
      return `${summary(record)}\nHết hạn ${record.expiresAt ? time(record.expiresAt) : "không đặt hạn"}\nLần kết nối theo máy\n${devices || "Chưa kích hoạt"}`;
    }
    case "/lock":
    case "/unlock":
    case "/reset":
    case "/extend": {
      const action = command.split("@")[0].slice(1);
      if (["lock", "reset"].includes(action) && value !== "CONFIRM") return `Xác nhận bằng /${action} ${id || "MÃ"} CONFIRM`;
      if (action === "extend" && !integer(value, 3650)) return "Dùng /extend MÃ SỐ_NGÀY (1–3650).";
      return store.edit(id || "", action, Number(value)) ? "Đã cập nhật license." : "Không tìm thấy mã quản trị.";
    }
    case "/config": {
      if (args.length) {
        if (args.length !== 2 || !integer(id, 3650) || !integer(value, 10)) return "Dùng /config SỐ_NGÀY SỐ_MÁY (1–3650 ngày, 1–10 máy).";
        store.configure(Number(id), Number(value));
      }
      const { days, devices } = store.defaults();
      return `Mặc định khi cấp key mới: ${days} ngày, ${devices} máy.`;
    }
    default:
      return null;
  }
}

export async function pollTelegram({ token, adminIds, store, signal }) {
  async function request(method, body, timeout) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(`Telegram HTTP ${response.status}`);
    return result.result;
  }

  let offset;
  while (!signal.aborted) {
    try {
      const updates = await request("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] }, 35_000);
      for (const update of updates) {
        offset = update.update_id + 1;
        let reply;
        try {
          reply = handleTelegramMessage(update.message, adminIds, store);
        } catch {
          reply = "Không lưu được thao tác. Kiểm tra dữ liệu trên server.";
        }
        if (reply) {
          await request("sendMessage", { chat_id: update.message.chat.id, text: reply, protect_content: !reply.startsWith("Mã quản trị") }, 10_000);
        }
      }
    } catch {
      if (signal.aborted) break;
      console.error("Bot Telegram chưa liên lạc được, thử lại sau 5 giây.");
      await delay(5000, undefined, { signal }).catch(() => {});
    }
  }
}
