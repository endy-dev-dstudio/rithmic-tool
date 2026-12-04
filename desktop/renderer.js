const api = window.desktop;
const form = document.querySelector("#configuration");
const start = document.querySelector("#start");
const status = document.querySelector("#status");
const progress = document.querySelector("#progress");
const nav = [...document.querySelectorAll("nav button")];
const notice = document.querySelector("#notice");
let configured = false;
let noticeTimer;

function notify(message) {
  notice.textContent = String(message).replace(/^Error invoking remote method .*?: Error: /, "");
  notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 5500);
}

function displaySettings(fields) {
  for (const input of form.querySelectorAll("input")) {
    if (input.type !== "password") {
      input.value = fields[input.name] ?? "";
      continue;
    }
    input.value = "";
    input.required = !fields[input.name + "Set"];
    input.placeholder = input.required ? "" : "Đã lưu · để trống nếu giữ nguyên";
  }
  configured = Boolean(fields.licenseBase && fields.imapUser && fields.licenseKeySet && fields.imapPasswordSet);
  start.disabled = !configured;
}

const outcomes = {
  confirmed: "Đã xác nhận",
  submitted: "Đã gửi",
  "no-mail": "Chưa nhận thư",
  "email-used": "Email đã dùng",
  "verification-timeout": "Xác minh chưa hoàn tất",
  "dry-run": "Chạy thử",
};

async function history() {
  const accounts = await api.accounts();
  const table = document.querySelector("#accounts");
  table.replaceChildren();
  for (const { email, status: state, createdAt, canCopy, offset } of accounts) {
    const row = table.insertRow();
    for (const value of [email || "—", outcomes[state] ?? "Có lỗi", createdAt || "—"]) {
      row.insertCell().textContent = value;
    }
    const actions = row.insertCell();
    if (canCopy) {
      const button = document.createElement("button");
      button.textContent = "Chép mật khẩu";
      button.addEventListener("click", async () => {
        try {
          const copied = await api.copyPassword(offset, { email, createdAt });
          notify(copied ? "Đã chép mật khẩu." : "Danh sách đã đổi. Hãy mở lại lịch sử.");
        } catch (error) {
          notify(error.message);
        }
      });
      actions.append(button);
    }
  }
  if (!accounts.length) {
    const cell = table.insertRow().insertCell();
    cell.colSpan = 4;
    cell.className = "empty";
    cell.textContent = "Chưa có kết quả.";
  }
}

function showPanel(name) {
  for (const button of nav) {
    const selected = button.dataset.panel === name;
    document.querySelector("#" + button.dataset.panel).hidden = !selected;
    if (selected) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (name === "history") history().catch((error) => notify(error.message));
}

for (const button of nav) button.addEventListener("click", () => showPanel(button.dataset.panel));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    displaySettings(await api.saveSettings(Object.fromEntries(new FormData(form))));
    notify("Đã lưu cấu hình.");
    showPanel("registration");
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = false;
  }
});

function addProgress(message) {
  const line = document.createElement("li");
  line.textContent = message;
  progress.append(line);
  progress.scrollTop = progress.scrollHeight;
}

api.onProgress(addProgress);
start.addEventListener("click", async () => {
  start.disabled = true;
  progress.replaceChildren();
  status.dataset.state = "running";
  status.textContent = "Đang chạy";
  addProgress("Đang kiểm tra license…");
  try {
    const result = await api.start();
    status.textContent = outcomes[result.status] ?? "Có lỗi";
    status.dataset.state = outcomes[result.status] ? "done" : "error";
  } catch (error) {
    status.textContent = "Có lỗi";
    status.dataset.state = "error";
    addProgress(error.message.replace(/^Error invoking remote method .*?: Error: /, ""));
  } finally {
    start.disabled = !configured;
    if (!document.querySelector("#history").hidden) history().catch((error) => notify(error.message));
  }
});

document.querySelector("#folder").addEventListener("click", () => {
  api.openFolder().catch((error) => notify(error.message));
});

api.settings().then((fields) => {
  displaySettings(fields);
  if (!configured) showPanel("settings");
}).catch((error) => notify(error.message));
