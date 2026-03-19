const STORAGE_KEYS = {
  inventory: "farmapos_inventory",
  clients: "farmapos_clients",
  sales: "farmapos_sales",
  lastTicket: "farmapos_last_ticket",
  session: "farmapos_session",
  inventorySyncMeta: "farmapos_inventory_sync_meta",
  cashClosures: "farmapos_cash_closures",
  cashClosureDraft: "farmapos_cash_closure_draft",
  pharmacyProfile: "farmapos_pharmacy_profile"
};

const TAX_RATE = 0.19;
const INVENTORY_API_URL = "https://script.google.com/macros/s/AKfycbxWdJZjkGGQpcBiQVzanH18tWcfbN2ptQMHFDt-PI6V5fSFo78Qq0BXznFIjVQR2uFB/exec";
const uiFeedbackState = {
  dialogResolver: null,
  loadingCount: 0
};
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

function getDefaultPharmacyProfile() {
  return {
    name: "",
    nit: "",
    phone: "",
    email: "",
    address: "",
    city: "",
    manager: ""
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
    manager: String(profile?.manager || base.manager).trim()
  };
}

function savePharmacyProfile() {
  localStorage.setItem(STORAGE_KEYS.pharmacyProfile, JSON.stringify(state.pharmacyProfile));
}

function getTicketPharmacyProfile() {
  const profile = normalizePharmacyProfile(state.pharmacyProfile);
  return {
    name: profile.name || "Farma POS",
    nit: profile.nit || "NIT no configurado",
    phone: profile.phone || "",
    email: profile.email || "",
    address: profile.address || "",
    city: profile.city || ""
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

const initialClients = [
  { id: crypto.randomUUID(), name: "Cliente general", document: "222222222", phone: "", purchases: 0 },
  { id: crypto.randomUUID(), name: "María Gómez", document: "10203040", phone: "3001234567", purchases: 2 }
];

const state = {
  inventory: loadData(STORAGE_KEYS.inventory, initialInventory),
  clients: loadData(STORAGE_KEYS.clients, initialClients),
  sales: loadData(STORAGE_KEYS.sales, []),
  cashClosures: loadData(STORAGE_KEYS.cashClosures, []),
  cashClosureDraft: loadData(STORAGE_KEYS.cashClosureDraft, {
    openingAmount: 0,
    countedCash: 0,
    expenses: 0,
    observations: ""
  }),
  lastTicketHtml: localStorage.getItem(STORAGE_KEYS.lastTicket) || "",
  cart: new Map(),
  selectedClientId: "",
  reportPeriod: "day",
  inventorySyncMeta: loadSyncMeta(),
  pharmacyProfile: normalizePharmacyProfile(loadData(STORAGE_KEYS.pharmacyProfile, getDefaultPharmacyProfile())),
  expirationModalShown: false
};

state.selectedClientId = state.clients[0]?.id || "";
state.cashClosures = Array.isArray(state.cashClosures) ? state.cashClosures.map(normalizeCashClosureRecord) : [];

const sessionState = loadData(STORAGE_KEYS.session, null);

if (!sessionState?.user) {
  window.location.href = "pos.html";
  throw new Error("Sesión no iniciada.");
}

function getSelectedClient() {
  return state.clients.find((client) => client.id === state.selectedClientId) || state.clients[0] || null;
}

function formatSessionDateTime(iso) {
  if (!iso) return "--";
  const date = new Date(iso);
  return `${date.toLocaleDateString("es-CO")} ${date.toLocaleTimeString("es-CO", {
    hour: "2-digit",
    minute: "2-digit"
  })}`;
}

function renderSessionInfo() {
  document.querySelectorAll("#sessionUser").forEach((element) => {
    element.textContent = sessionState.user;
  });
  document.querySelectorAll("#sessionLoginAt").forEach((element) => {
    element.textContent = formatSessionDateTime(sessionState.loginAt);
  });
  document.getElementById("logoutButton")?.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEYS.session);
    window.location.href = "pos.html";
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
  const todaySales = state.sales.filter((sale) => normalizeInputDateValue(sale.date) === today);
  const cashSales = todaySales.filter((sale) => sale.paymentMethod === "Efectivo").reduce((sum, sale) => sum + sale.total, 0);
  const cardSales = todaySales.filter((sale) => sale.paymentMethod === "Tarjeta").reduce((sum, sale) => sum + sale.total, 0);
  const transferSales = todaySales.filter((sale) => sale.paymentMethod === "Transferencia").reduce((sum, sale) => sum + sale.total, 0);
  const totalSales = todaySales.reduce((sum, sale) => sum + sale.total, 0);
  const units = todaySales.reduce((sum, sale) => sum + sale.items.reduce((acc, item) => acc + item.quantity, 0), 0);
  const openingAmount = Number(state.cashClosureDraft.openingAmount || 0);
  const countedCash = Number(state.cashClosureDraft.countedCash || 0);
  const expenses = Number(state.cashClosureDraft.expenses || 0);
  const expectedDrawer = openingAmount + cashSales - expenses;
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
    expenses,
    cashSales,
    cardSales,
    transferSales,
    expectedDrawer,
    difference,
    observations: String(state.cashClosureDraft.observations || "").trim()
  };
}

function buildCashClosureHtml(closure) {
  const detailRows = closure.sales.length
    ? closure.sales.map((sale) => `
        <tr>
          <td>${escapeHtml(sale.ticketNumber)}</td>
          <td>${escapeHtml(sale.time || "--")}</td>
          <td>${escapeHtml(sale.clientName)}</td>
          <td>${escapeHtml(sale.paymentMethod)}</td>
          <td>${formatCurrency(sale.total)}</td>
        </tr>
      `).join("")
    : `<tr><td colspan="5">No hubo ventas registradas en este corte.</td></tr>`;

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
        <div class="report-breakdown-row"><span>Gastos / retiros</span><strong>${formatCurrency(closure.expenses)}</strong></div>
        <div class="report-breakdown-row"><span>Efectivo contado</span><strong>${formatCurrency(closure.countedCash)}</strong></div>
      </section>

      <section class="cash-closure-table-wrap">
        <div class="cash-closure-section-title">Detalle del dia</div>
        <table class="cash-closure-table">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Hora</th>
              <th>Cliente</th>
              <th>Pago</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>${detailRows}</tbody>
        </table>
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
  saveCashClosureData();
  return next;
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

function openPrintableDocument(title, bodyHtml) {
  const printWindow = window.open("", "_blank", "width=900,height=900");
  if (!printWindow) {
    showInfoDialog("El navegador bloqueo la ventana de impresion.", { title: "Impresion bloqueada", variant: "warn" });
    return;
  }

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
        .sales-report-summary, .cash-closure-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
        .sales-report-summary article, .sales-report-breakdown, .cash-closure-summary article, .cash-closure-breakdown, .cash-closure-notes { padding: 14px; border-radius: 16px; background: var(--soft); }
        .sales-report-summary span, .sales-report-breakdown span, .cash-closure-summary span { display: block; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
        .sales-report-summary strong, .cash-closure-summary strong { display: block; margin-top: 6px; font-size: 20px; }
        .sales-report-summary small { color: var(--muted); }
        .sales-report-section-title, .cash-closure-section-title { margin-bottom: 10px; font-weight: 800; }
        .report-breakdown-row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--border); }
        .report-breakdown-row:last-child { border-bottom: 0; padding-bottom: 0; }
        .sales-report-table-wrap, .cash-closure-table-wrap { overflow: hidden; border: 1px solid var(--border); border-radius: 18px; }
        .sales-report-table-wrap .sales-report-section-title { padding: 14px 16px 0; }
        .sales-report-table, .cash-closure-table { width: 100%; border-collapse: collapse; }
        .sales-report-table th, .sales-report-table td, .cash-closure-table th, .cash-closure-table td { padding: 12px 16px; border-bottom: 1px solid var(--border); text-align: left; font-size: 14px; }
        .sales-report-table th, .cash-closure-table th { background: var(--soft); font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
        .sales-report-table tbody tr:last-child td, .cash-closure-table tbody tr:last-child td { border-bottom: 0; }
        @media print {
          body { padding: 0; background: #fff; }
          .report-print-shell { max-width: none; }
          .sales-report-sheet, .cash-closure-sheet { border: 0; border-radius: 0; padding: 0; }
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

  printWindow.document.open();
  printWindow.document.write(documentHtml);
  printWindow.document.close();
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
  const model = buildCashClosureModel();
  setText("closureDateLabel", model.label);
  setText("closureSalesValue", formatCurrency(model.totalSales));
  setText("closureTransactionsValue", String(model.transactions));
  setText("closureExpectedValue", formatCurrency(model.expectedDrawer));
  setText("closureDifferenceValue", formatCurrency(model.difference));
  setText("closureCashSales", formatCurrency(model.cashSales));
  setText("closureCardSales", formatCurrency(model.cardSales));
  setText("closureTransferSales", formatCurrency(model.transferSales));
  setText("closureUnitsValue", String(model.units));

  const openingInput = document.getElementById("closureOpeningAmount");
  const countedInput = document.getElementById("closureCountedCash");
  const expensesInput = document.getElementById("closureExpenses");
  const notesInput = document.getElementById("closureObservations");
  if (openingInput) openingInput.value = String(model.openingAmount || 0);
  if (countedInput) countedInput.value = String(model.countedCash || 0);
  if (expensesInput) expensesInput.value = String(model.expenses || 0);
  if (notesInput) notesInput.value = model.observations || "";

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
          </article>
        `).join("")
      : `<div class="empty-state compact-empty"><p>Aun no hay cierres guardados.</p></div>`;
  }
}

function bindCashClosureEvents() {
  const syncDraft = () => {
    state.cashClosureDraft = {
      openingAmount: Number(document.getElementById("closureOpeningAmount")?.value || 0),
      countedCash: Number(document.getElementById("closureCountedCash")?.value || 0),
      expenses: Number(document.getElementById("closureExpenses")?.value || 0),
      observations: String(document.getElementById("closureObservations")?.value || "").trim()
    };
    saveCashClosureDraft();
    renderCashClosurePage();
  };

  ["closureOpeningAmount", "closureCountedCash", "closureExpenses", "closureObservations"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", syncDraft);
  });

  document.getElementById("saveCashClosure")?.addEventListener("click", () => {
    const closure = persistCashClosure();
    showInfoDialog(`Cierre ${closure.closureNumber} guardado correctamente.`, { title: "Cierre guardado", variant: "success" });
    renderCashClosurePage();
  });

  document.getElementById("printCashClosure")?.addEventListener("click", () => {
    const closure = buildCashClosureModel();
    openPrintableDocument(`Cierre de caja - ${closure.label}`, buildCashClosureHtml(closure));
  });

  document.getElementById("downloadCashClosure")?.addEventListener("click", () => {
    const closure = buildCashClosureModel();
    downloadTicketHtml(buildCashClosureHtml(closure), `cierre-caja-${closure.date}.html`);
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
    source: INVENTORY_API_URL,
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
  return {
    id: String(record?.id || crypto.randomUUID()).trim(),
    date: normalizeInputDateValue(record?.date || new Date()),
    createdAt: String(record?.createdAt || new Date().toISOString()).trim(),
    user: String(record?.user || sessionState.user || "Administrador Farma POS").trim(),
    openingAmount: Number(record?.openingAmount || 0),
    cashSales: Number(record?.cashSales || 0),
    cardSales: Number(record?.cardSales || 0),
    transferSales: Number(record?.transferSales || 0),
    expenses: Number(record?.expenses || 0),
    countedCash: Number(record?.countedCash || 0),
    expectedDrawer: Number(record?.expectedDrawer || 0),
    difference: Number(record?.difference || 0),
    transactions: Number(record?.transactions || 0),
    totalSales: Number(record?.totalSales || 0),
    observations: String(record?.observations || "").trim(),
    closureNumber: String(record?.closureNumber || `C-${String(index + 1).padStart(4, "0")}`).trim()
  };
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
  state.sales = Array.isArray(sales) ? sales.map(normalizeSaleRecord) : [];
  saveSalesData();
  rerenderCurrentPage();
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
        <span>${escapeHtml(client.phone || "Sin teléfono")} · ${client.purchases || 0} compras</span>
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

  const summaryParts = [profile.name, profile.city, profile.phone].filter(Boolean);
  setText("pharmacyProfileSummary", summaryParts.length ? summaryParts.join(" · ") : "Sin datos registrados todavía.");
  setText("settingsPaymentMethod", "Efectivo");
  const activeSales = getActiveSales();
  setText("settingsLastTicket", activeSales.length ? activeSales[activeSales.length - 1].ticketNumber : "Sin ventas");
  setText("inventorySourceUrl", INVENTORY_API_URL);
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
  renderProductGrid(getActiveSalesFilter(), document.getElementById("salesSearchInput")?.value || "");
  renderCart();
  renderSalesHistory();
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

  const items = Array.from(state.cart.values());
  cartList.innerHTML = "";

  if (!items.length) {
    if (emptyCart) cartList.appendChild(emptyCart);
    setText("subtotalValue", formatCurrency(0));
    setText("taxValue", formatCurrency(0));
    setText("totalValue", formatCurrency(0));
    setText("changeValue", formatCurrency(0));
    return;
  }

  let subtotal = 0;
  items.forEach((item) => {
    subtotal += item.price * item.quantity;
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

  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + tax;
  setText("subtotalValue", formatCurrency(subtotal));
  setText("taxValue", formatCurrency(tax));
  setText("totalValue", formatCurrency(total));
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

function buildTicketHtml(sale) {
  const pharmacy = getTicketPharmacyProfile();
  const pharmacyLocation = [pharmacy.address, pharmacy.city].filter(Boolean).join(" · ");
  const pharmacyContact = [pharmacy.phone, pharmacy.email].filter(Boolean).join(" · ");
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
      <header class="ticket-brand">
        <div class="ticket-brand-mark">FP</div>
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
        <div class="ticket-row ticket-total"><span>Total</span><strong>${formatCurrency(sale.total)}</strong></div>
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

  const printWindow = window.open("", "_blank", "width=420,height=760");
  if (!printWindow) {
    showInfoDialog("El navegador bloqueo la ventana de impresion. Permite ventanas emergentes e intentalo de nuevo.", { title: "Impresion bloqueada", variant: "warn" });
    return;
  }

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
          width: 320px;
          padding: 16px;
          border: 1px dashed var(--border);
          border-radius: 16px;
          background: #fff;
          font-size: 12px;
        }
        .ticket-receipt { display: grid; gap: 12px; }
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
          border-radius: 16px;
          color: #fff;
          background: linear-gradient(135deg, #132c43, var(--primary));
          font-family: sans-serif;
          font-weight: 800;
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

  printWindow.document.open();
  printWindow.document.write(printDocument);
  printWindow.document.close();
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

async function finishSale() {
  const items = Array.from(state.cart.values());
  if (!items.length) {
    showInfoDialog("Agrega productos antes de cobrar.", { title: "Venta vacia", variant: "warn" });
    return;
  }

  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const tax = Math.round(subtotal * TAX_RATE);
  const total = subtotal + tax;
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
    state.cart.clear();
    saveData();
    renderSalesPage();
    renderInventory();
    openTicket(state.lastTicketHtml);
    showInfoDialog(`El stock se actualizo en Google Sheets, pero no se pudo registrar la venta remota. Se guardo una copia local temporal. ${error.message}`, { title: "Venta guardada localmente", variant: "warn" });
    return;
  }

  const matched = state.clients.find((entry) => entry.id === client?.id);
  if (matched) matched.purchases = (matched.purchases || 0) + 1;

  state.lastTicketHtml = buildTicketHtml(savedSale);
  state.cart.clear();
  saveData();
  renderSalesPage();
  renderInventory();
  openTicket(state.lastTicketHtml);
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
    renderSalesPage();
  });

  document.getElementById("cashReceived")?.addEventListener("input", updateChange);

  document.querySelectorAll(".payment-btn").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".payment-btn").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
    });
  });

  document.getElementById("clearCart")?.addEventListener("click", () => {
    state.cart.clear();
    renderCart();
  });

  document.getElementById("newSaleButton")?.addEventListener("click", () => {
    state.cart.clear();
    const cash = document.getElementById("cashReceived");
    if (cash) cash.value = "";
    renderCart();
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
  document.getElementById("clientForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = document.getElementById("clientName").value.trim();
    const documentId = document.getElementById("clientDoc").value.trim();
    const phone = document.getElementById("clientPhone").value.trim();
    if (!name || !documentId) return;

    const newClient = { id: crypto.randomUUID(), name, document: documentId, phone, purchases: 0 };
    state.clients.push(newClient);
    state.selectedClientId = newClient.id;
    saveData();
    renderClients();
    event.target.reset();
  });
}

function bindSettingsEvents() {
  document.getElementById("pharmacyProfileForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const profile = normalizePharmacyProfile({
      name: document.getElementById("pharmacyName")?.value,
      nit: document.getElementById("pharmacyNit")?.value,
      phone: document.getElementById("pharmacyPhone")?.value,
      email: document.getElementById("pharmacyEmail")?.value,
      address: document.getElementById("pharmacyAddress")?.value,
      city: document.getElementById("pharmacyCity")?.value,
      manager: document.getElementById("pharmacyManager")?.value
    });

    if (!profile.name) {
      showInfoDialog("Ingresa al menos el nombre comercial de la farmacia.", {
        title: "Dato requerido",
        variant: "warn"
      });
      return;
    }

    state.pharmacyProfile = profile;
    savePharmacyProfile();
    renderSettings();
    await showInfoDialog("Los datos de la farmacia quedaron guardados en este equipo.", {
      title: "Configuración guardada",
      variant: "success"
    });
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
      title: "Restablecer datos locales",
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
  const page = document.body.dataset.page;
  if (page === "dashboard") renderDashboard();
  if (page === "inventory") renderInventory();
  if (page === "clients") renderClients();
  if (page === "reports") {
    renderReports();
    bindReportsEvents();
  }
  if (page === "cash-closure") renderCashClosurePage();
  if (page === "settings") renderSettings();
  if (page === "sales") renderSalesPage();
  if (page === "sales-history") renderSalesHistory();
}

function initializePage() {
  const page = document.body.dataset.page;
  ensureFeedbackUi();
  setupMobileNav();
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
  renderSessionInfo();
}

initializePage();
syncInventoryFromApi();
syncSalesFromApi();
