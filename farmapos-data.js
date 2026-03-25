const STORAGE_KEYS = {
  inventory: "farmapos_inventory",
  clients: "farmapos_clients",
  sales: "farmapos_sales",
  lastTicket: "farmapos_last_ticket",
  session: "farmapos_session",
  inventorySyncMeta: "farmapos_inventory_sync_meta",
  cashClosures: "farmapos_cash_closures",
  cashClosureDraft: "farmapos_cash_closure_draft",
  cashWithdrawals: "farmapos_cash_withdrawals",
  pharmacyProfile: "farmapos_pharmacy_profile"
};

const TAX_RATE = 0.19;
const LOYALTY_POINTS_PER_COP = 1000;
const CASH_WITHDRAWAL_WARNING_LIMIT = 400000;
const LOYALTY_REDEMPTION_VALUE_PER_POINT = 1;
const INVENTORY_API_URL = "https://script.google.com/macros/s/AKfycbzXSRy1O2I0968FD7AmwnERMhFaLpPYITiigLOj2LdUx2Ny_EI99qAPMdKXCYz_5QW_/exec";
const desktopDb = window.farmaposDesktop?.db || null;
const uiFeedbackState = {
  dialogResolver: null,
  loadingCount: 0
};
let salesOpeningPromptShown = false;
const DEFAULT_DESCRIPTIONS = {
  "Acetaminofén 500 mg": "Tabletas x 100 unidades",
  "Ibuprofeno 400 mg": "Cápsulas blandas x 50",
  "Vitamina C 1 g": "Tabletas efervescentes",
  "Protector solar FPS 50": "Presentación 120 ml",
  "Alcohol antiséptico": "Frasco 350 ml",
  "Multivitamínico adulto": "Frasco x 60 cápsulas"
};

function loadData(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

function saveData() {
  localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(state.inventory));
  localStorage.setItem(STORAGE_KEYS.clients, JSON.stringify(state.clients));
  localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(state.sales));
  localStorage.setItem(STORAGE_KEYS.lastTicket, state.lastTicketHtml);
}

function saveSyncMeta(meta) {
  localStorage.setItem(STORAGE_KEYS.inventorySyncMeta, JSON.stringify(meta));
}

function saveSalesData() {
  localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(state.sales));
}

function saveCashClosureData() {
  localStorage.setItem(STORAGE_KEYS.cashClosures, JSON.stringify(state.cashClosures));
}

function saveCashClosureDraft() {
  localStorage.setItem(STORAGE_KEYS.cashClosureDraft, JSON.stringify(state.cashClosureDraft));
}

function saveCashWithdrawalsData() {
  localStorage.removeItem(STORAGE_KEYS.cashWithdrawals);
}

function getDefaultCashClosureDraft() {
  return {
    openingAmount: 0,
    countedCash: 0,
    expenses: 0,
    observations: "",
    isOpen: false,
    openedAt: "",
    openingNumber: "",
    openingBase: 0
  };
}

function normalizeCashClosureDraft(draft) {
  const base = {
    ...getDefaultCashClosureDraft(),
    ...draft
  };

  const openedDate = normalizeInputDateValue(base.openedAt || "");
  const today = normalizeInputDateValue(new Date());
  const isOpenToday = Boolean(base.isOpen && openedDate && openedDate === today);

  if (!isOpenToday) {
    return getDefaultCashClosureDraft();
  }

  const openingBase = Number(base.openingBase || base.openingAmount || 0);
  return {
    ...base,
    isOpen: true,
    openingAmount: openingBase,
    openingBase,
    countedCash: Number(base.countedCash || 0),
    expenses: Math.max(0, Math.min(Number(base.expenses || 0), 450000)),
    observations: String(base.observations || "").trim(),
    openedAt: String(base.openedAt || "").trim(),
    openingNumber: String(base.openingNumber || "").trim()
  };
}

function getCashSessionStart() {
  if (!state.cashClosureDraft.isOpen || !state.cashClosureDraft.openedAt) return null;
  const openedAt = new Date(state.cashClosureDraft.openedAt);
  return Number.isNaN(openedAt.getTime()) ? null : openedAt;
}

function parseTimeToMinutes(timeText) {
  const text = String(timeText || "").trim().toLowerCase();
  if (!text) return null;

  const normalized = text
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .replace(/a m/g, "am")
    .replace(/p m/g, "pm");
  const match = normalized.match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3] || "";
  if (minutes < 0 || minutes > 59 || hours < 0 || hours > 23) return null;

  if (period === "pm" && hours < 12) hours += 12;
  if (period === "am" && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

function isRecordInCurrentCashSession(dateValue, timeValue) {
  const sessionStart = getCashSessionStart();
  if (!sessionStart) return false;

  const recordDate = normalizeInputDateValue(dateValue);
  if (!recordDate) return false;

  const sessionDate = normalizeInputDateValue(sessionStart);
  if (recordDate !== sessionDate) return recordDate > sessionDate;

  const sessionMinutes = sessionStart.getHours() * 60 + sessionStart.getMinutes();
  const recordMinutes = parseTimeToMinutes(timeValue);
  if (recordMinutes == null) return true;
  return recordMinutes >= sessionMinutes;
}

function getCurrentCashSessionSales() {
  return getActiveSales().filter((sale) => isRecordInCurrentCashSession(sale.date, sale.time));
}

function getCurrentCashSessionWithdrawals() {
  return state.cashWithdrawals.filter((withdrawal) => isRecordInCurrentCashSession(withdrawal.date, withdrawal.time));
}

function getDefaultPharmacyProfile() {
  return {
    name: "",
    nit: "",
    phone: "",
    email: "",
    address: "",
    city: "",
    manager: "",
    logoUrl: ""
  };
}

function normalizePharmacyProfile(profile) {
  const base = getDefaultPharmacyProfile();
  return {
    name: String(profile?.name || base.name).trim(),
    nit: String(profile?.nit || base.nit).trim(),
    phone: String(profile?.phone || base.phone).trim(),
    email: String(profile?.email || base.email).trim(),
    address: String(profile?.address || base.address).trim(),
    city: String(profile?.city || base.city).trim(),
    manager: String(profile?.manager || base.manager).trim(),
    logoUrl: String(profile?.logoUrl || profile?.logo_url || base.logoUrl).trim()
  };
}

function savePharmacyProfile() {
  localStorage.setItem(STORAGE_KEYS.pharmacyProfile, JSON.stringify(state.pharmacyProfile));
}

function applyRemotePharmacyProfile(profile) {
  state.pharmacyProfile = normalizePharmacyProfile(profile);
  savePharmacyProfile();
  rerenderCurrentPage();
}

function getTicketPharmacyProfile() {
  const profile = normalizePharmacyProfile(state.pharmacyProfile);
  return {
    name: profile.name || "Farma POS",
    nit: profile.nit || "NIT no configurado",
    phone: profile.phone || "",
    email: profile.email || "",
    address: profile.address || "",
    city: profile.city || "",
    logoUrl: profile.logoUrl || ""
  };
}

function loadSyncMeta() {
  return loadData(STORAGE_KEYS.inventorySyncMeta, {
    source: INVENTORY_API_URL,
    lastSyncAt: null,
    updatedAt: null,
    total: 0,
    status: "Pendiente"
  });
}

function formatCurrency(value) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0
  }).format(value);
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function ensureFeedbackUi() {
  if (document.getElementById("appFeedbackModal")) return;

  const shell = document.createElement("div");
  shell.innerHTML = `
    <div class="app-feedback-modal" id="appFeedbackModal" hidden>
      <div class="app-feedback-backdrop" data-close-dialog></div>
      <div class="app-feedback-card" role="dialog" aria-modal="true" aria-labelledby="appFeedbackTitle">
        <div class="app-feedback-icon" id="appFeedbackIcon">
          <i class="bi bi-info-circle"></i>
        </div>
        <div class="app-feedback-copy">
          <h3 id="appFeedbackTitle">Aviso</h3>
          <p id="appFeedbackMessage"></p>
        </div>
        <div class="app-feedback-actions">
          <button type="button" class="btn btn-outline-secondary" id="appFeedbackCancel">Cancelar</button>
          <button type="button" class="btn btn-brand" id="appFeedbackConfirm">Aceptar</button>
        </div>
      </div>
    </div>
    <div class="app-loading-overlay" id="appLoadingOverlay" hidden>
      <div class="app-loading-card" role="status" aria-live="polite">
        <div class="app-loading-spinner"></div>
        <strong id="appLoadingTitle">Procesando</strong>
        <span id="appLoadingMessage">Espera un momento...</span>
      </div>
    </div>
  `;

  document.body.append(...shell.children);

  document.getElementById("appFeedbackConfirm")?.addEventListener("click", () => closeFeedbackDialog(true));
  document.getElementById("appFeedbackCancel")?.addEventListener("click", () => closeFeedbackDialog(false));
  document.querySelectorAll("[data-close-dialog]").forEach((node) => {
    node.addEventListener("click", () => closeFeedbackDialog(false));
  });
}

function closeFeedbackDialog(result) {
  const modal = document.getElementById("appFeedbackModal");
  if (modal) modal.hidden = true;

  if (uiFeedbackState.dialogResolver) {
    const resolver = uiFeedbackState.dialogResolver;
    uiFeedbackState.dialogResolver = null;
    resolver(result);
  }
}

function openFeedbackDialog({
  title = "Aviso",
  message = "",
  confirmText = "Aceptar",
  cancelText = "Cancelar",
  variant = "info",
  showCancel = false
} = {}) {
  ensureFeedbackUi();

  const modal = document.getElementById("appFeedbackModal");
  const titleNode = document.getElementById("appFeedbackTitle");
  const messageNode = document.getElementById("appFeedbackMessage");
  const confirmNode = document.getElementById("appFeedbackConfirm");
  const cancelNode = document.getElementById("appFeedbackCancel");
  const iconNode = document.getElementById("appFeedbackIcon");
  if (!modal || !titleNode || !messageNode || !confirmNode || !cancelNode || !iconNode) {
    return Promise.resolve(false);
  }

  const iconByVariant = {
    info: "bi-info-circle",
    success: "bi-check2-circle",
    warn: "bi-exclamation-triangle",
    danger: "bi-x-circle"
  };

  titleNode.textContent = title;
  messageNode.textContent = message;
  confirmNode.textContent = confirmText;
  cancelNode.textContent = cancelText;
  cancelNode.hidden = !showCancel;
  iconNode.className = `app-feedback-icon is-${variant}`;
  iconNode.innerHTML = `<i class="bi ${iconByVariant[variant] || iconByVariant.info}"></i>`;
  modal.hidden = false;

  return new Promise((resolve) => {
    uiFeedbackState.dialogResolver = resolve;
  });
}

function showInfoDialog(message, options = {}) {
  return openFeedbackDialog({
    title: options.title || "Aviso",
    message,
    confirmText: options.confirmText || "Entendido",
    variant: options.variant || "info",
    showCancel: false
  });
}

function showConfirmDialog(message, options = {}) {
  return openFeedbackDialog({
    title: options.title || "Confirmar acción",
    message,
    confirmText: options.confirmText || "Continuar",
    cancelText: options.cancelText || "Cancelar",
    variant: options.variant || "warn",
    showCancel: true
  });
}

function setLoadingState(active, options = {}) {
  ensureFeedbackUi();

  const overlay = document.getElementById("appLoadingOverlay");
  const titleNode = document.getElementById("appLoadingTitle");
  const messageNode = document.getElementById("appLoadingMessage");
  if (!overlay || !titleNode || !messageNode) return;

  if (active) {
    uiFeedbackState.loadingCount += 1;
    titleNode.textContent = options.title || "Procesando";
    messageNode.textContent = options.message || "Espera un momento...";
    overlay.hidden = false;
    return;
  }

  uiFeedbackState.loadingCount = Math.max(0, uiFeedbackState.loadingCount - 1);
  if (uiFeedbackState.loadingCount === 0) {
    overlay.hidden = true;
  }
}

async function withLoading(task, options) {
  setLoadingState(true, options);
  try {
    return await task();
  } finally {
    setLoadingState(false);
  }
}

function normalizeInputDateValue(value) {
  if (!value) return "";
  const text = String(value).trim();
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return isoMatch[0];

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return text;

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(value) {
  const normalized = normalizeInputDateValue(value);
  if (!normalized) return "-";

  const parsed = new Date(`${normalized}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return normalized;

  return parsed.toLocaleDateString("es-CO");
}

function getExpirationMeta(item) {
  if (!item?.expirationDate) return null;

  const normalized = normalizeInputDateValue(item.expirationDate);
  if (!normalized) return null;

  const today = new Date();
  const current = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const expiration = new Date(`${normalized}T00:00:00`);
  if (Number.isNaN(expiration.getTime())) return null;

  const diffDays = Math.round((expiration.getTime() - current.getTime()) / 86400000);
  if (diffDays < 0) return { status: "expired", days: Math.abs(diffDays) };
  if (diffDays <= 30) return { status: "soon", days: diffDays };
  return null;
}

function getExpirationAlerts() {
  return state.inventory
    .filter((item) => item.active !== "NO")
    .map((item) => ({ item, meta: getExpirationMeta(item) }))
    .filter((entry) => entry.meta)
    .sort((a, b) => {
      const rank = { expired: 0, soon: 1 };
      return rank[a.meta.status] - rank[b.meta.status] || a.meta.days - b.meta.days;
    });
}

function getExpirationBadge(meta) {
  if (!meta) return { className: "neutral", label: "Sin fecha" };
  if (meta.status === "expired") return { className: "expired", label: "Vencido" };
  if (meta.status === "soon") return { className: "soon", label: "Próximo" };
  return { className: "ok", label: "Vigente" };
}

function getInventoryTableFilters() {
  return {
    search: document.getElementById("inventorySearchInput")?.value.trim().toLowerCase() || "",
    expiration: document.getElementById("inventoryExpirationFilter")?.value || "all",
    batch: document.getElementById("inventoryBatchFilter")?.value.trim().toLowerCase() || "",
    laboratory: document.getElementById("inventoryLaboratoryFilter")?.value.trim().toLowerCase() || ""
  };
}

function matchesInventoryFilters(item, filters) {
  const meta = getExpirationMeta(item);
  const badge = getExpirationBadge(meta);
  const matchesSearch = !filters.search || [
    item.name,
    item.sku,
    item.batch,
    item.laboratory
  ].some((value) => String(value || "").toLowerCase().includes(filters.search));
  const matchesBatch = !filters.batch || String(item.batch || "").toLowerCase().includes(filters.batch);
  const matchesLaboratory = !filters.laboratory || String(item.laboratory || "").toLowerCase().includes(filters.laboratory);

  let matchesExpiration = true;
  if (filters.expiration === "expired") matchesExpiration = meta?.status === "expired";
  if (filters.expiration === "soon") matchesExpiration = meta?.status === "soon";
  if (filters.expiration === "valid") matchesExpiration = !!item.expirationDate && !meta;
  if (filters.expiration === "none") matchesExpiration = !item.expirationDate;

  return matchesSearch && matchesBatch && matchesLaboratory && matchesExpiration;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Tiempo de espera agotado al conectar con Google Apps Script.");
    }
    if (error instanceof TypeError) {
      throw new Error("No fue posible conectar con Google Apps Script.");
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

function normalizeCategory(category) {
  const value = String(category || "").trim().toLowerCase();
  if (value.includes("analg")) return "analgesico";
  if (value.includes("vit")) return "vitamina";
  if (value.includes("cuid")) return "cuidado";
  if (value.includes("derm")) return "cuidado";
  return value || "general";
}

function getCategoryLabel(category) {
  const labels = {
    analgesico: "Analgésicos",
    vitamina: "Vitaminas",
    cuidado: "Cuidado",
    general: "General"
  };
  return labels[category] || category;
}

function getProductIcon(category) {
  const icons = {
    analgesico: "bi-capsule-pill",
    vitamina: "bi-heart-pulse",
    cuidado: "bi-bandaid",
    general: "bi-box-seam"
  };
  return icons[category] || icons.general;
}

function normalizeInventoryItem(item, index) {
  const name = String(item.nombre || item.name || "").trim();
  const sku = String(item.sku || "").trim() || `FP-${String(index + 1).padStart(3, "0")}`;
  const category = normalizeCategory(item.categoria || item.category);
  const price = Number(item.precio ?? item.price ?? 0);
  const stock = Number(item.stock ?? 0);
  const batch = String(item.lote || item.batch || "").trim();
  const expirationDate = normalizeInputDateValue(item.fecha_vencimiento || item.expiration_date || "");
  const laboratory = String(item.laboratorio || item.lab || "").trim();
  const barcode = String(item.codigo_barras || item.barcode || "").trim();
  const description = String(item.descripcion || DEFAULT_DESCRIPTIONS[name] || "Producto disponible").trim();
  const active = String(item.activo || item.active || "SI").trim().toUpperCase();

  return {
    id: String(item.id || name || sku).trim() || crypto.randomUUID(),
    name: name || sku,
    category,
    price: Number.isFinite(price) ? price : 0,
    stock: Number.isFinite(stock) ? stock : 0,
    sku,
    batch,
    expirationDate,
    laboratory,
    barcode,
    description,
    active: active === "NO" ? "NO" : "SI"
  };
}

const initialInventory = [];

function normalizeClientRecord(client) {
  return {
    id: String(client?.id || crypto.randomUUID()).trim(),
    name: String(client?.name || "Cliente general").trim(),
    document: String(client?.document || "").trim(),
    phone: String(client?.phone || "").trim(),
    purchases: Number(client?.purchases || 0),
    points: Number(client?.points || 0),
    totalSpent: Number(client?.totalSpent || 0)
  };
}

function calculateLoyaltyPointsFromTotal(total) {
  return Math.max(0, Math.floor(Number(total || 0) / LOYALTY_POINTS_PER_COP));
}

function calculateLoyaltyDiscountFromPoints(points) {
  return Math.max(0, Number(points || 0) * LOYALTY_REDEMPTION_VALUE_PER_POINT);
}

const initialClients = [
  { id: crypto.randomUUID(), name: "Cliente general", document: "222222222", phone: "", purchases: 0 },
  { id: crypto.randomUUID(), name: "María Gómez", document: "10203040", phone: "3001234567", purchases: 2 }
];

const normalizedInitialClients = initialClients.map(normalizeClientRecord);

const state = {
  inventory: loadData(STORAGE_KEYS.inventory, initialInventory),
  clients: loadData(STORAGE_KEYS.clients, normalizedInitialClients).map(normalizeClientRecord),
  sales: loadData(STORAGE_KEYS.sales, []),
  cashClosures: loadData(STORAGE_KEYS.cashClosures, []),
  cashWithdrawals: [],
  cashClosureDraft: normalizeCashClosureDraft(loadData(STORAGE_KEYS.cashClosureDraft, getDefaultCashClosureDraft())),
  editingCashClosureId: "",
  cashClosureEditorBackup: null,
  editingWithdrawalId: "",
  lastTicketHtml: localStorage.getItem(STORAGE_KEYS.lastTicket) || "",
  cart: new Map(),
  redeemedPoints: 0,
  selectedClientId: "",
  reportPeriod: "day",
  inventorySyncMeta: loadSyncMeta(),
  pharmacyProfile: normalizePharmacyProfile(loadData(STORAGE_KEYS.pharmacyProfile, getDefaultPharmacyProfile())),
  expirationModalShown: false
};

state.selectedClientId = state.clients[0]?.id || "";

const sessionState = loadData(STORAGE_KEYS.session, null);

if (!sessionState?.user) {
  window.location.href = "pos.html";
  throw new Error("Sesión no iniciada.");
}

function getNormalizedSessionRole() {
  const username = String(sessionState?.username || "").trim().toLowerCase();
  let role = String(sessionState?.role || "").trim().toLowerCase();

  if (!role) {
    role = username === "admin" || username === "supervisor" ? "admin" : "cajero";
  }

  if (role.includes("admin")) return "admin";
  if (role.includes("super")) return "supervisor";
  if (role.includes("caj") || role.includes("cash") || role.includes("user") || role.includes("usuario") || role.includes("caja")) return "cajero";
  if (role === "admin" || role === "supervisor" || role === "cajero") return role;
  return "cajero";
}

function getCurrentPageFileName() {
  const path = window.location.pathname || "";
  const parts = path.split("/").filter(Boolean);
  return (parts.pop() || "dashboard.html").toLowerCase();
}

function getLinkFileName(href) {
  if (!href || href.startsWith("#") || href.startsWith("javascript:")) return "";
  const cleanHref = href.split("#")[0].split("?")[0];
  const parts = cleanHref.split("/").filter(Boolean);
  return (parts.pop() || "").toLowerCase();
}

function getAllowedPagesByRole(role) {
  if (role === "admin" || role === "supervisor") {
    return null;
  }

  return new Set([
    "dashboard.html",
    "ventas.html",
    "historico-ventas.html",
    "retiros-caja.html",
    "cierre-caja.html"
  ]);
}

function applyRolePermissions() {
  const role = getNormalizedSessionRole();
  const allowedPages = getAllowedPagesByRole(role);
  const currentPage = getCurrentPageFileName();

  if (!allowedPages) {
    document.body.dataset.userRole = role;
    return;
  }

  if (!allowedPages.has(currentPage)) {
    window.location.href = "dashboard.html";
    return;
  }

  document.body.dataset.userRole = role;

  document.querySelectorAll("a[href]").forEach((link) => {
    const fileName = getLinkFileName(link.getAttribute("href"));
    if (!fileName || allowedPages.has(fileName)) return;

    const container = link.closest(".shortcut-card, .dashboard-badge") || link;
    container.style.display = "none";
  });
}

state.cashClosures = Array.isArray(state.cashClosures) ? state.cashClosures.map(normalizeCashClosureRecord) : [];
state.cashWithdrawals = Array.isArray(state.cashWithdrawals) ? state.cashWithdrawals.map(normalizeCashWithdrawalRecord) : [];
localStorage.removeItem(STORAGE_KEYS.cashWithdrawals);
saveCashClosureDraft();

function getSelectedClient() {
  return state.clients.find((client) => client.id === state.selectedClientId) || state.clients[0] || null;
}

function getCartPricing() {
  const items = Array.from(state.cart.values());
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const grossTotal = subtotal + tax;
  const selectedClient = getSelectedClient();
  const availablePoints = Math.max(0, Number(selectedClient?.points || 0));
  const maxRedeemablePoints = Math.min(availablePoints, grossTotal);
  const redeemedPoints = Math.max(0, Math.min(Number(state.redeemedPoints || 0), maxRedeemablePoints));
  const loyaltyDiscount = calculateLoyaltyDiscountFromPoints(redeemedPoints);
  const total = Math.max(0, grossTotal - loyaltyDiscount);

  return {
    items,
    subtotal,
    tax,
    grossTotal,
    availablePoints,
    redeemedPoints,
    loyaltyDiscount,
    total
  };
}

function formatSessionDateTime(iso) {
  if (!iso) return "--";
  const date = new Date(iso);
  return `${date.toLocaleDateString("es-CO")} ${date.toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit"
  })}`;
}

function getSessionRoleLabel() {
  const role = getNormalizedSessionRole();
  if (role === "supervisor") return "Supervisor";
  if (role === "admin") return "Administrador";
  return "Cajero";
}

function renderSessionInfo() {
  const detectedRole = getSessionRoleLabel();
  const roleLabel = ["Administrador", "Supervisor", "Cajero"].includes(detectedRole) ? detectedRole : "Cajero";

  document.querySelectorAll("#sessionUser").forEach((element) => {
    element.textContent = sessionState.user;
  });
  document.querySelectorAll("#sessionLoginAt").forEach((element) => {
    element.textContent = formatSessionDateTime(sessionState.loginAt);
  });
  document.querySelectorAll("[data-session-role]").forEach((element) => {
    element.textContent = roleLabel;
  });

  document.querySelectorAll(".sidebar-session").forEach((container) => {
    let roleNode = container.querySelector("[data-session-role-sidebar]");
    if (!roleNode) {
      roleNode = document.createElement("small");
      roleNode.setAttribute("data-session-role-sidebar", "true");
      container.insertBefore(roleNode, container.querySelector("#sessionLoginAt") || null);
    }
    roleNode.textContent = `Rol: ${roleLabel}`;
  });

  document.querySelectorAll(".dashboard-session-bar").forEach((bar) => {
    if (bar.querySelector("[data-session-role]")) return;

    const chip = document.createElement("div");
    chip.className = "session-chip";
    chip.innerHTML = `
      <span class="session-chip-label">Rol</span>
      <strong data-session-role="true">${escapeHtml(roleLabel)}</strong>
    `;

    const firstAction = bar.querySelector("a.btn, button.btn");
    if (firstAction) {
      bar.insertBefore(chip, firstAction);
    } else {
      bar.appendChild(chip);
    }
  });

  document.getElementById("logoutButton")?.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEYS.session);
    window.location.href = "pos.html";
  });
}

function isDesktopDbEnabled() {
  return Boolean(desktopDb);
}

async function syncDesktopBootstrapState() {
  if (!isDesktopDbEnabled()) return false;

  try {
    const bootstrap = await desktopDb.bootstrap();
    if (!bootstrap) return false;

    if (Array.isArray(bootstrap.inventory)) {
      applyRemoteInventoryState(bootstrap.inventory, new Date().toISOString());
    }

    if (Array.isArray(bootstrap.clients)) {
      state.clients = bootstrap.clients.map(normalizeClientRecord);
      state.selectedClientId = state.clients[0]?.id || "";
      saveData();
    }

    if (Array.isArray(bootstrap.sales)) {
      applyRemoteSalesState(bootstrap.sales);
    }

    if (bootstrap.profile) {
      applyRemotePharmacyProfile(bootstrap.profile);
    }

    if (Array.isArray(bootstrap.withdrawals)) {
      applyRemoteCashWithdrawalsState(bootstrap.withdrawals);
    }

    if (Array.isArray(bootstrap.closures)) {
      applyRemoteCashClosuresState(bootstrap.closures);
    }

    rerenderCurrentPage();
    return true;
  } catch (error) {
    console.error("No fue posible sincronizar desde MySQL/MariaDB:", error);
    return false;
  }
}

function getBrandLogoSrc() {
  const profile = normalizePharmacyProfile(state.pharmacyProfile);
  return profile.logoUrl || "assets/logo/logo-farmapos.png";
}

function applyBrandLogo() {
  const logoSrc = getBrandLogoSrc();
  const pharmacyName = normalizePharmacyProfile(state.pharmacyProfile).name || "Farma POS";

  document.querySelectorAll(".brand-logo").forEach((image) => {
    image.src = logoSrc;
    image.alt = `Logo ${pharmacyName}`;
  });

  const preview = document.getElementById("pharmacyLogoPreview");
  if (preview) {
    preview.src = logoSrc;
    preview.alt = `Vista previa del logo de ${pharmacyName}`;
  }
}

function readImageFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No fue posible leer el archivo del logo."));
    reader.onload = () => {
      const source = String(reader.result || "");
      const image = new Image();

      image.onerror = () => reject(new Error("No fue posible procesar el logo seleccionado."));
      image.onload = () => {
        const maxSize = 320;
        const ratio = Math.min(1, maxSize / Math.max(image.width || 1, image.height || 1));
        const width = Math.max(1, Math.round((image.width || 1) * ratio));
        const height = Math.max(1, Math.round((image.height || 1) * ratio));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("No fue posible preparar el logo para guardarlo."));
          return;
        }

        context.clearRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);

        let output = canvas.toDataURL("image/png");
        if (output.length > 350000) {
          output = canvas.toDataURL("image/jpeg", 0.82);
        }
        if (output.length > 350000) {
          output = canvas.toDataURL("image/jpeg", 0.72);
        }
        if (output.length > 350000) {
          reject(new Error("El logo sigue siendo demasiado pesado. Usa una imagen mas liviana, idealmente menor a 300 KB."));
          return;
        }

        resolve(output);
      };

      image.src = source;
    };
    reader.readAsDataURL(file);
  });
}

function getSalesPeriodMeta(period) {
  const now = new Date();
  const today = normalizeInputDateValue(now);
  const currentMonth = today.slice(0, 7);
  const currentYear = today.slice(0, 4);

  if (period === "month") {
    return {
      key: "month",
      label: "Ventas del mes",
      rangeLabel: now.toLocaleDateString("es-CO", { month: "long", year: "numeric" }),
      filter: (sale) => normalizeInputDateValue(sale.date).slice(0, 7) === currentMonth
    };
  }

  if (period === "year") {
    return {
      key: "year",
      label: "Ventas del ano",
      rangeLabel: currentYear,
      filter: (sale) => normalizeInputDateValue(sale.date).slice(0, 4) === currentYear
    };
  }

  return {
    key: "day",
    label: "Ventas del dia",
    rangeLabel: formatDisplayDate(today),
    filter: (sale) => normalizeInputDateValue(sale.date) === today
  };
}

function buildSalesReportModel(period = state.reportPeriod || "day") {
  const meta = getSalesPeriodMeta(period);
  const sales = getActiveSales().filter(meta.filter);
  const totals = {
    revenue: sales.reduce((sum, sale) => sum + sale.total, 0),
    units: sales.reduce((sum, sale) => sum + sale.items.reduce((acc, item) => acc + item.quantity, 0), 0),
    transactions: sales.length,
    average: sales.length ? Math.round(sales.reduce((sum, sale) => sum + sale.total, 0) / sales.length) : 0
  };

  const paymentSummary = ["Efectivo", "Tarjeta", "Transferencia"].map((method) => ({
    method,
    total: sales.filter((sale) => sale.paymentMethod === method).reduce((sum, sale) => sum + sale.total, 0)
  }));

  return { meta, sales, totals, paymentSummary };
}

function buildSalesReportHtml(period = state.reportPeriod || "day") {
  const report = buildSalesReportModel(period);
  const salesRows = report.sales.length
    ? report.sales.map((sale) => `
        <tr>
          <td>${escapeHtml(sale.ticketNumber)}</td>
          <td>${escapeHtml(formatDisplayDate(sale.date))}</td>
          <td>${escapeHtml(sale.time || "--")}</td>
          <td>${escapeHtml(sale.clientName)}</td>
          <td>${sale.items.reduce((sum, item) => sum + item.quantity, 0)}</td>
          <td>${escapeHtml(sale.paymentMethod)}</td>
          <td>${formatCurrency(sale.total)}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="7">No hay ventas registradas para este periodo.</td></tr>`;

  const paymentRows = report.paymentSummary.map((entry) => `
      <div class="report-breakdown-row">
        <span>${escapeHtml(entry.method)}</span>
        <strong>${formatCurrency(entry.total)}</strong>
      </div>
    `).join("");

  return `
    <section class="sales-report-sheet">
      <header class="sales-report-head">
        <div>
          <p class="sales-report-kicker">Farma POS</p>
          <h3>${escapeHtml(report.meta.label)}</h3>
          <p class="sales-report-range">${escapeHtml(report.meta.rangeLabel)}</p>
        </div>
        <div class="sales-report-stamp">
          <span>Generado</span>
          <strong>${escapeHtml(formatSessionDateTime(new Date().toISOString()))}</strong>
        </div>
      </header>

      <section class="sales-report-summary">
        <article><span>Ingresos</span><strong>${formatCurrency(report.totals.revenue)}</strong></article>
        <article><span>Transacciones</span><strong>${report.totals.transactions}</strong></article>
        <article><span>Unidades</span><strong>${report.totals.units}</strong></article>
        <article><span>Promedio</span><strong>${formatCurrency(report.totals.average)}</strong></article>
      </section>

      <section class="sales-report-breakdown">
        <div class="sales-report-section-title">Metodo de pago</div>
        ${paymentRows}
      </section>

      <section class="sales-report-table-wrap">
        <div class="sales-report-section-title">Detalle de ventas</div>
        <table class="sales-report-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Fecha</th>
              <th>Hora</th>
              <th>Cliente</th>
              <th>Items</th>
              <th>Pago</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>${salesRows}</tbody>
        </table>
      </section>
    </section>
  `;
}

function buildCashClosureModel() {
  const today = normalizeInputDateValue(new Date());
  const todaySales = getCurrentCashSessionSales().filter((sale) => normalizeInputDateValue(sale.date) === today);
  const cashSales = todaySales.filter((sale) => sale.paymentMethod === "Efectivo").reduce((sum, sale) => sum + sale.total, 0);
  const cardSales = todaySales.filter((sale) => sale.paymentMethod === "Tarjeta").reduce((sum, sale) => sum + sale.total, 0);
  const transferSales = todaySales.filter((sale) => sale.paymentMethod === "Transferencia").reduce((sum, sale) => sum + sale.total, 0);
  const totalSales = todaySales.reduce((sum, sale) => sum + sale.total, 0);
  const units = todaySales.reduce((sum, sale) => sum + sale.items.reduce((acc, item) => acc + item.quantity, 0), 0);
  const withdrawalsTotal = getTodayCashWithdrawalsTotal();
  const openingAmount = Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || 0);
  const countedCash = Number(state.cashClosureDraft.countedCash || 0);
  const expenses = Math.max(0, Math.min(Number(state.cashClosureDraft.expenses || 0), 450000));
  const expectedDrawer = openingAmount + cashSales - withdrawalsTotal - expenses;
  const difference = countedCash - expectedDrawer;

  return {
    date: today,
    label: formatDisplayDate(today),
    sales: todaySales,
    totalSales,
    units,
    transactions: todaySales.length,
    openingAmount,
    countedCash,
    withdrawalsTotal,
    expenses,
    cashSales,
    cardSales,
    transferSales,
    expectedDrawer,
    difference,
    observations: String(state.cashClosureDraft.observations || "").trim()
  };
}

function getCashDrawerStatusLabel() {
  if (!state.cashClosureDraft.isOpen) return "Caja cerrada";
  const openingAmount = Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || 0);
  const openedAt = state.cashClosureDraft.openedAt ? formatSessionDateTime(state.cashClosureDraft.openedAt) : "--";
  return `Caja abierta · Base ${formatCurrency(openingAmount)} · ${openedAt}`;
}

function isCashDrawerOpen() {
  return !!state.cashClosureDraft.isOpen;
}

function getCurrentCashDrawerAmount() {
  const cashSales = getCurrentCashSessionSales()
    .filter((sale) => sale.paymentMethod === "Efectivo")
    .reduce((sum, sale) => sum + sale.total, 0);
  const openingAmount = Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || 0);
  const withdrawalsTotal = getTodayCashWithdrawalsTotal();
  return openingAmount + cashSales - withdrawalsTotal;
}

function getCurrentCashSalesExposureAmount() {
  const cashSales = getCurrentCashSessionSales()
    .filter((sale) => sale.paymentMethod === "Efectivo")
    .reduce((sum, sale) => sum + sale.total, 0);
  const withdrawalsTotal = getTodayCashWithdrawalsTotal();
  return cashSales - withdrawalsTotal;
}

function shouldWarnCashWithdrawal() {
  return state.cashClosureDraft.isOpen && getCurrentCashSalesExposureAmount() > CASH_WITHDRAWAL_WARNING_LIMIT;
}

function buildCashOpeningModel() {
  const openingAmount = Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || 0);
  return {
    openingNumber: String(state.cashClosureDraft.openingNumber || `A-${String(state.cashClosures.length + 1).padStart(4, "0")}`).trim(),
    openedAt: state.cashClosureDraft.openedAt || new Date().toISOString(),
    openingAmount,
    user: sessionState.user,
    pharmacy: normalizePharmacyProfile(state.pharmacyProfile)
  };
}

function buildCashOpeningHtml(opening) {
  const pharmacy = opening.pharmacy || {};
  const pharmacyMeta = [pharmacy.address, pharmacy.city].filter(Boolean).join(" � ");
  const pharmacyContact = [pharmacy.phone, pharmacy.email].filter(Boolean).join(" � ");
  const openingDate = normalizeInputDateValue(opening.openedAt);
  const openingTime = new Date(opening.openedAt).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });

  return `
    <section class="cash-closure-sheet">
      <header class="cash-closure-head">
        <div>
          <p class="cash-closure-kicker">Farma POS</p>
          <h3>Apertura de caja</h3>
          <p class="cash-closure-range">${escapeHtml(formatSessionDateTime(opening.openedAt))}</p>
        </div>
        <div class="cash-closure-stamp">
          <span>Comprobante</span>
          <strong>${escapeHtml(opening.openingNumber)}</strong>
        </div>
      </header>

      <section class="cash-closure-summary">
        <article><span>Base inicial</span><strong>${formatCurrency(opening.openingAmount)}</strong></article>
        <article><span>Responsable</span><strong>${escapeHtml(opening.user)}</strong></article>
        <article><span>Fecha</span><strong>${escapeHtml(formatDisplayDate(openingDate))}</strong></article>
        <article><span>Hora</span><strong>${escapeHtml(openingTime)}</strong></article>
      </section>

      <section class="cash-closure-breakdown">
        <div class="cash-closure-section-title">Detalle de apertura</div>
        <div class="report-breakdown-row"><span>Comprobante</span><strong>${escapeHtml(opening.openingNumber)}</strong></div>
        <div class="report-breakdown-row"><span>Estado</span><strong>Caja abierta</strong></div>
        <div class="report-breakdown-row"><span>Turno</span><strong>${escapeHtml(formatDisplayDate(openingDate))} ${escapeHtml(openingTime)}</strong></div>
      </section>

      <section class="cash-closure-notes">
        <div class="cash-closure-section-title">Punto de venta</div>
        <p><strong>${escapeHtml(pharmacy.name || "Farma POS")}</strong></p>
        <p>${escapeHtml(pharmacy.nit || "NIT no configurado")}</p>
        <p>${escapeHtml(pharmacyMeta || "Direccion sin configurar")}</p>
        <p>${escapeHtml(pharmacyContact || "Contacto sin configurar")}</p>
      </section>

      <section class="cash-closure-notes">
        <div class="cash-closure-section-title">Observacion</div>
        <p>Este comprobante confirma la apertura de caja para iniciar la jornada de ventas.</p>
      </section>
    </section>
  `;
}

function buildCashWithdrawalHtml(withdrawal) {
  const pharmacy = getTicketPharmacyProfile();
  const pharmacyMeta = [pharmacy.address, pharmacy.city].filter(Boolean).join(" · ");
  const pharmacyContact = [pharmacy.phone, pharmacy.email].filter(Boolean).join(" · ");
  const createdAtLabel = `${formatDisplayDate(withdrawal.date)} ${String(withdrawal.time || "--").trim() || "--"}`;

  return `
    <section class="cash-closure-sheet">
      <header class="cash-closure-head">
        <div>
          <p class="cash-closure-kicker">Farma POS</p>
          <h3>Retiro de caja</h3>
          <p class="cash-closure-range">${escapeHtml(createdAtLabel)}</p>
        </div>
        <div class="cash-closure-stamp">
          <span>Comprobante</span>
          <strong>${escapeHtml(withdrawal.withdrawalNumber || "Retiro")}</strong>
        </div>
      </header>

      <section class="cash-closure-summary">
        <article><span>Monto</span><strong>${formatCurrency(withdrawal.amount)}</strong></article>
        <article><span>Cajero</span><strong>${escapeHtml(withdrawal.cashierName || "Cajero")}</strong></article>
      </section>

      <section class="cash-closure-breakdown">
        <div class="report-breakdown-row"><span>Supervisor</span><strong>${escapeHtml(withdrawal.supervisorName || "Supervisor")}</strong></div>
        <div class="report-breakdown-row"><span>Motivo</span><strong>${escapeHtml(withdrawal.reason || "Sin motivo")}</strong></div>
      </section>

      <section class="cash-closure-notes">
        <p><strong>${escapeHtml(pharmacy.name || "Farma POS")}</strong></p>
        <p>${escapeHtml(pharmacy.nit || "NIT no configurado")}</p>
      </section>
    </section>
  `;
}

function buildCashClosureHtml(closure) {
  const detailRows = closure.sales.length
    ? closure.sales.map((sale) => `
        <article class="cash-closure-sale-item">
          <div class="cash-closure-sale-top">
            <strong>${escapeHtml(sale.ticketNumber)}</strong>
            <strong>${formatCurrency(sale.total)}</strong>
          </div>
          <div class="cash-closure-sale-meta">
            <span>${escapeHtml(sale.time || "--")}</span>
            <span>${escapeHtml(sale.clientName)}</span>
            <span>${escapeHtml(sale.paymentMethod)}</span>
          </div>
        </article>
      `).join("")
    : `<div class="cash-closure-empty">No hubo ventas registradas en este corte.</div>`;

  return `
    <section class="cash-closure-sheet">
      <header class="cash-closure-head">
        <div>
          <p class="cash-closure-kicker">Farma POS</p>
          <h3>Cierre de caja</h3>
          <p class="cash-closure-range">${escapeHtml(closure.label)}</p>
        </div>
        <div class="cash-closure-stamp">
          <span>Responsable</span>
          <strong>${escapeHtml(sessionState.user)}</strong>
        </div>
      </header>

      <section class="cash-closure-summary">
        <article><span>Apertura</span><strong>${formatCurrency(closure.openingAmount)}</strong></article>
        <article><span>Ventas</span><strong>${formatCurrency(closure.totalSales)}</strong></article>
        <article><span>Efectivo esperado</span><strong>${formatCurrency(closure.expectedDrawer)}</strong></article>
        <article><span>Diferencia</span><strong>${formatCurrency(closure.difference)}</strong></article>
      </section>

      <section class="cash-closure-breakdown">
        <div class="cash-closure-section-title">Metodos de pago</div>
        <div class="report-breakdown-row"><span>Efectivo</span><strong>${formatCurrency(closure.cashSales)}</strong></div>
        <div class="report-breakdown-row"><span>Tarjeta</span><strong>${formatCurrency(closure.cardSales)}</strong></div>
        <div class="report-breakdown-row"><span>Transferencia</span><strong>${formatCurrency(closure.transferSales)}</strong></div>
        <div class="report-breakdown-row"><span>Retiros autorizados</span><strong>${formatCurrency(closure.withdrawalsTotal)}</strong></div>
        <div class="report-breakdown-row"><span>Gastos adicionales</span><strong>${formatCurrency(closure.expenses)}</strong></div>
        <div class="report-breakdown-row"><span>Efectivo contado</span><strong>${formatCurrency(closure.countedCash)}</strong></div>
      </section>

      <section class="cash-closure-table-wrap">
        <div class="cash-closure-section-title">Detalle del dia</div>
        <div class="cash-closure-sales-list">${detailRows}</div>
      </section>

      <section class="cash-closure-notes">
        <div class="cash-closure-section-title">Observaciones</div>
        <p>${escapeHtml(closure.observations || "Sin observaciones registradas.")}</p>
      </section>
    </section>
  `;
}

function persistCashClosure() {
  const closure = buildCashClosureModel();
  const next = normalizeCashClosureRecord({
    ...closure,
    createdAt: new Date().toISOString(),
    user: sessionState.user
  }, state.cashClosures.length);
  state.cashClosures.push(next);
  state.cashClosureDraft = {
    ...getDefaultCashClosureDraft(),
    openingAmount: 0,
    countedCash: 0,
    expenses: 0,
    observations: ""
  };
  saveCashClosureData();
  saveCashClosureDraft();
  return next;
}

function getEditingCashClosureRecord() {
  if (!state.editingCashClosureId) return null;
  const index = state.cashClosures.findIndex((entry) => entry.id === state.editingCashClosureId);
  if (index === -1) return null;
  return normalizeCashClosureRecord(state.cashClosures[index], index);
}

function getActiveCashClosureModel() {
  const editingClosure = getEditingCashClosureRecord();
  if (!editingClosure) {
    return buildCashClosureModel();
  }

  const openingAmount = Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || editingClosure.openingAmount || 0);
  const countedCash = Number(state.cashClosureDraft.countedCash ?? editingClosure.countedCash ?? 0);
  const expenses = Math.max(0, Math.min(Number(state.cashClosureDraft.expenses ?? editingClosure.expenses ?? 0), 450000));
  const expectedDrawer = openingAmount + Number(editingClosure.cashSales || 0) - Number(editingClosure.withdrawalsTotal || 0) - expenses;

  return {
    ...editingClosure,
    label: formatDisplayDate(editingClosure.date),
    openingAmount,
    countedCash,
    expenses,
    expectedDrawer,
    difference: countedCash - expectedDrawer,
    observations: String(state.cashClosureDraft.observations ?? editingClosure.observations ?? "").trim()
  };
}

function startEditingCashClosure(closureId) {
  const index = state.cashClosures.findIndex((entry) => entry.id === closureId);
  if (index === -1) return;

  const closure = normalizeCashClosureRecord(state.cashClosures[index], index);
  if (!state.editingCashClosureId) {
    state.cashClosureEditorBackup = { ...state.cashClosureDraft };
  }

  state.editingCashClosureId = closure.id;
  state.cashClosureDraft = {
    ...state.cashClosureDraft,
    openingAmount: closure.openingAmount,
    openingBase: closure.openingAmount,
    countedCash: closure.countedCash,
    expenses: closure.expenses,
    observations: closure.observations,
    isOpen: true
  };
  saveCashClosureDraft();
}

function stopEditingCashClosure() {
  state.editingCashClosureId = "";
  state.cashClosureDraft = state.cashClosureEditorBackup
    ? normalizeCashClosureDraft(state.cashClosureEditorBackup)
    : normalizeCashClosureDraft(state.cashClosureDraft);
  state.cashClosureEditorBackup = null;
  saveCashClosureDraft();
}

function updateExistingCashClosure() {
  const index = state.cashClosures.findIndex((entry) => entry.id === state.editingCashClosureId);
  if (index === -1) {
    throw new Error("No se encontro el cierre que intentas modificar.");
  }

  const current = normalizeCashClosureRecord(state.cashClosures[index], index);
  const model = getActiveCashClosureModel();
  const updated = normalizeCashClosureRecord({
    ...current,
    ...model,
    id: current.id,
    closureNumber: current.closureNumber,
    createdAt: current.createdAt,
    user: current.user
  }, index);

  state.cashClosures[index] = updated;
  saveCashClosureData();
  stopEditingCashClosure();
  return updated;
}

function deleteCashClosure(closureId) {
  const index = state.cashClosures.findIndex((entry) => entry.id === closureId);
  if (index === -1) {
    throw new Error("No se encontro el cierre que intentas eliminar.");
  }

  const removed = normalizeCashClosureRecord(state.cashClosures[index], index);
  state.cashClosures.splice(index, 1);

  if (state.editingCashClosureId === closureId) {
    stopEditingCashClosure();
  } else {
    saveCashClosureDraft();
  }

  saveCashClosureData();
  return removed;
}

function renderSalesReportPreview() {
  const summary = document.getElementById("reportPeriodSummary");
  const preview = document.getElementById("reportPrintPreview");
  if (!summary || !preview) return;

  const report = buildSalesReportModel(state.reportPeriod);
  summary.innerHTML = `
    <article class="report-summary-card"><span>Periodo</span><strong>${escapeHtml(report.meta.label)}</strong><small>${escapeHtml(report.meta.rangeLabel)}</small></article>
    <article class="report-summary-card"><span>Ventas</span><strong>${report.totals.transactions}</strong><small>Transacciones registradas</small></article>
    <article class="report-summary-card"><span>Ingresos</span><strong>${formatCurrency(report.totals.revenue)}</strong><small>Total del corte</small></article>
    <article class="report-summary-card"><span>Promedio</span><strong>${formatCurrency(report.totals.average)}</strong><small>Ticket promedio</small></article>
  `;
  preview.innerHTML = buildSalesReportHtml(state.reportPeriod);
}

function printHtmlDocument(documentHtml, blockedMessage) {
  if (window.farmaposDesktop?.isDesktop) {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.width = "1px";
    iframe.style.height = "1px";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    iframe.style.border = "0";

    document.body.appendChild(iframe);

    const frameDocument = iframe.contentDocument;
    const frameWindow = iframe.contentWindow;
    if (!frameDocument || !frameWindow) {
      iframe.remove();
      showInfoDialog(blockedMessage, { title: "Impresion bloqueada", variant: "warn" });
      return;
    }

    frameDocument.open();
    frameDocument.write(documentHtml);
    frameDocument.close();

    frameWindow.addEventListener("afterprint", () => {
      window.setTimeout(() => iframe.remove(), 150);
    }, { once: true });

    window.setTimeout(() => {
      frameWindow.focus();
      frameWindow.print();
      window.setTimeout(() => iframe.remove(), 1500);
    }, 150);
    return;
  }

  const printWindow = window.open("", "_blank", "width=900,height=900");
  if (!printWindow) {
    showInfoDialog(blockedMessage, { title: "Impresion bloqueada", variant: "warn" });
    return;
  }

  printWindow.document.open();
  printWindow.document.write(documentHtml);
  printWindow.document.close();
}

function openPrintableDocument(title, bodyHtml) {
  const documentHtml = `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${escapeHtml(title)}</title>
      <style>
        :root {
          --bg: #f4f7fb;
          --surface: #ffffff;
          --soft: #f7f8fc;
          --primary: #ff6a3d;
          --text: #193040;
          --muted: #718295;
          --border: rgba(25, 48, 64, 0.08);
        }
        * { box-sizing: border-box; }
        body { margin: 0; padding: 24px; font-family: Manrope, Arial, sans-serif; color: var(--text); background: var(--bg); }
        .report-print-shell { max-width: 980px; margin: 0 auto; }
        .sales-report-sheet, .cash-closure-sheet { display: grid; gap: 18px; padding: 24px; border: 1px solid var(--border); border-radius: 24px; background: var(--surface); }
        .sales-report-head, .cash-closure-head { display: flex; justify-content: space-between; gap: 16px; align-items: start; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
        .sales-report-kicker, .sales-report-range, .sales-report-stamp span, .cash-closure-kicker, .cash-closure-range, .cash-closure-stamp span { margin: 0; color: var(--muted); }
        .sales-report-head h3, .sales-report-stamp strong, .cash-closure-head h3, .cash-closure-stamp strong { margin: 4px 0 0; }
        .sales-report-stamp, .cash-closure-stamp { text-align: right; }
        .sales-report-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
        .cash-closure-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .sales-report-summary article, .sales-report-breakdown, .cash-closure-summary article, .cash-closure-breakdown, .cash-closure-notes { min-width: 0; padding: 14px; border-radius: 16px; background: var(--soft); }
        .sales-report-summary span, .sales-report-breakdown span, .cash-closure-summary span { display: block; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
        .sales-report-summary strong, .cash-closure-summary strong { display: block; margin-top: 6px; font-size: 20px; line-height: 1.2; overflow-wrap: anywhere; word-break: break-word; }
        .sales-report-summary small { color: var(--muted); }
        .sales-report-section-title, .cash-closure-section-title { margin-bottom: 10px; font-weight: 800; }
        .report-breakdown-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; min-width: 0; padding: 8px 0; border-bottom: 1px solid var(--border); }
        .report-breakdown-row span, .report-breakdown-row strong { min-width: 0; }
        .report-breakdown-row span { flex: 1 1 auto; }
        .report-breakdown-row strong { flex: 0 1 42%; text-align: right; line-height: 1.25; overflow-wrap: anywhere; word-break: break-word; }
        .report-breakdown-row:last-child { border-bottom: 0; padding-bottom: 0; }
        .sales-report-table-wrap, .cash-closure-table-wrap { overflow: hidden; border: 1px solid var(--border); border-radius: 18px; }
        .sales-report-table-wrap .sales-report-section-title { padding: 14px 16px 0; }
        .sales-report-table, .cash-closure-table { width: 100%; border-collapse: collapse; }
        .sales-report-table th, .sales-report-table td, .cash-closure-table th, .cash-closure-table td { padding: 12px 16px; border-bottom: 1px solid var(--border); text-align: left; font-size: 14px; }
        .sales-report-table th, .cash-closure-table th { background: var(--soft); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
        .sales-report-table tbody tr:last-child td, .cash-closure-table tbody tr:last-child td { border-bottom: 0; }
        .cash-closure-sales-list { display: grid; gap: 10px; padding: 0 14px 14px; }
        .cash-closure-sale-item { padding: 10px 12px; border-radius: 14px; background: var(--soft); }
        .cash-closure-sale-top, .cash-closure-sale-meta { display: flex; justify-content: space-between; gap: 10px; }
        .cash-closure-sale-top { align-items: baseline; }
        .cash-closure-sale-top strong:last-child { text-align: right; overflow-wrap: anywhere; word-break: break-word; }
        .cash-closure-sale-meta { margin-top: 6px; flex-wrap: wrap; color: var(--muted); font-size: 12px; }
        .cash-closure-empty { padding: 0 14px 14px; color: var(--muted); }
        @media (max-width: 640px) {
          .cash-closure-head { display: grid; gap: 10px; }
          .cash-closure-stamp { text-align: left; }
          .cash-closure-summary { grid-template-columns: 1fr; }
          .report-breakdown-row strong { flex-basis: 48%; }
        }
        @media print {
          body { padding: 0; background: #fff; }
          .report-print-shell { max-width: none; }
          .sales-report-sheet, .cash-closure-sheet { border: 0; border-radius: 0; padding: 0; }
          .cash-closure-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }
      </style>
    </head>
    <body>
      <div class="report-print-shell">${bodyHtml}</div>
      <script>
        window.onload = () => {
          window.print();
          window.onafterprint = () => window.close();
        };
      </script>
    </body>
    </html>
  `;

  printHtmlDocument(documentHtml, "El navegador bloqueo la ventana de impresion.");
}

function printSalesReport() {
  const report = buildSalesReportModel(state.reportPeriod);
  openPrintableDocument(`${report.meta.label} - Farma POS`, buildSalesReportHtml(state.reportPeriod));
}

function downloadSalesReport() {
  const report = buildSalesReportModel(state.reportPeriod);
  downloadTicketHtml(buildSalesReportHtml(state.reportPeriod), `reporte-${report.meta.key}.html`);
}

function renderCashClosurePage() {
  const model = getActiveCashClosureModel();
  setText("closureDateLabel", model.label);
  setText("closureSalesValue", formatCurrency(model.totalSales));
  setText("closureTransactionsValue", String(model.transactions));
  setText("closureExpectedValue", formatCurrency(model.expectedDrawer));
  setText("closureDifferenceValue", formatCurrency(model.difference));
  setText("closureCashSales", formatCurrency(model.cashSales));
  setText("closureCardSales", formatCurrency(model.cardSales));
  setText("closureTransferSales", formatCurrency(model.transferSales));
  setText("closureWithdrawalsValue", formatCurrency(model.withdrawalsTotal));
  setText("closureExtraExpensesValue", formatCurrency(model.expenses));
  setText("closureUnitsValue", String(model.units));

  const openingInput = document.getElementById("closureOpeningAmount");
  const countedInput = document.getElementById("closureCountedCash");
  const expensesInput = document.getElementById("closureExpenses");
  const notesInput = document.getElementById("closureObservations");
  if (openingInput) openingInput.value = String(model.openingAmount || 0);
  if (countedInput) countedInput.value = String(model.countedCash || 0);
  if (expensesInput) expensesInput.value = String(Math.max(0, Math.min(model.expenses || 0, 450000)));
  if (notesInput) notesInput.value = model.observations || "";

  const saveButton = document.getElementById("saveCashClosure");
  const cancelButton = document.getElementById("cancelCashClosureEdit");
  if (saveButton) saveButton.textContent = state.editingCashClosureId ? "Actualizar cierre" : "Guardar cierre";
  if (cancelButton) cancelButton.hidden = !state.editingCashClosureId;

  const preview = document.getElementById("closurePreview");
  if (preview) preview.innerHTML = buildCashClosureHtml(model);

  const list = document.getElementById("closureHistoryList");
  if (list) {
    const recent = state.cashClosures.slice().map(normalizeCashClosureRecord).reverse().slice(0, 6);
    list.innerHTML = recent.length
      ? recent.map((closure) => `
          <article class="closure-history-item">
            <strong>${escapeHtml(closure.closureNumber)} - ${escapeHtml(formatDisplayDate(closure.date))}</strong>
            <span>${escapeHtml(closure.user)} - ${escapeHtml(formatSessionDateTime(closure.createdAt))}</span>
            <span>Esperado ${formatCurrency(closure.expectedDrawer)} - Contado ${formatCurrency(closure.countedCash)} - Diferencia ${formatCurrency(closure.difference)}</span>
            <div class="closure-history-actions">
              <button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit-cash-closure" data-closure-id="${escapeHtml(closure.id)}">Editar</button>
              <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete-cash-closure" data-closure-id="${escapeHtml(closure.id)}">Eliminar</button>
            </div>
          </article>
        `).join("")
      : `<div class="empty-state compact-empty"><p>Aun no hay cierres guardados.</p></div>`;
  }
}

function renderCashWithdrawalsPage() {
  setText("withdrawalCashierName", sessionState.user || "Cajero");
  setText("withdrawalCashierUser", sessionState.username || "--");
  setText("withdrawalAvailableCash", formatCurrency(getCurrentWithdrawableCashAmount()));
  setText("withdrawalTodayTotal", formatCurrency(getTodayCashWithdrawalsTotal()));
  setText("withdrawalTodayCount", String(getTodayCashWithdrawals().length));

  const submitButton = document.querySelector("#cashWithdrawalForm button[type='submit']");
  if (submitButton) {
    submitButton.textContent = state.editingWithdrawalId ? "Actualizar retiro" : "Guardar retiro";
  }

  const clearButton = document.getElementById("clearWithdrawalForm");
  if (clearButton) {
    clearButton.textContent = state.editingWithdrawalId ? "Cancelar edicion" : "Limpiar";
  }

  const latestWithdrawal = state.cashWithdrawals.length
    ? normalizeCashWithdrawalRecord(state.cashWithdrawals[state.cashWithdrawals.length - 1], state.cashWithdrawals.length - 1)
    : null;
  const printLastButton = document.getElementById("printLastWithdrawal");
  if (printLastButton) {
    printLastButton.hidden = !latestWithdrawal;
    printLastButton.disabled = !latestWithdrawal;
  }

  const list = document.getElementById("cashWithdrawalsList");
  if (!list) return;

  const recent = state.cashWithdrawals.slice().map(normalizeCashWithdrawalRecord).reverse().slice(0, 10);
  list.innerHTML = recent.length
    ? recent.map((withdrawal) => `
        <article class="closure-history-item">
          <strong>${escapeHtml(withdrawal.withdrawalNumber)} - ${formatCurrency(withdrawal.amount)}</strong>
          <span>${escapeHtml(formatDisplayDate(withdrawal.date))} ${escapeHtml(withdrawal.time || "--")} - Cajero ${escapeHtml(withdrawal.cashierName)}</span>
          <span>${escapeHtml(withdrawal.reason || "Sin motivo")} - Autoriza ${escapeHtml(withdrawal.supervisorName || withdrawal.supervisorUsername || "Supervisor")}</span>
          <div class="closure-history-actions">
            <button class="btn btn-sm btn-outline-secondary" type="button" data-action="print-withdrawal" data-withdrawal-id="${escapeHtml(withdrawal.id)}">Imprimir</button>
            <button class="btn btn-sm btn-outline-secondary" type="button" data-action="edit-withdrawal" data-withdrawal-id="${escapeHtml(withdrawal.id)}">Editar</button>
            <button class="btn btn-sm btn-outline-danger" type="button" data-action="delete-withdrawal" data-withdrawal-id="${escapeHtml(withdrawal.id)}">Eliminar</button>
          </div>
        </article>
      `).join("")
    : `<div class="empty-state compact-empty"><p>Aun no hay retiros registrados.</p></div>`;
}

function bindCashClosureEvents() {
  const syncDraft = () => {
    const expensesInput = document.getElementById("closureExpenses");
    const rawExpenses = Number(expensesInput?.value || 0);
    const normalizedExpenses = Math.max(0, Math.min(rawExpenses, 450000));
    if (expensesInput) expensesInput.value = String(normalizedExpenses);

    state.cashClosureDraft = {
      ...state.cashClosureDraft,
      openingAmount: Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || 0),
      countedCash: Number(document.getElementById("closureCountedCash")?.value || 0),
      expenses: normalizedExpenses,
      observations: String(document.getElementById("closureObservations")?.value || "").trim()
    };
    saveCashClosureDraft();
    renderCashClosurePage();
  };

  ["closureCountedCash", "closureExpenses", "closureObservations"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", syncDraft);
  });

  document.getElementById("saveCashClosure")?.addEventListener("click", async () => {
    const isEditing = !!state.editingCashClosureId;

    try {
      const closure = await withLoading(async () => {
        const model = getActiveCashClosureModel();
        if (!INVENTORY_API_URL) {
          return isEditing ? updateExistingCashClosure() : persistCashClosure();
        }
        return isEditing ? updateCashClosureInApi(model) : registerCashClosureInApi(model);
      }, {
        title: isEditing ? "Actualizando cierre" : "Guardando cierre"
      });

      await showInfoDialog(
        isEditing
          ? `Cierre ${closure.closureNumber} actualizado correctamente.`
          : `Cierre ${closure.closureNumber} guardado correctamente.`,
        { title: isEditing ? "Cierre actualizado" : "Cierre guardado", variant: "success" }
      );
      renderCashClosurePage();
    } catch (error) {
      showInfoDialog(error.message || "No fue posible guardar el cierre.", {
        title: "Error al guardar",
        variant: "warn"
      });
    }
  });

  document.getElementById("cancelCashClosureEdit")?.addEventListener("click", () => {
    stopEditingCashClosure();
    renderCashClosurePage();
  });

  document.getElementById("printCashClosure")?.addEventListener("click", () => {
    const closure = getActiveCashClosureModel();
    openPrintableDocument(`Cierre de caja - ${closure.label}`, buildCashClosureHtml(closure));
  });

  document.getElementById("downloadCashClosure")?.addEventListener("click", () => {
    const closure = getActiveCashClosureModel();
    downloadTicketHtml(buildCashClosureHtml(closure), `cierre-caja-${closure.date}.html`);
  });

  document.getElementById("closureHistoryList")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action='edit-cash-closure']");
    if (button) {
      startEditingCashClosure(String(button.dataset.closureId || ""));
      renderCashClosurePage();
      return;
    }

    const deleteButton = event.target.closest("[data-action='delete-cash-closure']");
    if (!deleteButton) return;

    try {
      const closureId = String(deleteButton.dataset.closureId || "");
      const removed = INVENTORY_API_URL
        ? await deleteCashClosureInApi(closureId)
        : deleteCashClosure(closureId);
      showInfoDialog(`Cierre ${removed.closureNumber} eliminado correctamente.`, {
        title: "Cierre eliminado",
        variant: "success"
      });
      renderCashClosurePage();
    } catch (error) {
      showInfoDialog(error.message || "No fue posible eliminar el cierre.", {
        title: "Error al eliminar",
        variant: "warn"
      });
    }
  });
}

function bindCashWithdrawalEvents() {
  if (document.body.dataset.withdrawalEventsBound === "true") return;
  document.body.dataset.withdrawalEventsBound = "true";
  let withdrawalWarningShown = false;
  const withdrawalReasonOptions = [
    "Consignacion",
    "Pago a proveedor",
    "Caja menor",
    "Gasto operativo",
    "Traslado de efectivo"
  ];

  const printWithdrawal = (withdrawalId = "") => {
    const withdrawal = withdrawalId
      ? state.cashWithdrawals.find((entry) => entry.id === withdrawalId)
      : state.cashWithdrawals[state.cashWithdrawals.length - 1];
    if (!withdrawal) {
      showInfoDialog("No hay retiros disponibles para imprimir.", {
        title: "Sin retiros",
        variant: "warn"
      });
      return;
    }

    const normalized = normalizeCashWithdrawalRecord(withdrawal, 0);
    openPrintableDocument(`Retiro ${normalized.withdrawalNumber}`, buildCashWithdrawalHtml(normalized));
  };

  const syncWithdrawalReasonField = (value = "") => {
    const select = document.getElementById("withdrawalReason");
    const otherInput = document.getElementById("withdrawalReasonOther");
    const normalizedValue = String(value || "").trim();
    const useOther = normalizedValue && !withdrawalReasonOptions.includes(normalizedValue);

    if (select) {
      select.value = useOther ? "Otro" : normalizedValue;
    }

    if (otherInput) {
      otherInput.hidden = !(useOther || (select && select.value === "Otro"));
      otherInput.value = useOther ? normalizedValue : "";
    }
  };

  const getWithdrawalReasonValue = () => {
    const selectValue = String(document.getElementById("withdrawalReason")?.value || "").trim();
    if (selectValue === "Otro") {
      return String(document.getElementById("withdrawalReasonOther")?.value || "").trim();
    }
    return selectValue;
  };

  const resetWithdrawalForm = () => {
    document.getElementById("cashWithdrawalForm")?.reset();
    state.editingWithdrawalId = "";
    syncWithdrawalReasonField("");
    renderCashWithdrawalsPage();
  };

  const startEditingWithdrawal = (withdrawalId) => {
    const withdrawal = state.cashWithdrawals.find((entry) => entry.id === withdrawalId);
    if (!withdrawal) return;
    state.editingWithdrawalId = withdrawal.id;
    const amountInput = document.getElementById("withdrawalAmount");
    const supervisorUserInput = document.getElementById("withdrawalSupervisorUser");
    const supervisorPasswordInput = document.getElementById("withdrawalSupervisorPassword");
    if (amountInput) amountInput.value = String(withdrawal.amount || 0);
    syncWithdrawalReasonField(withdrawal.reason || "");
    if (supervisorUserInput) supervisorUserInput.value = withdrawal.supervisorUsername || "";
    if (supervisorPasswordInput) supervisorPasswordInput.value = "";
    renderCashWithdrawalsPage();
  };

  document.getElementById("withdrawalAmount")?.addEventListener("input", (event) => {
    const rawAmount = Number(event.target.value || 0);
    const amount = Math.min(rawAmount, 450000);
    event.target.value = amount ? String(amount) : "";

    if (rawAmount > 450000 && !withdrawalWarningShown) {
      withdrawalWarningShown = true;
      showInfoDialog("El retiro maximo permitido es de $450.000. Se ajusto automaticamente al tope.", {
        title: "Tope de retiro",
        variant: "warn"
      });
    } else if (rawAmount <= 450000) {
      withdrawalWarningShown = false;
    }
  });

  document.getElementById("clearWithdrawalForm")?.addEventListener("click", () => {
    resetWithdrawalForm();
  });

  document.getElementById("withdrawalReason")?.addEventListener("change", (event) => {
    syncWithdrawalReasonField(String(event.target.value || "").trim());
  });

  document.getElementById("printLastWithdrawal")?.addEventListener("click", () => {
    printWithdrawal();
  });

  document.getElementById("cashWithdrawalForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!state.cashClosureDraft.isOpen) {
      showInfoDialog("Debes abrir caja antes de registrar un retiro.", { title: "Caja cerrada", variant: "warn" });
      return;
    }

    const amount = Number(document.getElementById("withdrawalAmount")?.value || 0);
    const reason = getWithdrawalReasonValue();
    const supervisorUsername = String(document.getElementById("withdrawalSupervisorUser")?.value || "").trim();
    const supervisorPassword = String(document.getElementById("withdrawalSupervisorPassword")?.value || "").trim();
    const currentEditingWithdrawal = state.editingWithdrawalId
      ? state.cashWithdrawals.find((entry) => entry.id === state.editingWithdrawalId)
      : null;
    const availableAmountForUpdate = getCurrentWithdrawableCashAmount() + Number(currentEditingWithdrawal?.amount || 0);

    if (!amount || amount <= 0) {
      showInfoDialog("Ingresa un valor valido para el retiro.", { title: "Valor requerido", variant: "warn" });
      return;
    }

    if (amount > 450000) {
      showInfoDialog("El retiro maximo permitido es de $450.000.", { title: "Tope de retiro", variant: "warn" });
      return;
    }

    if (amount > availableAmountForUpdate) {
      showInfoDialog("El retiro supera el efectivo disponible de ventas y afectaria la base.", { title: "Fondos insuficientes", variant: "warn" });
      return;
    }

    if (!reason) {
      showInfoDialog("Escribe el motivo del retiro.", { title: "Motivo requerido", variant: "warn" });
      return;
    }

    if (!supervisorUsername || !supervisorPassword) {
      showInfoDialog("El retiro debe ser autorizado con usuario y clave de supervisor.", { title: "Supervisor requerido", variant: "warn" });
      return;
    }

    const withdrawal = {
      id: state.editingWithdrawalId || crypto.randomUUID(),
      amount,
      reason,
      cashierUsername: sessionState.username || "",
      cashierName: sessionState.user || "Cajero"
    };

    try {
      const isEditing = !!state.editingWithdrawalId;
      const savedWithdrawal = await withLoading(async () => (
        isEditing
          ? updateCashWithdrawalInApi(withdrawal, supervisorUsername, supervisorPassword)
          : registerCashWithdrawalInApi(withdrawal, supervisorUsername, supervisorPassword)
      ), {
        title: isEditing ? "Actualizando retiro" : "Registrando retiro",
        message: isEditing
          ? (isDesktopDbEnabled() ? "Validando supervisor y actualizando en MySQL/MariaDB..." : "Validando supervisor y actualizando en Google Sheets...")
          : (isDesktopDbEnabled() ? "Validando supervisor y guardando en MySQL/MariaDB..." : "Validando supervisor y guardando en Google Sheets...")
      });

      resetWithdrawalForm();
      renderCashWithdrawalsPage();
      await showInfoDialog(`Retiro ${savedWithdrawal.withdrawalNumber} ${isEditing ? "actualizado" : "guardado"} correctamente.`, {
        title: isEditing ? "Retiro actualizado" : "Retiro registrado",
        variant: "success"
      });
      printWithdrawal(savedWithdrawal.id);
    } catch (error) {
      showInfoDialog(error.message || "No fue posible registrar el retiro.", {
        title: "Error al guardar",
        variant: "danger"
      });
    }
  });

  document.getElementById("cashWithdrawalsList")?.addEventListener("click", async (event) => {
    const printButton = event.target.closest("[data-action='print-withdrawal']");
    if (printButton) {
      printWithdrawal(String(printButton.dataset.withdrawalId || ""));
      return;
    }

    const editButton = event.target.closest("[data-action='edit-withdrawal']");
    if (editButton) {
      startEditingWithdrawal(String(editButton.dataset.withdrawalId || ""));
      return;
    }

    const deleteButton = event.target.closest("[data-action='delete-withdrawal']");
    if (!deleteButton) return;

    try {
      const withdrawalId = String(deleteButton.dataset.withdrawalId || "");
      const removed = await deleteCashWithdrawalInApi(withdrawalId);
      resetWithdrawalForm();
      renderCashWithdrawalsPage();
      showInfoDialog(`Retiro ${removed.withdrawalNumber} eliminado correctamente.`, {
        title: "Retiro eliminado",
        variant: "success"
      });
    } catch (error) {
      showInfoDialog(error.message || "No fue posible eliminar el retiro.", {
        title: "Error al eliminar",
        variant: "warn"
      });
    }
  });
}

function setupMobileNav() {
  const sidebar = document.querySelector(".app-sidebar");
  const topbar = document.querySelector(".app-topbar");
  if (!sidebar || !topbar || document.getElementById("mobileMenuToggle")) return;

  const brand = sidebar.querySelector(".brand-box");
  const nav = sidebar.querySelector(".app-nav");
  const session = sidebar.querySelector(".sidebar-session");
  if (!brand || !nav) return;

  const topbarPrimary = topbar.firstElementChild;
  if (topbarPrimary && !topbarPrimary.classList.contains("topbar-main")) {
    topbarPrimary.classList.add("topbar-main");
  }

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.id = "mobileMenuToggle";
  toggle.className = "mobile-menu-toggle";
  toggle.setAttribute("aria-label", "Abrir menu");
  toggle.innerHTML = '<i class="bi bi-list"></i>';
  topbarPrimary?.prepend(toggle);

  const overlay = document.createElement("div");
  overlay.className = "mobile-nav-overlay";
  overlay.id = "mobileNavOverlay";

  const drawer = document.createElement("aside");
  drawer.className = "mobile-nav-drawer";
  drawer.id = "mobileNavDrawer";
  drawer.innerHTML = `
    <div class="mobile-nav-head">
      ${brand.outerHTML}
      <button type="button" class="mobile-nav-close" id="mobileNavClose" aria-label="Cerrar menu">
        <i class="bi bi-x-lg"></i>
      </button>
    </div>
    ${nav.outerHTML}
    ${session ? session.outerHTML : ""}
  `;

  document.body.appendChild(overlay);
  document.body.appendChild(drawer);

  const closeMenu = () => document.body.classList.remove("mobile-nav-open");
  const openMenu = () => document.body.classList.add("mobile-nav-open");

  toggle.addEventListener("click", openMenu);
  overlay.addEventListener("click", closeMenu);
  drawer.querySelector("#mobileNavClose")?.addEventListener("click", closeMenu);
  drawer.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
}

function setupSalesWorkspace() {
  if (document.body.dataset.page !== "sales") return;

  const sidebar = document.querySelector(".app-sidebar");
  const toggle = document.getElementById("salesSidebarToggle");
  const backdrop = document.getElementById("salesSidebarBackdrop");
  if (!sidebar || !toggle || !backdrop) return;

  const mediaQuery = window.matchMedia("(min-width: 992px)");
  const closeSidebar = () => {
    document.body.classList.remove("sales-sidebar-open");
    backdrop.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  };
  const openSidebar = () => {
    if (!mediaQuery.matches) return;
    document.body.classList.add("sales-sidebar-open");
    backdrop.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
  };
  const toggleSidebar = () => {
    if (document.body.classList.contains("sales-sidebar-open")) {
      closeSidebar();
      return;
    }
    openSidebar();
  };
  const syncSidebarState = () => {
    if (!mediaQuery.matches) {
      closeSidebar();
      return;
    }
    backdrop.hidden = !document.body.classList.contains("sales-sidebar-open");
  };

  toggle.setAttribute("aria-expanded", "false");
  toggle.addEventListener("click", toggleSidebar);
  backdrop.addEventListener("click", closeSidebar);
  sidebar.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeSidebar));
  mediaQuery.addEventListener("change", syncSidebarState);
  syncSidebarState();
}

function renderDashboard() {
  const activeSales = getActiveSales();
  const revenue = activeSales.reduce((sum, sale) => sum + sale.total, 0);
  const units = activeSales.reduce((sum, sale) => sum + sale.items.reduce((acc, item) => acc + item.quantity, 0), 0);
  const today = normalizeInputDateValue(new Date());
  const todaySales = activeSales.filter((sale) => normalizeInputDateValue(sale.date) === today);
  const low = state.inventory.filter((item) => item.stock <= 10).length;
  const out = state.inventory.filter((item) => item.stock === 0).length;
  const top = state.clients.slice().sort((a, b) => (b.purchases || 0) - (a.purchases || 0))[0];
  const pharmacy = normalizePharmacyProfile(state.pharmacyProfile);
  const pharmacyMeta = [pharmacy.address, pharmacy.email].filter(Boolean).join(" · ");

  setText("dailySalesValue", formatCurrency(todaySales.reduce((sum, sale) => sum + sale.total, 0)));
  setText("dailySalesCount", `${todaySales.length} transacciones`);
  setText("cashValue", formatCurrency(activeSales.filter((sale) => sale.paymentMethod === "Efectivo").reduce((sum, sale) => sum + sale.total, 0)));
  setText("inventoryCountValue", String(state.inventory.length));
  setText("lowStockValue", `${low} con stock bajo`);
  setText("clientCountValue", String(state.clients.length));
  setText("frequentClientValue", `${top?.purchases || 0} compras frecuentes`);
  setText("homeAverageTicket", formatCurrency(activeSales.length ? Math.round(revenue / activeSales.length) : 0));
  setText("homeUnitsSold", String(units));
  setText("dashboardTopClient", top?.name || "Cliente general");
  setText("dashboardLastTicket", activeSales.length ? activeSales[activeSales.length - 1].ticketNumber : "Sin ventas");
  setText("dashboardInventorySummary", `${state.inventory.length} productos`);
  setText("dashboardClientSummary", `${state.clients.length} clientes`);
  setText("dashboardSalesSummary", `${activeSales.length} ventas`);
  setText("dashboardCashSummary", formatCurrency(activeSales.filter((sale) => sale.paymentMethod === "Efectivo").reduce((sum, sale) => sum + sale.total, 0)));
  setText("dashboardStockHealth", out > 0 ? "Crítico" : low > 0 ? "Atención" : "Estable");

  setText("dashboardPharmacyName", pharmacy.name || "Farma POS");
  setText("dashboardPharmacyMeta", pharmacyMeta || "Configura los datos de la farmacia para personalizar el sistema.");
  setText("dashboardPharmacyCity", pharmacy.city || "Sin configurar");
  setText("dashboardPharmacyPhone", pharmacy.phone || "Sin configurar");
  setText("dashboardPharmacyNit", pharmacy.nit || "Sin configurar");

  const alerts = document.getElementById("homeAlerts");
  if (alerts) {
    alerts.innerHTML = `
      <div class="list-card"><strong>${low} productos con stock bajo</strong><span>Revisa reposición para evitar quiebres.</span></div>
      <div class="list-card"><strong>${out} productos agotados</strong><span>No están disponibles para nuevas ventas.</span></div>
      <div class="list-card"><strong>${state.clients.length} clientes registrados</strong><span>Base comercial lista para usar.</span></div>
    `;
  }

  const recent = document.getElementById("recentSalesList");
  if (recent) {
    recent.innerHTML = activeSales.length
      ? activeSales.slice().reverse().slice(0, 5).map((sale) => `
          <div class="list-card">
            <strong>${escapeHtml(sale.ticketNumber)} · ${formatCurrency(sale.total)}</strong>
            <span>${escapeHtml(sale.clientName)} · ${escapeHtml(sale.paymentMethod)} · ${escapeHtml(sale.date)}</span>
          </div>
        `).join("")
      : `<div class="list-card"><strong>Sin ventas recientes</strong><span>Las próximas ventas aparecerán aquí.</span></div>`;
  }
}

function renderInventory() {
  setText("inventoryMetricCount", String(state.inventory.length));
  setText("inventoryMetricLow", String(state.inventory.filter((item) => item.stock > 0 && item.stock <= 10).length));
  setText("inventoryMetricOut", String(state.inventory.filter((item) => item.stock === 0).length));
  setText("inventoryMetricValue", formatCurrency(state.inventory.reduce((sum, item) => sum + item.price * item.stock, 0)));

  const alerts = document.getElementById("inventoryAlerts");
  if (alerts) {
    const lowItems = state.inventory.filter((item) => item.stock > 0 && item.stock <= 10);
    const expirationAlerts = getExpirationAlerts().slice(0, 3);
    alerts.innerHTML = expirationAlerts.length
      ? expirationAlerts.map(({ item, meta }) => `
          <div class="list-card">
            <strong>${escapeHtml(item.name)}</strong>
            <span>${meta.status === "expired" ? `Vencido hace ${meta.days} día(s).` : `Vence en ${meta.days} día(s).`}</span>
          </div>
        `).join("")
      : lowItems.length
      ? lowItems.map((item) => `
          <div class="list-card">
            <strong>${escapeHtml(item.name)}</strong>
            <span>Stock bajo: ${item.stock} unidades.</span>
          </div>
        `).join("")
      : `<div class="list-card"><strong>Inventario estable</strong><span>No hay alertas críticas.</span></div>`;
  }

  const categories = document.getElementById("inventoryCategoryList");
  if (categories) {
    const grouped = [...new Set(state.inventory.map((item) => item.category))].map((category) => {
      const items = state.inventory.filter((item) => item.category === category);
      return {
        category,
        count: items.length,
        units: items.reduce((sum, item) => sum + item.stock, 0)
      };
    });
    categories.innerHTML = grouped.map((group) => `
      <div class="list-card">
        <strong>${escapeHtml(getCategoryLabel(group.category))} · ${group.count} productos</strong>
        <span>${group.units} unidades disponibles.</span>
      </div>
    `).join("");
  }

  const board = document.getElementById("inventoryBoard");
  if (board) {
    board.innerHTML = state.inventory.map((item) => `
      <article class="inventory-tile">
        <div class="product-icon"><i class="bi ${getProductIcon(item.category)}"></i></div>
        <strong>${escapeHtml(item.name)}</strong>
        <span>${escapeHtml(getCategoryLabel(item.category))}</span>
        <span>${formatCurrency(item.price)}</span>
        <span>Stock: ${item.stock}</span>
      </article>
    `).join("");
  }

  const table = document.getElementById("inventoryTableBody");
  if (table) {
    const filters = getInventoryTableFilters();
    const filteredItems = state.inventory.filter((item) => matchesInventoryFilters(item, filters));
    table.innerHTML = filteredItems.map((item) => {
      const expirationMeta = getExpirationMeta(item);
      const expirationBadge = getExpirationBadge(expirationMeta);
      return `
      <tr class="inventory-row-${expirationBadge.className}">
        <td>${escapeHtml(item.sku)}</td>
        <td>${escapeHtml(item.name)}</td>
        <td>${escapeHtml(getCategoryLabel(item.category))}</td>
        <td>${escapeHtml(item.batch || "-")}</td>
        <td>${escapeHtml(formatDisplayDate(item.expirationDate))}</td>
        <td><span class="state-pill expiration-${expirationBadge.className}">${expirationBadge.label}</span></td>
        <td>${escapeHtml(item.laboratory || "-")}</td>
        <td>${formatCurrency(item.price)}</td>
        <td>${item.stock}</td>
        <td><span class="state-pill ${item.active === "NO" || item.stock <= 10 ? "warn" : "ok"}">${item.active === "NO" ? "Inactivo" : item.stock <= 10 ? "Stock bajo" : "Disponible"}</span></td>
        <td><button class="btn btn-sm btn-outline-secondary inventory-edit-btn" type="button" data-id="${escapeHtml(item.id)}">Editar</button></td>
      </tr>
    `;
    }).join("");

    if (!filteredItems.length) {
      table.innerHTML = `<tr><td colspan="11"><div class="empty-state compact-empty"><p>No hay productos para esos filtros.</p></div></td></tr>`;
    }
  }

  renderExpirationModal();
  updateInventoryFormStatus();
}

function getInventoryForm() {
  return document.getElementById("inventoryForm");
}

function updateInventoryFormStatus(message = "Listo para guardar.", isError = false) {
  const status = document.getElementById("inventoryFormStatus");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function resetInventoryForm() {
  const form = getInventoryForm();
  if (!form) return;
  form.reset();
  document.getElementById("inventoryItemId").value = "";
  document.getElementById("inventoryCategory").value = "analgesico";
  document.getElementById("inventoryActive").value = "SI";
  setText("inventoryFormTitle", "Nuevo producto");
  document.getElementById("inventorySaveButton")?.removeAttribute("disabled");
  updateInventoryFormStatus("Listo para guardar.");
}

function populateInventoryForm(item) {
  document.getElementById("inventoryItemId").value = item.id;
  document.getElementById("inventorySku").value = item.sku || "";
  document.getElementById("inventoryName").value = item.name || "";
  document.getElementById("inventoryCategory").value = item.category || "general";
  document.getElementById("inventoryPrice").value = item.price ?? 0;
  document.getElementById("inventoryStock").value = item.stock ?? 0;
  document.getElementById("inventoryBatch").value = item.batch || "";
  document.getElementById("inventoryExpirationDate").value = item.expirationDate || "";
  document.getElementById("inventoryLaboratory").value = item.laboratory || "";
  document.getElementById("inventoryBarcode").value = item.barcode || "";
  document.getElementById("inventoryDescription").value = item.description || "";
  document.getElementById("inventoryActive").value = item.active || "SI";
  setText("inventoryFormTitle", `Editar: ${item.name}`);
  updateInventoryFormStatus("Editando producto existente.");
}

function readInventoryFormData() {
  const id = document.getElementById("inventoryItemId").value.trim();
  const sku = document.getElementById("inventorySku").value.trim();
  const name = document.getElementById("inventoryName").value.trim();
  const category = normalizeCategory(document.getElementById("inventoryCategory").value);
  const price = Number(document.getElementById("inventoryPrice").value || 0);
  const stock = Number(document.getElementById("inventoryStock").value || 0);
  const batch = document.getElementById("inventoryBatch").value.trim();
  const expirationDate = document.getElementById("inventoryExpirationDate").value.trim();
  const laboratory = document.getElementById("inventoryLaboratory").value.trim();
  const barcode = document.getElementById("inventoryBarcode").value.trim();
  const description = document.getElementById("inventoryDescription").value.trim();
  const active = document.getElementById("inventoryActive").value || "SI";

  if (!sku || !name) {
    throw new Error("SKU y nombre son obligatorios.");
  }

  return {
    id: id || name,
    sku,
    nombre: name,
    categoria: category,
    precio: Number.isFinite(price) ? price : 0,
    stock: Number.isFinite(stock) ? stock : 0,
    lote: batch,
    fecha_vencimiento: expirationDate,
    laboratorio: laboratory,
    codigo_barras: barcode,
    descripcion: description,
    activo: active
  };
}

function applyRemoteInventoryState(items, updatedAt = null) {
  state.inventory = items.map(normalizeInventoryItem).filter((entry) => entry.name);
  state.inventorySyncMeta = {
    source: isDesktopDbEnabled() ? "MySQL/MariaDB" : INVENTORY_API_URL,
    lastSyncAt: new Date().toISOString(),
    updatedAt,
    total: state.inventory.length,
    status: `Sincronizado (${state.inventory.length} productos)`
  };
  saveData();
  saveSyncMeta(state.inventorySyncMeta);
  rerenderCurrentPage();
}

function normalizeSaleItem(item) {
  return {
    id: String(item?.id || "").trim(),
    name: String(item?.name || "").trim(),
    price: Number(item?.price || 0),
    quantity: Number(item?.quantity || 0)
  };
}

function normalizeCashClosureRecord(record, index) {
  const openingAmount = Number(record?.openingAmount || 0);
  const cashSales = Number(record?.cashSales || 0);
  const cardSales = Number(record?.cardSales || 0);
  const transferSales = Number(record?.transferSales || 0);
  const withdrawalsTotal = Number(record?.withdrawalsTotal || 0);
  const expenses = Math.max(0, Math.min(Number(record?.expenses || 0), 450000));
  const countedCash = Number(record?.countedCash || 0);
  const expectedDrawer = openingAmount + cashSales - withdrawalsTotal - expenses;

  return {
    id: String(record?.id || crypto.randomUUID()).trim(),
    date: normalizeInputDateValue(record?.date || new Date()),
    createdAt: String(record?.createdAt || new Date().toISOString()).trim(),
    user: String(record?.user || sessionState.user || "Administrador Farma POS").trim(),
    openingAmount,
    cashSales,
    cardSales,
    transferSales,
    withdrawalsTotal,
    expenses,
    countedCash,
    expectedDrawer,
    difference: countedCash - expectedDrawer,
    transactions: Number(record?.transactions || 0),
    totalSales: Number(record?.totalSales || 0),
    units: Number(record?.units || 0),
    observations: String(record?.observations || "").trim(),
    closureNumber: String(record?.closureNumber || `C-${String(index + 1).padStart(4, "0")}`).trim(),
    sales: Array.isArray(record?.sales)
      ? record.sales.map((sale) => ({
          ticketNumber: String(sale?.ticketNumber || "").trim(),
          total: Number(sale?.total || 0),
          time: String(sale?.time || "").trim(),
          clientName: String(sale?.clientName || "Cliente general").trim(),
          paymentMethod: String(sale?.paymentMethod || "Efectivo").trim()
        }))
      : []
  };
}

function normalizeCashWithdrawalRecord(record, index) {
  return {
    id: String(record?.id || crypto.randomUUID()).trim(),
    date: normalizeInputDateValue(record?.date || record?.fecha || ""),
    time: normalizeCashTimeValue(record?.time || record?.hora || ""),
    amount: Number(record?.amount ?? record?.monto ?? 0),
    reason: String(record?.reason || record?.motivo || "").trim(),
    cashierUsername: String(record?.cashierUsername || record?.cajero_usuario || sessionState.username || "").trim(),
    cashierName: String(record?.cashierName || record?.cajero_nombre || sessionState.user || "Cajero").trim(),
    supervisorUsername: String(record?.supervisorUsername || record?.supervisor_usuario || "").trim(),
    supervisorName: String(record?.supervisorName || record?.supervisor_nombre || "").trim(),
    createdAt: String(record?.createdAt || record?.creado_en || "").trim(),
    withdrawalNumber: String(record?.withdrawalNumber || record?.retiro_numero || `R-${String(index + 1).padStart(4, "0")}`).trim()
  };
}

function normalizeCashTimeValue(value) {
  if (!value) return "";

  if (Object.prototype.toString.call(value) === "[object Date]" && !Number.isNaN(value.getTime?.())) {
    return value.toLocaleTimeString("es-CO", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  }

  const text = String(value).trim();
  if (!text) return "";

  const shortMatch = text.match(/^(\d{1,2}):(\d{2})/);
  if (shortMatch) {
    return `${shortMatch[1].padStart(2, "0")}:${shortMatch[2]}`;
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleTimeString("es-CO", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  }

  return text;
}

function normalizeSaleRecord(sale, index) {
  return {
    id: String(sale?.id || crypto.randomUUID()).trim(),
    ticketNumber: String(sale?.ticketNumber || `T-${String(index + 1).padStart(4, "0")}`).trim(),
    clientName: String(sale?.clientName || "Cliente general").trim(),
    clientDocument: String(sale?.clientDocument || "").trim(),
    date: normalizeInputDateValue(sale?.date || ""),
    time: String(sale?.time || "").trim(),
    paymentMethod: String(sale?.paymentMethod || "Efectivo").trim(),
    cashReceived: Number(sale?.cashReceived || 0),
    change: Number(sale?.change || 0),
    subtotal: Number(sale?.subtotal || 0),
    tax: Number(sale?.tax || 0),
    redeemedPoints: Number(sale?.redeemedPoints || sale?.pointsUsed || 0),
    loyaltyDiscount: Number(sale?.loyaltyDiscount || sale?.discountFromPoints || 0),
    earnedPoints: Number(sale?.earnedPoints || 0),
    total: Number(sale?.total || 0),
    items: Array.isArray(sale?.items) ? sale.items.map(normalizeSaleItem) : [],
    status: String(sale?.status || "ACTIVA").trim().toUpperCase() === "ANULADA" ? "ANULADA" : "ACTIVA",
    annulledAt: String(sale?.annulledAt || "").trim(),
    annulledBy: String(sale?.annulledBy || "").trim(),
    annulledReason: String(sale?.annulledReason || "").trim()
  };
}

function getActiveSales() {
  return state.sales.filter((sale) => sale.status !== "ANULADA");
}

function applyRemoteSalesState(sales) {
  state.sales = Array.isArray(sales)
    ? sales.map((sale, index) => normalizeSaleRecord(sale, index))
    : [];

  saveSalesData();
  rerenderCurrentPage();
}

function applyRemoteCashWithdrawalsState(withdrawals) {
  state.cashWithdrawals = Array.isArray(withdrawals)
    ? withdrawals.map((withdrawal, index) => normalizeCashWithdrawalRecord(withdrawal, index))
    : [];
  saveCashWithdrawalsData();
  rerenderCurrentPage();
}

function applyRemoteCashClosuresState(closures) {
  state.cashClosures = Array.isArray(closures)
    ? closures.map((closure, index) => normalizeCashClosureRecord(closure, index))
    : [];
  saveCashClosureData();
  rerenderCurrentPage();
}

function getTodayCashWithdrawals() {
  const today = normalizeInputDateValue(new Date());
  return getCurrentCashSessionWithdrawals().filter((withdrawal) => normalizeInputDateValue(withdrawal.date) === today);
}

function getTodayCashWithdrawalsTotal() {
  return getTodayCashWithdrawals().reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0);
}

function renderExpirationModal(forceOpen = false) {
  const button = document.getElementById("inventoryExpirationButton");
  const summary = document.getElementById("inventoryExpirationSummary");
  const list = document.getElementById("inventoryExpirationList");
  const modal = document.getElementById("inventoryExpirationModal");
  if (!button || !summary || !list || !modal) return;

  const alerts = getExpirationAlerts();
  const expiredCount = alerts.filter((entry) => entry.meta.status === "expired").length;
  const soonCount = alerts.filter((entry) => entry.meta.status === "soon").length;

  button.textContent = alerts.length ? `Ver vencimientos (${alerts.length})` : "Ver vencimientos";
  summary.textContent = alerts.length
    ? `${expiredCount} vencidos y ${soonCount} próximos a vencer.`
    : "Sin alertas de vencimiento.";

  list.innerHTML = alerts.length
    ? alerts.map(({ item, meta }) => `
        <article class="inventory-alert-item ${meta.status === "expired" ? "is-expired" : "is-soon"}">
          <strong>${escapeHtml(item.name)}</strong>
          <span>Lote: ${escapeHtml(item.batch || "-")} · Vence: ${escapeHtml(formatDisplayDate(item.expirationDate))}</span>
          <span>${meta.status === "expired" ? `Vencido hace ${meta.days} día(s)` : `Vence en ${meta.days} día(s)`}</span>
          <span>Laboratorio: ${escapeHtml(item.laboratory || "-")}</span>
        </article>
      `).join("")
    : `<div class="list-card"><strong>Inventario al día</strong><span>No hay productos vencidos ni próximos a vencer.</span></div>`;

  if (forceOpen || (alerts.length && !state.expirationModalShown)) {
    modal.hidden = false;
    state.expirationModalShown = true;
  }
}

function closeInventoryExpirationModal() {
  const modal = document.getElementById("inventoryExpirationModal");
  if (modal) modal.hidden = true;
}

function openCashOpeningModal() {
  const modal = document.getElementById("cashOpeningModal");
  const input = document.getElementById("salesOpeningAmount");
  const printButton = document.getElementById("printOpeningTicketModal");
  if (!modal || !input) return;
  input.value = String(state.cashClosureDraft.openingAmount || 0);
  if (printButton) {
    printButton.hidden = !state.cashClosureDraft.isOpen;
  }
  modal.hidden = false;
  window.setTimeout(() => input.focus(), 30);
}

function closeCashOpeningModal() {
  const modal = document.getElementById("cashOpeningModal");
  if (modal) modal.hidden = true;
}

function downloadBlob(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportInventoryAsJson() {
  downloadBlob("inventario-farmapos.json", JSON.stringify(state.inventory, null, 2), "application/json;charset=utf-8");
}

function exportInventoryAsCsv() {
  const headers = ["sku", "nombre", "categoria", "precio", "stock", "lote", "fecha_vencimiento", "laboratorio", "codigo_barras", "descripcion", "activo"];
  const rows = state.inventory.map((item) => [
    item.sku,
    item.name,
    item.category,
    item.price,
    item.stock,
    item.batch,
    item.expirationDate,
    item.laboratory,
    item.barcode,
    item.description,
    item.active
  ]);
  const csv = [headers, ...rows].map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  downloadBlob("inventario-farmapos.csv", csv, "text/csv;charset=utf-8");
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let insideQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"') {
      if (insideQuotes && next === '"') {
        current += '"';
        index += 1;
      } else {
        insideQuotes = !insideQuotes;
      }
      continue;
    }

    if (char === "," && !insideQuotes) {
      values.push(current);
      current = "";
      continue;
    }

    current += char;
  }

  values.push(current);
  return values.map((value) => value.trim());
}

function parseCsvText(text) {
  const normalized = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = normalized.split("\n").filter((line) => line.trim() !== "");
  if (rawLines.length < 2) {
    throw new Error("El CSV debe incluir encabezados y al menos una fila de datos.");
  }

  const headers = parseCsvLine(rawLines[0]).map((header) => header.trim().toLowerCase());
  const rows = rawLines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    const row = {};
    headers.forEach((header, index) => {
      row[header] = values[index] != null ? values[index].trim() : "";
    });
    return row;
  });

  return { headers, rows };
}

function normalizeCsvHeader(header) {
  return String(header || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function mapCsvRowToInventoryItem(row, index) {
  const aliases = {
    id: ["id"],
    sku: ["sku", "codigo", "codigo_producto"],
    nombre: ["nombre", "producto", "name"],
    categoria: ["categoria", "category"],
    precio: ["precio", "price"],
    stock: ["stock", "cantidad", "existencia"],
    lote: ["lote", "batch"],
    fecha_vencimiento: ["fecha_vencimiento", "vencimiento", "fecha de vencimiento", "expiration_date"],
    laboratorio: ["laboratorio", "lab"],
    codigo_barras: ["codigo_barras", "codigo de barras", "barcode"],
    descripcion: ["descripcion", "descripción", "description"],
    activo: ["activo", "estado", "active"]
  };

  const normalizedRow = {};
  Object.entries(row).forEach(([key, value]) => {
    normalizedRow[normalizeCsvHeader(key)] = value;
  });

  const pick = (field) => {
    const match = aliases[field].find((alias) => normalizedRow[normalizeCsvHeader(alias)] != null && normalizedRow[normalizeCsvHeader(alias)] !== "");
    return match ? normalizedRow[normalizeCsvHeader(match)] : "";
  };

  const sku = String(pick("sku")).trim();
  const nombre = String(pick("nombre")).trim() || sku;
  if (!sku) {
    throw new Error(`La fila ${index + 2} no tiene SKU.`);
  }

  return {
    id: String(pick("id")).trim() || nombre || sku,
    sku,
    nombre,
    categoria: String(pick("categoria")).trim() || "general",
    precio: Number(pick("precio") || 0),
    stock: Number(pick("stock") || 0),
    lote: String(pick("lote")).trim(),
    fecha_vencimiento: normalizeInputDateValue(pick("fecha_vencimiento")),
    laboratorio: String(pick("laboratorio")).trim(),
    codigo_barras: String(pick("codigo_barras")).trim(),
    descripcion: String(pick("descripcion")).trim(),
    activo: String(pick("activo")).trim().toUpperCase() || "SI"
  };
}

async function bulkUpsertInventoryItemsToApi(items) {
  if (isDesktopDbEnabled()) {
    const result = await desktopDb.bulkUpsertInventoryItems(items);
    applyRemoteInventoryState(result.items || [], new Date().toISOString());
    return result.summary || { processed: items.length, created: items.length, updated: 0 };
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "bulk_upsert",
      items
    })
  });

  if (!data?.ok || !Array.isArray(data.items)) {
    throw new Error(data?.error || "No fue posible importar el CSV.");
  }

  applyRemoteInventoryState(data.items, data.updated_at || null);
  return data.summary || { processed: items.length, created: 0, updated: 0 };
}

async function importInventoryFromCsvFile(file) {
  const text = await file.text();
  const parsed = parseCsvText(text);
  const items = parsed.rows.map((row, index) => mapCsvRowToInventoryItem(row, index));
  if (!items.length) {
    throw new Error("El archivo no contiene filas válidas para importar.");
  }

  return bulkUpsertInventoryItemsToApi(items);
}

async function saveInventoryItemToApi(item) {
  if (isDesktopDbEnabled()) {
    const items = await desktopDb.saveInventoryItem(item);
    applyRemoteInventoryState(items || [], new Date().toISOString());
    return;
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "upsert",
      item
    })
  });
  if (!data?.ok || !Array.isArray(data.items)) {
    throw new Error(data?.error || "No fue posible guardar el producto.");
  }
  applyRemoteInventoryState(data.items, data.updated_at || null);
}

async function decrementInventoryStockInApi(items) {
  if (isDesktopDbEnabled()) {
    const nextItems = await desktopDb.decrementInventoryStock(items);
    applyRemoteInventoryState(nextItems || [], new Date().toISOString());
    return;
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "decrement_stock",
      items: items.map((item) => ({
        id: item.id,
        sku: item.sku || "",
        quantity: item.quantity
      }))
    })
  });
  if (!data?.ok || !Array.isArray(data.items)) {
    throw new Error(data?.error || "No fue posible actualizar el stock en Google Sheets.");
  }
  applyRemoteInventoryState(data.items, data.updated_at || null);
}

async function syncSalesFromApi() {
  if (isDesktopDbEnabled()) {
    try {
      const bootstrap = await desktopDb.bootstrap();
      applyRemoteSalesState(Array.isArray(bootstrap?.sales) ? bootstrap.sales : []);
      if (Array.isArray(bootstrap?.clients)) {
        state.clients = bootstrap.clients.map(normalizeClientRecord);
        state.selectedClientId = state.clients[0]?.id || state.selectedClientId;
        saveData();
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  if (!INVENTORY_API_URL) return false;

  try {
    const url = `${INVENTORY_API_URL}?mode=sales`;
    const data = await fetchJsonWithTimeout(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });

    if (!data?.ok || !Array.isArray(data.sales)) {
      throw new Error("Respuesta inválida del Apps Script para ventas.");
    }

    applyRemoteSalesState(data.sales);
    return true;
  } catch (error) {
    return false;
  }
}

async function registerSaleInApi(sale) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.registerSale(sale);
    applyRemoteSalesState(Array.isArray(data?.sales) ? data.sales : []);
    const bootstrap = await desktopDb.bootstrap();
    if (Array.isArray(bootstrap?.clients)) {
      state.clients = bootstrap.clients.map(normalizeClientRecord);
      saveData();
    }
    return normalizeSaleRecord(data?.sale, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "register_sale",
      sale
    })
  });

  if (!data?.ok || !Array.isArray(data.sales) || !data.sale) {
    throw new Error(data?.error || "No fue posible guardar la venta en Google Sheets.");
  }

  applyRemoteSalesState(data.sales);
  return normalizeSaleRecord(data.sale, data.sales.length - 1);
}

async function syncPharmacyProfileFromApi() {
  if (isDesktopDbEnabled()) {
    try {
      const bootstrap = await desktopDb.bootstrap();
      if (bootstrap?.profile) {
        applyRemotePharmacyProfile(bootstrap.profile);
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  if (!INVENTORY_API_URL) return false;

  try {
    const url = `${INVENTORY_API_URL}?mode=company`;
    const data = await fetchJsonWithTimeout(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });

    if (!data?.ok || !data.profile) {
      throw new Error("Respuesta inválida del Apps Script para configuración.");
    }

    applyRemotePharmacyProfile(data.profile);
    return true;
  } catch (error) {
    return false;
  }
}

async function savePharmacyProfileToApi(profile) {
  if (isDesktopDbEnabled()) {
    const savedProfile = await desktopDb.saveCompanyProfile(profile);
    const normalizedProfile = normalizePharmacyProfile(savedProfile);
    applyRemotePharmacyProfile(normalizedProfile);
    return normalizedProfile;
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "save_company_profile",
      profile
    })
  });

  if (!data?.ok || !data.profile) {
    throw new Error(data?.error || "No fue posible guardar los datos de la farmacia en Google Sheets.");
  }

  data.profile = normalizePharmacyProfile(data.profile);
  applyRemotePharmacyProfile(data.profile);
  return data.profile;
}

async function syncCashWithdrawalsFromApi() {
  if (isDesktopDbEnabled()) {
    try {
      const bootstrap = await desktopDb.bootstrap();
      applyRemoteCashWithdrawalsState(Array.isArray(bootstrap?.withdrawals) ? bootstrap.withdrawals : []);
      return true;
    } catch (error) {
      return false;
    }
  }

  if (!INVENTORY_API_URL) return false;

  try {
    const url = `${INVENTORY_API_URL}?mode=withdrawals`;
    const data = await fetchJsonWithTimeout(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });

    if (!data?.ok || !Array.isArray(data.withdrawals)) {
      throw new Error("Respuesta invalida del Apps Script para retiros.");
    }

    applyRemoteCashWithdrawalsState(data.withdrawals);
    return true;
  } catch (error) {
    return false;
  }
}

async function registerCashWithdrawalInApi(withdrawal, supervisorUsername, supervisorPassword) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.registerCashWithdrawal({
      ...withdrawal,
      supervisorUsername,
      supervisorPassword,
      supervisorName: withdrawal.supervisorName || supervisorUsername
    });
    applyRemoteCashWithdrawalsState(Array.isArray(data?.withdrawals) ? data.withdrawals : []);
    return normalizeCashWithdrawalRecord(data?.withdrawal, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "register_withdrawal",
      withdrawal,
      supervisor_username: supervisorUsername,
      supervisor_password: supervisorPassword
    })
  });

  if (!data?.ok || !data.withdrawal || !Array.isArray(data.withdrawals)) {
    throw new Error(data?.error || "No fue posible guardar el retiro en Google Sheets.");
  }

  applyRemoteCashWithdrawalsState(data.withdrawals);
  return normalizeCashWithdrawalRecord(data.withdrawal, data.withdrawals.length - 1);
}

async function updateCashWithdrawalInApi(withdrawal, supervisorUsername, supervisorPassword) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.updateCashWithdrawal({
      ...withdrawal,
      supervisorUsername,
      supervisorPassword,
      supervisorName: withdrawal.supervisorName || supervisorUsername
    });
    applyRemoteCashWithdrawalsState(Array.isArray(data?.withdrawals) ? data.withdrawals : []);
    return normalizeCashWithdrawalRecord(data?.withdrawal, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "update_withdrawal",
      withdrawal,
      supervisorUsername,
      supervisorPassword
    })
  });

  if (!data?.ok || !data.withdrawal || !Array.isArray(data.withdrawals)) {
    throw new Error(data?.error || "No fue posible actualizar el retiro en Google Sheets.");
  }

  applyRemoteCashWithdrawalsState(data.withdrawals);
  return normalizeCashWithdrawalRecord(data.withdrawal, data.withdrawals.length - 1);
}

async function deleteCashWithdrawalInApi(withdrawalId) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.deleteCashWithdrawal(withdrawalId);
    applyRemoteCashWithdrawalsState(Array.isArray(data?.withdrawals) ? data.withdrawals : []);
    return normalizeCashWithdrawalRecord(data?.withdrawal, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "delete_withdrawal",
      withdrawalId
    })
  });

  if (!data?.ok || !data.withdrawal || !Array.isArray(data.withdrawals)) {
    throw new Error(data?.error || "No fue posible eliminar el retiro en Google Sheets.");
  }

  applyRemoteCashWithdrawalsState(data.withdrawals);
  return normalizeCashWithdrawalRecord(data.withdrawal, 0);
}

async function syncCashClosuresFromApi() {
  if (isDesktopDbEnabled()) {
    try {
      const bootstrap = await desktopDb.bootstrap();
      applyRemoteCashClosuresState(Array.isArray(bootstrap?.closures) ? bootstrap.closures : []);
      return true;
    } catch (error) {
      return false;
    }
  }

  if (!INVENTORY_API_URL) return false;

  try {
    const url = `${INVENTORY_API_URL}?mode=closures`;
    const data = await fetchJsonWithTimeout(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });

    if (!data?.ok || !Array.isArray(data.closures)) {
      throw new Error("Respuesta invalida del Apps Script para cierres.");
    }

    applyRemoteCashClosuresState(data.closures);
    return true;
  } catch (error) {
    return false;
  }
}

async function registerCashClosureInApi(closure) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.registerCashClosure(closure);
    applyRemoteCashClosuresState(Array.isArray(data?.closures) ? data.closures : []);
    state.cashClosureDraft = {
      ...getDefaultCashClosureDraft(),
      openingAmount: 0,
      countedCash: 0,
      expenses: 0,
      observations: ""
    };
    saveCashClosureDraft();
    return normalizeCashClosureRecord(data?.closure, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "register_cash_closure",
      closure
    })
  });

  if (!data?.ok || !data.closure || !Array.isArray(data.closures)) {
    throw new Error(data?.error || "No fue posible guardar el cierre en Google Sheets.");
  }

  applyRemoteCashClosuresState(data.closures);
  state.cashClosureDraft = {
    ...getDefaultCashClosureDraft(),
    openingAmount: 0,
    countedCash: 0,
    expenses: 0,
    observations: ""
  };
  saveCashClosureDraft();
  return normalizeCashClosureRecord(data.closure, data.closures.length - 1);
}

async function updateCashClosureInApi(closure) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.updateCashClosure(closure);
    applyRemoteCashClosuresState(Array.isArray(data?.closures) ? data.closures : []);
    stopEditingCashClosure();
    return normalizeCashClosureRecord(data?.closure, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "update_cash_closure",
      closure
    })
  });

  if (!data?.ok || !data.closure || !Array.isArray(data.closures)) {
    throw new Error(data?.error || "No fue posible actualizar el cierre en Google Sheets.");
  }

  applyRemoteCashClosuresState(data.closures);
  stopEditingCashClosure();
  return normalizeCashClosureRecord(data.closure, data.closures.length - 1);
}

async function deleteCashClosureInApi(closureId) {
  if (isDesktopDbEnabled()) {
    const data = await desktopDb.deleteCashClosure(closureId);
    applyRemoteCashClosuresState(Array.isArray(data?.closures) ? data.closures : []);
    if (state.editingCashClosureId === closureId) {
      stopEditingCashClosure();
    }
    return normalizeCashClosureRecord(data?.closure, 0);
  }

  const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "delete_cash_closure",
      closure_id: closureId
    })
  });

  if (!data?.ok || !data.closure || !Array.isArray(data.closures)) {
    throw new Error(data?.error || "No fue posible eliminar el cierre en Google Sheets.");
  }

  applyRemoteCashClosuresState(data.closures);
  if (state.editingCashClosureId === closureId) {
    stopEditingCashClosure();
  }
  return normalizeCashClosureRecord(data.closure, 0);
}

function bindInventoryEvents() {
  const form = getInventoryForm();
  if (form && !form.dataset.bound) {
    form.dataset.bound = "true";
    resetInventoryForm();
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const saveButton = document.getElementById("inventorySaveButton");
      try {
        const item = readInventoryFormData();
        if (saveButton) saveButton.disabled = true;
        updateInventoryFormStatus("Guardando producto...");
        await saveInventoryItemToApi(item);
        resetInventoryForm();
        updateInventoryFormStatus("Producto guardado y sincronizado.");
      } catch (error) {
        updateInventoryFormStatus(error.message, true);
      } finally {
        if (saveButton) saveButton.disabled = false;
      }
    });
  }

  const resetButton = document.getElementById("inventoryResetButton");
  if (resetButton && !resetButton.dataset.bound) {
    resetButton.dataset.bound = "true";
    resetButton.addEventListener("click", () => {
      resetInventoryForm();
    });
  }

  const refreshButton = document.getElementById("inventoryRefreshButton");
  if (refreshButton && !refreshButton.dataset.bound) {
    refreshButton.dataset.bound = "true";
    refreshButton.addEventListener("click", async () => {
      updateInventoryFormStatus("Sincronizando inventario...");
      const ok = await syncInventoryFromApi();
      updateInventoryFormStatus(ok ? "Inventario sincronizado." : "No se pudo sincronizar el inventario.", !ok);
    });
  }

  const downloadButton = document.getElementById("inventoryDownloadButton");
  if (downloadButton && !downloadButton.dataset.bound) {
    downloadButton.dataset.bound = "true";
    downloadButton.addEventListener("click", () => {
      exportInventoryAsCsv();
      updateInventoryFormStatus("Inventario descargado en formato CSV.");
    });
  }

  const importButton = document.getElementById("inventoryImportButton");
  const importInput = document.getElementById("inventoryImportInput");
  if (importButton && importInput && !importButton.dataset.bound) {
    importButton.dataset.bound = "true";
    importButton.addEventListener("click", () => {
      importInput.click();
    });
  }

  if (importInput && !importInput.dataset.bound) {
    importInput.dataset.bound = "true";
    importInput.addEventListener("change", async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;

      try {
        updateInventoryFormStatus("Importando CSV a Google Sheets...");
        const summary = await importInventoryFromCsvFile(file);
        updateInventoryFormStatus(`Importación completa. ${summary.processed} filas procesadas, ${summary.created} creadas y ${summary.updated} actualizadas.`);
      } catch (error) {
        updateInventoryFormStatus(error.message || "No se pudo importar el CSV.", true);
      } finally {
        event.target.value = "";
      }
    });
  }

  const expirationButton = document.getElementById("inventoryExpirationButton");
  if (expirationButton && !expirationButton.dataset.bound) {
    expirationButton.dataset.bound = "true";
    expirationButton.addEventListener("click", () => {
      renderExpirationModal(true);
    });
  }

  const closeExpirationButton = document.getElementById("closeInventoryExpirationModal");
  if (closeExpirationButton && !closeExpirationButton.dataset.bound) {
    closeExpirationButton.dataset.bound = "true";
    closeExpirationButton.addEventListener("click", closeInventoryExpirationModal);
  }

  const expirationOverlay = document.getElementById("inventoryExpirationOverlay");
  if (expirationOverlay && !expirationOverlay.dataset.bound) {
    expirationOverlay.dataset.bound = "true";
    expirationOverlay.addEventListener("click", closeInventoryExpirationModal);
  }

  ["inventorySearchInput", "inventoryExpirationFilter", "inventoryBatchFilter", "inventoryLaboratoryFilter"].forEach((id) => {
    const element = document.getElementById(id);
    if (!element) return;
    const eventName = element.tagName === "SELECT" ? "change" : "input";
    if (element.dataset.bound) return;
    element.dataset.bound = "true";
    element.addEventListener(eventName, renderInventory);
  });

  const inventoryTableBody = document.getElementById("inventoryTableBody");
  if (inventoryTableBody && !inventoryTableBody.dataset.bound) {
    inventoryTableBody.dataset.bound = "true";
    inventoryTableBody.addEventListener("click", (event) => {
      const button = event.target.closest(".inventory-edit-btn");
      if (!button) return;
      const item = state.inventory.find((entry) => entry.id === button.dataset.id);
      if (!item) return;
      populateInventoryForm(item);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
}

function renderClients() {
  const cards = document.getElementById("clientCards");
  if (cards) {
    cards.innerHTML = state.clients.map((client) => `
      <article class="list-card">
        <strong>${escapeHtml(client.name)}</strong>
        <span>${escapeHtml(client.document)}</span>
        <span>${escapeHtml(client.phone || "Sin telefono")} · ${client.purchases || 0} compras</span>
        <span>${client.points || 0} puntos acumulados</span>
        <span>Acumulado ${formatCurrency(client.totalSpent || 0)}</span>
      </article>
    `).join("");
  }

  const table = document.getElementById("clientsTableBody");
  if (table) {
    table.innerHTML = state.clients.map((client) => `
      <tr>
        <td>${escapeHtml(client.name)}</td>
        <td>${escapeHtml(client.document)}</td>
        <td>${escapeHtml(client.phone || "-")}</td>
        <td>${client.purchases || 0}</td>
        <td>${client.points || 0}</td>
        <td>${formatCurrency(client.totalSpent || 0)}</td>
      </tr>
    `).join("");
  }
}

function renderReports() {
  const activeSales = getActiveSales();
  const revenue = activeSales.reduce((sum, sale) => sum + sale.total, 0);
  const units = activeSales.reduce((sum, sale) => sum + sale.items.reduce((acc, item) => acc + item.quantity, 0), 0);
  const average = activeSales.length ? Math.round(revenue / activeSales.length) : 0;
  const top = state.clients.slice().sort((a, b) => (b.purchases || 0) - (a.purchases || 0))[0];

  setText("reportRevenue", formatCurrency(revenue));
  setText("reportUnits", String(units));
  setText("reportAverage", formatCurrency(average));
  setText("reportTopClient", top?.name || "General");

  const bars = document.getElementById("reportBars");
  if (bars) {
    const categories = [...new Set(state.inventory.map((item) => item.category))].map((category) => ({
      category,
      sold: activeSales.reduce((sum, sale) => sum + sale.items.filter((item) => state.inventory.find((entry) => entry.id === item.id)?.category === category).reduce((acc, item) => acc + item.quantity, 0), 0)
    }));
    const max = Math.max(...categories.map((item) => item.sold), 1);

    bars.innerHTML = categories.map((item) => `
      <div class="bar-card">
        <strong><span>${escapeHtml(getCategoryLabel(item.category))}</span><span>${item.sold} und</span></strong>
        <div class="bar-track"><div class="bar-fill" style="width:${(item.sold / max) * 100}%"></div></div>
      </div>
    `).join("");
  }

  const insights = document.getElementById("reportInsights");
  if (insights) {
    const biggest = activeSales.slice().sort((a, b) => b.total - a.total)[0];
    insights.innerHTML = `
      <div class="list-card"><strong>Ingreso acumulado ${formatCurrency(revenue)}</strong><span>Total generado por ventas registradas.</span></div>
      <div class="list-card"><strong>${biggest ? `Venta mayor ${escapeHtml(biggest.ticketNumber)}` : "Sin ventas destacadas"}</strong><span>${biggest ? `${formatCurrency(biggest.total)} a ${escapeHtml(biggest.clientName)}.` : "Aún no hay suficiente actividad."}</span></div>
      <div class="list-card"><strong>${escapeHtml(top?.name || "Cliente general")} destaca en compras</strong><span>Mayor frecuencia registrada.</span></div>
    `;
  }
  renderSalesReportPreview();
}

function bindReportsEvents() {
  document.querySelectorAll(".report-period-btn").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".report-period-btn").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.reportPeriod = button.dataset.period || "day";
      renderSalesReportPreview();
    });
  });

  document.getElementById("printSalesReport")?.addEventListener("click", printSalesReport);
  document.getElementById("downloadSalesReport")?.addEventListener("click", downloadSalesReport);
}

function renderSettings() {
  const profile = normalizePharmacyProfile(state.pharmacyProfile);
  const fieldMap = {
    pharmacyName: profile.name,
    pharmacyNit: profile.nit,
    pharmacyPhone: profile.phone,
    pharmacyEmail: profile.email,
    pharmacyAddress: profile.address,
    pharmacyCity: profile.city,
    pharmacyManager: profile.manager
  };

  Object.entries(fieldMap).forEach(([id, value]) => {
    const input = document.getElementById(id);
    if (input) input.value = value;
  });

  const logoInput = document.getElementById("pharmacyLogoFile");
  if (logoInput) logoInput.value = "";
  applyBrandLogo();

  const summaryParts = [profile.name, profile.city, profile.phone].filter(Boolean);
  setText("pharmacyProfileSummary", summaryParts.length ? summaryParts.join(" · ") : "Sin datos registrados todavía.");
  setText("settingsPaymentMethod", "Efectivo");
  const activeSales = getActiveSales();
  setText("settingsLastTicket", activeSales.length ? activeSales[activeSales.length - 1].ticketNumber : "Sin ventas");
  setText("inventorySourceUrl", isDesktopDbEnabled() ? "MySQL/MariaDB" : INVENTORY_API_URL);
  setText("inventorySyncStatus", state.inventorySyncMeta.status || "Pendiente");
  setText("inventorySyncAt", state.inventorySyncMeta.lastSyncAt ? formatSessionDateTime(state.inventorySyncMeta.lastSyncAt) : "Sin sincronizar");
}

function renderProductGrid(filter = "all", search = "") {
  const grid = document.getElementById("productGrid");
  if (!grid) return;

  const normalizedSearch = search.trim().toLowerCase();
  const filtered = state.inventory.filter((item) => {
    const isActive = item.active !== "NO";
    const matchesFilter = filter === "all" || item.category === filter;
    const matchesSearch = !normalizedSearch || item.name.toLowerCase().includes(normalizedSearch) || item.sku.toLowerCase().includes(normalizedSearch);
    return isActive && matchesFilter && matchesSearch;
  });

  grid.innerHTML = filtered.map((item) => `
    <article class="product-card ${item.stock === 0 ? "out-of-stock" : item.stock <= 10 ? "low-stock" : ""}" data-category="${escapeHtml(item.category)}" data-id="${escapeHtml(item.id)}">
      <div class="product-tag">SKU ${escapeHtml(item.sku)}</div>
      <div class="product-icon"><i class="bi ${getProductIcon(item.category)}"></i></div>
      <h3>${escapeHtml(item.name)}</h3>
      <p>${escapeHtml(item.description)}</p>
      <div class="product-meta"><strong>${formatCurrency(item.price)}</strong><span>Stock ${item.stock}</span></div>
      <button class="btn btn-brand add-to-cart" type="button" ${item.stock === 0 ? "disabled" : ""}>${item.stock === 0 ? "Agotado" : "Agregar"}</button>
    </article>
  `).join("");

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state"><i class="bi bi-search"></i><p>No hay productos para este filtro.</p></div>`;
  }
}

function renderSalesPage() {
  const select = document.getElementById("saleClient");
  if (select) {
    select.innerHTML = state.clients.map((client) => `<option value="${escapeHtml(client.id)}">${escapeHtml(client.name)} - ${escapeHtml(client.document)}</option>`).join("");
    select.value = state.selectedClientId;
  }

  setText("cartClientLabel", getSelectedClient()?.name || "Cliente general");
  setText("cashDrawerStatus", getCashDrawerStatusLabel());
  const cashDrawerAlert = document.getElementById("cashDrawerAlert");
  if (cashDrawerAlert) {
    cashDrawerAlert.hidden = !shouldWarnCashWithdrawal();
  }
  const openCashDrawerTrigger = document.getElementById("openCashDrawerTrigger");
  if (openCashDrawerTrigger) {
    openCashDrawerTrigger.hidden = !!state.cashClosureDraft.isOpen;
  }
  const goCashClosureButton = document.getElementById("goCashClosureButton");
  if (goCashClosureButton) {
    goCashClosureButton.hidden = !state.cashClosureDraft.isOpen;
  }
  const openingInput = document.getElementById("salesOpeningAmount");
  if (openingInput) openingInput.value = String(state.cashClosureDraft.openingAmount || 0);
  renderProductGrid(getActiveSalesFilter(), document.getElementById("salesSearchInput")?.value || "");
  renderCart();
  renderSalesHistory();
  updateSalesAvailability();

  if (!state.cashClosureDraft.isOpen && !salesOpeningPromptShown) {
    salesOpeningPromptShown = true;
    window.setTimeout(() => openCashOpeningModal(), 120);
  }
}

function updateSalesAvailability() {
  const isOpen = isCashDrawerOpen();
  const checkoutButton = document.getElementById("checkoutSale");
  const clearCartButton = document.getElementById("clearCart");
  const cashInput = document.getElementById("cashReceived");

  document.querySelectorAll(".add-to-cart").forEach((button) => {
    const card = button.closest(".product-card");
    const id = card?.dataset.id;
    const inventoryItem = state.inventory.find((item) => item.id === id);
    const noStock = !inventoryItem || inventoryItem.stock <= 0;
    button.disabled = !isOpen || noStock;
  });

  document.querySelectorAll(".payment-btn").forEach((button) => {
    button.disabled = !isOpen;
  });

  if (checkoutButton) checkoutButton.disabled = !isOpen;
  if (clearCartButton) clearCartButton.disabled = !isOpen;
  if (cashInput) cashInput.disabled = !isOpen;
}

function renderSalesHistory() {
  const container = document.getElementById("salesHistoryList");
  if (!container) return;

  const recentSales = state.sales.slice().reverse().slice(0, 8);
  container.innerHTML = recentSales.length
    ? recentSales.map((sale) =>                 `<article class="sales-history-item ${sale.status === "ANULADA" ? "is-annulled" : ""}">
          <div class="sales-history-head">
            <strong>${escapeHtml(sale.ticketNumber)} - ${formatCurrency(sale.total)}</strong>
            <span class="sale-state-pill ${sale.status === "ANULADA" ? "is-annulled" : "is-active"}">${sale.status === "ANULADA" ? "Anulada" : "Activa"}</span>
          </div>
          <span>${escapeHtml(sale.clientName)} - ${escapeHtml(formatDisplayDate(sale.date))} ${escapeHtml(sale.time)}</span>
          <span>${sale.items.reduce((sum, item) => sum + item.quantity, 0)} producto(s) - ${escapeHtml(sale.paymentMethod)}</span>
          ${sale.status === "ANULADA" ? `<span>Anulada por ${escapeHtml(sale.annulledBy || "Supervisor")} - ${escapeHtml(sale.annulledReason || "Sin motivo")}.</span>` : ""}
          <div class="sales-history-actions">
            <button class="btn btn-sm btn-outline-secondary sales-ticket-view" type="button" data-sale-id="${escapeHtml(sale.id)}">Ver ticket</button>
            <button class="btn btn-sm btn-outline-secondary sales-ticket-print" type="button" data-sale-id="${escapeHtml(sale.id)}">Imprimir</button>
            <button class="btn btn-sm btn-outline-secondary sales-ticket-download" type="button" data-sale-id="${escapeHtml(sale.id)}">Descargar</button>
            ${sale.status !== "ANULADA" ? `<button class="btn btn-sm btn-outline-danger sales-ticket-annul" type="button" data-sale-id="${escapeHtml(sale.id)}">Anular venta</button>` : ""}
          </div>
        </article>`).join("")
    : `<div class="empty-state compact-empty"><p>Aun no hay ventas registradas.</p></div>`;
}

function restoreInventoryForSale(sale) {
  sale.items.forEach((saleItem) => {
    const inventoryItem = state.inventory.find((item) => item.id === saleItem.id);
    if (inventoryItem) {
      inventoryItem.stock = Number(inventoryItem.stock || 0) + Number(saleItem.quantity || 0);
    }
  });
}

async function annulSaleById(saleId) {
  const sale = state.sales.find((entry) => entry.id === saleId);
  if (!sale || sale.status === "ANULADA") return;

  const supervisorName = document.getElementById("supervisorName")?.value.trim() || "";
  const supervisorReason = document.getElementById("supervisorReason")?.value.trim() || "";

  if (!supervisorName) {
    showInfoDialog("Ingresa el nombre del supervisor que autoriza la anulación.", { title: "Supervisor requerido", variant: "warn" });
    return;
  }

  if (!supervisorReason) {
    showInfoDialog("Ingresa el motivo de la anulación para dejar trazabilidad.", { title: "Motivo requerido", variant: "warn" });
    return;
  }

  const confirmed = await showConfirmDialog(`Se anulará el ticket ${sale.ticketNumber} y se repondrá el stock local de sus productos.`, {
    title: "Confirmar anulación",
    confirmText: "Anular venta",
    cancelText: "Cancelar",
    variant: "danger"
  });
  if (!confirmed) return;

  sale.status = "ANULADA";
  sale.annulledAt = new Date().toISOString();
  sale.annulledBy = supervisorName;
  sale.annulledReason = supervisorReason;
  restoreInventoryForSale(sale);
  saveData();
  rerenderCurrentPage();

  await showInfoDialog("La venta fue anulada en el historial local y el stock quedó repuesto en este equipo.", {
    title: "Venta anulada",
    variant: "success"
  });
}

function renderCart() {
  const cartList = document.getElementById("cartList");
  const emptyCart = document.getElementById("emptyCart");
  if (!cartList) return;

  const pricing = getCartPricing();
  const { items } = pricing;
  cartList.innerHTML = "";

  if (!items.length) {
    if (emptyCart) cartList.appendChild(emptyCart);
    setText("subtotalValue", formatCurrency(0));
    setText("taxValue", formatCurrency(0));
    setText("loyaltyDiscountValue", formatCurrency(0));
    setText("availablePointsValue", "0");
    const redeemInput = document.getElementById("redeemPointsInput");
    if (redeemInput) redeemInput.value = "0";
    setText("totalValue", formatCurrency(0));
    setText("changeValue", formatCurrency(0));
    return;
  }

  items.forEach((item) => {
    const article = document.createElement("article");
    article.className = "cart-item";
    article.innerHTML = `
      <div class="cart-item-row">
        <div><strong>${escapeHtml(item.name)}</strong><span>${formatCurrency(item.price)} c/u</span></div>
        <button class="icon-action remove-item" type="button" data-id="${escapeHtml(item.id)}"><i class="bi bi-x-lg"></i></button>
      </div>
      <div class="cart-item-row mt-3">
        <div class="qty-box">
          <button class="qty-btn decrease-item" type="button" data-id="${escapeHtml(item.id)}">-</button>
          <strong>${item.quantity}</strong>
          <button class="qty-btn increase-item" type="button" data-id="${escapeHtml(item.id)}">+</button>
        </div>
        <strong>${formatCurrency(item.price * item.quantity)}</strong>
      </div>
    `;
    cartList.appendChild(article);
  });

  state.redeemedPoints = pricing.redeemedPoints;
  setText("subtotalValue", formatCurrency(pricing.subtotal));
  setText("taxValue", formatCurrency(pricing.tax));
  setText("loyaltyDiscountValue", formatCurrency(pricing.loyaltyDiscount));
  setText("availablePointsValue", String(pricing.availablePoints));
  const redeemInput = document.getElementById("redeemPointsInput");
  if (redeemInput) {
    redeemInput.max = String(Math.min(pricing.availablePoints, pricing.grossTotal));
    redeemInput.value = String(pricing.redeemedPoints);
    redeemInput.disabled = !pricing.availablePoints;
  }
  setText("totalValue", formatCurrency(pricing.total));
  bindCartActions();
  updateChange();
}

function bindCartActions() {
  document.querySelectorAll(".increase-item").forEach((button) => {
    button.onclick = () => {
      const item = state.cart.get(button.dataset.id);
      const inventoryItem = state.inventory.find((entry) => entry.id === button.dataset.id);
      if (!item || !inventoryItem || item.quantity >= inventoryItem.stock) return;
      item.quantity += 1;
      renderCart();
    };
  });

  document.querySelectorAll(".decrease-item").forEach((button) => {
    button.onclick = () => {
      const item = state.cart.get(button.dataset.id);
      if (!item) return;
      item.quantity -= 1;
      if (item.quantity <= 0) state.cart.delete(button.dataset.id);
      renderCart();
    };
  });

  document.querySelectorAll(".remove-item").forEach((button) => {
    button.onclick = () => {
      state.cart.delete(button.dataset.id);
      renderCart();
    };
  });
}

function updateChange() {
  const total = Number((document.getElementById("totalValue")?.textContent || "").replace(/[^\d]/g, ""));
  const received = Number(document.getElementById("cashReceived")?.value || 0);
  setText("changeValue", formatCurrency(Math.max(0, received - total)));
}

function addToCart(card) {
  if (!isCashDrawerOpen()) {
    showInfoDialog("Debes abrir caja antes de iniciar una venta.", { title: "Caja cerrada", variant: "warn" });
    return;
  }

  const id = card.dataset.id;
  const inventoryItem = state.inventory.find((item) => item.id === id);
  if (!inventoryItem || inventoryItem.stock <= 0) {
    showInfoDialog("Este producto no tiene stock disponible.", { title: "Sin stock", variant: "warn" });
    return;
  }

  const quantity = state.cart.get(id)?.quantity || 0;
  if (quantity >= inventoryItem.stock) {
    showInfoDialog("No puedes agregar mas unidades que el stock disponible.", { title: "Stock limitado", variant: "warn" });
    return;
  }

  if (state.cart.has(id)) {
    state.cart.get(id).quantity += 1;
  } else {
    state.cart.set(id, {
      id,
      name: inventoryItem.name,
      price: inventoryItem.price,
      quantity: 1
    });
  }

  renderCart();
}

function buildTicketQrPayload(sale) {
  const pharmacy = getTicketPharmacyProfile();
  const items = (sale.items || []).map((item) => `${item.quantity}x ${item.name}`).join(" | ");

  return [
    `Farmacia: ${pharmacy.name || "Farma POS"}`,
    `Ticket: ${sale.ticketNumber || sale.id || ""}`,
    `Fecha: ${sale.date || ""} ${sale.time || ""}`.trim(),
    `Cliente: ${sale.clientName || "Cliente general"}`,
    `Documento: ${sale.clientDocument || "Consumidor final"}`,
    `Pago: ${sale.paymentMethod || "Efectivo"}`,
    `Subtotal: ${sale.subtotal || 0}`,
    `IVA: ${sale.tax || 0}`,
    `Total: ${sale.total || 0}`,
    `Items: ${items || "Sin detalle"}`
  ].join("\n");
}

function buildTicketQrUrl(sale) {
  const payload = buildTicketQrPayload(sale);
  return `https://quickchart.io/qr?size=180&margin=1&text=${encodeURIComponent(payload)}`;
}

function buildTicketHtml(sale) {
  const pharmacy = getTicketPharmacyProfile();
  const pharmacyLocation = [pharmacy.address, pharmacy.city].filter(Boolean).join(" · ");
  const pharmacyContact = [pharmacy.phone, pharmacy.email].filter(Boolean).join(" · ");
  const qrUrl = buildTicketQrUrl(sale);
  const ticketBrandVisual = pharmacy.logoUrl
    ? `<img class="ticket-brand-logo" src="${escapeHtml(pharmacy.logoUrl)}" alt="Logo ${escapeHtml(pharmacy.name)}">`
    : "FP";
  const itemsHtml = sale.items.map((item) => `
    <article class="ticket-item">
      <div class="ticket-item-head">
        <strong>${escapeHtml(item.name)}</strong>
        <strong>${formatCurrency(item.price * item.quantity)}</strong>
      </div>
      <div class="ticket-item-meta">
        <span>${item.quantity} x ${formatCurrency(item.price)}</span>
      </div>
    </article>
  `).join("");

  return `
    <section class="ticket-receipt">
      <div class="ticket-watermark">
        <strong>${escapeHtml((pharmacy.name || "Farma POS").toUpperCase())}</strong>
        <span>Venta digital</span>
      </div>
      <header class="ticket-brand">
        <div class="ticket-brand-mark">${ticketBrandVisual}</div>
        <div class="ticket-center">
          <h3>${escapeHtml(pharmacy.name)}</h3>
          <p class="ticket-muted ticket-pharmacy-line">${escapeHtml(pharmacy.nit)}</p>
          ${pharmacyLocation ? `<p class="ticket-muted ticket-pharmacy-line">${escapeHtml(pharmacyLocation)}</p>` : ""}
          ${pharmacyContact ? `<p class="ticket-muted ticket-pharmacy-line">${escapeHtml(pharmacyContact)}</p>` : ""}
          <p class="ticket-muted">Comprobante de venta</p>
        </div>
      </header>

      <section class="ticket-meta-grid">
        <div class="ticket-meta-card">
          <span>Ticket</span>
          <strong>${escapeHtml(sale.ticketNumber)}</strong>
        </div>
        <div class="ticket-meta-card">
          <span>Fecha</span>
          <strong>${escapeHtml(formatDisplayDate(sale.date))}</strong>
        </div>
        <div class="ticket-meta-card">
          <span>Hora</span>
          <strong>${escapeHtml(sale.time)}</strong>
        </div>
      </section>

      <section class="ticket-block">
        <div class="ticket-row"><span>Cliente</span><strong>${escapeHtml(sale.clientName)}</strong></div>
        <div class="ticket-row"><span>Documento</span><strong>${escapeHtml(sale.clientDocument || "Consumidor final")}</strong></div>
        <div class="ticket-row"><span>Método de pago</span><strong>${escapeHtml(sale.paymentMethod)}</strong></div>
        ${sale.cashReceived ? `<div class="ticket-row"><span>Recibido</span><strong>${formatCurrency(sale.cashReceived)}</strong></div>` : ""}
        ${sale.change ? `<div class="ticket-row"><span>Cambio</span><strong>${formatCurrency(sale.change)}</strong></div>` : ""}
      </section>

      <section class="ticket-block">
        <div class="ticket-section-title">Detalle</div>
        <div class="ticket-items">${itemsHtml}</div>
      </section>

      <section class="ticket-totals">
        <div class="ticket-row"><span>Subtotal</span><strong>${formatCurrency(sale.subtotal)}</strong></div>
        <div class="ticket-row"><span>IVA</span><strong>${formatCurrency(sale.tax)}</strong></div>
        ${sale.loyaltyDiscount ? `<div class="ticket-row"><span>Descuento por puntos</span><strong>- ${formatCurrency(sale.loyaltyDiscount)}</strong></div>` : ""}
        <div class="ticket-row ticket-total"><span>Total</span><strong>${formatCurrency(sale.total)}</strong></div>
        ${sale.redeemedPoints ? `<div class="ticket-row"><span>Puntos redimidos</span><strong>${sale.redeemedPoints}</strong></div>` : ""}
        ${Number(sale.earnedPoints || 0) > 0 ? `<div class="ticket-row"><span>Puntos ganados</span><strong>${sale.earnedPoints}</strong></div>` : ""}
      </section>

      <section class="ticket-qr-block">
        <img class="ticket-qr-image" src="${escapeHtml(qrUrl)}" alt="QR con resumen de la venta">
        <div class="ticket-qr-copy">
          <strong>Venta digital</strong>
          <span>Escanea para ver el resumen de este comprobante.</span>
        </div>
      </section>

      <footer class="ticket-footer">
        <p>Gracias por su compra.</p>
        <p class="ticket-muted">Conserve este comprobante para cambios o seguimiento.</p>
      </footer>
    </section>
  `;
}

function openTicket(html) {
  const modal = document.getElementById("ticketModal");
  const content = document.getElementById("ticketContent");
  if (!modal || !content) return;
  content.innerHTML = html;
  modal.hidden = false;
}

function closeTicket() {
  const modal = document.getElementById("ticketModal");
  if (modal) modal.hidden = true;
}

function printCurrentTicket() {
  if (!state.lastTicketHtml) return;

  const printDocument = `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Ticket ${escapeHtml(state.sales[state.sales.length - 1]?.ticketNumber || "")}</title>
      <style>
        :root {
          --text: #193040;
          --muted: #718295;
          --border: rgba(25, 48, 64, 0.18);
          --primary: #ff6a3d;
        }
        * { box-sizing: border-box; }
        html, body {
          margin: 0;
          padding: 0;
          background: #fff;
          color: var(--text);
          font-family: "Courier New", monospace;
          font-weight: 600;
        }
        body {
          display: grid;
          place-items: start center;
          padding: 12px;
        }
        .ticket-paper {
          position: relative;
          overflow: hidden;
          width: 320px;
          padding: 16px;
          border: 1px dashed var(--border);
          border-radius: 16px;
          background: #fff;
          font-size: 12px;
        }
        .ticket-receipt {
          position: relative;
          display: grid;
          gap: 12px;
        }
        .ticket-watermark {
          position: absolute;
          top: 43%;
          left: 50%;
          transform: translate(-50%, -50%) rotate(-24deg);
          display: grid;
          justify-items: center;
          gap: 2px;
          pointer-events: none;
          text-align: center;
          white-space: nowrap;
        }
        .ticket-watermark strong {
          font-family: Arial, sans-serif;
          font-size: 20px;
          font-weight: 800;
          letter-spacing: .18em;
          color: rgba(25, 48, 64, .08);
        }
        .ticket-watermark span {
          font-family: Arial, sans-serif;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: .32em;
          text-transform: uppercase;
          color: rgba(255, 106, 61, .12);
        }
        .ticket-brand {
          display: grid;
          grid-template-columns: 56px 1fr;
          gap: 10px;
          align-items: center;
          padding-bottom: 10px;
          border-bottom: 1px dashed var(--border);
        }
        .ticket-brand-mark {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 56px;
          height: 56px;
          overflow: hidden;
          border-radius: 16px;
          color: #fff;
          background: linear-gradient(135deg, #132c43, var(--primary));
          font-family: sans-serif;
          font-weight: 800;
        }
        .ticket-brand-logo {
          width: 56px;
          height: 56px;
          object-fit: contain;
        }
        .ticket-center { text-align: center; }
        .ticket-center h3, .ticket-center p { margin: 0; }
        .ticket-center h3 { font-size: 18px; font-weight: 800; }
        .ticket-pharmacy-line { font-size: 11px; }
        .ticket-muted { color: var(--muted); }
        .ticket-meta-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0,1fr));
          gap: 6px;
        }
        .ticket-meta-card {
          padding: 8px 6px;
          border-radius: 10px;
          background: rgba(25,48,64,.05);
          text-align: center;
          font-family: sans-serif;
        }
        .ticket-meta-card span,
        .ticket-meta-card strong { display: block; }
        .ticket-meta-card strong { font-weight: 800; }
        .ticket-meta-card span {
          margin-bottom: 3px;
          color: var(--muted);
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: .04em;
        }
        .ticket-block,
        .ticket-totals {
          display: grid;
          gap: 6px;
          padding: 10px 0;
          border-top: 1px dashed var(--border);
          border-bottom: 1px dashed var(--border);
        }
        .ticket-section-title {
          margin-bottom: 4px;
          font-family: sans-serif;
          font-size: 10px;
          font-weight: 800;
          color: #4a6072;
          text-transform: uppercase;
          letter-spacing: .05em;
        }
        .ticket-row,
        .ticket-item-head,
        .ticket-item-meta {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          align-items: baseline;
        }
        .ticket-row strong,
        .ticket-item-head strong { font-weight: 800; }
        .ticket-row span,
        .ticket-item-meta { color: var(--muted); }
        .ticket-items {
          display: grid;
          gap: 8px;
        }
        .ticket-item {
          padding-bottom: 8px;
          border-bottom: 1px dashed rgba(25,48,64,.12);
        }
        .ticket-item:last-child {
          padding-bottom: 0;
          border-bottom: 0;
        }
        .ticket-total {
          margin-top: 4px;
          padding-top: 8px;
          border-top: 1px dashed var(--border);
          font-size: 14px;
          font-weight: 800;
        }
        .ticket-footer {
          display: grid;
          gap: 4px;
          text-align: center;
          font-weight: 700;
        }
        .ticket-footer p { margin: 0; }
        .ticket-qr-block {
          display: grid;
          justify-items: center;
          gap: 8px;
          padding: 10px 0 2px;
          border-top: 1px dashed var(--border);
        }
        .ticket-qr-image {
          width: 112px;
          height: 112px;
          object-fit: contain;
          padding: 6px;
          border-radius: 12px;
          background: #fff;
          border: 1px solid rgba(25,48,64,.12);
        }
        .ticket-qr-copy {
          display: grid;
          gap: 2px;
          text-align: center;
          font-family: sans-serif;
        }
        .ticket-qr-copy strong {
          font-size: 11px;
          letter-spacing: .08em;
          text-transform: uppercase;
        }
        .ticket-qr-copy span {
          color: var(--muted);
          font-size: 10px;
          line-height: 1.35;
        }
        @page {
          size: auto;
          margin: 8mm;
        }
        @media print {
          body { padding: 0; }
          .ticket-paper {
            width: auto;
            border: 0;
            border-radius: 0;
            padding: 0;
          }
        }
      </style>
    </head>
    <body>
      <div class="ticket-paper">${state.lastTicketHtml}</div>
      <script>
        window.addEventListener("load", function() {
          window.print();
          window.setTimeout(function() { window.close(); }, 300);
        });
      <\/script>
    </body>
    </html>
  `;

  printHtmlDocument(printDocument, "El navegador bloqueo la ventana de impresion. Permite ventanas emergentes e intentalo de nuevo.");
}

function downloadTicketHtml(ticketHtml, filename = "ticket-farmapos.html") {
  if (!ticketHtml) return;
  const blob = new Blob([ticketHtml], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function openSaleTicketById(saleId) {
  const sale = state.sales.find((entry) => entry.id === saleId);
  if (!sale) return null;
  const html = buildTicketHtml(sale);
  state.lastTicketHtml = html;
  openTicket(html);
  return { sale, html };
}

function resetSaleFlow() {
  state.cart.clear();
  state.redeemedPoints = 0;
  state.selectedClientId = state.clients[0]?.id || "";

  const cashInput = document.getElementById("cashReceived");
  if (cashInput) cashInput.value = "";

  const searchInput = document.getElementById("salesSearchInput");
  if (searchInput) searchInput.value = "";

  document.querySelectorAll(".payment-btn").forEach((item) => item.classList.remove("active"));
  document.querySelector(".payment-btn")?.classList.add("active");

  renderSalesPage();
  updateChange();
}

async function finishSale() {
  if (!state.cashClosureDraft.isOpen) {
    showInfoDialog("Debes abrir caja e ingresar la base inicial antes de cobrar.", { title: "Caja cerrada", variant: "warn" });
    return;
  }

  const pricing = getCartPricing();
  const items = pricing.items;
  if (!items.length) {
    showInfoDialog("Agrega productos antes de cobrar.", { title: "Venta vacia", variant: "warn" });
    return;
  }

  const subtotal = pricing.subtotal;
  const tax = pricing.tax;
  const total = pricing.total;
  const redeemedPoints = pricing.redeemedPoints;
  const loyaltyDiscount = pricing.loyaltyDiscount;
  const paymentMethod = document.querySelector(".payment-btn.active")?.textContent?.trim() || "Efectivo";
  const cashReceived = paymentMethod === "Efectivo" ? Number(document.getElementById("cashReceived")?.value || 0) : 0;
  const change = paymentMethod === "Efectivo" ? Math.max(0, cashReceived - total) : 0;

  if (paymentMethod === "Efectivo" && cashReceived < total) {
    showInfoDialog("El valor recibido no cubre el total de la venta.", { title: "Pago insuficiente", variant: "warn" });
    return;
  }

  const client = getSelectedClient();
  const now = new Date();
  const draftSale = {
    id: crypto.randomUUID(),
    clientName: client?.name || "Cliente general",
    clientDocument: client?.document || "",
    date: now.toLocaleDateString("es-CO"),
    time: now.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }),
    paymentMethod,
    cashReceived,
    change,
    subtotal,
    tax,
    redeemedPoints,
    loyaltyDiscount,
    total,
    items
  };

  let savedSale;
  let inventoryUpdated = false;
  try {
    await withLoading(async () => {
      await decrementInventoryStockInApi(items);
      inventoryUpdated = true;
      savedSale = await registerSaleInApi(draftSale);
    }, {
      title: "Procesando venta",
      message: "Actualizando inventario y registrando la venta..."
    });
  } catch (error) {
    if (!inventoryUpdated) {
      showInfoDialog(`No se pudo actualizar el inventario en Google Sheets. ${error.message}`, { title: "Error de sincronizacion", variant: "danger" });
      return;
    }

    const fallbackSale = {
      ...draftSale,
      ticketNumber: `LOCAL-${Date.now()}`
    };
    state.sales.push(fallbackSale);
    state.lastTicketHtml = buildTicketHtml(fallbackSale);
    saveData();
    resetSaleFlow();
    renderInventory();
    openTicket(state.lastTicketHtml);
    showInfoDialog(`El stock se actualizo en Google Sheets, pero no se pudo registrar la venta remota. Se guardo una copia local temporal. ${error.message}`, { title: "Venta guardada localmente", variant: "warn" });
    return;
  }

  const matched = state.clients.find((entry) => entry.id === client?.id);
  const saleTotalForPoints = Number(savedSale?.total || total || 0);
  const earnedPoints = calculateLoyaltyPointsFromTotal(saleTotalForPoints);
  if (matched) {
    matched.purchases = Number(matched.purchases || 0) + 1;
    matched.totalSpent = Number(matched.totalSpent || 0) + saleTotalForPoints;
    matched.points = Math.max(0, Number(matched.points || 0) - redeemedPoints) + earnedPoints;
  }

  savedSale = {
    ...savedSale,
    redeemedPoints,
    loyaltyDiscount,
    earnedPoints
  };
  state.lastTicketHtml = buildTicketHtml(savedSale);
  saveData();
  resetSaleFlow();
  renderInventory();
  openTicket(state.lastTicketHtml);

  if (shouldWarnCashWithdrawal()) {
    showInfoDialog(`Las ventas en efectivo superan los ${formatCurrency(CASH_WITHDRAWAL_WARNING_LIMIT)} en el turno. Se recomienda hacer un retiro o cierre de caja.`, {
      title: "Aviso de retiro",
      variant: "warn"
    });
  }
}

function getActiveSalesFilter() {
  return document.querySelector(".soft-pill.active")?.dataset.filter || "all";
}

function bindSalesEvents() {
  document.getElementById("productGrid")?.addEventListener("click", (event) => {
    const button = event.target.closest(".add-to-cart");
    if (!button) return;
    const card = button.closest(".product-card");
    if (card) addToCart(card);
  });

  document.querySelectorAll(".soft-pill").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".soft-pill").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      renderProductGrid(button.dataset.filter, document.getElementById("salesSearchInput")?.value || "");
    });
  });

  document.getElementById("salesSearchInput")?.addEventListener("input", (event) => {
    renderProductGrid(getActiveSalesFilter(), event.target.value || "");
  });

  document.getElementById("saleClient")?.addEventListener("change", (event) => {
    state.selectedClientId = event.target.value;
    const selected = getSelectedClient();
    const availablePoints = Math.max(0, Number(selected?.points || 0));
    state.redeemedPoints = Math.min(Number(state.redeemedPoints || 0), availablePoints);
    renderSalesPage();
  });

  document.getElementById("redeemPointsInput")?.addEventListener("input", (event) => {
    state.redeemedPoints = Math.max(0, Number(event.target.value || 0));
    renderCart();
  });

  document.getElementById("salesOpeningAmount")?.addEventListener("input", (event) => {
    state.cashClosureDraft = {
      ...state.cashClosureDraft,
      openingAmount: Number(event.target.value || 0)
    };
    saveCashClosureDraft();
  });

  document.getElementById("cashReceived")?.addEventListener("input", updateChange);

  document.querySelectorAll(".payment-btn").forEach((button) => {
    button.addEventListener("click", () => {
      if (!isCashDrawerOpen()) {
        showInfoDialog("Debes abrir caja antes de seleccionar un metodo de pago.", { title: "Caja cerrada", variant: "warn" });
        return;
      }
      document.querySelectorAll(".payment-btn").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
    });
  });

  document.getElementById("clearCart")?.addEventListener("click", () => {
    if (!isCashDrawerOpen()) return;
    state.cart.clear();
    renderCart();
  });

  document.getElementById("newSaleButton")?.addEventListener("click", () => {
    resetSaleFlow();
  });

  document.getElementById("openCashDrawerTrigger")?.addEventListener("click", () => {
    openCashOpeningModal();
  });

  document.getElementById("closeCashOpeningModal")?.addEventListener("click", closeCashOpeningModal);
  document.getElementById("cashOpeningOverlay")?.addEventListener("click", closeCashOpeningModal);
  document.getElementById("cancelCashOpening")?.addEventListener("click", closeCashOpeningModal);

  document.getElementById("confirmOpenCashDrawer")?.addEventListener("click", async () => {
    const openingAmount = Number(document.getElementById("salesOpeningAmount")?.value || 0);
    if (!openingAmount || openingAmount < 0) {
      showInfoDialog("Ingresa un valor inicial valido para abrir caja.", { title: "Apertura requerida", variant: "warn" });
      return;
    }

    state.cashClosureDraft = {
      ...state.cashClosureDraft,
      isOpen: true,
      openingAmount,
      openingBase: openingAmount,
      openedAt: new Date().toISOString(),
      openingNumber: state.cashClosureDraft.openingNumber || `A-${String(state.cashClosures.length + 1).padStart(4, "0")}`
    };
    saveCashClosureDraft();
    const printButton = document.getElementById("printOpeningTicketModal");
    if (printButton) {
      printButton.hidden = false;
    }
    renderSalesPage();
    await showInfoDialog("Caja abierta correctamente. Si necesitas el comprobante, puedes imprimirlo desde este modal.", { title: "Apertura registrada", variant: "success" });
  });

  document.getElementById("printOpeningTicketModal")?.addEventListener("click", () => {
    if (!state.cashClosureDraft.isOpen) {
      showInfoDialog("Primero abre la caja para generar el comprobante de apertura.", { title: "Caja cerrada", variant: "warn" });
      return;
    }
    const opening = buildCashOpeningModel();
    openPrintableDocument(`Apertura de caja - ${opening.openingNumber}`, buildCashOpeningHtml(opening));
  });

  document.getElementById("checkoutSale")?.addEventListener("click", finishSale);
  document.getElementById("closeTicket")?.addEventListener("click", closeTicket);
  document.getElementById("ticketOverlay")?.addEventListener("click", closeTicket);
  document.getElementById("printTicket")?.addEventListener("click", printCurrentTicket);
  document.getElementById("downloadTicket")?.addEventListener("click", () => {
    if (!state.lastTicketHtml) return;
    downloadTicketHtml(state.lastTicketHtml, "ticket-farmapos.html");
  });

  document.getElementById("salesHistoryList")?.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-sale-id]");
    if (!button) return;

    if (button.classList.contains("sales-ticket-annul")) {
      annulSaleById(button.dataset.saleId);
      return;
    }

    const result = openSaleTicketById(button.dataset.saleId);
    if (!result) return;

    if (button.classList.contains("sales-ticket-view")) {
      return;
    }

    if (button.classList.contains("sales-ticket-print")) {
      printCurrentTicket();
      return;
    }

    if (button.classList.contains("sales-ticket-download")) {
      downloadTicketHtml(result.html, `${result.sale.ticketNumber}.html`);
    }
  });
}

function bindSalesHistoryEvents() {
  document.getElementById("closeTicket")?.addEventListener("click", closeTicket);
  document.getElementById("ticketOverlay")?.addEventListener("click", closeTicket);
  document.getElementById("printTicket")?.addEventListener("click", printCurrentTicket);
  document.getElementById("downloadTicket")?.addEventListener("click", () => {
    if (!state.lastTicketHtml) return;
    downloadTicketHtml(state.lastTicketHtml, "ticket-farmapos.html");
  });

  document.getElementById("salesHistoryList")?.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-sale-id]");
    if (!button) return;

    if (button.classList.contains("sales-ticket-annul")) {
      annulSaleById(button.dataset.saleId);
      return;
    }

    const result = openSaleTicketById(button.dataset.saleId);
    if (!result) return;

    if (button.classList.contains("sales-ticket-view")) return;
    if (button.classList.contains("sales-ticket-print")) {
      printCurrentTicket();
      return;
    }
    if (button.classList.contains("sales-ticket-download")) {
      downloadTicketHtml(result.html, `${result.sale.ticketNumber}.html`);
    }
  });
}

function bindClientsEvents() {
  document.getElementById("clientForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = document.getElementById("clientName").value.trim();
    const documentId = document.getElementById("clientDoc").value.trim();
    const phone = document.getElementById("clientPhone").value.trim();
    if (!name || !documentId) return;

    const newClient = normalizeClientRecord({ id: crypto.randomUUID(), name, document: documentId, phone, purchases: 0, points: 0, totalSpent: 0 });
    if (isDesktopDbEnabled()) {
      try {
        const clients = await desktopDb.saveClient(newClient);
        state.clients = Array.isArray(clients) ? clients.map(normalizeClientRecord) : [...state.clients, newClient];
      } catch (error) {
        showInfoDialog(error.message || "No fue posible guardar el cliente en MySQL.", {
          title: "Error de base de datos",
          variant: "danger"
        });
        return;
      }
    } else {
      state.clients.push(newClient);
    }

    state.selectedClientId = newClient.id;
    saveData();
    renderClients();
    event.target.reset();
  });
}

function bindSettingsEvents() {
  document.getElementById("pharmacyLogoFile")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      await showInfoDialog("El logo no debe superar 2 MB.", {
        title: "Archivo muy grande",
        variant: "warn"
      });
      event.target.value = "";
      return;
    }

    try {
      const logoUrl = await readImageFileAsDataUrl(file);
      state.pharmacyProfile = normalizePharmacyProfile({
        ...state.pharmacyProfile,
        logoUrl
      });
      applyBrandLogo();
    } catch (error) {
      await showInfoDialog(error.message || "No fue posible cargar el logo.", {
        title: "Error al cargar logo",
        variant: "danger"
      });
    }
  });

  document.getElementById("removePharmacyLogo")?.addEventListener("click", () => {
    state.pharmacyProfile = normalizePharmacyProfile({
      ...state.pharmacyProfile,
      logoUrl: ""
    });
    applyBrandLogo();
    const logoInput = document.getElementById("pharmacyLogoFile");
    if (logoInput) logoInput.value = "";
  });

  document.getElementById("pharmacyProfileForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const profile = normalizePharmacyProfile({
      name: document.getElementById("pharmacyName")?.value,
      nit: document.getElementById("pharmacyNit")?.value,
      phone: document.getElementById("pharmacyPhone")?.value,
      email: document.getElementById("pharmacyEmail")?.value,
      address: document.getElementById("pharmacyAddress")?.value,
      city: document.getElementById("pharmacyCity")?.value,
      manager: document.getElementById("pharmacyManager")?.value,
      logoUrl: state.pharmacyProfile?.logoUrl || ""
    });

    if (!profile.name) {
      showInfoDialog("Ingresa al menos el nombre comercial de la farmacia.", {
        title: "Dato requerido",
        variant: "warn"
      });
      return;
    }

    setLoadingState(true, {
      title: "Guardando configuración",
      message: isDesktopDbEnabled()
        ? "Actualizando los datos de la farmacia en MySQL/MariaDB..."
        : "Actualizando los datos de la farmacia en Google Sheets..."
    });

    let dialogMessage = "";
    let dialogOptions = null;

    try {
      await savePharmacyProfileToApi(profile);
      dialogMessage = isDesktopDbEnabled()
        ? "Los datos de la farmacia quedaron guardados correctamente en MySQL/MariaDB."
        : "Los datos de la farmacia quedaron guardados en este equipo y en la hoja enlazada.";
      dialogOptions = {
        title: "Configuración guardada",
        variant: "success"
      };
    } catch (error) {
      state.pharmacyProfile = profile;
      savePharmacyProfile();
      renderSettings();
      dialogMessage = `${error.message} Los datos quedaron guardados solo en este equipo.`;
      dialogOptions = {
        title: "Guardado parcial",
        variant: "warn"
      };
    } finally {
      setLoadingState(false);
    }

    if (dialogMessage && dialogOptions) {
      await showInfoDialog(dialogMessage, dialogOptions);
    }
  });

  document.getElementById("resetPharmacyProfile")?.addEventListener("click", async () => {
    const confirmed = await showConfirmDialog("Esto limpiara los datos de la farmacia guardados en este navegador.", {
      title: "Limpiar datos",
      confirmText: "Limpiar",
      cancelText: "Cancelar",
      variant: "warn"
    });
    if (!confirmed) return;

    state.pharmacyProfile = getDefaultPharmacyProfile();
    savePharmacyProfile();
    renderSettings();
    applyBrandLogo();
  });

  document.getElementById("printLastTicket")?.addEventListener("click", () => {
    if (!state.lastTicketHtml) {
      showInfoDialog("Aun no hay tickets generados.", { title: "Sin tickets", variant: "warn" });
      return;
    }
    showInfoDialog("Abre ventas para visualizar el ultimo ticket.", { title: "Ticket disponible", variant: "info" });
  });

  document.getElementById("exportData")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ inventory: state.inventory, clients: state.clients, sales: state.sales }, null, 2)], {
      type: "application/json;charset=utf-8"
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "farmapos-data.json";
    link.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("resetData")?.addEventListener("click", async () => {
    const confirmed = await showConfirmDialog("Esto borrara ventas, clientes e inventario guardados en este navegador. ¿Deseas continuar?", {
      title: "Limpiar cache local",
      confirmText: "Si, borrar",
      cancelText: "Cancelar",
      variant: "danger"
    });
    if (!confirmed) return;
    Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
    window.location.reload();
  });
}

async function syncInventoryFromApi() {
  if (isDesktopDbEnabled()) {
    try {
      const bootstrap = await desktopDb.bootstrap();
      applyRemoteInventoryState(Array.isArray(bootstrap?.inventory) ? bootstrap.inventory : [], new Date().toISOString());
      if (Array.isArray(bootstrap?.clients)) {
        state.clients = bootstrap.clients.map(normalizeClientRecord);
        state.selectedClientId = state.clients[0]?.id || state.selectedClientId;
        saveData();
      }
      return true;
    } catch (error) {
      state.inventorySyncMeta = {
        ...state.inventorySyncMeta,
        source: "MySQL/MariaDB",
        lastSyncAt: state.inventorySyncMeta.lastSyncAt || null,
        status: `Error de sincronizacion: ${error.message}`
      };
      saveSyncMeta(state.inventorySyncMeta);
      renderSettings();
      return false;
    }
  }

  if (!INVENTORY_API_URL) return false;

  try {
    const data = await fetchJsonWithTimeout(INVENTORY_API_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (!data?.ok || !Array.isArray(data.items)) {
      throw new Error("Respuesta inválida del Apps Script");
    }

    applyRemoteInventoryState(data.items, data.updated_at || null);
    return true;
  } catch (error) {
    state.inventorySyncMeta = {
      ...state.inventorySyncMeta,
      source: INVENTORY_API_URL,
      lastSyncAt: state.inventorySyncMeta.lastSyncAt || null,
      status: `Error de sincronización: ${error.message}`
    };
    saveSyncMeta(state.inventorySyncMeta);
    renderSettings();
    return false;
  }
}

function rerenderCurrentPage() {
  applyBrandLogo();
  const page = document.body.dataset.page;
  if (page === "dashboard") renderDashboard();
  if (page === "inventory") renderInventory();
  if (page === "clients") renderClients();
  if (page === "reports") {
    renderReports();
    bindReportsEvents();
  }
  if (page === "cash-closure") renderCashClosurePage();
  if (page === "cash-withdrawal") renderCashWithdrawalsPage();
  if (page === "settings") renderSettings();
  if (page === "sales") renderSalesPage();
  if (page === "sales-history") renderSalesHistory();
}

function initializePage() {
  const page = document.body.dataset.page;
  ensureFeedbackUi();
  renderSessionInfo();
  applyBrandLogo();
  applyRolePermissions();
  setupMobileNav();
  setupSalesWorkspace();
  if (page === "dashboard") renderDashboard();
  if (page === "inventory") {
    renderInventory();
    bindInventoryEvents();
  }
  if (page === "clients") {
    renderClients();
    bindClientsEvents();
  }
  if (page === "reports") {
    renderReports();
    bindReportsEvents();
  }
  if (page === "cash-closure") {
    renderCashClosurePage();
    bindCashClosureEvents();
  }
  if (page === "cash-withdrawal") {
    renderCashWithdrawalsPage();
    bindCashWithdrawalEvents();
  }
  if (page === "settings") {
    renderSettings();
    bindSettingsEvents();
  }
  if (page === "sales") {
    renderSalesPage();
    bindSalesEvents();
  }
  if (page === "sales-history") {
    renderSalesHistory();
    bindSalesHistoryEvents();
  }
}

function getCurrentWithdrawableCashAmount() {
  return Math.max(0, getCurrentCashSalesExposureAmount());
}

function getCashDrawerStatusLabel() {
  if (!state.cashClosureDraft.isOpen) return "Caja cerrada";
  const salesNet = getCurrentWithdrawableCashAmount();
  const openingAmount = Number(state.cashClosureDraft.openingBase || state.cashClosureDraft.openingAmount || 0);
  const openedAt = state.cashClosureDraft.openedAt ? formatSessionDateTime(state.cashClosureDraft.openedAt) : "--";
  return `Ventas netas ${formatCurrency(salesNet)} | Base ${formatCurrency(openingAmount)} | ${openedAt}`;
}

initializePage();
syncDesktopBootstrapState().then((synced) => {
  if (synced) return;
  syncInventoryFromApi();
  syncSalesFromApi();
  syncPharmacyProfileFromApi();
  syncCashWithdrawalsFromApi();
  syncCashClosuresFromApi();
});







