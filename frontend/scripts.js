// =========================================================
// 圖書館系統前端：依照 openapi.yaml 呼叫 API
// 兩個服務遵守同一份契約，切換時只需更換 API_URL
// =========================================================

const SERVERS = {
  mock: "http://localhost:4010", // Prism 模擬服務
  real: "http://172.20.10.5:8000", // FastAPI 後端
};

let API_URL = SERVERS.real;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const bookList = $("book-list");
const searchForm = $("search-form");
const searchInput = $("search-id");
const searchResult = $("search-result");
const apiLog = $("api-log");
const currentUrl = $("current-url");
const mockTools = $("mock-tools");
const mockCode = $("mock-code");
const toast = $("toast");

// =========================================================
// API 呼叫層：所有請求集中在這裡
// =========================================================

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// 依照規格，錯誤回應格式為 { detail: string }
// 也相容 FastAPI 預設 422 的陣列格式，避免畫面顯示 [object Object]
function readDetail(data, status) {
  if (data && typeof data.detail === "string") return data.detail;
  if (data && Array.isArray(data.detail)) {
    return data.detail.map((d) => d.msg || JSON.stringify(d)).join("；");
  }
  return `請求失敗（HTTP ${status}）`;
}

async function request(path, options = {}, { allowMockCode = false } = {}) {
  const method = options.method || "GET";
  const headers = { "Content-Type": "application/json" };

  // 模擬服務模式下，可透過 Prefer header 要求 Prism 回傳指定狀態碼
  const preferCode = API_URL === SERVERS.mock && allowMockCode ? mockCode.value : "";
  if (preferCode) headers.Prefer = `code=${preferCode}`;

  let res;
  try {
    res = await fetch(API_URL + path, { ...options, headers });
  } catch {
    addLog(method, path, null, "無法連線");
    throw new ApiError(0, `無法連線到 ${API_URL}，請確認服務已啟動，並檢查 CORS 設定。`);
  }

  const data = await res.json().catch(() => null);
  addLog(method, path, res.status, preferCode ? `Prefer: code=${preferCode}` : "");

  if (!res.ok) throw new ApiError(res.status, readDetail(data, res.status));
  return data;
}

const api = {
  listBooks: () => request("/books"),
  getBook: (id) => request(`/books/${encodeURIComponent(id)}`, {}, { allowMockCode: true }),
  borrowBook: (bookId) =>
    request("/borrow", { method: "POST", body: JSON.stringify({ book_id: bookId }) }, { allowMockCode: true }),
  returnBook: (bookId) =>
    request("/return", { method: "POST", body: JSON.stringify({ book_id: bookId }) }, { allowMockCode: true }),
};

// =========================================================
// 畫面渲染
// =========================================================

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // 使用 textContent 避免 XSS
  return node;
}

function statusBadge(available) {
  return available
    ? el("span", "status available", "可借閱")
    : el("span", "status borrowed", "已借出");
}

function bookCard(book, { withActions = true } = {}) {
  const card = el("article", "book-card");
  card.append(
    el("span", "book-id", `編號 ${book.id}`),
    el("h3", "", book.title),
    el("p", "author", book.author),
    statusBadge(book.available)
  );

  if (withActions) {
    const actions = el("div", "book-actions");
    const borrowBtn = el("button", `btn ${book.available ? "btn-primary" : "btn-ghost"}`, "借閱");
    const returnBtn = el("button", `btn ${book.available ? "btn-ghost" : "btn-primary"}`, "歸還");
    borrowBtn.type = returnBtn.type = "button";
    // 兩個按鈕都保留可點，方便展示 409 衝突情境
    borrowBtn.addEventListener("click", () => handleAction("borrow", book.id, [borrowBtn, returnBtn]));
    returnBtn.addEventListener("click", () => handleAction("return", book.id, [borrowBtn, returnBtn]));
    actions.append(borrowBtn, returnBtn);
    card.append(actions);
  }
  return card;
}

function errorBox(message) {
  return el("div", "error-box", message);
}

async function loadBooks() {
  bookList.replaceChildren(el("p", "loading", "載入中…"));
  try {
    const books = await api.listBooks();
    if (!Array.isArray(books) || books.length === 0) {
      bookList.replaceChildren(el("p", "empty", "目前沒有館藏。"));
      return;
    }
    bookList.replaceChildren(...books.map((b) => bookCard(b)));
  } catch (err) {
    bookList.replaceChildren(errorBox(err.message));
  }
}

// =========================================================
// 使用者操作
// =========================================================

const ACTION_TEXT = {
  borrow: { call: api.borrowBook, success: "借閱成功" },
  return: { call: api.returnBook, success: "歸還成功" },
};

async function handleAction(type, bookId, buttons) {
  const { call, success } = ACTION_TEXT[type];
  buttons.forEach((b) => (b.disabled = true));
  try {
    const book = await call(bookId);
    showToast(`${success}：《${book.title}》`, "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    // 重新向服務查詢列表，畫面以服務端狀態為準
    // （Prism 不會保存狀態，所以列表不變；FastAPI 會實際更新）
    await loadBooks();
  }
}

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = searchInput.value.trim();
  if (!id) return;

  searchResult.replaceChildren(el("p", "loading", "查詢中…"));
  try {
    const book = await api.getBook(id);
    searchResult.replaceChildren(bookCard(book, { withActions: false }));
  } catch (err) {
    searchResult.replaceChildren(errorBox(err.message));
  }
});

// =========================================================
// 服務切換、紀錄與提示
// =========================================================

function setServer(key) {
  API_URL = SERVERS[key];
  currentUrl.textContent = API_URL;
  mockTools.classList.toggle("hidden", key !== "mock");
  try { localStorage.setItem("library-server-v2", key); } catch { /* 無法儲存時忽略 */ }
  searchResult.replaceChildren();
  loadBooks();
}

document.querySelectorAll('input[name="server"]').forEach((radio) => {
  radio.addEventListener("change", () => setServer(radio.value));
});

function addLog(method, path, status, note) {
  const item = el("li");
  const ok = status !== null && status >= 200 && status < 300;
  item.append(
    el("span", "method", method),
    el("span", `code ${ok ? "ok" : "fail"}`, status === null ? "ERR" : String(status)),
    el("span", "path", path)
  );
  const time = new Date().toLocaleTimeString("zh-TW", { hour12: false });
  const service = API_URL === SERVERS.mock ? "Prism" : "FastAPI";
  item.append(el("span", "meta", [time, service, note].filter(Boolean).join(" · ")));
  apiLog.prepend(item);
}

$("clear-log-btn").addEventListener("click", () => apiLog.replaceChildren());
$("refresh-btn").addEventListener("click", loadBooks);

let toastTimer;
function showToast(message, type = "") {
  toast.textContent = message;
  toast.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.className = "toast"), 2800);
}

// ---------- 初始化 ----------
(function init() {
  let saved = "real";
  try { saved = localStorage.getItem("library-server-v2") || "real"; } catch { /* 忽略 */ }
  if (!SERVERS[saved]) saved = "real";
  document.querySelector(`input[name="server"][value="${saved}"]`).checked = true;
  setServer(saved);
})();

