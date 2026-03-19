const SESSION_STORAGE_KEY = "farmapos_session";
const INVENTORY_API_URL = "https://script.google.com/macros/s/AKfycbxWdJZjkGGQpcBiQVzanH18tWcfbN2ptQMHFDt-PI6V5fSFo78Qq0BXznFIjVQR2uFB/exec";

const TEMP_AUTH_USERS = [
  { username: "admin", password: "1234", name: "Administrador Farma POS", role: "admin" },
  { username: "cajero", password: "1234", name: "Cajero Farma POS", role: "cashier" }
];

function ensureAuthFeedbackUi() {
  if (document.getElementById("appFeedbackModal")) return;

  const shell = document.createElement("div");
  shell.innerHTML = `
    <div class="app-feedback-modal" id="appFeedbackModal" hidden>
      <div class="app-feedback-backdrop"></div>
      <div class="app-feedback-card" role="dialog" aria-modal="true" aria-labelledby="appFeedbackTitle">
        <div class="app-feedback-icon is-success" id="appFeedbackIcon">
          <i class="bi bi-check2-circle"></i>
        </div>
        <div class="app-feedback-copy">
          <h3 id="appFeedbackTitle">Acceso correcto</h3>
          <p id="appFeedbackMessage"></p>
        </div>
        <div class="app-feedback-actions">
          <button type="button" class="btn btn-brand" id="appFeedbackConfirm">Continuar</button>
        </div>
      </div>
    </div>
    <div class="app-loading-overlay" id="appLoadingOverlay" hidden>
      <div class="app-loading-card" role="status" aria-live="polite">
        <div class="app-loading-spinner"></div>
        <strong id="appLoadingTitle">Validando acceso</strong>
        <span id="appLoadingMessage">Consultando usuario en linea...</span>
      </div>
    </div>
  `;

  document.body.append(...shell.children);
  document.getElementById("appFeedbackConfirm")?.addEventListener("click", () => {
    const modal = document.getElementById("appFeedbackModal");
    if (modal) modal.hidden = true;
  });
}

function getStoredSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || "null");
  } catch {
    return null;
  }
}

function normalizeLoginValue(value) {
  return String(value || "").trim().toLowerCase();
}

function authenticateLocally(username, password) {
  const normalizedUsername = normalizeLoginValue(username);
  return TEMP_AUTH_USERS.find((user) => normalizeLoginValue(user.username) === normalizedUsername && user.password === String(password || "").trim()) || null;
}

async function authenticateWithApi(username, password) {
  const response = await fetch(INVENTORY_API_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify({
      action: "authenticate_user",
      username,
      password
    })
  });

  const data = await response.json();
  if (!data?.ok || !data.user) {
    throw new Error(data?.error || "No fue posible validar el usuario.");
  }

  return {
    username: String(data.user.username || username).trim(),
    name: String(data.user.name || username).trim(),
    role: String(data.user.role || "user").trim().toLowerCase()
  };
}

function saveSession(user) {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    user: user.name,
    username: user.username,
    role: user.role,
    loginAt: new Date().toISOString()
  }));
}

function showLoginError(message) {
  const errorBox = document.getElementById("loginError");
  if (!errorBox) return;
  errorBox.hidden = !message;
  errorBox.textContent = message || "";
}

function setAuthLoadingState(active, title = "Validando acceso", message = "Consultando usuario en linea...") {
  ensureAuthFeedbackUi();
  const overlay = document.getElementById("appLoadingOverlay");
  const titleNode = document.getElementById("appLoadingTitle");
  const messageNode = document.getElementById("appLoadingMessage");
  if (!overlay || !titleNode || !messageNode) return;

  titleNode.textContent = title;
  messageNode.textContent = message;
  overlay.hidden = !active;
}

async function showLoginSuccess(user) {
  ensureAuthFeedbackUi();
  const modal = document.getElementById("appFeedbackModal");
  const titleNode = document.getElementById("appFeedbackTitle");
  const messageNode = document.getElementById("appFeedbackMessage");
  const iconNode = document.getElementById("appFeedbackIcon");
  if (!modal || !titleNode || !messageNode || !iconNode) return;

  titleNode.textContent = "Inicio exitoso";
  messageNode.textContent = `Bienvenido, ${user.name}. Estamos preparando tu dashboard.`;
  iconNode.className = "app-feedback-icon is-success";
  iconNode.innerHTML = '<i class="bi bi-check2-circle"></i>';
  modal.hidden = false;

  await new Promise((resolve) => window.setTimeout(resolve, 900));
  modal.hidden = true;
}

function setSubmitting(isSubmitting) {
  const submitButton = document.querySelector('#loginForm button[type="submit"]');
  if (!submitButton) return;
  submitButton.disabled = isSubmitting;
  submitButton.textContent = isSubmitting ? "Validando..." : "Entrar al sistema";
}

function setupLoginPage() {
  ensureAuthFeedbackUi();
  const existingSession = getStoredSession();
  if (existingSession?.user) {
    window.location.href = "dashboard.html";
    return;
  }

  const form = document.getElementById("loginForm");
  const passwordInput = document.getElementById("loginPassword");
  const togglePassword = document.getElementById("togglePassword");

  togglePassword?.addEventListener("click", () => {
    if (!passwordInput) return;
    const isPassword = passwordInput.type === "password";
    passwordInput.type = isPassword ? "text" : "password";
    togglePassword.innerHTML = `<i class="bi bi-${isPassword ? "eye-slash" : "eye"}"></i>`;
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    showLoginError("");
    setSubmitting(true);
    setAuthLoadingState(true);

    const username = document.getElementById("loginUsername")?.value || "";
    const password = passwordInput?.value || "";

    try {
      let user;
      try {
        user = await authenticateWithApi(username, password);
      } catch (apiError) {
        user = authenticateLocally(username, password);
        if (!user) throw apiError;
      }

      saveSession(user);
      setAuthLoadingState(false);
      await showLoginSuccess(user);
      window.location.href = "dashboard.html";
    } catch (error) {
      showLoginError(error.message || "No fue posible iniciar sesion.");
    } finally {
      setAuthLoadingState(false);
      setSubmitting(false);
    }
  });
}

setupLoginPage();
