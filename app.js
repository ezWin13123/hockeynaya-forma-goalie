const tg = window.Telegram?.WebApp || null;
const isTgWebApp = Boolean(tg && tg.initData);

if (tg) {
  try {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    if (tg.enableClosingConfirmation) tg.enableClosingConfirmation();
    if (tg.setHeaderColor) tg.setHeaderColor("#090c12");
    if (tg.setBackgroundColor) tg.setBackgroundColor("#090c12");
    if (isTgWebApp) document.body.classList.add("is-tg-webapp");
  } catch (e) {
    console.warn("Telegram WebApp init warning:", e);
  }
}

// Strict HTML escaping to prevent XSS
function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getTgUser() {
  const u = tg?.initDataUnsafe?.user;
  if (!u) return null;
  return {
    id: u.id,
    username: u.username || "",
    firstName: u.first_name || "",
    lastName: u.last_name || ""
  };
}

function getTgPrefillName() {
  const u = getTgUser();
  if (!u) return "";
  return [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
}

function getTgPrefillContact(method) {
  if (method !== "Telegram") return "";
  const u = getTgUser();
  if (u?.username) return `@${u.username}`;
  return "";
}

function tgHaptic(type = "light") {
  try {
    if (!tg?.HapticFeedback) return;
    if (type === "success" || type === "error" || type === "warning") {
      tg.HapticFeedback.notificationOccurred(type);
    } else {
      tg.HapticFeedback.impactOccurred(type);
    }
  } catch (_) {}
}

function syncTgBackButton() {
  if (!tg?.BackButton) return;
  const anyOpen = Boolean(document.querySelector(".modal-backdrop.open, .lightbox-backdrop.open, #filterSidebar.open"));
  if (anyOpen) tg.BackButton.show();
  else tg.BackButton.hide();
}

function openModalEl(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("open");
  syncTgBackButton();
}

function closeModalEl(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("open");
  if (id === "orderModal") {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("product")) {
        url.searchParams.delete("product");
        history.replaceState(null, "", url.pathname + url.search);
      }
    } catch (_) {}
  }
  syncTgBackButton();
}

if (tg?.BackButton) {
  tg.BackButton.onClick(() => {
    const lb = document.getElementById("photoLightbox");
    if (lb && lb.classList.contains("open")) {
      closeLightbox();
      return;
    }
    const sb = document.getElementById("filterSidebar");
    if (sb && sb.classList.contains("open")) {
      closeFilterDrawer();
      return;
    }
    for (const id of ["legalModal", "helpModal", "cartModal", "orderModal"]) {
      const el = document.getElementById(id);
      if (el && el.classList.contains("open")) {
        closeModalEl(id);
        return;
      }
    }
  });
}

// Admin access is exclusively via Telegram bot menu button (/start and /admin)

let storeData = {
  settings: {},
  products: [],
  reviews: []
};

let cart = JSON.parse(localStorage.getItem("hfg_cart") || "[]");

function saveCart() {
  localStorage.setItem("hfg_cart", JSON.stringify(cart));
  updateCartBadge();
}

function updateCartBadge() {
  const badge = document.getElementById("cartCountBadge");
  const totalQty = cart.reduce((sum, item) => sum + Number(item.quantity || 1), 0);
  if (badge) badge.textContent = totalQty;

  const floatCount = document.getElementById("tgFloatingCartCount");
  const floatTotal = document.getElementById("tgFloatingCartTotal");
  if (floatCount) floatCount.textContent = totalQty;
  if (floatTotal) {
    const totalSum = cart.reduce((sum, i) => sum + (Number(i.price || 0) * Number(i.quantity || 1)), 0);
    floatTotal.textContent = totalSum ? formatPrice(totalSum) : "По запросу";
  }
  document.body.classList.toggle("has-floating-cart", totalQty > 0);
}

function showStoreToast(msg, withCartLink = false) {
  const el = document.getElementById("storeToast");
  if (!el) return;
  el.innerHTML = withCartLink
    ? `<span>${esc(msg)}</span><button type="button" class="btn btn-red btn-sm" onclick="openCartModal()">Открыть корзину</button>`
    : `<span>${esc(msg)}</span>`;
  el.classList.add("show");
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove("show"), 4000);
}

const filterState = {
  section: "ALL",
  hand: "ALL",
  category: "ALL",
  goalieStickSize: "ALL",
  flex: "ALL",
  skateSize: "ALL",
  skateWidth: "ALL",
  padSize: "ALL",
  brand: "ALL",
  age: "ALL",
  color: "ALL",
  inStockOnly: true,
  search: "",
  sort: "default"
};

const CATEGORY_META = {
  "Клюшка вратарская": { icon: "🥅", sizeLabel: "Размер (длина)", extraLabel: "Уровень", hasHand: true },
  "Клюшка игрока": { icon: "🏒", sizeLabel: "Загиб", extraLabel: "Флекс", hasHand: true },
  "Коньки вратаря": { icon: "⛸️", sizeLabel: "Размер", extraLabel: "Полнота", hasHand: false },
  "Коньки игрока": { icon: "⛸️", sizeLabel: "Размер", extraLabel: "Полнота", hasHand: false },
  "Щитки вратаря": { icon: "🛡️", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Щитки игрока": { icon: "🛡️", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Блин / Ловушка": { icon: "🧤", sizeLabel: "Размер", extraLabel: "Версия", hasHand: true },
  "Краги": { icon: "🧤", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Шлем вратаря": { icon: "⛑️", sizeLabel: "Размер", extraLabel: "Серия", hasHand: false },
  "Шлем игрока": { icon: "⛑️", sizeLabel: "Размер", extraLabel: "Серия", hasHand: false },
  "Нагрудник вратаря": { icon: "🦺", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Нагрудник игрока": { icon: "🦺", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Трусы (шорты) вратаря": { icon: "🩳", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Трусы (шорты) игрока": { icon: "🩳", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Налокотники": { icon: "💪", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Аксессуары": { icon: "🎒", sizeLabel: "Размер", extraLabel: "Тип", hasHand: false }
};

function isSkateCat(cat) {
  return cat === "Коньки вратаря" || cat === "Коньки игрока" || cat === "Коньки";
}

function isPadCat(cat) {
  return cat === "Щитки вратаря" || cat === "Щитки игрока" || cat === "Щитки";
}

function getCatMeta(cat) {
  return CATEGORY_META[cat] || { icon: "🥅", sizeLabel: "Размер", extraLabel: "Параметр", hasHand: false };
}

const formatPrice = (value) =>
  value ? new Intl.NumberFormat("ru-RU").format(Number(value)) + " ₽" : "Цена по запросу";

function formatHandLabel(hand) {
  if (!hand) return "";
  if (hand === "L") return "Левый (L)";
  if (hand === "R") return "Правый (R)";
  if (hand === "Regular") return "Regular (обычный)";
  if (hand === "Full Right") return "Full Right (правый)";
  return hand;
}

function matchesHandFilter(variantHand, selectedHand) {
  if (selectedHand === "ALL") return true;
  if (!variantHand) return false;
  const h = String(variantHand).toLowerCase();
  if (selectedHand === "L") return h === "l" || h.includes("reg");
  if (selectedHand === "R") return h === "r" || h.includes("full");
  return true;
}

function matchesAgeFilter(product, variant, selectedAge) {
  if (selectedAge === "ALL") return true;
  const hay = `${product.level || ""} ${variant.size || ""} ${variant.extra || ""} ${product.model || ""}`.toUpperCase();
  return hay.includes(selectedAge);
}

function extractGoaliePaddleSize(sizeStr) {
  const m = String(sizeStr || "").match(/^(\d{2})/);
  return m ? m[1] : "";
}

function matchesSkateSize(sizeStr, range) {
  if (range === "ALL") return true;
  const s = String(sizeStr || "").toUpperCase();
  if (range === "YTH") return s.includes("YTH") || /^13(\.5)?\b/.test(s);
  const m = s.match(/^(\d+(?:\.\d+)?)/);
  if (!m) return false;
  const num = parseFloat(m[1]);
  if (s.includes("YTH")) return false;
  if (range === "2-4.5") return num >= 1 && num <= 4.5;
  if (range === "5-6.5") return num >= 5 && num <= 6.5;
  if (range === "7-8.5") return num >= 7 && num <= 8.5;
  if (range === "9-11") return num >= 9 && num <= 12;
  return true;
}

function matchesSkateWidth(variant, widthFilter) {
  if (widthFilter === "ALL") return true;
  const hay = `${variant.size || ""} ${variant.extra || ""}`.toUpperCase();
  if (widthFilter === "Regular") return /\b(REG|REGULAR|R|D)\b/.test(hay) || /\dR\b/.test(hay) || /\dD\b/.test(hay);
  if (widthFilter === "Wide") return /\b(WIDE|W|EE)\b/.test(hay) || /\dW\b/.test(hay) || /\dEE\b/.test(hay);
  if (widthFilter === "FIT2") return hay.includes("FIT2");
  if (widthFilter === "FIT3") return hay.includes("FIT3");
  return true;
}

const SECTION_CATEGORIES = {
  "Вратари": [
    "ALL", "Клюшка вратарская", "Коньки вратаря", "Щитки вратаря", "Блин / Ловушка", "Шлем вратаря", "Нагрудник вратаря", "Трусы (шорты) вратаря", "Аксессуары"
  ],
  "Полевые": [
    "ALL", "Клюшка игрока", "Коньки игрока", "Щитки игрока", "Краги", "Шлем игрока", "Нагрудник игрока", "Трусы (шорты) игрока", "Налокотники", "Аксессуары"
  ]
};

const GOALIE_PAD_SIZES = [
  { val: "24+0.5", label: "24+0.5 (YTH)" },
  { val: "26+1", label: "26+1 (JR)" },
  { val: "28+1", label: "28+1 (JR)" },
  { val: "30+1", label: "30+1 (JR)" },
  { val: "31+1", label: "31+1 (INT)" },
  { val: "33+1.5", label: "33+1.5 (SR)" },
  { val: "34+1.5", label: "34+1.5 (SR)" }
];

const PLAYER_PAD_SIZES = [
  { val: '11"', label: '11" (JR)' },
  { val: '12"', label: '12" (JR)' },
  { val: '13"', label: '13" (SR)' },
  { val: '14"', label: '14" (SR)' }
];

function syncSectionAndFilters() {
  const sec = filterState.section;
  const allowedCats = SECTION_CATEGORIES[sec] || null;

  // 1. Show only categories belonging to selected section
  document.querySelectorAll("#categoryFilters .cat-tab").forEach((btn) => {
    const c = btn.dataset.cat;
    const visible = !allowedCats || allowedCats.includes(c);
    btn.style.display = visible ? "" : "none";
  });

  // Reset incompatible category if user switched sections
  if (allowedCats && !allowedCats.includes(filterState.category)) {
    filterState.category = "ALL";
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) =>
      b.classList.toggle("active", b.dataset.cat === "ALL")
    );
  }

  // Reset incompatible sub-filters when switching sections
  if (sec === "Полевые" && filterState.goalieStickSize !== "ALL") {
    filterState.goalieStickSize = "ALL";
    document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((c) =>
      c.classList.toggle("active", c.dataset.gsize === "ALL")
    );
  }
  if (sec === "Вратари" && filterState.flex !== "ALL") {
    filterState.flex = "ALL";
    const fs = document.getElementById("flexSelect");
    if (fs) fs.value = "ALL";
  }

  // 2. Populate pad sizes matching the selected section
  const padSel = document.getElementById("padSizeSelect");
  if (padSel) {
    const curPad = filterState.padSize;
    let optsHtml = `<option value="ALL">Любой размер щитков</option>`;
    if (sec === "Вратари") {
      optsHtml += GOALIE_PAD_SIZES.map((o) => `<option value="${esc(o.val)}">${esc(o.label)}</option>`).join("");
    } else if (sec === "Полевые") {
      optsHtml += PLAYER_PAD_SIZES.map((o) => `<option value="${esc(o.val)}">${esc(o.label)}</option>`).join("");
    } else {
      optsHtml += `<optgroup label="Вратарские щитки">${GOALIE_PAD_SIZES.map((o) => `<option value="${esc(o.val)}">${esc(o.label)}</option>`).join("")}</optgroup>`;
      optsHtml += `<optgroup label="Полевые щитки">${PLAYER_PAD_SIZES.map((o) => `<option value="${esc(o.val)}">${esc(o.label)}</option>`).join("")}</optgroup>`;
    }
    padSel.innerHTML = optsHtml;
    const validVals = Array.from(padSel.options).map((o) => o.value);
    if (validVals.includes(curPad)) {
      padSel.value = curPad;
    } else {
      filterState.padSize = "ALL";
      padSel.value = "ALL";
    }
  }

  // 3. Show ONLY relevant sidebar filter blocks for current section + category
  const cat = filterState.category;
  const gBlock = document.getElementById("goalieStickSizeBlock");
  const fBlock = document.getElementById("playerFlexBlock");
  const sBlock = document.getElementById("skateSizeBlock");
  const pBlock = document.getElementById("padSizeBlock");
  const hBlock = document.getElementById("handFilterBlock");

  const showGoalieStick = (sec !== "Полевые") && (cat === "ALL" || cat === "Клюшка вратарская");
  const showPlayerFlex = (sec !== "Вратари") && (cat === "ALL" || cat === "Клюшка игрока");
  const showSkates = (cat === "ALL" || isSkateCat(cat));
  const showPads = (cat === "ALL" || isPadCat(cat));
  const showHand = (cat === "ALL" || cat === "Клюшка вратарская" || cat === "Клюшка игрока" || cat === "Блин / Ловушка");

  if (gBlock) gBlock.style.display = showGoalieStick ? "block" : "none";
  if (fBlock) fBlock.style.display = showPlayerFlex ? "block" : "none";
  if (sBlock) sBlock.style.display = showSkates ? "block" : "none";
  if (pBlock) pBlock.style.display = showPads ? "block" : "none";
  if (hBlock) {
    hBlock.style.display = showHand ? "block" : "none";
    if (!showHand && filterState.hand !== "ALL") {
      filterState.hand = "ALL";
      document.querySelectorAll("#handFilters .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.hand === "ALL"));
    }
    const titleEl = hBlock.querySelector(".filter-block-title");
    if (titleEl) {
      titleEl.textContent = sec === "Полевые" ? "Хват клюшки" : (sec === "Вратари" ? "Хват (клюшки и блин/ловушка)" : "Хват");
    }
  }

  // 4. Refresh brands list for current section so e.g. Wall doesn't show under Полевые
  populateBrandFilter();
}

function syncContextualFilters() {
  syncSectionAndFilters();
}

async function loadStore() {
  try {
    const res = await fetch("/api/store");
    storeData = await res.json();
    applyStoreSettings();
    populateColorFilter();
    populateBrandFilter();
    syncContextualFilters();
    renderCatalog();
    renderReviews();
    checkDeepLinkProduct();
  } catch (err) {
    console.error("Failed to load store:", err);
  }
}

function checkDeepLinkProduct() {
  try {
    const params = new URLSearchParams(window.location.search);
    const pid = params.get("product");
    if (pid && (storeData.products || []).some((p) => p.id === pid)) {
      openOrderModal(pid);
    }
  } catch (_) {}
}

function applyStoreSettings() {
  const s = storeData.settings || {};
  if (s.storeName) document.getElementById("headerBrandName").textContent = s.storeName.toUpperCase();
  if (s.city) document.getElementById("headerCity").textContent = s.city;
  if (s.tagline) document.getElementById("heroTagline").textContent = s.tagline;
  if (s.managerName) document.getElementById("heroManagerName").textContent = s.managerName;
  if (s.managerPhone) {
    const cleanTel = s.managerPhone.replace(/[^\d+]/g, "");
    const hp = document.getElementById("heroManagerPhone");
    if (hp) {
      hp.textContent = s.managerPhone;
      if (hp.tagName === "A") hp.href = `tel:${cleanTel}`;
    }
    const cp = document.getElementById("contactPhone");
    if (cp) {
      cp.textContent = `📞 ${s.managerPhone}`;
      if (cp.tagName === "A") cp.href = `tel:${cleanTel}`;
    }
  }
  if (s.managerTelegram) {
    const uname = s.managerTelegram.replace(/^@/, "");
    const url = `https://t.me/${uname}`;
    const htg = document.getElementById("heroManagerTg");
    if (htg) htg.href = url;
    const ctg = document.getElementById("contactTgLink");
    if (ctg) {
      ctg.href = url;
      ctg.textContent = `Telegram @${uname}`;
    }
  }
  if (s.channelUrl) {
    ["heroChannelLink", "contactChannelLink"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.href = s.channelUrl;
    });
  }
  if (s.reviewsUrl) {
    ["heroReviewsLink", "reviewsChatLink", "contactReviewsLink"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.href = s.reviewsUrl;
    });
  }

  const products = storeData.products || [];
  const totalUnits = products.reduce((sum, item) => sum + Number(item.stock || 0), 0);
  document.getElementById("metricModels").textContent = `${products.length}`;
  document.getElementById("metricUnits").textContent = `${totalUnits} шт.`;
}

function populateColorFilter() {
  const colors = new Set();
  (storeData.products || []).forEach((p) => {
    (p.variants || []).forEach((v) => {
      if (Number(v.qty) > 0 && v.color && v.color !== "Стандарт") {
        colors.add(v.color);
      }
    });
  });
  const select = document.getElementById("colorSelect");
  select.innerHTML = `<option value="ALL">Любой цвет</option>` +
    Array.from(colors).sort().map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
}

function populateBrandFilter() {
  const sec = filterState.section;
  const pool = (storeData.products || []).filter((p) => {
    if (sec !== "ALL") return (p.section || "Вратари") === sec;
    return true;
  });
  const brandSet = new Set(pool.map((p) => p.brand).filter(Boolean));
  if (sec !== "Полевые") {
    brandSet.add("Vaughn");
    brandSet.add("Brian's");
  }
  const brands = Array.from(brandSet).sort();
  if (filterState.brand !== "ALL" && !brands.includes(filterState.brand)) {
    filterState.brand = "ALL";
  }
  const container = document.getElementById("brandFilters");
  if (!container) return;
  container.innerHTML = `<button class="brand-item ${filterState.brand === "ALL" ? "active" : ""}" data-brand="ALL">Все</button>` +
    brands.map((b) => `<button class="brand-item ${filterState.brand === b ? "active" : ""}" data-brand="${esc(b)}">${esc(b)}</button>`).join("");
  container.querySelectorAll(".brand-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".brand-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterState.brand = btn.dataset.brand;
      renderCatalog();
    });
  });
}

function getMatchingVariants(product) {
  const variants = product.variants || [];
  if (!variants.length) return [];
  return variants.filter((v) => {
    if (filterState.inStockOnly && Number(v.qty) <= 0) return false;
    if (filterState.hand !== "ALL" && !matchesHandFilter(v.hand, filterState.hand)) return false;
    if (filterState.goalieStickSize !== "ALL") {
      if (product.category !== "Клюшка вратарская") return false;
      if (extractGoaliePaddleSize(v.size) !== String(filterState.goalieStickSize)) return false;
    }
    if (filterState.flex !== "ALL") {
      if (product.category !== "Клюшка игрока") return false;
      if (String(v.extra || "").trim() !== String(filterState.flex)) return false;
    }
    if (filterState.skateSize !== "ALL") {
      if (!isSkateCat(product.category)) return false;
      if (!matchesSkateSize(v.size, filterState.skateSize)) return false;
    }
    if (filterState.skateWidth !== "ALL") {
      if (!isSkateCat(product.category)) return false;
      if (!matchesSkateWidth(v, filterState.skateWidth)) return false;
    }
    if (filterState.padSize !== "ALL") {
      if (!isPadCat(product.category)) return false;
      if (String(v.size || "").trim() !== String(filterState.padSize)) return false;
    }
    if (filterState.age !== "ALL" && !matchesAgeFilter(product, v, filterState.age)) return false;
    if (filterState.color !== "ALL" && v.color !== filterState.color) return false;
    return true;
  });
}

function getFilteredProducts() {
  let list = [...(storeData.products || [])];

  if (filterState.section !== "ALL") {
    list = list.filter((p) => (p.section || "Вратари") === filterState.section);
  }
  if (filterState.category !== "ALL") {
    list = list.filter((p) => p.category === filterState.category);
  }
  if (filterState.goalieStickSize !== "ALL") {
    list = list.filter((p) => p.category === "Клюшка вратарская");
  }
  if (filterState.flex !== "ALL") {
    list = list.filter((p) => p.category === "Клюшка игрока");
  }
  if (filterState.skateSize !== "ALL" || filterState.skateWidth !== "ALL") {
    list = list.filter((p) => isSkateCat(p.category));
  }
  if (filterState.padSize !== "ALL") {
    list = list.filter((p) => isPadCat(p.category));
  }
  if (filterState.brand !== "ALL") {
    list = list.filter((p) => (p.brand || "").toLowerCase() === filterState.brand.toLowerCase());
  }
  if (filterState.search.trim()) {
    const q = filterState.search.trim().toLowerCase();
    list = list.filter((p) => {
      const varStr = (p.variants || []).map((v) => `${v.size || ""} ${v.color || ""} ${v.hand || ""} ${v.extra || ""}`).join(" ");
      const hay = `${p.brand} ${p.model} ${p.category} ${p.section || ""} ${p.level || ""} ${varStr}`.toLowerCase();
      return hay.includes(q);
    });
  }

  list = list.filter((p) => {
    if (p.variants && p.variants.length) {
      return getMatchingVariants(p).length > 0;
    }
    if (filterState.goalieStickSize !== "ALL" || filterState.flex !== "ALL" || filterState.skateSize !== "ALL" || filterState.skateWidth !== "ALL" || filterState.padSize !== "ALL") {
      return false;
    }
    if (filterState.age !== "ALL" && !`${p.level || ""} ${p.model || ""}`.toUpperCase().includes(filterState.age)) {
      return false;
    }
    return !filterState.inStockOnly || Number(p.stock) > 0;
  });

  if (filterState.sort === "stock-desc") {
    list.sort((a, b) => Number(b.stock || 0) - Number(a.stock || 0));
  } else if (filterState.sort === "price-asc") {
    list.sort((a, b) => (a.price || 9999999) - (b.price || 9999999));
  } else if (filterState.sort === "price-desc") {
    list.sort((a, b) => (b.price || 0) - (a.price || 0));
  }

  return list;
}

function countActiveSidebarFilters() {
  let n = 0;
  if (filterState.hand !== "ALL") n++;
  if (filterState.goalieStickSize !== "ALL") n++;
  if (filterState.flex !== "ALL") n++;
  if (filterState.skateSize !== "ALL") n++;
  if (filterState.skateWidth !== "ALL") n++;
  if (filterState.padSize !== "ALL") n++;
  if (filterState.brand !== "ALL") n++;
  if (filterState.age !== "ALL") n++;
  if (filterState.color !== "ALL") n++;
  if (!filterState.inStockOnly) n++;
  return n;
}

function getSkateAgeGroups(variants) {
  const order = ["YTH", "JR", "INT", "SR"];
  const found = new Set();
  (variants || []).forEach((v) => {
    const s = String(v.size || "").toUpperCase();
    const ex = String(v.extra || "").toUpperCase();
    if (s.includes("YTH") || ex.includes("YTH") || /^13(\.5)?\b/.test(s)) {
      found.add("YTH");
      return;
    }
    const m = s.match(/^(\d+(?:\.\d+)?)/);
    if (m) {
      const n = parseFloat(m[1]);
      if (n >= 1 && n <= 4.5) found.add("JR");
      else if (n >= 5 && n <= 6.5) found.add("INT");
      else if (n >= 7 && n <= 12) found.add("SR");
    }
  });
  return order.filter((g) => found.has(g));
}

function renderCatalog() {
  const grid = document.getElementById("catalogGrid");
  const products = getFilteredProducts();
  document.getElementById("catalogCount").textContent = `Найдено: ${products.length}`;

  const activeFiltersCount = countActiveSidebarFilters();
  const toggleBtn = document.getElementById("mobileFilterToggle");
  if (toggleBtn) {
    toggleBtn.textContent = activeFiltersCount > 0 ? `⚙️ Фильтры (${activeFiltersCount})` : "⚙️ Фильтры";
    toggleBtn.classList.toggle("btn-ice", activeFiltersCount > 0);
    toggleBtn.classList.toggle("btn-outline", activeFiltersCount === 0);
  }
  const applyBtn = document.getElementById("mobileApplyFiltersBtn");
  if (applyBtn) {
    applyBtn.textContent = `Применить · Показать (${products.length})`;
  }

  if (!products.length) {
    grid.innerHTML = `<div class="empty-state">По выбранным параметрам ничего не найдено. Попробуйте сбросить фильтры или нажмите «Помочь с подбором».</div>`;
    return;
  }

  grid.innerHTML = products
    .map((prod, idx) => {
      const meta = getCatMeta(prod.category);
      const matched = prod.variants && prod.variants.length ? getMatchingVariants(prod) : [];
      const availQty = matched.length
        ? matched.reduce((sum, v) => sum + Number(v.qty || 0), 0)
        : Number(prod.stock || 0);

      const sizes = matched.length
        ? Array.from(new Set(matched.map((v) => v.size).filter(Boolean))).slice(0, 6)
        : (prod.sizes || []).slice(0, 6);
      const hands = matched.length
        ? Array.from(new Set(matched.map((v) => v.hand).filter(Boolean)))
        : (prod.hands || []);
      const colors = matched.length
        ? Array.from(new Set(matched.map((v) => v.color).filter((c) => c && c !== "Стандарт"))).slice(0, 4)
        : (prod.colors || []).filter((c) => c && c !== "Стандарт").slice(0, 4);
      const flexes = prod.category === "Клюшка игрока"
        ? Array.from(new Set(matched.map((v) => v.extra).filter(Boolean))).sort((a, b) => Number(a) - Number(b)).slice(0, 7)
        : [];

      const badgeHtml = prod.badge
        ? `<span class="badge badge-red">${esc(prod.badge)}</span>`
        : `<span></span>`;
      const stockHtml = availQty === 1
        ? `<span class="badge badge-last">🔥 Осталась 1 шт.</span>`
        : availQty > 1
          ? `<span class="badge badge-stock">В наличии · ${availQty} шт.</span>`
          : `<span class="badge badge-out">Под заказ / бронь</span>`;

      let specsHtml = "";
      if (isSkateCat(prod.category)) {
        const activeVars = matched.length ? matched : (prod.variants || []).filter((v) => Number(v.qty) > 0);
        const allSizes = Array.from(new Set(activeVars.map((v) => v.size).filter(Boolean)));
        const ageGroups = getSkateAgeGroups(activeVars);
        if (ageGroups.length) {
          specsHtml += `<div><strong>Категория:</strong> <span style="color:#38bdf8; font-weight:800;">${ageGroups.join(" · ")}</span></div>`;
        }
        if (allSizes.length > 4) {
          specsHtml += `<div><strong>Размеры:</strong> ${esc(allSizes[0])} – ${esc(allSizes[allSizes.length - 1])} <span style="color:#94a3b8;">(${allSizes.length} разм.)</span></div>`;
        } else if (allSizes.length) {
          specsHtml += `<div><strong>Размеры:</strong> ${esc(allSizes.join(", "))}</div>`;
        }
      } else {
        if (hands.length) {
          specsHtml += `<div><strong>Хват:</strong> ${esc(hands.join(" / "))}</div>`;
        }
        if (sizes.length) {
          specsHtml += `<div><strong>${esc(meta.sizeLabel)}:</strong> ${esc(sizes.join(", "))}${matched.length > 6 ? "…" : ""}</div>`;
        }
        if (flexes.length) {
          specsHtml += `<div><strong>Флекс:</strong> ${esc(flexes.join(", "))}</div>`;
        } else if (colors.length) {
          specsHtml += `<div><strong>Цвет:</strong> ${esc(colors.join(", "))}</div>`;
        } else if (prod.level) {
          specsHtml += `<div><strong>Уровень:</strong> ${esc(prod.level)}</div>`;
        }
      }

      const secLabel = prod.section === "Полевые" ? "Полевые" : "Вратари";

      return `
        <article class="stick-card" style="animation-delay:${Math.min(idx * 25, 250)}ms" onclick="openOrderModal('${esc(prod.id)}')">
          <div class="card-stage">
            <img src="${esc(prod.image || "assets/logo.jpg")}" alt="${esc(prod.brand)} ${esc(prod.model)}" loading="lazy" />
            <div class="card-badges">
              ${badgeHtml}
              ${stockHtml}
            </div>
            <span class="card-quick-hint">Смотреть фото и наличие</span>
          </div>
          <div class="card-body">
            <div class="card-brand">${esc(prod.brand)} · ${secLabel} · ${esc(prod.category)}</div>
            <h3 class="card-title">${esc(prod.model)}</h3>
            <div class="card-specs-list">
              ${specsHtml}
            </div>
            <div class="card-footer">
              <span class="price-tag">${formatPrice(prod.price)}</span>
              <button type="button" class="btn btn-red btn-sm" onclick="event.stopPropagation(); openOrderModal('${esc(prod.id)}')">Выбрать</button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderReviews() {
  const grid = document.getElementById("reviewsGrid");
  const reviews = storeData.reviews || [];
  grid.innerHTML = reviews
    .map((rev) => `
      <article class="review-card">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${esc(rev.author)}</strong>
          <span style="color:#fbbf24;">★★★★★</span>
        </div>
        <div style="font-size:0.78rem; color:#10b981; font-weight:700;">● ${esc(rev.dealType || "Отзыв покупателя")}</div>
        <div style="font-size:0.82rem; color:#38bdf8; font-weight:700;">${esc(rev.item)}</div>
        <p style="font-size:0.9rem; color:#cbd5e1;">${esc(rev.text)}</p>
        <div style="font-size:0.76rem; color:#64748b;">${esc(rev.date)}</div>
      </article>
    `)
    .join("");
}

// Fullscreen Lightbox with Zoom (+ / - / double-tap / pinch / wheel) & Pan
let lightboxImages = [];
let lightboxIndex = 0;
let lbScale = 1;
let lbPanX = 0;
let lbPanY = 0;

function applyLightboxTransform(instant = false) {
  const img = document.getElementById("lightboxImg");
  const wrap = document.getElementById("lightboxImgWrap");
  const zVal = document.getElementById("lightboxZoomVal");
  if (!img) return;
  if (lbScale <= 1) {
    lbScale = 1;
    lbPanX = 0;
    lbPanY = 0;
  }
  img.style.transition = instant ? "none" : "transform 0.14s ease-out";
  img.style.transform = `translate3d(${lbPanX}px, ${lbPanY}px, 0) scale(${lbScale})`;
  if (wrap) wrap.classList.toggle("zoomed", lbScale > 1);
  if (zVal) zVal.textContent = `${Math.round(lbScale * 100)}%`;
}

function setLightboxZoom(nextScale) {
  lbScale = Math.max(1, Math.min(4, Number(nextScale)));
  if (lbScale <= 1.02) {
    lbScale = 1;
    lbPanX = 0;
    lbPanY = 0;
  }
  applyLightboxTransform(false);
}

function openLightbox(images, startIndex = 0) {
  lightboxImages = images && images.length ? images : ["assets/logo.jpg"];
  lightboxIndex = Math.max(0, Math.min(startIndex, lightboxImages.length - 1));
  lbScale = 1;
  lbPanX = 0;
  lbPanY = 0;
  renderLightbox();
  document.getElementById("photoLightbox").classList.add("open");
  syncTgBackButton();
}

function closeLightbox() {
  document.getElementById("photoLightbox").classList.remove("open");
  syncTgBackButton();
}

function renderLightbox() {
  const img = document.getElementById("lightboxImg");
  const counter = document.getElementById("lightboxCounter");
  const prev = document.getElementById("lightboxPrev");
  const next = document.getElementById("lightboxNext");
  img.src = lightboxImages[lightboxIndex];
  counter.textContent = `${lightboxIndex + 1} / ${lightboxImages.length}`;
  const multi = lightboxImages.length > 1;
  prev.style.display = multi ? "inline-flex" : "none";
  next.style.display = multi ? "inline-flex" : "none";
  lbScale = 1;
  lbPanX = 0;
  lbPanY = 0;
  applyLightboxTransform(true);
}

function stepLightbox(delta) {
  if (!lightboxImages.length) return;
  lightboxIndex = (lightboxIndex + delta + lightboxImages.length) % lightboxImages.length;
  renderLightbox();
}

document.getElementById("lightboxClose").addEventListener("click", closeLightbox);
document.getElementById("lightboxPrev").addEventListener("click", () => stepLightbox(-1));
document.getElementById("lightboxNext").addEventListener("click", () => stepLightbox(1));
document.getElementById("lbZoomIn").addEventListener("click", () => setLightboxZoom(lbScale + 0.6));
document.getElementById("lbZoomOut").addEventListener("click", () => setLightboxZoom(lbScale - 0.6));
document.getElementById("lbZoomReset").addEventListener("click", () => setLightboxZoom(1));
document.getElementById("photoLightbox").addEventListener("click", (e) => {
  if (e.target.id === "photoLightbox") closeLightbox();
});

const lbWrap = document.getElementById("lightboxImgWrap");
let lbDragging = false;
let lbDragStartX = 0;
let lbDragStartY = 0;
let lbBasePanX = 0;
let lbBasePanY = 0;
let lbLastTap = 0;
let lbPinchStartDist = 0;
let lbPinchStartScale = 1;
let lbSwipeStartX = 0;

// Mouse wheel zoom on desktop
lbWrap.addEventListener("wheel", (e) => {
  e.preventDefault();
  setLightboxZoom(lbScale + (e.deltaY < 0 ? 0.35 : -0.35));
}, { passive: false });

// Double click to zoom on desktop
lbWrap.addEventListener("dblclick", () => {
  setLightboxZoom(lbScale > 1.2 ? 1 : 2.3);
});

// Mouse drag when zoomed
lbWrap.addEventListener("mousedown", (e) => {
  if (lbScale <= 1) return;
  lbDragging = true;
  lbDragStartX = e.clientX;
  lbDragStartY = e.clientY;
  lbBasePanX = lbPanX;
  lbBasePanY = lbPanY;
});
window.addEventListener("mousemove", (e) => {
  if (!lbDragging) return;
  lbPanX = lbBasePanX + (e.clientX - lbDragStartX);
  lbPanY = lbBasePanY + (e.clientY - lbDragStartY);
  applyLightboxTransform(true);
});
window.addEventListener("mouseup", () => { lbDragging = false; });

// Touch: pinch-to-zoom, pan when zoomed, double-tap zoom, swipe when 1x
lbWrap.addEventListener("touchstart", (e) => {
  if (e.touches.length === 2) {
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    lbPinchStartDist = Math.hypot(dx, dy);
    lbPinchStartScale = lbScale;
    lbDragging = false;
    return;
  }
  if (e.touches.length === 1) {
    const now = Date.now();
    if (now - lbLastTap < 280) {
      setLightboxZoom(lbScale > 1.2 ? 1 : 2.3);
      lbLastTap = 0;
      return;
    }
    lbLastTap = now;
    lbSwipeStartX = e.touches[0].clientX;
    if (lbScale > 1) {
      lbDragging = true;
      lbDragStartX = e.touches[0].clientX;
      lbDragStartY = e.touches[0].clientY;
      lbBasePanX = lbPanX;
      lbBasePanY = lbPanY;
    }
  }
}, { passive: true });

lbWrap.addEventListener("touchmove", (e) => {
  if (e.touches.length === 2 && lbPinchStartDist > 0) {
    e.preventDefault();
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    lbScale = Math.max(1, Math.min(4, lbPinchStartScale * (dist / lbPinchStartDist)));
    applyLightboxTransform(true);
    return;
  }
  if (e.touches.length === 1 && lbDragging && lbScale > 1) {
    e.preventDefault();
    lbPanX = lbBasePanX + (e.touches[0].clientX - lbDragStartX);
    lbPanY = lbBasePanY + (e.touches[0].clientY - lbDragStartY);
    applyLightboxTransform(true);
  }
}, { passive: false });

lbWrap.addEventListener("touchend", (e) => {
  if (e.touches.length < 2) lbPinchStartDist = 0;
  if (e.touches.length === 0) {
    if (lbScale <= 1 && !lbDragging && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - lbSwipeStartX;
      if (Math.abs(dx) > 50) stepLightbox(dx < 0 ? 1 : -1);
    }
    lbDragging = false;
  }
}, { passive: true });

document.addEventListener("keydown", (e) => {
  const lb = document.getElementById("photoLightbox");
  if (!lb || !lb.classList.contains("open")) return;
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") stepLightbox(-1);
  if (e.key === "ArrowRight") stepLightbox(1);
});

// Disable browser/page zoom everywhere except inside the photo lightbox
["gesturestart", "gesturechange", "gestureend"].forEach((evt) => {
  document.addEventListener(evt, (e) => {
    if (!e.target || !e.target.closest || !e.target.closest("#lightboxImgWrap")) {
      e.preventDefault();
    }
  }, { passive: false });
});

document.addEventListener("touchmove", (e) => {
  if (e.touches && e.touches.length > 1) {
    if (!e.target || !e.target.closest || !e.target.closest("#lightboxImgWrap")) {
      e.preventDefault();
    }
  }
}, { passive: false });

document.addEventListener("wheel", (e) => {
  if (e.ctrlKey || e.metaKey) {
    if (!e.target || !e.target.closest || !e.target.closest("#lightboxImgWrap")) {
      e.preventDefault();
    }
  }
}, { passive: false });

// Product Detail & Order Modal
let activeOrder = null;

window.openOrderModal = function (prodId) {
  const product = (storeData.products || []).find((p) => p.id === prodId);
  if (!product) return;

  const allVars = product.variants || [];
  const inStockVars = allVars.filter((v) => Number(v.qty) > 0);
  const variants = inStockVars.length ? inStockVars : (allVars.length ? allVars : [{
    hand: "",
    size: "Уточнить",
    extra: product.level || "",
    color: "Стандарт",
    qty: product.stock || 0
  }]);

  const first = variants[0];
  activeOrder = {
    product,
    variants,
    hand: first.hand || "",
    size: first.size || "",
    extra: first.extra || "",
    color: first.color || "Стандарт",
    activeImageIndex: 0,
    quantity: 1,
    contactMethod: "Telegram",
    paymentMethod: "СБП/QR код",
    showQuickOrder: false
  };

  try {
    const url = new URL(window.location.href);
    url.searchParams.set("product", prodId);
    history.replaceState(null, "", url.pathname + url.search);
  } catch (_) {}

  renderOrderModal();
  openModalEl("orderModal");
  tgHaptic("light");
};

function shareActiveProduct() {
  if (!activeOrder?.product) return;
  const p = activeOrder.product;
  const url = `${window.location.origin}${window.location.pathname}?product=${encodeURIComponent(p.id)}`;
  const title = `${p.brand} ${p.model} — Хоккейная Форма`;
  if (navigator.share) {
    navigator.share({ title, url }).catch(() => {});
    return;
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => showStoreToast("🔗 Ссылка на товар скопирована!"));
  } else {
    showStoreToast(url);
  }
}

// Removed unused buildDirectTgUrl helper

function renderOrderModal() {
  const { product, variants, activeImageIndex, contactMethod, paymentMethod } = activeOrder;
  const meta = getCatMeta(product.category);
  const rawImgs = Array.isArray(product.images) ? product.images : (product.images ? [product.images] : []);
  const images = rawImgs.length ? rawImgs : [product.image || "assets/logo.jpg"];
  const mainImg = images[activeImageIndex] || images[0];

  const hands = Array.from(new Set(variants.map((v) => v.hand || "").filter(Boolean)));
  if (hands.length && !hands.includes(activeOrder.hand)) activeOrder.hand = hands[0];
  const byHand = hands.length ? variants.filter((v) => (v.hand || "") === activeOrder.hand) : variants;

  const sizes = Array.from(new Set(byHand.map((v) => v.size || "").filter(Boolean)));
  if (sizes.length && !sizes.includes(activeOrder.size)) activeOrder.size = sizes[0];
  const bySize = sizes.length ? byHand.filter((v) => (v.size || "") === activeOrder.size) : byHand;

  const extras = Array.from(new Set(bySize.map((v) => v.extra || "").filter(Boolean)));
  if (extras.length && !extras.includes(activeOrder.extra)) activeOrder.extra = extras[0];
  const byExtra = extras.length ? bySize.filter((v) => (v.extra || "") === activeOrder.extra) : bySize;

  const colors = Array.from(new Set(byExtra.map((v) => v.color || "Стандарт")));
  if (colors.length && !colors.includes(activeOrder.color)) activeOrder.color = colors[0];

  const exactVariant = byExtra.find((v) => (v.color || "Стандарт") === activeOrder.color) || byExtra[0];
  const maxQty = exactVariant ? Number(exactVariant.qty || 0) : Number(product.stock || 0);
  if (maxQty > 0 && activeOrder.quantity > maxQty) activeOrder.quantity = maxQty;

  const placeholders = {
    Telegram: "@username или телефон",
    WhatsApp: "+7 (999) 000-00-00",
    "Звонок": "+7 (999) 000-00-00"
  };

  const stockBadge = maxQty === 1
    ? `<div style="font-size:0.86rem; color:#fb923c; font-weight:800; margin-bottom:14px;">🔥 Осталась последняя 1 шт. (для выбранной конфигурации)</div>`
    : maxQty > 1
      ? `<div style="font-size:0.86rem; color:#10b981; font-weight:700; margin-bottom:14px;">● В наличии: ${maxQty} шт. (для выбранной конфигурации)</div>`
      : `<div style="font-size:0.86rem; color:#fbbf24; font-weight:700; margin-bottom:14px;">● Под заказ / бронирование</div>`;

  const handHtml = hands.length ? `
    <div class="param-label">Хват: <strong>${esc(formatHandLabel(activeOrder.hand))}</strong></div>
    <div class="param-boxes">
      ${hands.map((h) => `<button type="button" class="param-box ${h === activeOrder.hand ? "active" : ""}" data-ohand="${esc(h)}">${esc(formatHandLabel(h))}</button>`).join("")}
    </div>
  ` : "";

  const sizeHtml = sizes.length ? `
    <div class="param-label">${esc(meta.sizeLabel)}: <strong>${esc(activeOrder.size)}</strong></div>
    <div class="param-boxes">
      ${sizes.map((sz) => `<button type="button" class="param-box ${sz === activeOrder.size ? "active" : ""}" data-osize="${esc(sz)}">${esc(sz)}</button>`).join("")}
    </div>
  ` : "";

  const extraHtml = extras.length > 1 || (product.category === "Клюшка игрока" && extras.length) ? `
    <div class="param-label">${esc(meta.extraLabel)}: <strong>${esc(activeOrder.extra)}</strong></div>
    <div class="param-boxes">
      ${extras.map((ex) => `<button type="button" class="param-box ${ex === activeOrder.extra ? "active" : ""}" data-oextra="${esc(ex)}">${esc(ex)}</button>`).join("")}
    </div>
  ` : "";

  const colorHtml = colors.length && !(colors.length === 1 && colors[0] === "Стандарт") ? `
    <div class="param-label">Цвет / Версия: <strong>${esc(activeOrder.color)}</strong></div>
    <div class="param-boxes">
      ${colors.map((col) => `<button type="button" class="param-box ${col === activeOrder.color ? "active" : ""}" data-ocolor="${esc(col)}">${esc(col)}</button>`).join("")}
    </div>
  ` : "";

  document.getElementById("modalBody").innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px; padding-right:42px;">
      <span class="promo-pill" style="margin:0;">${meta.icon} ${esc(product.category)}</span>
      <button type="button" class="btn btn-outline btn-sm" id="modalShareBtn" style="padding:5px 10px; font-size:0.78rem;">🔗 Поделиться</button>
    </div>

    <div class="product-detail-grid">
      <div>
        <div class="gallery-main" id="galleryMainBox" title="Свайп — листать, нажатие — увеличить">
          ${images.length > 1 ? `<button type="button" class="gallery-arrow gallery-arrow-prev" id="galleryPrevBtn" aria-label="Предыдущее фото">‹</button>` : ""}
          <img id="galleryMainImg" src="${esc(mainImg)}" alt="${esc(product.brand)} ${esc(product.model)}" draggable="false" />
          ${images.length > 1 ? `<button type="button" class="gallery-arrow gallery-arrow-next" id="galleryNextBtn" aria-label="Следующее фото">›</button>` : ""}
          ${images.length > 1 ? `<span class="gallery-photo-counter">📷 ${activeImageIndex + 1} / ${images.length}</span>` : ""}
        </div>
        ${images.length > 1 ? `
          <div class="gallery-thumbs">
            ${images.map((img, idx) => `
              <button type="button" class="gallery-thumb ${idx === activeImageIndex ? "active" : ""}" data-img-idx="${idx}">
                <img src="${esc(img)}" alt="Фото ${idx + 1}" />
              </button>
            `).join("")}
          </div>
        ` : ""}
      </div>

      <div>
        <div style="display:flex; justify-content:space-between; align-items:baseline; gap:10px; flex-wrap:wrap; margin-bottom:4px;">
          <h2 class="font-display" style="font-size:1.55rem; line-height:1.1;">
            ${esc(product.brand)} ${esc(product.model)}
          </h2>
          <div class="font-display" style="font-size:1.45rem; color:var(--accent-bright);">${formatPrice(product.price)}</div>
        </div>
        ${stockBadge}

        ${handHtml}
        ${sizeHtml}
        ${extraHtml}
        ${colorHtml}

        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; margin:8px 0 6px;">
          <span class="form-label" style="margin:0;">Кол-во${maxQty > 0 ? ` (до ${maxQty})` : ""}:</span>
          <div class="qty-stepper">
            <button type="button" class="qty-btn" id="modalQtyMinus">−</button>
            <strong style="min-width:26px; text-align:center;">${activeOrder.quantity}</strong>
            <button type="button" class="qty-btn" id="modalQtyPlus" ${maxQty > 0 && activeOrder.quantity >= maxQty ? "disabled style='opacity:0.4;'" : ""}>+</button>
          </div>
        </div>

        <div class="product-cta-row">
          <button type="button" class="btn btn-red" id="addToCartBtn">
            🛒 В корзину
          </button>
          <button type="button" class="btn btn-ice" id="toggleQuickOrderBtn">
            ⚡ Быстрый заказ
          </button>
        </div>

        ${activeOrder.showQuickOrder ? `
          <div class="quick-order-box" id="quickOrderBox">
            <form id="orderForm">
              <div class="form-group">
                <span class="form-label">Способ связи</span>
                <div class="contact-methods">
                  ${["Telegram", "WhatsApp", "Звонок"].map((m) => `<button type="button" class="contact-method-btn ${m === contactMethod ? "selected" : ""}" data-omethod="${m}">${m}</button>`).join("")}
                </div>
              </div>
              <div class="form-group">
                <span class="form-label">Способ оплаты</span>
                <div class="contact-methods">
                  ${["СБП/QR код", "Нал", "По счету"].map((pm) => `<button type="button" class="contact-method-btn ${pm === paymentMethod ? "selected" : ""}" data-opay="${pm}">${pm}</button>`).join("")}
                </div>
              </div>
              <div class="form-row-2">
                <div class="form-group">
                  <label class="form-label">Ваше имя *</label>
                  <input id="clientName" class="input-light full-width" required placeholder="Александр" value="${esc(activeOrder.draftName ?? getTgPrefillName())}" />
                </div>
                <div class="form-group">
                  <label class="form-label">Контакт (${esc(contactMethod)}) *</label>
                  <input id="contactValue" class="input-light full-width" required placeholder="${esc(placeholders[contactMethod])}" value="${esc(activeOrder.draftContact || getTgPrefillContact(contactMethod))}" />
                </div>
              </div>
              <div class="form-group">
                <label class="form-label">Город доставки / комментарий</label>
                <input id="orderComment" class="input-light full-width" placeholder="СДЭК в ваш город..." value="${esc(activeOrder.draftComment || "")}" />
              </div>
              <button type="submit" class="btn btn-red full-width" id="submitOrderBtn">
                Отправить заявку
              </button>
            </form>
          </div>
        ` : ""}

        ${product.description ? `<p style="font-size:0.84rem; color:#94a3b8; margin-top:12px;">${esc(product.description)}</p>` : ""}

        <div style="border-top:1px solid rgba(56,189,248,0.14); padding-top:10px; margin-top:10px; font-size:0.8rem; color:#64748b; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <span>📦 СДЭК по всей РФ · Живые фото</span>
          <button type="button" id="modalHelpLink" style="background:none; border:none; color:#38bdf8; font-size:0.8rem; font-weight:700; cursor:pointer;">🎯 Помочь с размером →</button>
        </div>
      </div>
    </div>
  `;

  const body = document.getElementById("modalBody");
  const mainBox = document.getElementById("galleryMainBox");
  let galTouchStartX = 0;
  let galSwiped = false;

  mainBox.addEventListener("touchstart", (e) => {
    galTouchStartX = e.touches[0]?.clientX || 0;
    galSwiped = false;
  }, { passive: true });

  mainBox.addEventListener("touchend", (e) => {
    if (images.length <= 1) return;
    const dx = (e.changedTouches[0]?.clientX || 0) - galTouchStartX;
    if (Math.abs(dx) > 40) {
      galSwiped = true;
      activeOrder.activeImageIndex = (activeImageIndex + (dx < 0 ? 1 : -1) + images.length) % images.length;
      renderOrderModal();
    }
  }, { passive: true });

  mainBox.addEventListener("click", (e) => {
    if (galSwiped || e.target.closest(".gallery-arrow")) {
      galSwiped = false;
      return;
    }
    openLightbox(images, activeImageIndex);
  });

  const gPrev = document.getElementById("galleryPrevBtn");
  const gNext = document.getElementById("galleryNextBtn");
  if (gPrev) {
    gPrev.addEventListener("click", (e) => {
      e.stopPropagation();
      activeOrder.activeImageIndex = (activeImageIndex - 1 + images.length) % images.length;
      renderOrderModal();
    });
  }
  if (gNext) {
    gNext.addEventListener("click", (e) => {
      e.stopPropagation();
      activeOrder.activeImageIndex = (activeImageIndex + 1) % images.length;
      renderOrderModal();
    });
  }
  document.getElementById("modalShareBtn").addEventListener("click", shareActiveProduct);

  body.querySelectorAll("[data-img-idx]").forEach((b) =>
    b.addEventListener("click", () => {
      activeOrder.activeImageIndex = Number(b.dataset.imgIdx);
      renderOrderModal();
    })
  );
  body.querySelectorAll("[data-ohand]").forEach((b) => b.addEventListener("click", () => { activeOrder.hand = b.dataset.ohand; renderOrderModal(); }));
  body.querySelectorAll("[data-osize]").forEach((b) => b.addEventListener("click", () => { activeOrder.size = b.dataset.osize; renderOrderModal(); }));
  body.querySelectorAll("[data-oextra]").forEach((b) => b.addEventListener("click", () => { activeOrder.extra = b.dataset.oextra; renderOrderModal(); }));
  body.querySelectorAll("[data-ocolor]").forEach((b) => b.addEventListener("click", () => { activeOrder.color = b.dataset.ocolor; renderOrderModal(); }));
  body.querySelectorAll("[data-omethod]").forEach((b) => b.addEventListener("click", () => {
    activeOrder.draftName = document.getElementById("clientName")?.value || activeOrder.draftName || "";
    activeOrder.draftContact = document.getElementById("contactValue")?.value || "";
    activeOrder.draftComment = document.getElementById("orderComment")?.value || activeOrder.draftComment || "";
    activeOrder.contactMethod = b.dataset.omethod;
    renderOrderModal();
  }));
  body.querySelectorAll("[data-opay]").forEach((b) => b.addEventListener("click", () => {
    activeOrder.draftName = document.getElementById("clientName")?.value || activeOrder.draftName || "";
    activeOrder.draftContact = document.getElementById("contactValue")?.value || activeOrder.draftContact || "";
    activeOrder.draftComment = document.getElementById("orderComment")?.value || activeOrder.draftComment || "";
    activeOrder.paymentMethod = b.dataset.opay;
    renderOrderModal();
  }));

  const helpLink = document.getElementById("modalHelpLink");
  if (helpLink) {
    helpLink.addEventListener("click", () => {
      closeModalEl("orderModal");
      openHelpModal();
    });
  }
  document.getElementById("modalQtyMinus").addEventListener("click", () => {
    if (activeOrder.quantity > 1) { activeOrder.quantity -= 1; renderOrderModal(); }
  });
  document.getElementById("modalQtyPlus").addEventListener("click", () => {
    if (maxQty > 0 && activeOrder.quantity >= maxQty) {
      showStoreToast(`В наличии только ${maxQty} шт.`);
      return;
    }
    activeOrder.quantity += 1;
    renderOrderModal();
  });
  document.getElementById("addToCartBtn").addEventListener("click", () => addCurrentToCart(maxQty));
  document.getElementById("toggleQuickOrderBtn").addEventListener("click", () => {
    activeOrder.showQuickOrder = !activeOrder.showQuickOrder;
    renderOrderModal();
    if (activeOrder.showQuickOrder) {
      setTimeout(() => document.getElementById("quickOrderBox")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
    }
  });
  const orderForm = document.getElementById("orderForm");
  if (orderForm) orderForm.addEventListener("submit", submitOrder);
}

function buildVariantSummary(item) {
  const parts = [];
  if (item.hand) parts.push(`Хват: ${item.hand}`);
  if (item.size) parts.push(`Размер: ${item.size}`);
  if (item.extra && item.extra !== item.size) parts.push(item.extra);
  if (item.color && item.color !== "Стандарт") parts.push(`Цвет: ${item.color}`);
  return parts.join(" · ") || "Стандарт";
}

function addCurrentToCart(maxQty = 0) {
  const { product, hand, size, extra, color, quantity } = activeOrder;
  const img = (Array.isArray(product.images) && product.images[0]) || product.image || "assets/logo.jpg";
  const existing = cart.find(
    (c) => c.productId === product.id && c.hand === hand && c.size === size && c.extra === extra && c.color === color
  );
  if (existing) {
    const nextQty = existing.quantity + quantity;
    existing.quantity = maxQty > 0 ? Math.min(nextQty, maxQty) : nextQty;
    existing.maxQty = maxQty;
  } else {
    cart.push({
      productId: product.id,
      productName: `${product.brand} ${product.model}`,
      category: product.category,
      image: img,
      price: product.price || 0,
      hand,
      size,
      extra,
      color,
      quantity,
      maxQty
    });
  }
  saveCart();
  closeModalEl("orderModal");
  tgHaptic("success");
  showStoreToast(`✓ ${product.brand} ${product.model} добавлен в корзину`, true);
}

let cartMethod = "Telegram";
let cartPaymentMethod = "СБП/QR код";
let cartDraft = { name: null, contact: "", comment: "" };

window.openCartModal = function () {
  renderCartModal();
  openModalEl("cartModal");
  tgHaptic("light");
};

function renderCartModal() {
  const body = document.getElementById("cartModalBody");
  if (!cart.length) {
    body.innerHTML = `
      <div style="text-align:center; padding:36px 16px;">
        <div style="font-size:2.4rem; margin-bottom:10px;">🛒</div>
        <h2 class="font-display" style="font-size:1.6rem; margin-bottom:6px;">Корзина пуста</h2>
        <p style="color:#94a3b8; margin-bottom:18px;">Выберите нужную экипировку и размеры в каталоге — можно добавить сразу несколько позиций и оформить одной заявкой.</p>
        <button class="btn btn-red" onclick="closeModalEl('cartModal')">Перейти в каталог</button>
      </div>
    `;
    return;
  }

  const totalQty = cart.reduce((sum, i) => sum + Number(i.quantity || 1), 0);
  const totalSum = cart.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.quantity || 1), 0);
  const placeholders = {
    Telegram: "@username или телефон",
    WhatsApp: "+7 (999) 000-00-00",
    "Звонок": "+7 (999) 000-00-00"
  };

  body.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; padding-right:36px;">
      <h2 class="font-display" style="font-size:1.7rem;">🛒 Корзина (${totalQty} шт.)</h2>
      <button type="button" class="reset-link" onclick="cart=[]; saveCart(); renderCartModal();">Очистить всё</button>
    </div>

    <div style="max-height:280px; overflow-y:auto; margin-bottom:16px;">
      ${cart.map((item, idx) => `
        <div class="cart-item-row">
          <img class="cart-item-img" src="${esc(item.image)}" alt="" />
          <div>
            <div style="font-weight:800; font-size:0.95rem;">${esc(item.productName)} <span style="font-weight:600; color:#94a3b8; font-size:0.78rem;">(${esc(item.category)})</span></div>
            <div style="font-size:0.8rem; color:#94a3b8;">${esc(buildVariantSummary(item))}</div>
            <div style="font-weight:800; color:#38bdf8; font-size:0.88rem; margin-top:2px;">
              ${item.price ? formatPrice(item.price * item.quantity) : "Цена по запросу"}
            </div>
          </div>
          <div class="qty-stepper">
            <button type="button" class="qty-btn" onclick="updateCartQty(${idx}, -1)">−</button>
            <strong style="min-width:20px; text-align:center;">${item.quantity}</strong>
            <button type="button" class="qty-btn" onclick="updateCartQty(${idx}, 1)">+</button>
          </div>
          <button type="button" class="qty-btn" style="color:#f87171;" onclick="removeCartItem(${idx})">×</button>
        </div>
      `).join("")}
    </div>

    <div style="display:flex; justify-content:space-between; align-items:center; background:#0b0f17; border:1px solid rgba(56,189,248,0.18); padding:12px 16px; border-radius:10px; margin-bottom:16px;">
      <span style="font-weight:700;">📦 Живые фото и проверка перед отправкой</span>
      <span class="font-display" style="font-size:1.4rem;">Итого: ${totalSum ? formatPrice(totalSum) : "По запросу"}</span>
    </div>

    <form id="cartCheckoutForm">
      <div class="form-group">
        <span class="form-label">Способ связи для подтверждения заказа</span>
        <div class="contact-methods">
          ${["Telegram", "WhatsApp", "Звонок"].map((m) => `<button type="button" class="contact-method-btn ${m === cartMethod ? "selected" : ""}" data-cmethod="${m}">${m}</button>`).join("")}
        </div>
      </div>

      <div class="form-group">
        <span class="form-label">Способ оплаты</span>
        <div class="contact-methods">
          ${["СБП/QR код", "Нал", "По счету"].map((pm) => `<button type="button" class="contact-method-btn ${pm === cartPaymentMethod ? "selected" : ""}" data-cpay="${pm}">${pm}</button>`).join("")}
        </div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Ваше имя *</label>
          <input id="cartClientName" class="input-light full-width" required placeholder="Александр" value="${esc(cartDraft.name ?? getTgPrefillName())}" />
        </div>
        <div class="form-group">
          <label class="form-label">Контакт (${esc(cartMethod)}) *</label>
          <input id="cartContactValue" class="input-light full-width" required placeholder="${esc(placeholders[cartMethod])}" value="${esc(cartDraft.contact || getTgPrefillContact(cartMethod))}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Город доставки и комментарий</label>
        <input id="cartComment" class="input-light full-width" placeholder="Например: доставка СДЭК в Москву, уточнить цену..." value="${esc(cartDraft.comment || "")}" />
      </div>

      <button type="submit" class="btn btn-red full-width" id="submitCartBtn">
        Оформить заявку (${totalQty} шт.${totalSum ? " · " + formatPrice(totalSum) : ""})
      </button>
    </form>
  `;

  body.querySelectorAll("[data-cmethod]").forEach((b) =>
    b.addEventListener("click", () => {
      cartDraft.name = document.getElementById("cartClientName")?.value ?? cartDraft.name;
      cartDraft.contact = document.getElementById("cartContactValue")?.value || "";
      cartDraft.comment = document.getElementById("cartComment")?.value || "";
      cartMethod = b.dataset.cmethod;
      renderCartModal();
    })
  );
  body.querySelectorAll("[data-cpay]").forEach((b) =>
    b.addEventListener("click", () => {
      cartDraft.name = document.getElementById("cartClientName")?.value ?? cartDraft.name;
      cartDraft.contact = document.getElementById("cartContactValue")?.value || cartDraft.contact || "";
      cartDraft.comment = document.getElementById("cartComment")?.value || "";
      cartPaymentMethod = b.dataset.cpay;
      renderCartModal();
    })
  );
  document.getElementById("cartCheckoutForm").addEventListener("submit", submitCartOrder);
}

window.updateCartQty = function (idx, delta) {
  if (!cart[idx]) return;
  const maxQ = Number(cart[idx].maxQty || 0);
  if (delta > 0 && maxQ > 0 && cart[idx].quantity >= maxQ) {
    showStoreToast(`Максимум в наличии: ${maxQ} шт.`);
    return;
  }
  cart[idx].quantity += delta;
  if (cart[idx].quantity <= 0) cart.splice(idx, 1);
  saveCart();
  renderCartModal();
};

window.removeCartItem = function (idx) {
  cart.splice(idx, 1);
  saveCart();
  renderCartModal();
};

async function submitCartOrder(e) {
  e.preventDefault();
  const btn = document.getElementById("submitCartBtn");
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Отправка заявки...";

  const payload = {
    items: cart,
    contactMethod: cartMethod,
    paymentMethod: cartPaymentMethod,
    clientName: document.getElementById("cartClientName").value.trim(),
    contactValue: document.getElementById("cartContactValue").value.trim(),
    comment: document.getElementById("cartComment").value.trim(),
    tgUser: getTgUser(),
    initData: tg?.initData || ""
  };

  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) {
      tgHaptic("error");
      alert(data.error || "Ошибка оформления заявки");
      btn.disabled = false;
      btn.textContent = prevText;
      return;
    }

    tgHaptic("success");
    cart = [];
    cartDraft = { name: null, contact: "", comment: "" };
    saveCart();
    document.getElementById("cartModalBody").innerHTML = `
      <div style="text-align:center; padding:28px 10px;">
        <div style="font-size:2.6rem; margin-bottom:10px;">✅</div>
        <h3 class="font-display" style="font-size:1.75rem; margin-bottom:8px;">Заявка ${esc(data.order.id)} отправлена!</h3>
        <p style="color:#cbd5e1; margin-bottom:20px;">
          Все выбранные позиции отправлены менеджеру. Свяжемся с вами через <strong>${esc(payload.contactMethod)}</strong> (${esc(payload.contactValue)}) в ближайшее время!
        </p>
        <button class="btn btn-red" onclick="closeModalEl('cartModal')">Вернуться в каталог</button>
      </div>
    `;
  } catch (_) {
    tgHaptic("error");
    alert("Нет соединения с сервером. Проверьте интернет и попробуйте ещё раз.");
    btn.disabled = false;
    btn.textContent = prevText;
  }
}

async function submitOrder(e) {
  e.preventDefault();
  const btn = document.getElementById("submitOrderBtn");
  btn.disabled = true;
  btn.textContent = "Отправка...";

  const { product, hand, size, extra, color, quantity, contactMethod, paymentMethod } = activeOrder;
  const payload = {
    productId: product.id,
    productName: `${product.brand} ${product.model}`,
    category: product.category,
    price: product.price || 0,
    hand,
    size,
    extra,
    color,
    quantity,
    contactMethod,
    paymentMethod,
    clientName: document.getElementById("clientName").value.trim(),
    contactValue: document.getElementById("contactValue").value.trim(),
    comment: document.getElementById("orderComment").value.trim(),
    tgUser: getTgUser(),
    initData: tg?.initData || ""
  };

  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (!res.ok) {
      tgHaptic("error");
      alert(data.error || "Ошибка отправки заявки");
      btn.disabled = false;
      btn.textContent = "Отправить заявку";
      return;
    }

    tgHaptic("success");
    document.getElementById("modalBody").innerHTML = `
      <div style="text-align:center; padding:32px 10px;">
        <div style="font-size:2.8rem; margin-bottom:10px;">✅</div>
        <h3 class="font-display" style="font-size:1.85rem; margin-bottom:8px;">Заявка ${esc(data.order.id)} принята!</h3>
        <p style="color:#cbd5e1; max-width:480px; margin:0 auto 20px;">
          Мы получили ваш запрос на <strong>${esc(payload.productName)}</strong> (${esc(buildVariantSummary(payload))}).
          Свяжемся с вами через <strong>${esc(payload.contactMethod)}</strong> (${esc(payload.contactValue)}) в ближайшее время!
        </p>
        <button class="btn btn-red" onclick="closeModalEl('orderModal')">Вернуться в каталог</button>
      </div>
    `;
  } catch (_) {
    tgHaptic("error");
    alert("Нет соединения с сервером. Проверьте интернет и попробуйте ещё раз.");
    btn.disabled = false;
    btn.textContent = "Отправить заявку";
  }
}

// Help / Sizing Consultation Modal
let helpMethod = "Telegram";

function openHelpModal() {
  renderHelpModal();
  openModalEl("helpModal");
  tgHaptic("light");
}

function renderHelpModal() {
  const placeholders = {
    Telegram: "@username или телефон",
    WhatsApp: "+7 (999) 000-00-00",
    "Звонок": "+7 (999) 000-00-00"
  };

  document.getElementById("helpModalBody").innerHTML = `
    <h2 class="font-display" style="font-size:1.7rem; margin-bottom:6px;">🎯 Помощь с подбором экипировки</h2>
    <p style="color:#94a3b8; font-size:0.88rem; margin-bottom:16px;">
      Укажите, что именно ищете (коньки, щитки, клюшка, шлем, нагрудник и т.д.) и параметры игрока/вратаря — Роман подберёт лучшие варианты из наличия.
    </p>
    <form id="helpForm">
      <div class="form-group">
        <label class="form-label">Что нужно подобрать? *</label>
        <select id="helpCategory" class="select-light full-width">
          <option value="Вратарская клюшка">Вратарская клюшка (20–27")</option>
          <option value="Игровая клюшка">Игровая клюшка</option>
          <option value="Коньки вратарские">Коньки вратарские</option>
          <option value="Коньки полевые">Коньки полевые</option>
          <option value="Щитки вратарские">Щитки вратарские</option>
          <option value="Блин / Ловушка">Блин / Ловушка</option>
          <option value="Краги">Краги</option>
          <option value="Шлем">Шлем</option>
          <option value="Нагрудник / Трусы / Налокотники">Нагрудник / Трусы / Налокотники</option>
          <option value="Комплект экипировки">Полный комплект экипировки</option>
        </select>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Рост / возраст</label>
          <input id="helpHeight" class="input-light full-width" placeholder="Например: 175 см, 15 лет" />
        </div>
        <div class="form-group">
          <label class="form-label">Хват / размер стопы</label>
          <input id="helpSpec" class="input-light full-width" placeholder="Левый / 42 размер / 33+1.5" />
        </div>
      </div>
      <div class="form-group">
        <span class="form-label">Способ связи</span>
        <div class="contact-methods">
          ${["Telegram", "WhatsApp", "Звонок"].map((m) => `<button type="button" class="contact-method-btn ${m === helpMethod ? "selected" : ""}" data-hmethod="${m}">${m}</button>`).join("")}
        </div>
      </div>
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Ваше имя *</label>
          <input id="helpName" class="input-light full-width" required placeholder="Дмитрий" value="${esc(getTgPrefillName())}" />
        </div>
        <div class="form-group">
          <label class="form-label">Контакт (${esc(helpMethod)}) *</label>
          <input id="helpContact" class="input-light full-width" required placeholder="${esc(placeholders[helpMethod])}" value="${esc(getTgPrefillContact(helpMethod))}" />
        </div>
      </div>
      <button type="submit" class="btn btn-red full-width" id="submitHelpBtn">Отправить запрос на подбор</button>
    </form>
  `;

  document.querySelectorAll("[data-hmethod]").forEach((b) =>
    b.addEventListener("click", () => {
      helpMethod = b.dataset.hmethod;
      renderHelpModal();
    })
  );

  document.getElementById("helpForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("submitHelpBtn");
    btn.disabled = true;
    btn.textContent = "Отправка...";

    const cat = document.getElementById("helpCategory").value;
    const h = document.getElementById("helpHeight").value.trim();
    const sp = document.getElementById("helpSpec").value.trim();

    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: "consultation",
          productName: `🎯 Подбор: ${cat}`,
          category: "Консультация",
          price: 0,
          size: sp || "Подбор",
          comment: `Рост/возраст: ${h || "не указан"} · Параметры: ${sp || "не указаны"}`,
          quantity: 1,
          contactMethod: helpMethod,
          clientName: document.getElementById("helpName").value.trim(),
          contactValue: document.getElementById("helpContact").value.trim(),
          tgUser: getTgUser(),
          initData: tg?.initData || ""
        })
      });
      const data = await res.json();
      if (res.ok) {
        tgHaptic("success");
        document.getElementById("helpModalBody").innerHTML = `
          <div style="text-align:center; padding:24px 8px;">
            <div style="font-size:2.5rem; margin-bottom:8px;">✅</div>
            <h3 class="font-display" style="font-size:1.6rem; margin-bottom:8px;">Запрос ${esc(data.order.id)} отправлен!</h3>
            <p style="color:#cbd5e1; margin-bottom:18px;">Роман свяжется с вами в ближайшее время и предложит подходящие варианты из наличия.</p>
            <button class="btn btn-red" onclick="closeModalEl('helpModal')">Закрыть</button>
          </div>
        `;
      } else {
        alert(data.error || "Ошибка отправки");
        btn.disabled = false;
        btn.textContent = "Отправить запрос на подбор";
      }
    } catch (_) {
      alert("Нет соединения с сервером. Проверьте интернет и попробуйте ещё раз.");
      btn.disabled = false;
      btn.textContent = "Отправить запрос на подбор";
    }
  });
}

// Legal modal
window.openLegalModal = function (type) {
  const body = document.getElementById("legalModalBody");
  if (type === "offer") {
    body.innerHTML = `
      <h2 class="font-display" style="font-size:1.6rem; margin-bottom:12px;">Публичная оферта</h2>
      <p style="font-size:0.88rem; color:#cbd5e1; margin-bottom:10px;">
        Настоящий каталог «Хоккейная Форма» носит информационный характер. Оформление заявки не является публичной офертой по ст. 437 ГК РФ — точная стоимость, наличие и условия доставки подтверждаются менеджером при связи с клиентом.
      </p>
      <p style="font-size:0.88rem; color:#cbd5e1;">
        Перед отправкой мы присылаем подробные фотографии выбранной экипировки. Отправка осуществляется транспортными компаниями (СДЭК и др.) по всей России.
      </p>
    `;
  } else {
    body.innerHTML = `
      <h2 class="font-display" style="font-size:1.6rem; margin-bottom:12px;">Политика конфиденциальности</h2>
      <p style="font-size:0.88rem; color:#cbd5e1;">
        Мы используем указанные вами контактные данные (имя, Telegram/WhatsApp или телефон) исключительно для обработки вашей заявки, согласования размеров и доставки экипировки. Данные не передаются третьим лицам.
      </p>
    `;
  }
  openModalEl("legalModal");
};

// Event bindings
document.querySelectorAll("#sectionFilters .sec-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#sectionFilters .sec-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.section = btn.dataset.sec;
    syncSectionAndFilters();
    renderCatalog();
  });
});

document.querySelectorAll("#categoryFilters .cat-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.category = btn.dataset.cat;
    if (filterState.category !== "Клюшка вратарская" && filterState.category !== "ALL") {
      filterState.goalieStickSize = "ALL";
      document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((c) => c.classList.toggle("active", c.dataset.gsize === "ALL"));
    }
    if (filterState.category !== "Клюшка игрока" && filterState.category !== "ALL") {
      filterState.flex = "ALL";
      document.getElementById("flexSelect").value = "ALL";
    }
    if (!isSkateCat(filterState.category) && filterState.category !== "ALL") {
      filterState.skateSize = "ALL";
      filterState.skateWidth = "ALL";
      document.getElementById("skateSizeSelect").value = "ALL";
      document.getElementById("skateWidthSelect").value = "ALL";
    }
    if (!isPadCat(filterState.category) && filterState.category !== "ALL") {
      filterState.padSize = "ALL";
      document.getElementById("padSizeSelect").value = "ALL";
    }
    syncContextualFilters();
    renderCatalog();
  });
});

document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.goalieStickSize = btn.dataset.gsize;
    if (filterState.goalieStickSize !== "ALL") {
      filterState.category = "Клюшка вратарская";
      filterState.flex = "ALL";
      filterState.skateSize = "ALL";
      filterState.skateWidth = "ALL";
      filterState.padSize = "ALL";
      document.getElementById("flexSelect").value = "ALL";
      document.getElementById("skateSizeSelect").value = "ALL";
      document.getElementById("skateWidthSelect").value = "ALL";
      document.getElementById("padSizeSelect").value = "ALL";
      document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === "Клюшка вратарская"));
      syncContextualFilters();
    }
    renderCatalog();
  });
});

document.getElementById("flexSelect").addEventListener("change", (e) => {
  filterState.flex = e.target.value;
  if (filterState.flex !== "ALL") {
    filterState.category = "Клюшка игрока";
    filterState.goalieStickSize = "ALL";
    document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((c) => c.classList.toggle("active", c.dataset.gsize === "ALL"));
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === "Клюшка игрока"));
    syncContextualFilters();
  }
  renderCatalog();
});

document.getElementById("skateSizeSelect").addEventListener("change", (e) => {
  filterState.skateSize = e.target.value;
  if (filterState.skateSize !== "ALL" && !isSkateCat(filterState.category)) {
    const targetCat = filterState.section === "Полевые" ? "Коньки игрока" : (filterState.section === "Вратари" ? "Коньки вратаря" : "ALL");
    filterState.category = targetCat;
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === targetCat));
    syncContextualFilters();
  }
  renderCatalog();
});

document.getElementById("skateWidthSelect").addEventListener("change", (e) => {
  filterState.skateWidth = e.target.value;
  if (filterState.skateWidth !== "ALL" && !isSkateCat(filterState.category)) {
    const targetCat = filterState.section === "Полевые" ? "Коньки игрока" : (filterState.section === "Вратари" ? "Коньки вратаря" : "ALL");
    filterState.category = targetCat;
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === targetCat));
    syncContextualFilters();
  }
  renderCatalog();
});

document.getElementById("padSizeSelect").addEventListener("change", (e) => {
  filterState.padSize = e.target.value;
  if (filterState.padSize !== "ALL" && !isPadCat(filterState.category)) {
    const targetCat = filterState.section === "Полевые" ? "Щитки игрока" : (filterState.section === "Вратари" ? "Щитки вратаря" : "ALL");
    filterState.category = targetCat;
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === targetCat));
    syncContextualFilters();
  }
  renderCatalog();
});

document.querySelectorAll("#handFilters .seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#handFilters .seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.hand = btn.dataset.hand;
    renderCatalog();
  });
});

document.querySelectorAll("#ageFilters .filter-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#ageFilters .filter-chip").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.age = btn.dataset.age;
    renderCatalog();
  });
});

document.getElementById("colorSelect").addEventListener("change", (e) => {
  filterState.color = e.target.value;
  renderCatalog();
});

document.getElementById("inStockOnly").addEventListener("change", (e) => {
  filterState.inStockOnly = e.target.checked;
  renderCatalog();
});

document.getElementById("searchInput").addEventListener("input", (e) => {
  filterState.search = e.target.value;
  renderCatalog();
});

// Prevent Enter/Done on mobile keyboard from accidentally submitting forms early
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target?.tagName === "INPUT") {
    e.preventDefault();
    e.target.blur();
  }
});

// Reliable mobile keyboard dismissal (tap outside + floating "Скрыть клавиатуру" button)
(function setupKeyboardDismiss() {
  const kbBtn = document.createElement("button");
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

  document.addEventListener("focusin", (e) => {
    if (["INPUT", "TEXTAREA"].includes(e.target?.tagName) && e.target.type !== "checkbox") {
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
})();

document.getElementById("resetFiltersBtn").addEventListener("click", () => {
  filterState.section = "ALL";
  filterState.hand = "ALL";
  filterState.category = "ALL";
  filterState.goalieStickSize = "ALL";
  filterState.flex = "ALL";
  filterState.skateSize = "ALL";
  filterState.skateWidth = "ALL";
  filterState.padSize = "ALL";
  filterState.brand = "ALL";
  filterState.age = "ALL";
  filterState.color = "ALL";
  filterState.inStockOnly = true;
  filterState.search = "";

  document.getElementById("searchInput").value = "";
  document.getElementById("colorSelect").value = "ALL";
  document.getElementById("flexSelect").value = "ALL";
  document.getElementById("skateSizeSelect").value = "ALL";
  document.getElementById("skateWidthSelect").value = "ALL";
  document.getElementById("padSizeSelect").value = "ALL";
  document.getElementById("inStockOnly").checked = true;
  document.querySelectorAll("#sectionFilters .sec-btn").forEach((b) => b.classList.toggle("active", b.dataset.sec === "ALL"));
  document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === "ALL"));
  document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((b) => b.classList.toggle("active", b.dataset.gsize === "ALL"));
  document.querySelectorAll("#handFilters .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.hand === "ALL"));
  document.querySelectorAll("#brandFilters .brand-item").forEach((b) => b.classList.toggle("active", b.dataset.brand === "ALL"));
  document.querySelectorAll("#ageFilters .filter-chip").forEach((b) => b.classList.toggle("active", b.dataset.age === "ALL"));
  syncContextualFilters();
  renderCatalog();
});

function openFilterDrawer() {
  const sb = document.getElementById("filterSidebar");
  if (!sb) return;
  sb.classList.add("open");
  document.body.style.overflow = "hidden";
  syncTgBackButton();
}

function closeFilterDrawer() {
  const sb = document.getElementById("filterSidebar");
  if (!sb) return;
  sb.classList.remove("open");
  document.body.style.overflow = "";
  syncTgBackButton();
}

document.getElementById("mobileFilterToggle").addEventListener("click", openFilterDrawer);
document.getElementById("closeFilterDrawerBtn").addEventListener("click", closeFilterDrawer);
document.getElementById("filterSidebar").addEventListener("click", (e) => {
  if (e.target.id === "filterSidebar") closeFilterDrawer();
});

document.getElementById("mobileApplyFiltersBtn").addEventListener("click", () => {
  closeFilterDrawer();
  document.getElementById("catalogGrid")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

["headerHelpBtn", "heroHelpBtn", "sidebarHelpBtn"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener("click", openHelpModal);
});

document.getElementById("openCartBtn").addEventListener("click", openCartModal);
document.getElementById("tgFloatingCartBtn").addEventListener("click", openCartModal);
document.getElementById("closeModalBtn").addEventListener("click", () => closeModalEl("orderModal"));
document.getElementById("closeHelpBtn").addEventListener("click", () => closeModalEl("helpModal"));
document.getElementById("closeCartBtn").addEventListener("click", () => closeModalEl("cartModal"));
document.getElementById("closeLegalBtn").addEventListener("click", () => closeModalEl("legalModal"));

["orderModal", "helpModal", "cartModal", "legalModal"].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener("click", (e) => {
      if (e.target === el) closeModalEl(id);
    });
  }
});

updateCartBadge();
async function trackVisit() {
  try {
    let visitorId = "";
    const tgUserId = tg?.initDataUnsafe?.user?.id;
    if (tgUserId) {
      visitorId = `tg:${String(tgUserId).replace(/[^A-Za-z0-9_-]/g, "")}`;
    } else {
      let stored = "";
      try { stored = localStorage.getItem("hf_visitor_id") || ""; } catch (_) {}
      if (!stored) {
        stored = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
        try { localStorage.setItem("hf_visitor_id", stored); } catch (_) {}
      }
      visitorId = `web:${stored.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48)}`;
    }
    fetch("/api/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorId }),
      keepalive: true,
    }).catch(() => {});
  } catch (_) {}
}

loadStore();
trackVisit();
