// Initialize bitcore-lib
// const bitcore = require('bitcore-lib-pepe'); // Removed, using global
const bitcore = window.bitcore;
const Buffer = bitcore.deps.Buffer;

// DOM Elements
const noWalletDiv = document.getElementById('no-wallet');
const walletInfoDiv = document.getElementById('wallet-info');
const createWalletBtn = document.getElementById('create-wallet-btn');
const importWalletBtn = document.getElementById('import-wallet-btn');
const importForm = document.getElementById('import-form');
const importWifInput = document.getElementById('import-wif');
const confirmImportBtn = document.getElementById('confirm-import-btn');
const walletAddressSpan = document.getElementById('wallet-address');
const walletBalanceSpan = document.getElementById('wallet-balance');
const walletWifSpan = document.getElementById('wallet-wif');
const refreshBalanceBtn = document.getElementById('refresh-balance-btn');
const toggleWifBtn = document.getElementById('toggle-wif-btn');
const logoutBtn = document.getElementById('logout-btn');
const copyBtns = document.querySelectorAll('.copy-btn');

// State
let currentWallet = null;

// Initialization
function init() {
    loadWallet();
    setupEventListeners();
}

function loadWallet() {
    const savedWallet = localStorage.getItem('pepe_wallet');
    if (savedWallet) {
        try {
            const walletData = JSON.parse(savedWallet);
            // Reconstruct wallet from WIF
            const privateKey = new bitcore.PrivateKey(walletData.wif);
            currentWallet = {
                privateKey: privateKey,
                address: privateKey.toAddress().toString(),
                wif: privateKey.toWIF()
            };
            showWalletInfo();
            fetchBalance();
        } catch (e) {
            console.error("Failed to load wallet", e);
            logout();
        }
    } else {
        showNoWallet();
    }
}

function createWallet() {
    const privateKey = new bitcore.PrivateKey();
    currentWallet = {
        privateKey: privateKey,
        address: privateKey.toAddress().toString(),
        wif: privateKey.toWIF()
    };
    saveWallet();
    showWalletInfo();
    fetchBalance();
}

function importWallet(wif) {
    try {
        const privateKey = new bitcore.PrivateKey(wif);
        currentWallet = {
            privateKey: privateKey,
            address: privateKey.toAddress().toString(),
            wif: privateKey.toWIF()
        };
        saveWallet();
        showWalletInfo();
        fetchBalance();
        importForm.classList.add('hidden');
        importWifInput.value = '';
    } catch (e) {
        alert("Invalid Private Key (WIF)");
    }
}

function saveWallet() {
    if (currentWallet) {
        localStorage.setItem('pepe_wallet', JSON.stringify({
            wif: currentWallet.wif,
            address: currentWallet.address
        }));
    }
}

function logout() {
    localStorage.removeItem('pepe_wallet');
    currentWallet = null;
    showNoWallet();
}

function showWalletInfo() {
    noWalletDiv.classList.add('hidden');
    walletInfoDiv.classList.remove('hidden');
    walletAddressSpan.textContent = currentWallet.address;
    walletWifSpan.textContent = currentWallet.wif;
}

function showNoWallet() {
    noWalletDiv.classList.remove('hidden');
    walletInfoDiv.classList.add('hidden');
}

async function fetchBalance() {
    if (!currentWallet) return;
    
    walletBalanceSpan.textContent = "Loading...";
    
    try {
        const response = await fetch(`/api/utxo/${currentWallet.address}`);
        const utxos = await response.json();
        
        if (utxos.error) throw new Error(utxos.error);

        const balanceSat = utxos.reduce((acc, utxo) => acc + utxo.satoshis, 0);
        const balancePepe = balanceSat / 100000000;
        
        walletBalanceSpan.textContent = balancePepe.toLocaleString(undefined, { minimumFractionDigits: 8, maximumFractionDigits: 8 });
    } catch (e) {
        console.error("Error fetching balance:", e);
        walletBalanceSpan.textContent = "Error";
    }
}

function setupEventListeners() {
    createWalletBtn.addEventListener('click', createWallet);
    
    importWalletBtn.addEventListener('click', () => {
        importForm.classList.remove('hidden');
    });

    confirmImportBtn.addEventListener('click', () => {
        const wif = importWifInput.value.trim();
        if (wif) importWallet(wif);
    });

    refreshBalanceBtn.addEventListener('click', fetchBalance);

    toggleWifBtn.addEventListener('click', () => {
        walletWifSpan.classList.toggle('revealed');
    });

    logoutBtn.addEventListener('click', () => {
        if (confirm("Are you sure you want to remove this wallet? Make sure you have backed up your Private Key!")) {
            logout();
        }
    });

    copyBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            const targetEl = document.getElementById(targetId);
            navigator.clipboard.writeText(targetEl.textContent).then(() => {
                const originalText = btn.textContent;
                btn.textContent = "✅";
                setTimeout(() => btn.textContent = originalText, 2000);
            });
        });
    });
}

// Start
init();
