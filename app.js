const tg = window.Telegram?.WebApp || null;
const isTgWebApp = Boolean(tg && tg.initData);

if (tg) {
  try {
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) tg.setHeaderColor("#090c12");
    if (tg.setBackgroundColor) tg.setBackgroundColor("#090c12");
    if (isTgWebApp) document.body.classList.add("is-tg-webapp");
  } catch (e) {
    console.warn("Telegram WebApp init warning:", e);
  }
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
  const anyOpen = Boolean(document.querySelector(".modal-backdrop.open"));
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
  syncTgBackButton();
}

if (tg?.BackButton) {
  tg.BackButton.onClick(() => {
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
    ? `<span>${msg}</span><button type="button" class="btn btn-red btn-sm" onclick="openCartModal()">Открыть корзину</button>`
    : `<span>${msg}</span>`;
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
  brand: "ALL",
  age: "ALL",
  color: "ALL",
  inStockOnly: true,
  search: "",
  sort: "default"
};

const CATEGORY_META = {
  "Вратарские клюшки": { icon: "🥅", sizeLabel: "Размер (длина)", extraLabel: "Уровень", hasHand: true },
  "Игровые клюшки": { icon: "🏒", sizeLabel: "Загиб", extraLabel: "Флекс", hasHand: true },
  "Коньки": { icon: "⛸️", sizeLabel: "Размер", extraLabel: "Полнота", hasHand: false },
  "Щитки": { icon: "🛡️", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Руки": { icon: "🧤", sizeLabel: "Размер", extraLabel: "Версия", hasHand: true },
  "Перчатки (Краги)": { icon: "🧤", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Шлемы": { icon: "⛑️", sizeLabel: "Размер", extraLabel: "Серия", hasHand: false },
  "Нагрудники": { icon: "🦺", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Трусы": { icon: "🩳", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Налокотники": { icon: "💪", sizeLabel: "Размер", extraLabel: "Уровень", hasHand: false },
  "Аксессуары": { icon: "🎒", sizeLabel: "Размер", extraLabel: "Тип", hasHand: false }
};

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

async function loadStore() {
  try {
    const res = await fetch("/api/store");
    storeData = await res.json();
    applyStoreSettings();
    populateColorFilter();
    populateBrandFilter();
    renderCatalog();
    renderReviews();
  } catch (err) {
    console.error("Failed to load store:", err);
  }
}

function applyStoreSettings() {
  const s = storeData.settings || {};
  if (s.storeName) document.getElementById("headerBrandName").textContent = s.storeName.toUpperCase();
  if (s.city) document.getElementById("headerCity").textContent = s.city;
  if (s.tagline) document.getElementById("heroTagline").textContent = s.tagline;
  if (s.managerName) document.getElementById("heroManagerName").textContent = s.managerName;
  if (s.managerPhone) {
    document.getElementById("heroManagerPhone").textContent = s.managerPhone;
    const cp = document.getElementById("contactPhone");
    if (cp) cp.textContent = s.managerPhone;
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
    Array.from(colors).sort().map((c) => `<option value="${c}">${c}</option>`).join("");
}

function populateBrandFilter() {
  const brands = Array.from(new Set((storeData.products || []).map((p) => p.brand).filter(Boolean))).sort();
  const container = document.getElementById("brandFilters");
  if (!container || !brands.length) return;
  container.innerHTML = `<button class="brand-item ${filterState.brand === "ALL" ? "active" : ""}" data-brand="ALL">Все</button>` +
    brands.map((b) => `<button class="brand-item ${filterState.brand === b ? "active" : ""}" data-brand="${b}">${b}</button>`).join("");
  container.querySelectorAll(".brand-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".brand-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      filterState.brand = btn.dataset.brand;
      renderCatalog();
    });
  });
}

function extractGoaliePaddleSize(sizeStr) {
  const m = String(sizeStr || "").match(/^(\d{2})/);
  return m ? m[1] : "";
}

function getMatchingVariants(product) {
  const variants = product.variants || [];
  if (!variants.length) return [];
  return variants.filter((v) => {
    if (filterState.inStockOnly && Number(v.qty) <= 0) return false;
    if (filterState.hand !== "ALL" && !matchesHandFilter(v.hand, filterState.hand)) return false;
    if (filterState.goalieStickSize !== "ALL") {
      if (product.category !== "Вратарские клюшки") return false;
      if (extractGoaliePaddleSize(v.size) !== String(filterState.goalieStickSize)) return false;
    }
    if (filterState.flex !== "ALL") {
      if (product.category !== "Игровые клюшки") return false;
      if (String(v.extra || "").trim() !== String(filterState.flex)) return false;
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
    list = list.filter((p) => p.category === "Вратарские клюшки");
  }
  if (filterState.flex !== "ALL") {
    list = list.filter((p) => p.category === "Игровые клюшки");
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
    if (filterState.goalieStickSize !== "ALL" || filterState.flex !== "ALL") return false;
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

function renderCatalog() {
  const grid = document.getElementById("catalogGrid");
  const products = getFilteredProducts();
  document.getElementById("catalogCount").textContent = `Найдено: ${products.length}`;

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

      const badgeHtml = prod.badge
        ? `<span class="badge badge-red">${prod.badge}</span>`
        : `<span></span>`;
      const stockHtml = availQty > 0
        ? `<span class="badge badge-stock">В наличии · ${availQty} шт.</span>`
        : `<span class="badge badge-out">Под заказ / бронь</span>`;

      const flexes = prod.category === "Игровые клюшки"
        ? Array.from(new Set(matched.map((v) => v.extra).filter(Boolean))).sort((a, b) => Number(a) - Number(b)).slice(0, 7)
        : [];

      let specsHtml = "";
      if (hands.length) {
        specsHtml += `<div><strong>Хват:</strong> ${hands.join(" / ")}</div>`;
      }
      if (sizes.length) {
        specsHtml += `<div><strong>${meta.sizeLabel}:</strong> ${sizes.join(", ")}${matched.length > 6 ? "…" : ""}</div>`;
      }
      if (flexes.length) {
        specsHtml += `<div><strong>Флекс:</strong> ${flexes.join(", ")}</div>`;
      } else if (colors.length) {
        specsHtml += `<div><strong>Цвет:</strong> ${colors.join(", ")}</div>`;
      } else if (prod.level) {
        specsHtml += `<div><strong>Уровень:</strong> ${prod.level}</div>`;
      }

      const secLabel = prod.section === "Полевые" ? "Полевые" : "Вратари";

      return `
        <article class="stick-card" style="animation-delay:${Math.min(idx * 25, 250)}ms" onclick="openOrderModal('${prod.id}')">
          <div class="card-stage">
            <img src="${prod.image || "assets/logo.jpg"}" alt="${prod.brand} ${prod.model}" loading="lazy" />
            <div class="card-badges">
              ${badgeHtml}
              ${stockHtml}
            </div>
            <span class="card-quick-hint">Смотреть фото и наличие</span>
          </div>
          <div class="card-body">
            <div class="card-brand">${prod.brand} · ${secLabel} · ${prod.category}</div>
            <h3 class="card-title">${prod.model}</h3>
            <div class="card-specs-list">
              ${specsHtml}
            </div>
            <div class="card-footer">
              <span class="price-tag">${formatPrice(prod.price)}</span>
              <button type="button" class="btn btn-red btn-sm" onclick="event.stopPropagation(); openOrderModal('${prod.id}')">Выбрать</button>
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
          <strong>${rev.author}</strong>
          <span style="color:#f59e0b;">★★★★★</span>
        </div>
        <div style="font-size:0.78rem; color:#10b981; font-weight:700;">● ${rev.dealType || "Отзыв покупателя"}</div>
        <div style="font-size:0.82rem; color:#38bdf8; font-weight:700;">${rev.item}</div>
        <p style="font-size:0.9rem; color:#cbd5e1;">${rev.text}</p>
        <div style="font-size:0.76rem; color:#64748b;">${rev.date}</div>
      </article>
    `)
    .join("");
}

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
    contactMethod: "Telegram"
  };

  renderOrderModal();
  openModalEl("orderModal");
  tgHaptic("light");
};

function renderOrderModal() {
  const { product, variants, activeImageIndex, contactMethod } = activeOrder;
  const meta = getCatMeta(product.category);
  const images = (product.images && product.images.length) ? product.images : [product.image || "assets/logo.jpg"];
  const mainImg = images[activeImageIndex] || images[0];

  // Cascade selection: hand -> size -> extra -> color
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

  const placeholders = {
    Telegram: "@username или телефон",
    WhatsApp: "+7 (999) 000-00-00",
    "Звонок": "+7 (999) 000-00-00"
  };

  const stockBadge = maxQty > 0
    ? `<div style="font-size:0.86rem; color:#059669; font-weight:700; margin-bottom:14px;">● В наличии: ${maxQty} шт. (для выбранной конфигурации)</div>`
    : `<div style="font-size:0.86rem; color:#d97706; font-weight:700; margin-bottom:14px;">● Под заказ / бронирование</div>`;

  const handHtml = hands.length ? `
    <div class="param-label">Хват: <strong>${formatHandLabel(activeOrder.hand)}</strong></div>
    <div class="param-boxes">
      ${hands.map((h) => `<button type="button" class="param-box ${h === activeOrder.hand ? "active" : ""}" data-ohand="${h}">${formatHandLabel(h)}</button>`).join("")}
    </div>
  ` : "";

  const sizeHtml = sizes.length ? `
    <div class="param-label">${meta.sizeLabel}: <strong>${activeOrder.size}</strong></div>
    <div class="param-boxes">
      ${sizes.map((sz) => `<button type="button" class="param-box ${sz === activeOrder.size ? "active" : ""}" data-osize="${sz}">${sz}</button>`).join("")}
    </div>
  ` : "";

  const extraHtml = extras.length > 1 || (product.category === "Игровые клюшки" && extras.length) ? `
    <div class="param-label">${meta.extraLabel}: <strong>${activeOrder.extra}</strong></div>
    <div class="param-boxes">
      ${extras.map((ex) => `<button type="button" class="param-box ${ex === activeOrder.extra ? "active" : ""}" data-oextra="${ex}">${ex}</button>`).join("")}
    </div>
  ` : "";

  const colorHtml = colors.length && !(colors.length === 1 && colors[0] === "Стандарт") ? `
    <div class="param-label">Цвет / Версия: <strong>${activeOrder.color}</strong></div>
    <div class="param-boxes">
      ${colors.map((col) => `<button type="button" class="param-box ${col === activeOrder.color ? "active" : ""}" data-ocolor="${col}">${col}</button>`).join("")}
    </div>
  ` : "";

  document.getElementById("modalBody").innerHTML = `
    <div class="breadcrumbs">
      Главная — ${product.category} — <strong>${product.brand} ${product.model}</strong>
    </div>

    <div class="product-detail-grid">
      <div>
        <div class="gallery-main">
          <img id="galleryMainImg" src="${mainImg}" alt="${product.brand} ${product.model}" />
        </div>
        ${images.length > 1 ? `
          <div class="gallery-thumbs">
            ${images.map((img, idx) => `
              <button type="button" class="gallery-thumb ${idx === activeImageIndex ? "active" : ""}" data-img-idx="${idx}">
                <img src="${img}" alt="Фото ${idx + 1}" />
              </button>
            `).join("")}
          </div>
        ` : ""}
      </div>

      <div>
        <span class="promo-pill" style="background:var(--ice);">${meta.icon} ${product.category}</span>
        <h2 class="font-display" style="font-size:1.75rem; line-height:1.1; margin-bottom:8px;">
          ${product.brand} ${product.model}
        </h2>
        ${stockBadge}
        ${handHtml}
        ${sizeHtml}
        ${extraHtml}
        ${colorHtml}

        ${product.description ? `<p style="font-size:0.88rem; color:#cbd5e1; margin:12px 0;">${product.description}</p>` : ""}

        <button type="button" id="modalHelpLink" style="background:none; border:none; color:#38bdf8; font-size:0.84rem; font-weight:700; cursor:pointer; margin-bottom:14px;">
          🎯 Не уверены с размером? Помочь с подбором →
        </button>

        <div style="border-top:1px solid rgba(56,189,248,0.16); padding-top:12px; font-size:0.84rem; color:#94a3b8;">
          <div style="font-weight:800; color:#f8fafc; margin-bottom:6px;">Информация</div>
          <div>Бренд: ${product.brand}</div>
          <div>Раздел: ${product.category}${product.level ? ` (${product.level})` : ""}</div>
          <div>Доставка: СДЭК / ТК по всей РФ · Живые фото перед отправкой</div>
        </div>
      </div>

      <div class="order-action-card">
        <div class="font-display" style="font-size:1.9rem; line-height:1.05; margin-bottom:6px;">${formatPrice(product.price)}</div>
        <div style="font-size:0.82rem; color:#6b7280; margin-bottom:12px;">
          📦 Отправка по всей РФ · Консультация с Романом
        </div>

        <div class="form-group">
          <span class="form-label">Количество</span>
          <div class="qty-stepper">
            <button type="button" class="qty-btn" id="modalQtyMinus">−</button>
            <strong style="min-width:26px; text-align:center;">${activeOrder.quantity}</strong>
            <button type="button" class="qty-btn" id="modalQtyPlus">+</button>
          </div>
        </div>

        <button type="button" class="btn btn-red full-width" id="addToCartBtn" style="margin-bottom:14px;">
          🛒 Добавить в корзину
        </button>

        <div style="border-top:1px solid rgba(56,189,248,0.16); padding-top:12px; margin-bottom:10px; font-size:0.78rem; font-weight:700; color:#94a3b8; text-transform:uppercase;">
          Или быстрая заявка / запрос цены:
        </div>

        <form id="orderForm">
          <div class="form-group">
            <span class="form-label">Способ связи</span>
            <div class="contact-methods">
              ${["Telegram", "WhatsApp", "Звонок"].map((m) => `<button type="button" class="contact-method-btn ${m === contactMethod ? "selected" : ""}" data-omethod="${m}">${m}</button>`).join("")}
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Ваше имя *</label>
            <input id="clientName" class="input-light full-width" required placeholder="Александр" value="${getTgPrefillName()}" />
          </div>

          <div class="form-group">
            <label class="form-label">Контакт (${contactMethod}) *</label>
            <input id="contactValue" class="input-light full-width" required placeholder="${placeholders[contactMethod]}" value="${getTgPrefillContact(contactMethod)}" />
          </div>

          <div class="form-group">
            <label class="form-label">Город доставки / вопрос</label>
            <input id="orderComment" class="input-light full-width" placeholder="Уточнить цену, доставка СДЭК в..." />
          </div>

          <button type="submit" class="btn btn-outline full-width" id="submitOrderBtn">
            Отправить заявку
          </button>
        </form>
      </div>
    </div>
  `;

  const body = document.getElementById("modalBody");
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
  body.querySelectorAll("[data-omethod]").forEach((b) => b.addEventListener("click", () => { activeOrder.contactMethod = b.dataset.omethod; renderOrderModal(); }));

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
    activeOrder.quantity += 1; renderOrderModal();
  });
  document.getElementById("addToCartBtn").addEventListener("click", addCurrentToCart);
  document.getElementById("orderForm").addEventListener("submit", submitOrder);
}

function buildVariantSummary(item) {
  const parts = [];
  if (item.hand) parts.push(`Хват: ${item.hand}`);
  if (item.size) parts.push(`Размер: ${item.size}`);
  if (item.extra && item.extra !== item.size) parts.push(item.extra);
  if (item.color && item.color !== "Стандарт") parts.push(`Цвет: ${item.color}`);
  return parts.join(" · ") || "Стандарт";
}

function addCurrentToCart() {
  const { product, hand, size, extra, color, quantity } = activeOrder;
  const img = (product.images && product.images[0]) || product.image || "assets/logo.jpg";
  const existing = cart.find(
    (c) => c.productId === product.id && c.hand === hand && c.size === size && c.extra === extra && c.color === color
  );
  if (existing) {
    existing.quantity += quantity;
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
      quantity
    });
  }
  saveCart();
  closeModalEl("orderModal");
  tgHaptic("success");
  showStoreToast(`✓ ${product.brand} ${product.model} добавлен в корзину`, true);
}

let cartMethod = "Telegram";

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
        <p style="color:#6b7280; margin-bottom:18px;">Выберите нужную экипировку и размеры в каталоге — можно добавить сразу несколько позиций и оформить одной заявкой.</p>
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
          <img class="cart-item-img" src="${item.image}" alt="" />
          <div>
            <div style="font-weight:800; font-size:0.95rem;">${item.productName} <span style="font-weight:600; color:#6b7280; font-size:0.78rem;">(${item.category})</span></div>
            <div style="font-size:0.8rem; color:#6b7280;">${buildVariantSummary(item)}</div>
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

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label">Ваше имя *</label>
          <input id="cartClientName" class="input-light full-width" required placeholder="Александр" value="${getTgPrefillName()}" />
        </div>
        <div class="form-group">
          <label class="form-label">Контакт (${cartMethod}) *</label>
          <input id="cartContactValue" class="input-light full-width" required placeholder="${placeholders[cartMethod]}" value="${getTgPrefillContact(cartMethod)}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Город доставки и комментарий</label>
        <input id="cartComment" class="input-light full-width" placeholder="Например: доставка СДЭК в Москву, уточнить цену..." />
      </div>

      <button type="submit" class="btn btn-red full-width" id="submitCartBtn">
        Оформить заявку (${totalQty} шт.${totalSum ? " · " + formatPrice(totalSum) : ""})
      </button>
    </form>
  `;

  body.querySelectorAll("[data-cmethod]").forEach((b) =>
    b.addEventListener("click", () => {
      cartMethod = b.dataset.cmethod;
      renderCartModal();
    })
  );
  document.getElementById("cartCheckoutForm").addEventListener("submit", submitCartOrder);
}

window.updateCartQty = function (idx, delta) {
  if (!cart[idx]) return;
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
  btn.disabled = true;
  btn.textContent = "Отправка заявки...";

  const payload = {
    items: cart,
    contactMethod: cartMethod,
    clientName: document.getElementById("cartClientName").value.trim(),
    contactValue: document.getElementById("cartContactValue").value.trim(),
    comment: document.getElementById("cartComment").value.trim(),
    tgUser: getTgUser(),
    initData: tg?.initData || ""
  };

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
    return;
  }

  tgHaptic("success");
  cart = [];
  saveCart();
  document.getElementById("cartModalBody").innerHTML = `
    <div style="text-align:center; padding:28px 10px;">
      <div style="font-size:2.6rem; margin-bottom:10px;">✅</div>
      <h3 class="font-display" style="font-size:1.75rem; margin-bottom:8px;">Заявка ${data.order.id} отправлена!</h3>
      <p style="color:#cbd5e1; margin-bottom:20px;">
        Все выбранные позиции отправлены менеджеру. Свяжемся с вами через <strong>${payload.contactMethod}</strong> (${payload.contactValue}) в ближайшее время!
      </p>
      <button class="btn btn-red" onclick="closeModalEl('cartModal')">Вернуться в каталог</button>
    </div>
  `;
}

async function submitOrder(e) {
  e.preventDefault();
  const btn = document.getElementById("submitOrderBtn");
  btn.disabled = true;
  btn.textContent = "Отправка...";

  const { product, hand, size, extra, color, quantity, contactMethod } = activeOrder;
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
    clientName: document.getElementById("clientName").value.trim(),
    contactValue: document.getElementById("contactValue").value.trim(),
    comment: document.getElementById("orderComment").value.trim(),
    tgUser: getTgUser(),
    initData: tg?.initData || ""
  };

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
      <h3 class="font-display" style="font-size:1.85rem; margin-bottom:8px;">Заявка ${data.order.id} принята!</h3>
      <p style="color:#cbd5e1; max-width:480px; margin:0 auto 20px;">
        Мы получили ваш запрос на <strong>${payload.productName}</strong> (${buildVariantSummary(payload)}).
        Свяжемся с вами через <strong>${payload.contactMethod}</strong> (${payload.contactValue}) в ближайшее время!
      </p>
      <button class="btn btn-red" onclick="closeModalEl('orderModal')">Вернуться в каталог</button>
    </div>
  `;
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
    <p style="color:#6b7280; font-size:0.88rem; margin-bottom:16px;">
      Укажите, что именно ищете (коньки, щитки, клюшка, шлем, нагрудник и т.д.) и параметры вратаря — Роман подберёт лучшие варианты из наличия.
    </p>
    <form id="helpForm">
      <div class="form-group">
        <label class="form-label">Что нужно подобрать? *</label>
        <select id="helpCategory" class="select-light full-width">
          <option value="Вратарская клюшка">Вратарская клюшка</option>
          <option value="Коньки вратарские">Коньки вратарские</option>
          <option value="Щитки вратарские">Щитки вратарские</option>
          <option value="Руки (ловушка + блин)">Руки (ловушка + блин)</option>
          <option value="Шлем вратарский">Шлем вратарский</option>
          <option value="Нагрудник / Трусы">Нагрудник / Трусы</option>
          <option value="Комплект экипировки">Полный комплект экипировки</option>
          <option value="Игровая клюшка">Игровая клюшка</option>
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
          <input id="helpName" class="input-light full-width" required placeholder="Дмитрий" value="${getTgPrefillName()}" />
        </div>
        <div class="form-group">
          <label class="form-label">Контакт (${helpMethod}) *</label>
          <input id="helpContact" class="input-light full-width" required placeholder="${placeholders[helpMethod]}" value="${getTgPrefillContact(helpMethod)}" />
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
          <h3 class="font-display" style="font-size:1.6rem; margin-bottom:8px;">Запрос ${data.order.id} отправлен!</h3>
          <p style="color:#cbd5e1; margin-bottom:18px;">Роман свяжется с вами в ближайшее время и предложит подходящие варианты из наличия.</p>
          <button class="btn btn-red" onclick="closeModalEl('helpModal')">Закрыть</button>
        </div>
      `;
    } else {
      alert(data.error || "Ошибка отправки");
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
        Настоящий каталог «Хоккейная Форма (вратари)» носит информационный характер. Оформление заявки не является публичной офертой по ст. 437 ГК РФ — точная стоимость, наличие и условия доставки подтверждаются менеджером при связи с клиентом.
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
    renderCatalog();
  });
});

document.querySelectorAll("#categoryFilters .cat-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.category = btn.dataset.cat;
    if (filterState.category !== "Вратарские клюшки" && filterState.category !== "ALL") {
      filterState.goalieStickSize = "ALL";
      document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((c) => c.classList.toggle("active", c.dataset.gsize === "ALL"));
    }
    if (filterState.category !== "Игровые клюшки" && filterState.category !== "ALL") {
      filterState.flex = "ALL";
      const fs = document.getElementById("flexSelect");
      if (fs) fs.value = "ALL";
    }
    renderCatalog();
  });
});

document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    filterState.goalieStickSize = btn.dataset.gsize;
    if (filterState.goalieStickSize !== "ALL") {
      filterState.category = "Вратарские клюшки";
      filterState.flex = "ALL";
      const fs = document.getElementById("flexSelect");
      if (fs) fs.value = "ALL";
      document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === "Вратарские клюшки"));
    }
    renderCatalog();
  });
});

document.getElementById("flexSelect").addEventListener("change", (e) => {
  filterState.flex = e.target.value;
  if (filterState.flex !== "ALL") {
    filterState.category = "Игровые клюшки";
    filterState.goalieStickSize = "ALL";
    document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((c) => c.classList.toggle("active", c.dataset.gsize === "ALL"));
    document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === "Игровые клюшки"));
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

document.getElementById("sortSelect").addEventListener("change", (e) => {
  filterState.sort = e.target.value;
  renderCatalog();
});

document.getElementById("resetFiltersBtn").addEventListener("click", () => {
  filterState.section = "ALL";
  filterState.hand = "ALL";
  filterState.category = "ALL";
  filterState.goalieStickSize = "ALL";
  filterState.flex = "ALL";
  filterState.brand = "ALL";
  filterState.age = "ALL";
  filterState.color = "ALL";
  filterState.inStockOnly = true;
  filterState.search = "";
  filterState.sort = "default";

  document.getElementById("searchInput").value = "";
  document.getElementById("sortSelect").value = "default";
  document.getElementById("colorSelect").value = "ALL";
  const fs = document.getElementById("flexSelect");
  if (fs) fs.value = "ALL";
  document.getElementById("inStockOnly").checked = true;
  document.querySelectorAll("#sectionFilters .sec-btn").forEach((b) => b.classList.toggle("active", b.dataset.sec === "ALL"));
  document.querySelectorAll("#categoryFilters .cat-tab").forEach((b) => b.classList.toggle("active", b.dataset.cat === "ALL"));
  document.querySelectorAll("#goalieSizeFilters .filter-chip").forEach((b) => b.classList.toggle("active", b.dataset.gsize === "ALL"));
  document.querySelectorAll("#handFilters .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.hand === "ALL"));
  document.querySelectorAll("#brandFilters .brand-item").forEach((b) => b.classList.toggle("active", b.dataset.brand === "ALL"));
  document.querySelectorAll("#ageFilters .filter-chip").forEach((b) => b.classList.toggle("active", b.dataset.age === "ALL"));
  renderCatalog();
});

document.getElementById("mobileFilterToggle").addEventListener("click", () => {
  document.getElementById("filterSidebar").classList.toggle("open");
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
loadStore();
