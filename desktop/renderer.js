const root = document.querySelector("#rithmic-clean");
const api = window.desktop;
const at = (name) => root.querySelector('[data-role="' + name + '"]');
const types = {
  rithmic: "Rithmic (14 ngày)",
  finamark: "Finamark",
  amp: "AMPGlobal",
  unknown: "Chưa phân loại",
};
const typeOf = (record) => Object.hasOwn(types, record.type) ? record.type : "unknown";
const describeError = (error) => error.message.replace(/^Error invoking remote method .*?: Error: /, "");

const nav = [...root.querySelectorAll("[data-screen]")];
const quantity = at("quantity");
const type = at("type");
const start = at("start");
const stop = at("stop");
const manual = at("manual-form");
const configForm = at("license-form");
const licenseFeedback = at("license-feedback");
let running = false;
let accounts = [];
let lastResult;

function feedback(element, message, tone = "") {
  element.textContent = message;
  element.dataset.tone = tone;
}

function navigate(screen) {
  sessionStorage.setItem("rithmic-screen", screen);
  for (const item of nav) {
    const active = item.dataset.screen === screen;
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
    root.querySelector('[data-page="' + item.dataset.screen + '"]').hidden = !active;
  }
  if (screen === "history") refreshAccounts().catch((error) => feedback(at("history-count"), describeError(error), "error"));
}

function datetime(value) {
  if (!value) return "—";
  const date = new Date(value.includes(" ") ? value.replace(" ", "T") + "Z" : value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
}

function renderHistory() {
  const filter = at("filter").value;
  const visible = accounts.filter((account) => account.email && (!filter || typeOf(account) === filter));
  const body = at("rows");
  body.replaceChildren();
  at("history-count").textContent = visible.length + " tài khoản";
  for (const account of visible) {
    const row = body.insertRow();
    const ok = account.status === "confirmed";
    for (const item of [account.email, types[typeOf(account)], ok ? "Thành công" : "Thất bại", datetime(account.createdAt)]) {
      row.insertCell().textContent = item;
    }
    row.cells[2].dataset.tone = ok ? "ok" : "error";
    row.cells[3].className = "time";
    const actions = row.insertCell();
    if (account.canCopy) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "compact-button";
      button.textContent = "Chép";
      button.setAttribute("aria-label", "Chép mật khẩu của " + account.email);
      button.addEventListener("click", () => copyPassword(account, at("history-count")));
      actions.append(button);
    }
  }
  if (!visible.length) {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 5;
    cell.textContent = "Chưa có tài khoản.";
  }
}

async function refreshAccounts() {
  accounts = await api.accounts();
  renderHistory();
  return accounts;
}

async function copyPassword(account, message) {
  try {
    const ok = await api.copyPassword(account.offset, { email: account.email, createdAt: account.createdAt });
    feedback(message, ok ? "Đã chép mật khẩu." : "Kết quả đã thay đổi. Hãy mở lại lịch sử.", ok ? "" : "error");
  } catch (error) {
    feedback(message, describeError(error), "error");
  }
}

function showResult(result, account = null) {
  const ok = result.status === "confirmed";
  lastResult = ok ? account : null;
  at("empty-results").hidden = true;
  root.querySelector(".result-record").hidden = false;
  at("result-email").textContent = result.email || "—";
  at("result-type").textContent = types[typeOf(result)];
  at("result-password").textContent = lastResult?.canCopy ? "••••••••" : "—";
  at("copy-result").hidden = !lastResult?.canCopy;
  feedback(at("result-status"), ok ? "Thành công" : "Thất bại", ok ? "ok" : "error");
}

function setRunning(active) {
  running = active;
  start.disabled = quantity.disabled = type.disabled = active;
  stop.disabled = !active;
  if (!active) {
    manual.hidden = true;
    manual.reset();
  }
}

async function complete(result) {
  showResult(result);
  const rows = await refreshAccounts();
  const record = rows.find((item) => item.email === result.email && item.type === result.type && item.status === result.status);
  showResult(result, record);
  if (result.status === "confirmed" && Number(quantity.value) > 1) {
    quantity.value = Number(quantity.value) - 1;
    feedback(at("run-help"), "Bấm Tạo tài khoản để bắt đầu lượt tiếp theo.");
  } else if (result.status.startsWith("error: ")) {
    feedback(at("run-help"), result.status.slice("error: ".length), "error");
  } else {
    feedback(at("run-help"), "");
  }
}

function fail(error) {
  showResult({ status: "failed", type: type.value });
  feedback(at("run-help"), error ? describeError(error) : "", error ? "error" : "");
}

for (const button of nav) button.addEventListener("click", () => navigate(button.dataset.screen));
at("open-history").addEventListener("click", () => navigate("history"));
at("filter").addEventListener("change", renderHistory);
at("copy-result").addEventListener("click", () => {
  if (lastResult) void copyPassword(lastResult, at("run-help"));
});

start.addEventListener("click", async () => {
  if (running || !quantity.reportValidity()) return;
  setRunning(true);
  feedback(at("run-help"), "");
  try {
    const result = await api.start(type.value);
    if (result.external) {
      manual.hidden = false;
      manual.elements.email.focus();
      return;
    }
    await complete(result);
  } catch (error) {
    fail(error);
  } finally {
    if (manual.hidden) setRunning(false);
  }
});

stop.addEventListener("click", async () => {
  stop.disabled = true;
  try {
    await api.stop();
    if (!manual.hidden) {
      fail();
      setRunning(false);
    }
  } catch (error) {
    feedback(at("run-help"), describeError(error), "error");
    stop.disabled = false;
  }
});

manual.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = manual.querySelector("button");
  submit.disabled = stop.disabled = true;
  try {
    await complete(await api.storeConfirmed(manual.elements.email.value));
    setRunning(false);
  } catch (error) {
    feedback(at("run-help"), describeError(error), "error");
    stop.disabled = false;
  } finally {
    submit.disabled = false;
  }
});

function showSettings({ licenseKeySet }) {
  const input = configForm.elements.licenseKey;
  input.value = "";
  input.placeholder = licenseKeySet ? "Đã lưu · để trống nếu giữ nguyên" : "";
}

configForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = configForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    showSettings(await api.saveSettings(Object.fromEntries(new FormData(configForm))));
    feedback(licenseFeedback, "Đã lưu cài đặt.", "ok");
  } catch (error) {
    feedback(licenseFeedback, describeError(error), "error");
  } finally {
    button.disabled = false;
  }
});

at("check").addEventListener("click", async () => {
  at("check").disabled = true;
  try {
    await api.checkLicense();
    feedback(licenseFeedback, "License hợp lệ.", "ok");
  } catch (error) {
    feedback(licenseFeedback, describeError(error), "error");
  } finally {
    at("check").disabled = false;
  }
});

root.querySelector(".result-record").hidden = true;
api.settings().then((fields) => {
  showSettings(fields);
  const previousScreen = sessionStorage.getItem("rithmic-screen");
  if (nav.some((item) => item.dataset.screen === previousScreen)) navigate(previousScreen);
  else if (!fields.licenseKeySet) navigate("settings");
}).catch((error) => feedback(licenseFeedback, describeError(error), "error"));
api.machineId().then((id) => { at("machine-id").textContent = id; }).catch(() => {});
refreshAccounts().then((rows) => {
  const latest = rows.find((record) => record.email);
  if (!running && latest) showResult(latest, latest);
}).catch((error) => feedback(at("run-help"), describeError(error), "error"));
