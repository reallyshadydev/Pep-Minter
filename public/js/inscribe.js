// Initialize bitcore-lib
// const bitcore = require('bitcore-lib-pepe');
const bitcore = window.bitcore;
const Buffer = bitcore.deps.Buffer;
const { PrivateKey, Address, Transaction, Script, Opcode } = bitcore;
const { Hash, Signature } = bitcore.crypto;

// DOM Elements
const walletAddressSpan = document.getElementById('wallet-address');
const walletBalanceSpan = document.getElementById('wallet-balance');
const refreshBalanceBtn = document.getElementById('refresh-balance-btn');
const tabBtns = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');
const prc20OpSelect = document.getElementById('prc20-op');
const deployFields = document.getElementById('deploy-fields');
const mintTransferFields = document.getElementById('mint-transfer-fields');
const mintRepeatField = document.getElementById('mint-repeat-field');
const prc20Btn = document.getElementById('prc20-btn');
const fileInput = document.getElementById('file-input');
const filePreview = document.getElementById('file-preview');
const fileNameSpan = document.getElementById('file-name');
const fileSizeSpan = document.getElementById('file-size');
const fileTypeSpan = document.getElementById('file-type');
const fileBtn = document.getElementById('file-btn');
const logOutput = document.getElementById('log-output');

// State
let currentWallet = null;
let feePerKb = 100000000; // Default, will fetch from server

// Initialization
function init() {
    loadWallet();
    fetchFeeRate();
    setupEventListeners();
    updatePrc20Fields();
}

function loadWallet() {
    const savedWallet = localStorage.getItem('pepe_wallet');
    if (savedWallet) {
        try {
            const walletData = JSON.parse(savedWallet);
            const privateKey = new PrivateKey(walletData.wif);
            currentWallet = {
                privateKey: privateKey,
                address: privateKey.toAddress().toString(),
                wif: privateKey.toWIF()
            };
            walletAddressSpan.textContent = currentWallet.address;
            fetchBalance();
        } catch (e) {
            log("Error loading wallet: " + e.message, "error");
        }
    } else {
        walletAddressSpan.textContent = "Not Connected (Go to Wallet page)";
        prc20Btn.disabled = true;
        fileBtn.disabled = true;
    }
}

async function fetchFeeRate() {
    try {
        const response = await fetch('/api/fee');
        const data = await response.json();
        feePerKb = data.feePerKb;
        Transaction.FEE_PER_KB = feePerKb;
        log(`Fee rate set to ${feePerKb} sat/KB`);
    } catch (e) {
        log("Failed to fetch fee rate, using default", "error");
    }
}

async function fetchBalance() {
    if (!currentWallet) return;
    walletBalanceSpan.textContent = "Loading...";
    try {
        const response = await fetch(`/api/utxo/${currentWallet.address}`);
        const utxos = await response.json();
        currentWallet.utxos = utxos;
        const balanceSat = utxos.reduce((acc, utxo) => acc + utxo.satoshis, 0);
        walletBalanceSpan.textContent = (balanceSat / 100000000).toFixed(8);
    } catch (e) {
        walletBalanceSpan.textContent = "Error";
    }
}

function log(msg, type = "info") {
    const div = document.createElement('div');
    div.className = `log-entry ${type === "error" ? "log-error" : type === "success" ? "log-success" : ""}`;
    div.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logOutput.prepend(div);
}

function setupEventListeners() {
    refreshBalanceBtn.addEventListener('click', fetchBalance);

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.classList.add('hidden'));
            btn.classList.add('active');
            document.getElementById(`${btn.dataset.tab}-tab`).classList.remove('hidden');
        });
    });

    prc20OpSelect.addEventListener('change', updatePrc20Fields);

    fileInput.addEventListener('change', () => {
        const file = fileInput.files[0];
        if (file) {
            if (file.size > 1024 * 1024) {
                alert("File too large (max 1MB)");
                fileInput.value = '';
                fileBtn.disabled = true;
                filePreview.classList.add('hidden');
                return;
            }
            fileNameSpan.textContent = file.name;
            fileSizeSpan.textContent = file.size;
            fileTypeSpan.textContent = file.type || "application/octet-stream";
            filePreview.classList.remove('hidden');
            fileBtn.disabled = false;
        } else {
            filePreview.classList.add('hidden');
            fileBtn.disabled = true;
        }
    });

    prc20Btn.addEventListener('click', handlePrc20Inscription);
    fileBtn.addEventListener('click', handleFileInscription);
}

function updatePrc20Fields() {
    const op = prc20OpSelect.value;
    if (op === 'deploy') {
        deployFields.classList.remove('hidden');
        mintTransferFields.classList.add('hidden');
        mintRepeatField.classList.add('hidden');
    } else {
        deployFields.classList.add('hidden');
        mintTransferFields.classList.remove('hidden');
        if (op === 'mint') {
             mintRepeatField.classList.remove('hidden');
        } else {
             mintRepeatField.classList.add('hidden');
        }
    }
}

async function handlePrc20Inscription() {
    if (!currentWallet) return alert("Please create/import a wallet first");

    const op = prc20OpSelect.value;
    const tick = document.getElementById('prc20-tick').value.trim();
    const receiver = document.getElementById('prc20-receiver').value.trim() || currentWallet.address;

    if (!tick) return alert("Ticker is required");

    let dataObj = {
        p: "prc-20",
        op: op,
        tick: tick.toLowerCase()
    };

    if (op === 'deploy') {
        const max = document.getElementById('prc20-max').value.trim();
        const lim = document.getElementById('prc20-lim').value.trim();
        if (!max || !lim) return alert("Max and Limit are required for deploy");
        dataObj.max = max;
        dataObj.lim = lim;
    } else {
        const amt = document.getElementById('prc20-amt').value.trim();
        if (!amt) return alert("Amount is required");
        dataObj.amt = amt;
    }

    const jsonStr = JSON.stringify(dataObj);
    const hexData = bufferToHex(Buffer.from(jsonStr, 'utf8'));
    const contentType = "text/plain;charset=utf-8";

    let repeat = 1;
    if (op === 'mint') {
        repeat = parseInt(document.getElementById('prc20-repeat').value) || 1;
    }

    log(`Starting PRC-20 ${op} for ${tick}...`);

    for (let i = 0; i < repeat; i++) {
        if (repeat > 1) log(`Batch ${i+1}/${repeat}`);
        try {
            await performInscription(receiver, contentType, hexData);
        } catch (e) {
            log(`Error in batch ${i+1}: ${e.message}`, "error");
            break; // Stop on error
        }
    }
}

async function handleFileInscription() {
    if (!currentWallet) return alert("Please create/import a wallet first");
    const file = fileInput.files[0];
    if (!file) return;

    const receiver = document.getElementById('file-receiver').value.trim() || currentWallet.address;

    log("Uploading file...");
    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });
        const result = await res.json();
        
        if (result.error) throw new Error(result.error);

        log(`File uploaded. Inscribing ${result.size} bytes...`);
        await performInscription(receiver, result.mimetype, result.hex);

    } catch (e) {
        log("Upload/Inscription failed: " + e.message, "error");
    }
}

// Inscription Logic (Ported from pepinals.js)
const MAX_CHUNK_LEN = 240;
const MAX_PAYLOAD_LEN = 1500;
const MAX_SCRIPT_ELEMENT_SIZE = 520;

function bufferToHex(buffer) {
    return buffer.toString('hex');
}

function hexToBuffer(hex) {
    return Buffer.from(hex, 'hex');
}

function bufferToChunk(b, type) {
    b = Buffer.from(b, type);
    return {
        buf: b.length ? b : undefined,
        len: b.length,
        opcodenum: b.length <= 75 ? b.length : b.length <= 255 ? 76 : 77,
    };
}

function numberToChunk(n) {
    return {
        buf: n <= 16 ? undefined : n < 128 ? Buffer.from([n]) : Buffer.from([n % 256, Math.floor(n / 256)]),
        len: n <= 16 ? 0 : n < 128 ? 1 : 2,
        opcodenum: n == 0 ? 0 : n <= 16 ? 80 + n : n < 128 ? 1 : 2,
    };
}

function opcodeToChunk(op) {
    return { opcodenum: op };
}

async function performInscription(targetAddress, contentType, hexData) {
    // Refresh UTXOs first
    await fetchBalance();
    
    if (!currentWallet.utxos || currentWallet.utxos.length === 0) {
        throw new Error("No funds in wallet");
    }

    const data = hexToBuffer(hexData);
    const address = new Address(targetAddress);
    
    // Create Inscription Script
    let parts = [];
    let dataCopy = Buffer.from(data); // Copy buffer
    while (dataCopy.length) {
        let part = dataCopy.slice(0, Math.min(MAX_CHUNK_LEN, dataCopy.length));
        dataCopy = dataCopy.slice(part.length);
        parts.push(part);
    }

    let inscription = new Script();
    inscription.chunks.push(bufferToChunk("ord"));
    inscription.chunks.push(numberToChunk(parts.length));
    inscription.chunks.push(bufferToChunk(contentType));
    parts.forEach((part, n) => {
        inscription.chunks.push(numberToChunk(parts.length - n - 1));
        inscription.chunks.push(bufferToChunk(part));
    });

    let p2shInput;
    let lastLock;
    let lastPartial;
    let txs = [];

    // Break down into commit/reveal transactions
    while (inscription.chunks.length) {
        let partial = new Script();

        if (txs.length == 0) {
            partial.chunks.push(inscription.chunks.shift());
        }

        while (partial.toBuffer().length <= MAX_PAYLOAD_LEN && inscription.chunks.length) {
            partial.chunks.push(inscription.chunks.shift());
            partial.chunks.push(inscription.chunks.shift());
        }

        if (partial.toBuffer().length > MAX_PAYLOAD_LEN) {
            inscription.chunks.unshift(partial.chunks.pop());
            inscription.chunks.unshift(partial.chunks.pop());
        }

        let lock = new Script();
        lock.chunks.push(bufferToChunk(currentWallet.privateKey.toPublicKey().toBuffer()));
        lock.chunks.push(opcodeToChunk(Opcode.OP_CHECKSIGVERIFY));
        partial.chunks.forEach(() => {
            lock.chunks.push(opcodeToChunk(Opcode.OP_DROP));
        });
        lock.chunks.push(opcodeToChunk(Opcode.OP_TRUE));

        let lockhash = Hash.ripemd160(Hash.sha256(lock.toBuffer()));

        let p2sh = new Script();
        p2sh.chunks.push(opcodeToChunk(Opcode.OP_HASH160));
        p2sh.chunks.push(bufferToChunk(lockhash));
        p2sh.chunks.push(opcodeToChunk(Opcode.OP_EQUAL));

        let p2shOutput = new Transaction.Output({
            script: p2sh,
            satoshis: 100000, // 0.001 PEPE
        });

        let tx = new Transaction();
        if (p2shInput) tx.addInput(p2shInput);
        tx.addOutput(p2shOutput);
        
        fund(tx);

        if (p2shInput) {
            let signature = Transaction.sighash.sign(tx, currentWallet.privateKey, Signature.SIGHASH_ALL, 0, lastLock);
            let txsignature = Buffer.concat([signature.toBuffer(), Buffer.from([Signature.SIGHASH_ALL])]);

            let unlock = new Script();
            unlock.chunks = unlock.chunks.concat(lastPartial.chunks);
            unlock.chunks.push(bufferToChunk(txsignature));
            unlock.chunks.push(bufferToChunk(lastLock.toBuffer()));
            tx.inputs[0].setScript(unlock);
        }

        updateWalletUtxos(tx);
        txs.push(tx);

        p2shInput = new Transaction.Input({
            prevTxId: tx.hash,
            outputIndex: 0,
            output: tx.outputs[0],
            script: "",
        });
        
        // Mock methods needed for bitcore internals if any
        p2shInput.clearSignatures = () => {};
        p2shInput.getSignatures = () => {};

        lastLock = lock;
        lastPartial = partial;
    }

    // Final Reveal Transaction
    let tx = new Transaction();
    tx.addInput(p2shInput);
    tx.to(address, 100000);
    fund(tx);

    let signature = Transaction.sighash.sign(tx, currentWallet.privateKey, Signature.SIGHASH_ALL, 0, lastLock);
    let txsignature = Buffer.concat([signature.toBuffer(), Buffer.from([Signature.SIGHASH_ALL])]);

    let unlock = new Script();
    unlock.chunks = unlock.chunks.concat(lastPartial.chunks);
    unlock.chunks.push(bufferToChunk(txsignature));
    unlock.chunks.push(bufferToChunk(lastLock.toBuffer()));
    tx.inputs[0].setScript(unlock);

    updateWalletUtxos(tx);
    txs.push(tx);

    // Broadcast all transactions
    log(`Broadcasting ${txs.length} transactions...`);
    for (let i = 0; i < txs.length; i++) {
        const t = txs[i];
        log(`Broadcasting tx ${i+1}/${txs.length}...`);
        try {
            const res = await fetch('/api/broadcast', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ rawtx: t.toString() })
            });
            const result = await res.json();
            if (result.error) throw new Error(result.error);
            log(`Tx ${i+1} sent: ${result.txid}`, "success");
        } catch (e) {
            log(`Broadcast failed for tx ${i+1}: ${e.message}`, "error");
            throw e;
        }
    }
    log("Inscription complete!", "success");
}

function fund(tx) {
    tx.change(currentWallet.address);
    delete tx._fee;

    // Simple funding strategy: use UTXOs until we have enough
    // Note: This modifies currentWallet.utxos in memory but we should be careful
    // In a real app, we might want to lock UTXOs. Here we assume sequential operations.
    
    // Sort UTXOs by size (optional, but good practice)
    // currentWallet.utxos.sort((a, b) => b.satoshis - a.satoshis);

    for (const utxo of currentWallet.utxos) {
        if (tx.inputs.length && tx.outputs.length && tx.inputAmount >= tx.outputAmount + tx.getFee()) {
            break;
        }

        delete tx._fee;
        tx.from(utxo);
        tx.change(currentWallet.address);
        tx.sign(currentWallet.privateKey);
    }

    if (tx.inputAmount < tx.outputAmount + tx.getFee()) {
        throw new Error("Not enough funds in wallet");
    }
}

function updateWalletUtxos(tx) {
    // Remove spent UTXOs
    currentWallet.utxos = currentWallet.utxos.filter(utxo => {
        for (const input of tx.inputs) {
            if (input.prevTxId.toString('hex') === utxo.txid && input.outputIndex === utxo.vout) {
                return false;
            }
        }
        return true;
    });

    // Add new change outputs as UTXOs
    tx.outputs.forEach((output, vout) => {
        if (output.script.toAddress().toString() === currentWallet.address) {
            currentWallet.utxos.push({
                txid: tx.hash,
                vout: vout,
                script: output.script.toHex(),
                satoshis: output.satoshis
            });
        }
    });
}

// Start
init();
