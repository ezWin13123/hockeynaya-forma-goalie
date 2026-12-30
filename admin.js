const tg = window.Telegram?.WebApp || null;
if (tg) {
  try {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    if (tg.enableClosingConfirmation) tg.enableClosingConfirmation();
  } catch (e) {}
}

let adminData = { settings: {}, products: [], reviews: [], orders: [] };
let currentTab = "inventory";
let invSearch = "";
let invCategory = "ALL";
let knownOrderIds = new Set();
let pollTimer = null;

const CATEGORIES = [
  {
    name: "Клюшка вратарская",
    icon: "🥅",
    hasHand: true,
    handOptions: ["L", "R"],
    sizeOptions: ['20"', '21"', '22"', '23"', '24"', '25"', '26"', '27"'],
    sizeLabel: "Размер (20–27)",
    sizePlaceholder: '24"',
    extraLabel: "Уровень",
    extraPlaceholder: "PRO / SR",
    modelPlaceholder: "ANSWER / Shadow / M50 PRO",
    defaultVariant: { hand: "L", size: '24"', extra: "SR", color: "Стандарт", qty: 1 }
  },
  {
    name: "Клюшка игрока",
    icon: "🏒",
    hasHand: true,
    handOptions: ["L", "R"],
    sizeLabel: "Загиб",
    sizePlaceholder: "P29 / P28 / W28 / W03",
    extraLabel: "Флекс",
    extraPlaceholder: "40 / 55 / 65 / 75 / 85",
    modelPlaceholder: "FT8 PRO / Trigger 10 PRO / QR7 PRO",
    defaultVariant: { hand: "L", size: "P29", extra: "75", color: "Стандарт", qty: 1 }
  },
  {
    name: "Коньки вратаря",
    icon: "⛸️",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "8.5 FIT2 / 9R / 6 REG",
    extraLabel: "Полнота",
    extraPlaceholder: "Regular / Wide / FIT2 / D / EE",
    modelPlaceholder: "Catalyst 7X4 / Konekt HF3 / Elite S24",
    defaultVariant: { hand: "", size: "8.5 FIT2", extra: "FIT2", color: "Чёрные", qty: 1 }
  },
  {
    name: "Коньки игрока",
    icon: "⛸️",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "8.5 FIT2 / 9R / 6 REG",
    extraLabel: "Полнота",
    extraPlaceholder: "Regular / Wide / FIT2 / D / EE",
    modelPlaceholder: "FT8 PRO / Catalyst 9X4 / HZRDUS 9X",
    defaultVariant: { hand: "", size: "8.5 FIT2", extra: "FIT2", color: "Чёрные", qty: 1 }
  },
  {
    name: "Щитки вратаря",
    icon: "🛡️",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "33+1.5 / 28+1 / 31+2",
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR / YTH",
    modelPlaceholder: "Alpha S50 / G7 RTL / Catalyst 7X6",
    defaultVariant: { hand: "", size: "34+1.5", extra: "SR", color: "Белые", qty: 1 }
  },
  {
    name: "Щитки игрока",
    icon: "🛡️",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: '11" / 12" / 13" / 14"',
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR / YTH",
    modelPlaceholder: "ALPHA PRO NEW / CCM FT6 PRO",
    defaultVariant: { hand: "", size: '13"', extra: "SR", color: "Белые", qty: 1 }
  },
  {
    name: "Блин / Ловушка",
    icon: "🧤",
    hasHand: true,
    handOptions: ["Regular", "Full Right"],
    sizeLabel: "Размер",
    sizePlaceholder: "SR / INT / JR / YTH",
    extraLabel: "Версия",
    extraPlaceholder: "PRO / Двойной карман",
    modelPlaceholder: "G7 RTL SR / Alpha S50",
    defaultVariant: { hand: "Regular", size: "SR", extra: "PRO", color: "Белые", qty: 1 }
  },
  {
    name: "Краги",
    icon: "🧤",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: '13" / 14" / 9"',
    extraLabel: "Уровень",
    extraPlaceholder: "SR / JR / YTH",
    modelPlaceholder: "Alpha LX3 PRO / Covert QR7 PRO",
    defaultVariant: { hand: "", size: '14"', extra: "SR", color: "Чёрно/красный", qty: 1 }
  },
  {
    name: "Шлем вратаря",
    icon: "⛑️",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "SR M / SR S/M / JR",
    extraLabel: "Серия",
    extraPlaceholder: "CARBON / SR / JR",
    modelPlaceholder: "Wall W10 / Warrior RF2 / CCM Axis F5",
    defaultVariant: { hand: "", size: "SR M", extra: "SR", color: "Белый", qty: 1 }
  },
  {
    name: "Шлем игрока",
    icon: "⛑️",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "SR M / SR S/M / JR",
    extraLabel: "Серия",
    extraPlaceholder: "Combo / SR / JR",
    modelPlaceholder: "CCM 920 / Re-Akt 155 / Tacks 310",
    defaultVariant: { hand: "", size: "SR M", extra: "SR", color: "Белый", qty: 1 }
  },
  {
    name: "Нагрудник вратаря",
    icon: "🦺",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "SR M / INT L/XL / JR L",
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR",
    modelPlaceholder: "RX5 PRO / RX5 / CCM EF 7.9",
    defaultVariant: { hand: "", size: "SR M", extra: "SR", color: "Чёрный", qty: 1 }
  },
  {
    name: "Нагрудник игрока",
    icon: "🦺",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "SR M / JR S / JR M / JR L",
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR",
    modelPlaceholder: "Bauer MACH / ALPHA PRO S26",
    defaultVariant: { hand: "", size: "SR M", extra: "SR", color: "Чёрный", qty: 1 }
  },
  {
    name: "Трусы (шорты) вратаря",
    icon: "🩳",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "SR L / INT M/L / JR M",
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR",
    modelPlaceholder: "RX5 PRO / Bauer PRO / CCM F9",
    defaultVariant: { hand: "", size: "SR L", extra: "SR", color: "Чёрные", qty: 1 }
  },
  {
    name: "Трусы (шорты) игрока",
    icon: "🩳",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "SR L / JR S / JR M / JR L",
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR",
    modelPlaceholder: "Catalyst 9X4 / CCM Tacks + / Jetspeed +",
    defaultVariant: { hand: "", size: "SR L", extra: "SR", color: "Чёрные", qty: 1 }
  },
  {
    name: "Налокотники",
    icon: "💪",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "JR M / INT L / SR M",
    extraLabel: "Уровень",
    extraPlaceholder: "SR / INT / JR",
    modelPlaceholder: "Supreme MACH / ALPHA PRO NEW",
    defaultVariant: { hand: "", size: "SR M", extra: "SR", color: "Чёрные", qty: 1 }
  },
  {
    name: "Аксессуары",
    icon: "🎒",
    hasHand: false,
    handOptions: [],
    sizeLabel: "Размер",
    sizePlaceholder: "Универсальный / SR",
    extraLabel: "Тип",
    extraPlaceholder: "Подтяжки / Потники / Ремкомплект",
    modelPlaceholder: "Подтяжки / Потники / Ремкомплект",
    defaultVariant: { hand: "", size: "Универсальный", extra: "Вратарские", color: "Чёрные", qty: 1 }
  }
];

const BRANDS = ["Warrior", "Bauer", "True", "CCM", "Wall", "Vaughn", "Brian's", "Sherwood", "Заряд", "Другой"];

function getCatConfig(catName) {
  return CATEGORIES.find((c) => c.name === catName) || CATEGORIES[0];
}

const formatPrice = (v) => (v ? new Intl.NumberFormat("ru-RU").format(Number(v)) + " ₽" : "По запросу");

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function copyTextSafe(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast("Контакт скопирован")).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    showToast("Контакт скопирован");
  } catch (_) {
    showToast(text);
  }
  document.body.removeChild(ta);
}

// Client-side image compression (turns huge 10MB iPhone photos into fast ~200KB JPEG)
function compressImageFile(file, maxDim = 1400, quality = 0.85) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => resolve(ev.target.result);
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3200);
}

// Authenticated API fetch helper (attaches signed HMAC Bearer token)
function getAdminToken() {
  return sessionStorage.getItem("hfg_admin_token") || "";
}

async function adminFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getAdminToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    sessionStorage.removeItem("hfg_admin_token");
    sessionStorage.removeItem("hfg_admin_auth");
    if (pollTimer) clearInterval(pollTimer);
    document.getElementById("adminApp").style.display = "none";
    document.getElementById("loginView").style.display = "block";
    document.getElementById("logoutBtn").style.display = "none";
    showToast("Сессия истекла, выполните вход снова");
  }
  return res;
}

// Auth (supports Telegram auto-login for permanent admin 1788563985 + password fallback)
async function tryTelegramAutoAuth() {
  const initData = tg?.initData || "";
  if (!initData) return false;
  try {
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData })
    });
    const data = await res.json();
    if (res.ok && data.token) {
      sessionStorage.setItem("hfg_admin_token", data.token);
      sessionStorage.setItem("hfg_admin_auth", "1");
      enterAdmin();
      return true;
    }
  } catch (_) {}
  return false;
}

document.getElementById("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const password = document.getElementById("adminPasswordInput").value;
  const res = await fetch("/api/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password })
  });
  const data = await res.json();
  if (res.ok && data.token) {
    sessionStorage.setItem("hfg_admin_token", data.token);
    sessionStorage.setItem("hfg_admin_auth", "1");
    enterAdmin();
  } else {
    document.getElementById("loginError").textContent = data.error || "Неверный пароль";
  }
});

document.getElementById("logoutBtn").addEventListener("click", () => {
  sessionStorage.removeItem("hfg_admin_token");
  sessionStorage.removeItem("hfg_admin_auth");
  if (pollTimer) clearInterval(pollTimer);
  location.reload();
});

async function enterAdmin() {
  document.getElementById("loginView").style.display = "none";
  document.getElementById("adminApp").style.display = "block";
  document.getElementById("logoutBtn").style.display = "inline-flex";
  await loadAdminData(true);
  pollTimer = setInterval(() => loadAdminData(false), 5000);
}

async function loadAdminData(initial = false) {
  const res = await adminFetch("/api/admin/data");
  if (!res.ok) return;
  const data = await res.json();

  if (!initial) {
    const incomingNew = (data.orders || []).filter(
      (o) => o.status === "new" && !knownOrderIds.has(o.id)
    );
    if (incomingNew.length > 0) {
      showToast(`🔔 Новая заявка ${incomingNew[0].id}: ${incomingNew[0].productName || incomingNew[0].stickName}`);
    }
  }

  knownOrderIds = new Set((data.orders || []).map((o) => o.id));
  adminData = data;
  renderStats();
  // On background polling, only refresh Orders tab so Settings/Inventory forms never reset or collapse
  if (initial || currentTab === "orders") {
    renderCurrentTab();
  }
}

function renderStats() {
  const products = adminData.products || [];
  const orders = adminData.orders || [];
  const totalUnits = products.reduce((sum, p) => sum + Number(p.stock || 0), 0);
  const newOrders = orders.filter((o) => o.status === "new").length;

  const badge = document.getElementById("newOrdersBadge");
  if (newOrders > 0) {
    badge.style.display = "inline-block";
    badge.textContent = newOrders;
  } else {
    badge.style.display = "none";
  }

  const vs = adminData.visitStats || { day: 0, week: 0, total: 0 };

  document.getElementById("adminStats").innerHTML = `
    <div class="stat-box">
      <div class="label">Товаров в каталоге</div>
      <div class="val">${products.length}</div>
    </div>
    <div class="stat-box">
      <div class="label">Единиц в наличии</div>
      <div class="val" style="color:var(--emerald);">${totalUnits} шт.</div>
    </div>
    <div class="stat-box">
      <div class="label">Новых заявок</div>
      <div class="val" style="color:var(--red);">${newOrders}</div>
    </div>
    <div class="stat-box">
      <div class="label">Telegram-бот</div>
      <div class="val" style="font-size:1.1rem; margin-top:10px;">
        <span style="color:var(--emerald);">● Работает</span>
      </div>
    </div>
    <div class="stat-box">
      <div class="label">Зашли за 24 часа</div>
      <div class="val" style="color:#38bdf8;">${Number(vs.day || 0)} чел.</div>
    </div>
    <div class="stat-box">
      <div class="label">Зашли за 7 дней</div>
      <div class="val" style="color:#38bdf8;">${Number(vs.week || 0)} чел.</div>
    </div>
    <div class="stat-box">
      <div class="label">Зашли за всё время</div>
      <div class="val">${Number(vs.total || 0)} чел.</div>
    </div>
  `;
}

function renderCurrentTab() {
  document.getElementById("tab-inventory").style.display = currentTab === "inventory" ? "block" : "none";
  document.getElementById("tab-orders").style.display = currentTab === "orders" ? "block" : "none";
  document.getElementById("tab-settings").style.display = currentTab === "settings" ? "block" : "none";

  if (currentTab === "inventory") renderInventory();
  if (currentTab === "orders") renderOrders();
  if (currentTab === "settings") renderSettings();
}

function renderInventory() {
  const el = document.getElementById("tab-inventory");
  let products = [...(adminData.products || [])];

  if (invCategory !== "ALL") {
    products = products.filter((p) => p.category === invCategory);
  }
  if (invSearch.trim()) {
    const q = invSearch.trim().toLowerCase();
    products = products.filter((p) => `${p.brand} ${p.model} ${p.category}`.toLowerCase().includes(q));
  }

  el.innerHTML = `
    <div class="inv-toolbar">
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <input id="invSearchInput" class="input-light" value="${invSearch}" placeholder="Поиск по модели или бренду..." style="min-width:240px;" />
        <select id="invCatSelect" class="select-light">
          <option value="ALL" ${invCategory === "ALL" ? "selected" : ""}>Все категории</option>
          ${CATEGORIES.map((c) => `<option value="${c.name}" ${invCategory === c.name ? "selected" : ""}>${c.icon} ${c.name}</option>`).join("")}
        </select>
      </div>
      <span style="font-size:0.84rem; color:var(--muted); font-weight:700;">Показано товаров: ${products.length}</span>
    </div>

    <div class="admin-table-wrap">
      <table>
        <thead>
          <tr>
            <th>Товар</th>
            <th>Категория</th>
            <th>Размеры / Наличие</th>
            <th>Цена (₽)</th>
            <th>Остаток</th>
            <th>Видимость</th>
            <th>Действия</th>
          </tr>
        </thead>
        <tbody>
          ${products.map((p) => {
            const availVars = (p.variants || []).filter((v) => Number(v.qty) > 0);
            const varPreview = availVars.slice(0, 4).map((v) =>
              `${v.hand ? v.hand + " " : ""}${v.size}${v.color && v.color !== "Стандарт" ? " (" + v.color + ")" : ""}: ${v.qty}`
            ).join(" · ");
            return `
              <tr>
                <td>
                  <div style="display:flex; align-items:center; gap:10px;">
                    <img class="row-thumb" src="${esc(p.image || "assets/logo.jpg")}" alt="" />
                    <div>
                      <div style="font-weight:800;">${esc(p.brand)} ${esc(p.model)}</div>
                      <div style="font-size:0.76rem; color:var(--muted);">${esc(p.level || "")} ${p.badge ? "· " + esc(p.badge) : ""}</div>
                    </div>
                  </div>
                </td>
                <td><span style="font-weight:700; font-size:0.82rem;">${getCatConfig(p.category).icon} ${esc(p.category)}</span></td>
                <td style="font-size:0.78rem; color:var(--muted); max-width:230px;">
                  ${esc(varPreview || "Нет в наличии")}${availVars.length > 4 ? ` (+${availVars.length - 4})` : ""}
                </td>
                <td>
                  <input type="number" class="inline-price" value="${p.price || ""}" placeholder="По запросу" id="price-${p.id}" onchange="saveInlinePrice('${p.id}', this.value)" />
                </td>
                <td>
                  <div class="stock-stepper">
                    <button class="step-btn" onclick="changeStock('${p.id}', ${Math.max(0, Number(p.stock) - 1)})">−</button>
                    <strong style="min-width:28px; text-align:center; color:${Number(p.stock) > 0 ? "var(--emerald)" : "#f87171"};">${p.stock}</strong>
                    <button class="step-btn" onclick="changeStock('${p.id}', ${Number(p.stock) + 1})">+</button>
                  </div>
                </td>
                <td>
                  <button class="btn btn-outline btn-sm" onclick="toggleActive('${p.id}', ${!p.active})">
                    ${p.active ? "● Виден" : "○ Скрыт"}
                  </button>
                </td>
                <td>
                  <button class="btn btn-ice btn-sm" onclick="openProductModal('${p.id}')">✏️ Изменить</button>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>

    <div class="mobile-inv-list">
      ${products.map((p) => {
        const availVars = (p.variants || []).filter((v) => Number(v.qty) > 0);
        const varPreview = availVars.slice(0, 5).map((v) =>
          `${v.hand ? v.hand + " " : ""}${v.size}: ${v.qty}`
        ).join(" · ");
        return `
          <div class="inv-mobile-card">
            <div class="inv-m-top">
              <img class="inv-m-thumb" src="${esc(p.image || "assets/logo.jpg")}" alt="" />
              <div style="flex:1; min-width:0;">
                <div style="font-size:0.74rem; color:var(--accent-bright); font-weight:800;">${getCatConfig(p.category).icon} ${esc(p.category)}</div>
                <div style="font-weight:800; font-size:1.02rem; color:#ffffff;">${esc(p.brand)} ${esc(p.model)}</div>
                <div style="font-size:0.78rem; color:var(--muted); margin-top:2px;">
                  ${esc(varPreview || "Нет в наличии")}${availVars.length > 5 ? ` (+${availVars.length - 5})` : ""}
                </div>
              </div>
            </div>
            <div class="inv-m-controls">
              <div>
                <div style="font-size:0.72rem; color:var(--muted); font-weight:700; margin-bottom:4px;">Цена (₽) — сохраняется сама</div>
                <input type="number" class="inline-price" style="width:136px;" value="${p.price || ""}" placeholder="По запросу" onchange="saveInlinePrice('${p.id}', this.value)" />
              </div>
              <div>
                <div style="font-size:0.72rem; color:var(--muted); font-weight:700; margin-bottom:4px;">Всего в наличии</div>
                <div class="stock-stepper">
                  <button class="step-btn" onclick="changeStock('${p.id}', ${Math.max(0, Number(p.stock) - 1)})">−</button>
                  <strong style="min-width:32px; text-align:center; font-size:1rem; color:${Number(p.stock) > 0 ? "var(--emerald)" : "#f87171"};">${p.stock}</strong>
                  <button class="step-btn" onclick="changeStock('${p.id}', ${Number(p.stock) + 1})">+</button>
                </div>
              </div>
            </div>
            <div class="inv-m-actions">
              <button class="btn btn-ice" onclick="openProductModal('${p.id}')">✏️ Размеры / Ред.</button>
              <button class="btn btn-outline" onclick="toggleActive('${p.id}', ${!p.active})">
                ${p.active ? "👁 Виден (скрыть)" : "🙈 Скрыт (показать)"}
              </button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;

  document.getElementById("invSearchInput").addEventListener("input", (e) => {
    invSearch = e.target.value;
    const pos = e.target.selectionStart || invSearch.length;
    renderInventory();
    const inp = document.getElementById("invSearchInput");
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(pos, pos); } catch (_) {}
    }
  });
  document.getElementById("invCatSelect").addEventListener("change", (e) => {
    invCategory = e.target.value;
    renderInventory();
  });
}

window.saveInlinePrice = async function (id, explicitVal = null) {
  const val = explicitVal !== null ? explicitVal : (document.getElementById(`price-${id}`)?.value || "");
  await adminFetch(`/api/products/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ price: val ? Number(val) : null })
  });
  showToast("✅ Цена сохранена");
  loadAdminData(true);
};

window.changeStock = async function (id, newStock) {
  await adminFetch(`/api/products/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stock: newStock })
  });
  showToast("Наличие обновлено");
  loadAdminData(true);
};

window.toggleActive = async function (id, active) {
  await adminFetch(`/api/products/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ active })
  });
  showToast(active ? "Товар показан в каталоге" : "Товар скрыт из каталога");
  loadAdminData(true);
};

window.deleteProduct = async function (id) {
  if (!confirm("Удалить этот товар из каталога?")) return;
  await adminFetch(`/api/products/${id}`, { method: "DELETE" });
  showToast("Товар удалён");
  loadAdminData(true);
};

function formatOrderItemLine(it) {
  const parts = [];
  if (it.hand) parts.push(it.hand);
  if (it.size) parts.push(it.size);
  if (it.extra && it.extra !== it.size) parts.push(it.extra);
  if (it.color && it.color !== "Стандарт") parts.push(it.color);
  return parts.join(" · ") || "Стандарт";
}

function renderOrders() {
  const el = document.getElementById("tab-orders");
  const orders = adminData.orders || [];

  if (!orders.length) {
    el.innerHTML = `<div class="empty-state">Заявок пока нет. Когда клиент оставит заявку в Mini App, она появится здесь и придёт в Telegram.</div>`;
    return;
  }

  el.innerHTML = `
    <div class="orders-list">
      ${orders.map((o) => {
        const tgUsername = (o.tgUser?.username || "").replace(/^@/, "") ||
          (o.contactMethod === "Telegram" && (o.contactValue || "").startsWith("@") ? o.contactValue.slice(1) : "");
        const tgLink = tgUsername
          ? `<a href="https://t.me/${tgUsername}" target="_blank" class="btn btn-ice btn-sm">Написать в TG ↗</a>`
          : (o.tgUser?.id ? `<a href="tg://user?id=${o.tgUser.id}" class="btn btn-ice btn-sm">Профиль TG ↗</a>` : "");
        const title = o.productName || o.stickName || "Заявка";
        return `
          <div class="order-card status-${esc(o.status)}">
            <div>
              <div style="display:flex; align-items:center; gap:10px; margin-bottom:6px; flex-wrap:wrap;">
                <strong style="font-size:1.05rem;">${esc(o.id)} — ${esc(title)}</strong>
                <span style="font-size:0.78rem; color:var(--muted);">${esc((o.createdAt || "").replace("T", " "))}</span>
              </div>
              <div style="font-size:0.88rem; color:var(--ink-2); margin-bottom:6px;">
                ${(o.items && o.items.length)
                  ? o.items.map((it, i) => `<div>${i + 1}. <strong>${esc(it.productName || it.stickName)}</strong> (${esc(it.category || "")}) — ${esc(formatOrderItemLine(it))} · ${Number(it.quantity || 1)} шт. (${formatPrice((it.price || 0) * (it.quantity || 1))})</div>`).join("") + `<div style="margin-top:4px;"><strong>Итого: ${formatPrice(o.price)}</strong></div>`
                  : `${o.category ? `[${esc(o.category)}] ` : ""}${esc(formatOrderItemLine(o))} · ${Number(o.quantity || 1)} шт. · <strong>${formatPrice((o.price || 0) * (o.quantity || 1))}</strong>`
                }
              </div>
              <div style="font-size:0.9rem; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span>👤 <strong>${esc(o.clientName)}</strong> · ${esc(o.contactMethod)}: <strong>${esc(o.contactValue)}</strong></span>
                <button class="btn btn-outline btn-sm" data-copy-contact="${esc(o.contactValue)}">Копировать</button>
                ${tgLink}
              </div>
              ${o.paymentMethod ? `<div style="font-size:0.84rem; color:var(--accent-bright); font-weight:700; margin-top:4px;">💳 Оплата: ${esc(o.paymentMethod)}</div>` : ""}
              ${o.comment ? `<div style="font-size:0.84rem; color:var(--muted); margin-top:6px;">💬 ${esc(o.comment)}</div>` : ""}
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <select class="select-light" onchange="updateOrderStatus('${o.id}', this.value)">
                <option value="new" ${o.status === "new" ? "selected" : ""}>Новая</option>
                <option value="in_progress" ${o.status === "in_progress" ? "selected" : ""}>В работе</option>
                <option value="done" ${o.status === "done" ? "selected" : ""}>Выполнена</option>
              </select>
              <button class="btn btn-outline btn-sm" style="color:var(--red);" onclick="deleteOrder('${o.id}')">×</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;

  el.querySelectorAll("[data-copy-contact]").forEach((btn) => {
    btn.addEventListener("click", () => copyTextSafe(btn.dataset.copyContact || ""));
  });
}

window.updateOrderStatus = async function (id, status) {
  await adminFetch(`/api/orders/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status })
  });
  showToast("Статус заявки обновлён");
  loadAdminData(true);
};

window.deleteOrder = async function (id) {
  await adminFetch(`/api/orders/${id}`, { method: "DELETE" });
  showToast("Заявка удалена");
  loadAdminData(true);
};

function renderSettings() {
  const s = adminData.settings || {};
  document.getElementById("tab-settings").innerHTML = `
    <div class="settings-grid">
      <div class="panel-card">
        <h3>Контакты магазина и уведомления</h3>
        <p style="font-size:0.86rem; color:var(--muted); margin-bottom:14px;">
          Все новые заказы приходят прямо в Telegram. Здесь можно поменять контакты или проверить уведомления.
        </p>
        <form id="settingsForm">
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label">Имя менеджера</label>
              <input id="setMgrName" class="input-light full-width" value="${esc(s.managerName || "Роман")}" />
            </div>
            <div class="form-group">
              <label class="form-label">Телефон</label>
              <input id="setMgrPhone" class="input-light full-width" value="${esc(s.managerPhone || "+7 910 002-08-27")}" />
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label">Telegram для связи</label>
              <input id="setMgrTg" class="input-light full-width" value="${esc(s.managerTelegram || "@Roman_hockeynaya_forma")}" />
            </div>
            <div class="form-group">
              <label class="form-label">Пароль для входа с компьютера</label>
              <input id="setAdminPass" class="input-light full-width" value="${esc(s.adminPassword || "admin")}" />
            </div>
          </div>

          <details class="extra-details">
            <summary>🔧 Технические настройки (для разработчика) ▾</summary>
            <div class="form-group">
              <label class="form-label">Подзаголовок в шапке</label>
              <input id="setCity" class="input-light full-width" value="${esc(s.city || "")}" />
            </div>
            <div class="form-group">
              <label class="form-label">Telegram Bot Token</label>
              <input id="tgToken" class="input-light full-width" value="${esc(s.telegramBotToken || "")}" />
            </div>
            <div class="form-group">
              <label class="form-label">Telegram Admin Chat IDs (1788563985 и 368918854 закреплены навсегда)</label>
              <input id="tgChatId" class="input-light full-width" value="${esc(s.telegramChatId || "1788563985, 368918854")}" />
            </div>
            <div class="form-group">
              <label class="form-label">HTTPS URL приложения</label>
              <input id="tgWebAppUrl" class="input-light full-width" value="${esc(s.webAppUrl || "")}" placeholder="https://your-app.onrender.com" />
            </div>
            <div style="font-size:0.78rem; color:var(--muted); margin-bottom:10px;">
              🛡️ Защита от DDoS активна · Заблокировано запросов: ${adminData.security?.blockedTotal || 0} · Банов IP: ${adminData.security?.activeBans || 0}
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" id="downloadBackupBtn">⬇️ Скачать копию файла</button>
              <label class="btn btn-ice btn-sm" style="cursor:pointer;">
                ⬆️ Восстановить из файла
                <input type="file" id="restoreBackupInput" accept=".json,application/json" style="display:none;" />
              </label>
            </div>
          </details>

          <div style="display:flex; gap:10px; flex-wrap:wrap;">
            <button type="submit" class="btn btn-red" style="flex:1; min-height:44px;">Сохранить настройки</button>
            <button type="button" class="btn btn-ice" id="testTgBtn" style="min-height:44px;">🔔 Проверить уведомления</button>
          </div>
        </form>
      </div>

      <div class="panel-card">
        <h3>💾 Сохранить копию базы</h3>
        <p style="font-size:0.86rem; color:var(--muted); margin-bottom:12px;">
          Нажмите кнопку — бот пришлёт резервную копию всех ваших товаров и заявок прямо вам в Telegram.
        </p>
        <button type="button" class="btn btn-ice full-width" id="backupTgBtn" style="min-height:44px; margin-bottom:18px;">
          📤 Отправить копию базы в Telegram
        </button>

        <h3 style="margin-top:8px; padding-top:16px; border-top:1px solid var(--border);">⭐ Добавить отзыв покупателя</h3>
        <form id="reviewForm">
          <div class="form-group">
            <label class="form-label">Имя покупателя</label>
            <input id="revAuthor" class="input-light full-width" required placeholder="Дмитрий К." />
          </div>
          <div class="form-group">
            <label class="form-label">Что купил</label>
            <input id="revItem" class="input-light full-width" required placeholder="Коньки True Catalyst 7X4" />
          </div>
          <div class="form-group">
            <label class="form-label">Текст отзыва</label>
            <textarea id="revText" class="input-light full-width" rows="3" required placeholder="Отзыв покупателя..."></textarea>
          </div>
          <button type="submit" class="btn btn-dark full-width" style="min-height:44px;">Добавить отзыв</button>
        </form>
      </div>
    </div>
  `;

  document.getElementById("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await adminFetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        telegramBotToken: document.getElementById("tgToken").value.trim(),
        telegramChatId: document.getElementById("tgChatId").value.trim(),
        webAppUrl: document.getElementById("tgWebAppUrl").value.trim(),
        managerName: document.getElementById("setMgrName").value.trim(),
        managerPhone: document.getElementById("setMgrPhone").value.trim(),
        managerTelegram: document.getElementById("setMgrTg").value.trim(),
        city: document.getElementById("setCity").value.trim(),
        adminPassword: document.getElementById("setAdminPass").value.trim() || "admin"
      })
    });
    showToast("Настройки сохранены");
    loadAdminData(true);
  });

  document.getElementById("testTgBtn").addEventListener("click", async () => {
    const res = await adminFetch("/api/test-telegram", { method: "POST" });
    const data = await res.json();
    if (res.ok && data.ok) {
      showToast(`✅ Отправлено админам: ${data.sentCount} из ${data.totalAdmins}`);
    } else {
      showToast(`❌ ${data.error || (data.errors && data.errors[0]) || "Ошибка отправки"}`);
    }
  });

  document.getElementById("backupTgBtn").addEventListener("click", async () => {
    const res = await adminFetch("/api/admin/backup", { method: "POST" });
    const data = await res.json();
    if (res.ok && data.ok) {
      showToast(`💾 Бэкап отправлен в Telegram (${data.sentCount} из ${data.totalAdmins})`);
    } else {
      showToast(`❌ ${data.error || "Ошибка бэкапа"}`);
    }
  });

  document.getElementById("downloadBackupBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({
      settings: adminData.settings,
      products: adminData.products,
      reviews: adminData.reviews,
      orders: adminData.orders
    }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hockeynaya-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast("⬇️ Файл бэкапа скачан");
  });

  document.getElementById("restoreBackupInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm("Восстановить базу товаров и заявок из выбранного JSON-файла?")) {
      e.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await adminFetch("/api/admin/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed)
      });
      const out = await res.json();
      if (res.ok && out.ok) {
        showToast(`✅ Восстановлено: ${out.products} товаров, ${out.orders} заявок`);
        loadAdminData(true);
      } else {
        showToast(`❌ ${out.error || "Ошибка восстановления"}`);
      }
    } catch (_) {
      showToast("❌ Неверный JSON-файл");
    }
    e.target.value = "";
  });

  document.getElementById("reviewForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await adminFetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        author: document.getElementById("revAuthor").value.trim(),
        item: document.getElementById("revItem").value.trim(),
        text: document.getElementById("revText").value.trim(),
        rating: 5,
        dealType: "Отзыв из чата @reviews_hockeynaya_forma"
      })
    });
    showToast("Отзыв добавлен");
    e.target.reset();
    loadAdminData(true);
  });
}

// Product Add / Edit Modal with Category Picker & Dynamic Variant Editor
let editingVariants = [];
let editingImages = [];
let selectedCategory = "Клюшка вратарская";

window.openProductModal = function (prodId = null) {
  const existing = prodId ? (adminData.products || []).find((p) => p.id === prodId) : null;
  selectedCategory = existing ? existing.category : "Клюшка вратарская";
  const cfg = getCatConfig(selectedCategory);

  const p = existing || {
    brand: "Warrior",
    model: "",
    category: selectedCategory,
    level: "SR / PRO",
    price: "",
    stock: 1,
    badge: "",
    description: "",
    image: "assets/logo.jpg",
    images: [],
    variants: [{ ...cfg.defaultVariant }],
    active: true
  };

  editingVariants = JSON.parse(JSON.stringify(p.variants || [{ ...cfg.defaultVariant }]));
  editingImages = [...(p.images && p.images.length ? p.images : (p.image && p.image !== "assets/logo.jpg" ? [p.image] : []))];

  document.getElementById("productModalBody").innerHTML = `
    <h3 class="font-display" style="font-size:1.5rem; margin-bottom:8px;">
      ${existing ? "Редактировать: " + esc(p.brand) + " " + esc(p.model) : "Добавить новый товар"}
    </h3>
    <form id="productForm">
      <div class="step-section-title" style="margin-top:4px; border-top:none; padding-top:0;">Шаг 1. Что добавляем?</div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Для кого товар *</label>
          <select id="prSection" class="select-light full-width">
            <option value="Вратари" ${(p.section || "Вратари") === "Вратари" ? "selected" : ""}>🥅 Вратари</option>
            <option value="Полевые" ${p.section === "Полевые" ? "selected" : ""}>🏒 Полевые</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Бренд *</label>
          <select id="prBrand" class="select-light full-width">
            ${BRANDS.map((b) => `<option value="${b}" ${p.brand === b ? "selected" : ""}>${b}</option>`).join("")}
          </select>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Категория *</label>
        <div class="cat-picker-grid" id="catPickerGrid">
          ${CATEGORIES.map((c) => `
            <button type="button" class="cat-pick-btn ${c.name === selectedCategory ? "active" : ""}" data-pick-cat="${c.name}">
              ${c.icon} ${c.name}
            </button>
          `).join("")}
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Название модели *</label>
        <input id="prModel" class="input-light full-width" required value="${esc(p.model)}" placeholder="${esc(cfg.modelPlaceholder)}" />
      </div>

      <div class="step-section-title">Шаг 2. Фото и цена</div>

      <div class="form-group">
        <label class="photo-upload-btn" for="prFileUpload">
          📷 Выбрать фото с телефона / компьютера
        </label>
        <input id="prFileUpload" type="file" accept="image/*" multiple style="display:none;" />
        <div id="imagesPreviewRow" style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;"></div>
        <input id="prImage" type="hidden" value="${esc(editingImages[0] || "")}" />
      </div>

      <div class="form-group">
        <label class="form-label">Цена в рублях (можно оставить пустым — будет «По запросу»)</label>
        <input id="prPrice" type="number" class="input-light full-width" value="${p.price || ""}" placeholder="Например: 25000" />
      </div>

      <div class="step-section-title" id="variantsLabel">Шаг 3. Размеры и наличие</div>
      <div class="form-group">
        <div id="quickSizeBuilder" class="quick-size-box"></div>
        <div id="variantsCountHeader" style="font-size:0.82rem; color:#94a3b8; font-weight:700; margin-bottom:6px;"></div>
        <div id="variantsContainer"></div>
      </div>

      <details class="extra-details" ${p.description || p.badge ? "open" : ""}>
        <summary>+ Дополнительно (описание, наклейка «Новинка / Топ») ▾</summary>
        <div class="form-row-2">
          <div class="form-group">
            <label class="form-label">Уровень</label>
            <input id="prLevel" class="input-light full-width" value="${esc(p.level || "")}" placeholder="PRO / SR / JR" />
          </div>
          <div class="form-group">
            <label class="form-label">Наклейка на фото</label>
            <input id="prBadge" class="input-light full-width" value="${esc(p.badge || "")}" placeholder="Новинка / Топ / Хит" />
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Описание товара</label>
          <textarea id="prDesc" class="input-light full-width" rows="2" placeholder="Особенности модели, комплектация...">${esc(p.description || "")}</textarea>
        </div>
      </details>

      <button type="submit" class="btn btn-red full-width" style="min-height:48px; font-size:1rem;">
        ${existing ? "💾 Сохранить изменения" : "✅ Добавить товар в магазин"}
      </button>

      ${existing ? `
        <button type="button" class="btn btn-outline full-width" style="margin-top:10px; color:#f87171; border-color:rgba(248,113,113,0.35); min-height:44px;" onclick="document.getElementById('productModal').classList.remove('open'); deleteProduct('${esc(existing.id)}')">
          🗑 Удалить этот товар
        </button>
      ` : ""}
    </form>
  `;

  updateCategoryLabels();
  renderVariantsEditor();
  renderImagesEditor();

  // Category quick-picker buttons
  document.querySelectorAll("#catPickerGrid .cat-pick-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedCategory = btn.dataset.pickCat;
      document.querySelectorAll("#catPickerGrid .cat-pick-btn").forEach((b) => b.classList.toggle("active", b === btn));
      const newCfg = getCatConfig(selectedCategory);
      document.getElementById("prModel").placeholder = newCfg.modelPlaceholder;
      if (!existing) {
        editingVariants = [];
      }
      quickHand = newCfg.hasHand ? newCfg.handOptions[0] : "";
      quickCurve = "P29";
      updateCategoryLabels();
      renderQuickSizeBuilder();
      renderVariantsEditor();
    });
  });

  function syncModalCategoriesForSection() {
    const sec = document.getElementById("prSection").value;
    const allowed = sec === "Полевые"
      ? ["Клюшка игрока", "Коньки игрока", "Щитки игрока", "Краги", "Шлем игрока", "Нагрудник игрока", "Трусы (шорты) игрока", "Налокотники", "Аксессуары"]
      : ["Клюшка вратарская", "Коньки вратаря", "Щитки вратаря", "Блин / Ловушка", "Шлем вратаря", "Нагрудник вратаря", "Трусы (шорты) вратаря", "Аксессуары"];
    document.querySelectorAll("#catPickerGrid .cat-pick-btn").forEach((btn) => {
      btn.style.display = allowed.includes(btn.dataset.pickCat) ? "" : "none";
    });
    if (!allowed.includes(selectedCategory)) {
      selectedCategory = allowed[0];
      document.querySelectorAll("#catPickerGrid .cat-pick-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.pickCat === selectedCategory)
      );
      const newCfg = getCatConfig(selectedCategory);
      document.getElementById("prModel").placeholder = newCfg.modelPlaceholder;
      if (!existing) editingVariants = [];
      updateCategoryLabels();
      renderVariantsEditor();
    }
    renderQuickSizeBuilder();
  }

  document.getElementById("prSection").addEventListener("change", syncModalCategoriesForSection);
  syncModalCategoriesForSection();

  // Upload images with automatic client-side compression and real error handling
  document.getElementById("prFileUpload").addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    showToast("⏳ Сжатие и загрузка фото...");
    let okCount = 0;
    let lastErr = "";
    for (const file of files) {
      try {
        const dataUrl = await compressImageFile(file);
        const res = await adminFetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: "photo.jpg", data: dataUrl })
        });
        const out = await res.json();
        if (res.ok && out.url) {
          editingImages.push(out.url);
          document.getElementById("prImage").value = editingImages[0];
          okCount++;
        } else {
          lastErr = out.error || `Ошибка ${res.status}`;
        }
      } catch (_) {
        lastErr = "Нет связи с сервером";
      }
    }
    e.target.value = "";
    renderImagesEditor();
    if (okCount > 0) {
      showToast(`✅ Загружено фото: ${okCount}`);
    } else {
      showToast(`❌ Не удалось загрузить фото: ${lastErr || "проверьте формат"}`);
    }
  });

  document.getElementById("productModal").classList.add("open");

  // Prevent mobile keyboard "Done / Enter" button from accidentally submitting the product form
  document.getElementById("productForm").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") {
      e.preventDefault();
      e.target.blur();
    }
  });

  document.getElementById("productForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!existing && editingVariants.length === 0) {
      showToast("👇 Нажмите хотя бы на 1 размер в Шаге 3!");
      document.getElementById("quickSizeBuilder")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const avail = editingVariants.filter((v) => Number(v.qty) > 0);
    const totalStock = avail.reduce((sum, v) => sum + Number(v.qty || 0), 0);
    const manualImg = document.getElementById("prImage").value.trim();
    const finalImages = editingImages.length ? editingImages : (manualImg ? [manualImg] : ["assets/logo.jpg"]);

    const payload = {
      section: document.getElementById("prSection").value,
      brand: document.getElementById("prBrand").value,
      model: document.getElementById("prModel").value.trim(),
      category: selectedCategory,
      level: document.getElementById("prLevel").value.trim(),
      price: document.getElementById("prPrice").value ? Number(document.getElementById("prPrice").value) : null,
      badge: document.getElementById("prBadge").value.trim(),
      description: document.getElementById("prDesc").value.trim(),
      image: finalImages[0],
      images: finalImages,
      variants: editingVariants,
      stock: totalStock,
      hands: Array.from(new Set(avail.map((v) => v.hand).filter(Boolean))),
      sizes: Array.from(new Set(avail.map((v) => v.size).filter(Boolean))),
      colors: Array.from(new Set(avail.map((v) => v.color).filter(Boolean))),
      active: p.active !== false
    };

    try {
      const res = existing
        ? await adminFetch(`/api/products/${existing.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          })
        : await adminFetch("/api/products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
          });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        showToast(`❌ ${err.error || "Ошибка сохранения"}`);
        return;
      }
      showToast(existing ? "✅ Изменения сохранены" : `✅ Товар добавлен в «${selectedCategory}»`);
      document.getElementById("productModal").classList.remove("open");
      loadAdminData(true);
    } catch (_) {
      showToast("❌ Нет соединения с сервером");
    }
  });
};

let quickHand = "L";
let quickCurve = "P29";
let quickColor = "Стандарт";
const QUICK_COLORS = ["Стандарт", "Белый", "Чёрный", "Серый", "Синий", "Красный", "Зелёный", "Бело/чёрный", "Бело/красный", "Бело/золотой"];
const GOALIE_PAD_EXTRA_COLORS = ["Бело/светло-синий", "Бело/тёмно-синий", "Бело/чёрно/красный", "Бело/синий"];

function getQuickColors(cat, section) {
  if (cat === "Щитки вратаря" || (cat === "Щитки" && section !== "Полевые")) {
    return [...QUICK_COLORS, ...GOALIE_PAD_EXTRA_COLORS];
  }
  return QUICK_COLORS;
}

function getQuickPresets(cat, section) {
  if (cat === "Клюшка вратарская") return ['20"', '21"', '22"', '23"', '24"', '25"', '26"', '27"'];
  if (cat === "Клюшка игрока") return ["30", "40", "50", "55", "65", "75", "80", "85", "95"];
  if (cat === "Коньки вратаря" || cat === "Коньки игрока" || cat === "Коньки") return ["2.5D", "3R", "4R", "5R", "6R", "7R", "8R", "8.5R", "9R", "9.5R", "10R", "8.5 FIT2", "9 FIT2", "10 FIT2"];
  if (cat === "Щитки игрока") return ['11"', '12"', '13"', '14"'];
  if (cat === "Щитки вратаря") return ["24+0.5", "26+1", "28+1", "30+1", "31+1", "31+2", "33+1.5", "34+1.5", "35+2", "36+2"];
  if (cat === "Щитки") {
    return section === "Полевые"
      ? ['11"', '12"', '13"', '14"']
      : ["24+0.5", "26+1", "28+1", "30+1", "31+1", "33+1.5", "34+1.5"];
  }
  if (cat === "Блин / Ловушка") return ["YTH", "JR", "INT", "SR"];
  if (cat === "Краги") return ['9"', '10"', '11"', '12"', '13"', '14"', '15"'];
  if (cat === "Шлем вратаря" || cat === "Шлем игрока" || cat === "Шлем") return ["YTH", "JR", "SR S", "SR S/M", "SR M", "SR L"];
  if (
    cat === "Нагрудник вратаря" || cat === "Нагрудник игрока" || cat === "Нагрудник" ||
    cat === "Трусы (шорты) вратаря" || cat === "Трусы (шорты) игрока" || cat === "Трусы" ||
    cat === "Налокотники"
  ) {
    return ["JR S", "JR M", "JR L", "JR S/M", "JR L/XL", "INT S/M", "INT M/L", "INT L/XL", "SR S", "SR M", "SR L", "SR XL"];
  }
  return ["Универсальный", "JR", "SR"];
}

function addOrIncrementVariant(sizeVal, extraVal = "") {
  const cfg = getCatConfig(selectedCategory);
  const handVal = cfg.hasHand ? (quickHand || cfg.handOptions[0]) : "";
  const colorInputEl = document.getElementById("quickColorInput");
  const colorVal = (colorInputEl ? colorInputEl.value : quickColor).trim() || "Стандарт";
  quickColor = colorVal;
  const isPlayerStick = selectedCategory === "Клюшка игрока";
  const finalSize = isPlayerStick ? quickCurve : sizeVal;
  const finalExtra = isPlayerStick ? sizeVal : extraVal;

  const found = editingVariants.find(
    (v) =>
      (v.hand || "") === handVal &&
      v.size === finalSize &&
      (v.extra || "") === finalExtra &&
      (v.color || "Стандарт").trim().toLowerCase() === colorVal.toLowerCase()
  );
  if (found) {
    found.qty = Number(found.qty || 0) + 1;
  } else {
    editingVariants.push({
      hand: handVal,
      size: finalSize,
      extra: finalExtra,
      color: colorVal,
      qty: 1
    });
  }
  renderVariantsEditor();
}

window.duplicateVariantWithNewColor = function (i) {
  const src = editingVariants[i];
  if (!src) return;
  const curColor = (src.color || "").trim().toLowerCase();
  const usedColors = new Set(
    editingVariants
      .filter((v) => v.size === src.size && (v.hand || "") === (src.hand || "") && (v.extra || "") === (src.extra || ""))
      .map((v) => (v.color || "").trim().toLowerCase())
  );
  const sec = document.getElementById("prSection")?.value || "Вратари";
  const nextColor = getQuickColors(selectedCategory, sec).find((c) => c !== "Стандарт" && !usedColors.has(c.toLowerCase()) && c.toLowerCase() !== curColor) || "";
  editingVariants.splice(i + 1, 0, {
    hand: src.hand || "",
    size: src.size || "",
    extra: src.extra || "",
    color: nextColor,
    qty: 1
  });
  renderVariantsEditor();
  renderQuickSizeBuilder();
  showToast(`Добавлен ещё один цвет для размера ${src.size}`);
  setTimeout(() => {
    const inp = document.getElementById(`var-color-${i + 1}`);
    if (inp) inp.focus();
  }, 60);
};

function renderQuickSizeBuilder() {
  const box = document.getElementById("quickSizeBuilder");
  if (!box) return;
  const cfg = getCatConfig(selectedCategory);
  const sec = document.getElementById("prSection")?.value || "Вратари";
  if (cfg.hasHand && !cfg.handOptions.includes(quickHand)) quickHand = cfg.handOptions[0];
  const presets = getQuickPresets(selectedCategory, sec);
  const isPlayerStick = selectedCategory === "Клюшка игрока";

  box.innerHTML = `
    <div style="font-size:0.78rem; color:#94a3b8; font-weight:700; margin-bottom:8px;">
      👆 Выберите цвет (если нужно несколько цветов на одном размере) и нажмите на размер — повторный клик прибавит +1 шт.
    </div>
    ${cfg.hasHand ? `
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <span style="font-size:0.78rem; color:#cbd5e1; font-weight:700;">Хват:</span>
        ${cfg.handOptions.map((h) => `
          <button type="button" class="qsize-btn ${quickHand === h ? "active" : ""}" data-qhand="${h}">
            ${h === "L" ? "Левый (L)" : h === "R" ? "Правый (R)" : h}
          </button>
        `).join("")}
      </div>
    ` : ""}
    ${isPlayerStick ? `
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:8px;">
        <span style="font-size:0.78rem; color:#cbd5e1; font-weight:700;">Загиб:</span>
        ${["P28", "P29", "P92", "W03", "W28"].map((c) => `
          <button type="button" class="qsize-btn ${quickCurve === c ? "active" : ""}" data-qcurve="${c}">${c}</button>
        `).join("")}
      </div>
    ` : ""}
    <div style="margin-bottom:10px;">
      <span style="font-size:0.78rem; color:#cbd5e1; font-weight:700;">Цвет: <strong style="color:#38bdf8;">${esc(quickColor)}</strong></span>
      <div class="quick-size-chips">
        ${getQuickColors(selectedCategory, sec).map((col) => `
          <button type="button" class="qsize-btn ${quickColor.toLowerCase() === col.toLowerCase() ? "active" : ""}" data-qcolor="${esc(col)}">${esc(col)}</button>
        `).join("")}
      </div>
    </div>
    <div style="margin-bottom:10px;">
      <span style="font-size:0.78rem; color:#cbd5e1; font-weight:700;">${isPlayerStick ? "Нажмите на флекс:" : "Нажмите на размер:"}</span>
      <div class="quick-size-chips">
        ${presets.map((sz) => {
          const cnt = editingVariants
            .filter((v) =>
              (isPlayerStick ? (v.extra === sz && v.size === quickCurve) : v.size === sz) &&
              (!cfg.hasHand || (v.hand || "") === quickHand) &&
              (v.color || "Стандарт").trim().toLowerCase() === quickColor.trim().toLowerCase()
            )
            .reduce((s, v) => s + Number(v.qty || 0), 0);
          return `<button type="button" class="qsize-btn ${cnt > 0 ? "active" : ""}" data-qsize='${esc(sz)}'>${esc(sz)}${cnt > 0 ? ` (${cnt})` : ""}</button>`;
        }).join("")}
      </div>
    </div>
    <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; padding-top:8px; border-top:1px solid rgba(56,189,248,0.12);">
      <input id="quickCustomSize" class="input-light" style="flex:1; min-width:130px; padding:7px 10px; font-size:0.82rem;" placeholder="Другой размер..." />
      <input id="quickColorInput" class="input-light" style="flex:1; min-width:120px; padding:7px 10px; font-size:0.82rem;" value="${esc(quickColor === "Стандарт" ? "" : quickColor)}" placeholder="Свой цвет (напр. Чёрно-синий)" />
      <button type="button" class="btn btn-ice btn-sm" id="quickAddCustomBtn">+ Свой</button>
    </div>
  `;

  box.querySelectorAll("[data-qhand]").forEach((b) =>
    b.addEventListener("click", () => {
      quickHand = b.dataset.qhand;
      renderQuickSizeBuilder();
    })
  );
  box.querySelectorAll("[data-qcurve]").forEach((b) =>
    b.addEventListener("click", () => {
      quickCurve = b.dataset.qcurve;
      renderQuickSizeBuilder();
    })
  );
  box.querySelectorAll("[data-qcolor]").forEach((b) =>
    b.addEventListener("click", () => {
      quickColor = b.dataset.qcolor;
      renderQuickSizeBuilder();
    })
  );
  const colorInp = document.getElementById("quickColorInput");
  if (colorInp) {
    colorInp.addEventListener("input", (e) => {
      quickColor = e.target.value.trim() || "Стандарт";
    });
  }
  box.querySelectorAll("[data-qsize]").forEach((b) =>
    b.addEventListener("click", () => {
      addOrIncrementVariant(b.dataset.qsize);
      renderQuickSizeBuilder();
    })
  );
  document.getElementById("quickAddCustomBtn").addEventListener("click", () => {
    const val = document.getElementById("quickCustomSize").value.trim();
    if (!val) {
      showToast("Введите размер");
      return;
    }
    addOrIncrementVariant(val);
    document.getElementById("quickCustomSize").value = "";
    renderQuickSizeBuilder();
  });
}

function updateCategoryLabels() {
  const lbl = document.getElementById("variantsLabel");
  if (!lbl) return;
  lbl.textContent = `Шаг 3. Размеры и наличие (${selectedCategory})`;
}

function renderImagesEditor() {
  const row = document.getElementById("imagesPreviewRow");
  if (!row) return;
  row.innerHTML = editingImages.map((img, i) => `
    <div style="position:relative; width:64px; height:64px; border:1px solid var(--border); border-radius:8px; padding:3px; background:#fff;">
      <img src="${esc(img)}" style="width:100%; height:100%; object-fit:cover; border-radius:5px;" />
      <button type="button" onclick="editingImages.splice(${i},1); document.getElementById('prImage').value=editingImages[0]||''; renderImagesEditor();" style="position:absolute; top:-6px; right:-6px; width:20px; height:20px; border-radius:50%; border:none; background:var(--red); color:#fff; font-size:12px; cursor:pointer;">×</button>
    </div>
  `).join("");
}

window.stepEditingVariantQty = function (i, delta) {
  if (!editingVariants[i]) return;
  editingVariants[i].qty = Math.max(0, Number(editingVariants[i].qty || 0) + delta);
  renderVariantsEditor();
  renderQuickSizeBuilder();
};

function renderVariantsEditor() {
  const c = document.getElementById("variantsContainer");
  const hdr = document.getElementById("variantsCountHeader");
  if (hdr) {
    const totalUnits = editingVariants.reduce((s, v) => s + Number(v.qty || 0), 0);
    hdr.textContent = editingVariants.length
      ? `Добавлено размеров: ${editingVariants.length} (всего в наличии: ${totalUnits} шт.)`
      : "Список размеров пока пуст";
  }
  if (!editingVariants.length) {
    c.innerHTML = `<div style="text-align:center; padding:14px; color:#64748b; font-size:0.84rem; border:1px dashed var(--border); border-radius:10px;">Укажите размер выше и нажмите «+ Добавить размер в список»</div>`;
    return;
  }

  c.innerHTML = editingVariants.map((v, i) => {
    const labelParts = [];
    if (v.size) labelParts.push(v.size);
    if (v.extra && v.extra !== v.size) labelParts.push(selectedCategory === "Клюшка игрока" ? `${v.extra} flex` : v.extra);
    if (v.hand) labelParts.push(v.hand === "L" ? "Левый (L)" : v.hand === "R" ? "Правый (R)" : v.hand);
    const title = labelParts.join(" · ") || "Стандарт";
    return `
      <div class="v-card">
        <div class="v-card-title">${esc(title)}</div>
        <div class="v-card-controls">
          <input id="var-color-${i}" class="input-light" style="width:130px; padding:6px 8px;" value="${esc(v.color || "Стандарт")}" placeholder="Цвет" oninput="editingVariants[${i}].color = this.value.trim() || 'Стандарт'" />
          <button type="button" class="qsize-btn" title="Добавить ещё один цвет для этого же размера" onclick="duplicateVariantWithNewColor(${i})">🎨 + цвет</button>
          <div class="stock-stepper">
            <button type="button" class="step-btn" onclick="stepEditingVariantQty(${i}, -1)">−</button>
            <strong style="min-width:44px; text-align:center; color:${Number(v.qty) > 0 ? "#10b981" : "#f87171"};">${Number(v.qty || 0)} шт.</strong>
            <button type="button" class="step-btn" onclick="stepEditingVariantQty(${i}, 1)">+</button>
          </div>
          <button type="button" class="step-btn" style="color:#f87171;" title="Удалить вариант" onclick="editingVariants.splice(${i},1); renderVariantsEditor(); renderQuickSizeBuilder();">×</button>
        </div>
      </div>
    `;
  }).join("");
}

document.getElementById("addProductBtn").addEventListener("click", () => openProductModal(null));
document.getElementById("closeProductModal").addEventListener("click", () => document.getElementById("productModal").classList.remove("open"));

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentTab = btn.dataset.tab;
    renderCurrentTab();
  });
});

// Reliable mobile keyboard dismissal (tap outside + floating "Готово" button)
function setupKeyboardDismiss() {
  let kbBtn = document.getElementById("kbDismissBtn");
  if (!kbBtn) {
    kbBtn = document.createElement("button");
    kbBtn.id = "kbDismissBtn";
    kbBtn.type = "button";
    kbBtn.className = "kb-dismiss-btn";
    kbBtn.textContent = "⌨️ Скрыть клавиатуру";
    kbBtn.addEventListener("mousedown", (e) => { e.preventDefault(); });
    kbBtn.addEventListener("click", () => {
      if (document.activeElement) document.activeElement.blur();
      kbBtn.classList.remove("show");
    });
    document.body.appendChild(kbBtn);
  }

  document.addEventListener("focusin", (e) => {
    if (["INPUT", "TEXTAREA"].includes(e.target?.tagName) && e.target.type !== "file" && e.target.type !== "checkbox") {
      kbBtn.classList.add("show");
    }
  });
  document.addEventListener("focusout", () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || !["INPUT", "TEXTAREA"].includes(a.tagName)) {
        kbBtn.classList.remove("show");
      }
    }, 120);
  });

  let touchY = 0;
  document.addEventListener("touchstart", (e) => {
    touchY = e.touches[0]?.clientY || 0;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const active = document.activeElement;
    if (!active || !["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
    const moved = Math.abs((e.changedTouches[0]?.clientY || 0) - touchY);
    if (moved < 10 && !e.target.closest("input, textarea, select, button")) {
      active.blur();
    }
  }, { passive: true });
}

setupKeyboardDismiss();

(async () => {
  if (sessionStorage.getItem("hfg_admin_token")) {
    enterAdmin();
  } else {
    await tryTelegramAutoAuth();
  }
})();
