const state = {
  walletId: null,
  address: null,
  wif: null,
  showWif: false,
  rpcEnabled: false,
};

const elements = {
  networkStatus: document.getElementById("networkStatus"),
  rpcStatus: document.getElementById("rpcStatus"),
  feeStatus: document.getElementById("feeStatus"),
  walletAddress: document.getElementById("walletAddress"),
  walletWif: document.getElementById("walletWif"),
  walletBalance: document.getElementById("walletBalance"),
  walletUtxos: document.getElementById("walletUtxos"),
  resultLog: document.getElementById("resultLog"),
  createWalletBtn: document.getElementById("createWalletBtn"),
  importWalletBtn: document.getElementById("importWalletBtn"),
  importWif: document.getElementById("importWif"),
  toggleWifBtn: document.getElementById("toggleWifBtn"),
  forgetWalletBtn: document.getElementById("forgetWalletBtn"),
  syncWalletBtn: document.getElementById("syncWalletBtn"),
  simulateAmount: document.getElementById("simulateAmount"),
  simulateFundsBtn: document.getElementById("simulateFundsBtn"),
  clearSimulatedBtn: document.getElementById("clearSimulatedBtn"),
  prc20Form: document.getElementById("prc20Form"),
  prc20Op: document.getElementById("prc20Op"),
  prc20Tick: document.getElementById("prc20Tick"),
  prc20Max: document.getElementById("prc20Max"),
  prc20Limit: document.getElementById("prc20Limit"),
  prc20Amount: document.getElementById("prc20Amount"),
  prc20Address: document.getElementById("prc20Address"),
  prc20Repeat: document.getElementById("prc20Repeat"),
  prc20Simulate: document.getElementById("prc20Simulate"),
  prc20MaxLabel: document.getElementById("prc20MaxLabel"),
  prc20LimitLabel: document.getElementById("prc20LimitLabel"),
  prc20AmountLabel: document.getElementById("prc20AmountLabel"),
  fileMintForm: document.getElementById("fileMintForm"),
  fileInput: document.getElementById("fileInput"),
  fileName: document.getElementById("fileName"),
  fileDescription: document.getElementById("fileDescription"),
  fileTags: document.getElementById("fileTags"),
  fileAddress: document.getElementById("fileAddress"),
  fileSimulate: document.getElementById("fileSimulate"),
};

function logResult(message, isError = false) {
  const timestamp = new Date().toLocaleTimeString();
  const prefix = isError ? "[error]" : "[ok]";
  elements.resultLog.textContent = `${timestamp} ${prefix}\n${message}`;
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.error || "Request failed";
    throw new Error(message);
  }
  return data;
}

function saveWallet() {
  if (!state.wif || !state.address) {
    return;
  }
  localStorage.setItem("pepeWallet", JSON.stringify({ wif: state.wif, address: state.address }));
}

function clearSavedWallet() {
  localStorage.removeItem("pepeWallet");
}

function updateWalletUI(summary) {
  elements.walletAddress.textContent = state.address || "Not connected";
  elements.walletWif.textContent = state.showWif && state.wif ? state.wif : "Hidden";

  if (summary) {
    elements.walletBalance.textContent = `${summary.balancePepe} PEPE`;
    elements.walletUtxos.textContent = `${summary.utxoCount} UTXOs`;
  }
}

function setWalletState(walletId, address, wif) {
  state.walletId = walletId;
  state.address = address;
  state.wif = wif || state.wif;
  updateWalletUI();
}

async function loadStatus() {
  try {
    const status = await fetchJson("/api/status");
    elements.networkStatus.textContent = `Network: ${status.network}`;
    elements.rpcStatus.textContent = `RPC: ${status.rpcEnabled ? "enabled" : "disabled"}`;
    elements.feeStatus.textContent = `Fee: ${status.feePerKb} sat/KB`;
    state.rpcEnabled = status.rpcEnabled;
  } catch (error) {
    logResult(error.message, true);
  }
}

async function createWallet() {
  const data = await fetchJson("/api/wallet/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  setWalletState(data.walletId, data.address, data.privkey);
  saveWallet();
  updateWalletUI(data.summary);
  logResult("Wallet created.");
}

async function importWallet(wif) {
  const data = await fetchJson("/api/wallet/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wif }),
  });
  setWalletState(data.walletId, data.address, wif);
  saveWallet();
  updateWalletUI(data.summary);
  logResult("Wallet imported.");
}

async function syncWallet() {
  ensureWallet();
  const data = await fetchJson("/api/wallet/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ walletId: state.walletId }),
  });
  updateWalletUI(data);
  logResult("Wallet synced.");
}

async function simulateFunds() {
  ensureWallet();
  const amountPepe = elements.simulateAmount.value;
  const data = await fetchJson("/api/wallet/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ walletId: state.walletId, amountPepe }),
  });
  updateWalletUI(data);
  logResult(`Simulated ${amountPepe} PEPE.`);
}

async function clearSimulatedFunds() {
  ensureWallet();
  const data = await fetchJson("/api/wallet/clear-simulated", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ walletId: state.walletId }),
  });
  updateWalletUI(data);
  logResult("Cleared simulated funds.");
}

function ensureWallet() {
  if (!state.walletId) {
    throw new Error("Create or import a wallet first.");
  }
}

function updatePrc20Fields() {
  const op = elements.prc20Op.value;
  const isDeploy = op === "deploy";
  elements.prc20MaxLabel.classList.toggle("hidden", !isDeploy);
  elements.prc20LimitLabel.classList.toggle("hidden", !isDeploy);
  elements.prc20AmountLabel.classList.toggle("hidden", isDeploy);
}

async function submitPrc20(event) {
  event.preventDefault();
  ensureWallet();

  const payload = {
    walletId: state.walletId,
    op: elements.prc20Op.value,
    tick: elements.prc20Tick.value,
    max: elements.prc20Max.value,
    lim: elements.prc20Limit.value,
    amt: elements.prc20Amount.value,
    repeat: elements.prc20Repeat.value || 1,
    address: elements.prc20Address.value || state.address,
    simulate: elements.prc20Simulate.checked,
  };

  const result = await fetchJson("/api/inscribe/prc20", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (result.wallet) {
    updateWalletUI(result.wallet);
  }

  logResult(JSON.stringify(result, null, 2));
}

async function submitFileMint(event) {
  event.preventDefault();
  ensureWallet();

  const file = elements.fileInput.files[0];
  if (!file) {
    throw new Error("Select a file to inscribe.");
  }

  const formData = new FormData();
  formData.append("walletId", state.walletId);
  formData.append("file", file);
  formData.append("name", elements.fileName.value);
  formData.append("description", elements.fileDescription.value);
  formData.append("tags", elements.fileTags.value);
  formData.append("address", elements.fileAddress.value || state.address);
  formData.append("simulate", elements.fileSimulate.checked ? "true" : "");

  const response = await fetch("/api/inscribe/file", {
    method: "POST",
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "File mint failed");
  }

  if (data.wallet) {
    updateWalletUI(data.wallet);
  }

  logResult(JSON.stringify(data, null, 2));
}

function hydrateFromStorage() {
  const saved = localStorage.getItem("pepeWallet");
  if (!saved) {
    return;
  }
  try {
    const wallet = JSON.parse(saved);
    if (wallet && wallet.wif) {
      importWallet(wallet.wif).catch((error) => logResult(error.message, true));
    }
  } catch (error) {
    clearSavedWallet();
  }
}

elements.createWalletBtn.addEventListener("click", () => {
  createWallet().catch((error) => logResult(error.message, true));
});

elements.importWalletBtn.addEventListener("click", () => {
  const wif = elements.importWif.value.trim();
  if (!wif) {
    logResult("Enter a WIF private key to import.", true);
    return;
  }
  importWallet(wif).catch((error) => logResult(error.message, true));
});

elements.toggleWifBtn.addEventListener("click", () => {
  state.showWif = !state.showWif;
  updateWalletUI();
});

elements.forgetWalletBtn.addEventListener("click", () => {
  state.walletId = null;
  state.address = null;
  state.wif = null;
  state.showWif = false;
  clearSavedWallet();
  updateWalletUI();
  logResult("Wallet cleared.");
});

elements.syncWalletBtn.addEventListener("click", () => {
  syncWallet().catch((error) => logResult(error.message, true));
});

elements.simulateFundsBtn.addEventListener("click", () => {
  simulateFunds().catch((error) => logResult(error.message, true));
});

elements.clearSimulatedBtn.addEventListener("click", () => {
  clearSimulatedFunds().catch((error) => logResult(error.message, true));
});

elements.prc20Op.addEventListener("change", updatePrc20Fields);
elements.prc20Form.addEventListener("submit", (event) => {
  submitPrc20(event).catch((error) => logResult(error.message, true));
});

elements.fileMintForm.addEventListener("submit", (event) => {
  submitFileMint(event).catch((error) => logResult(error.message, true));
});

updatePrc20Fields();
loadStatus();
hydrateFromStorage();
