#!/usr/bin/env node

const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const mime = require("mime-types");

// Set a default FEE_PER_KB if not provided (for web interface)
if (!process.env.FEE_PER_KB) {
  process.env.FEE_PER_KB = "18000000"; // Default fee
}

const dogecore = require("./bitcore-lib-pepe");
const axios = require("axios");
const { PrivateKey, Address, Transaction, Script, Opcode } = dogecore;
const { Hash, Signature } = dogecore.crypto;

// Set fee per KB
const FEE_PER_KB = parseInt(process.env.FEE_PER_KB);
Transaction.FEE_PER_KB = FEE_PER_KB;

if (process.env.TESTNET === "true") {
  dogecore.Networks.defaultNetwork = dogecore.Networks.testnet;
}

const app = express();
const PORT = process.env.WEB_PORT || 3000;

// Configure multer for file uploads (max 1MB)
const storage = multer.memoryStorage();
const upload = multer({ 
  storage: storage,
  limits: { fileSize: 1024 * 1024 } // 1MB limit
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

// In-memory wallet storage for sessions (in production, use a database)
const walletSessions = new Map();

// Constants for inscription
const MAX_SCRIPT_ELEMENT_SIZE = 520;
const MAX_CHUNK_LEN = 240;
const MAX_PAYLOAD_LEN = 1500;

// Helper functions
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
    buf: n <= 16 ? undefined : n < 128 ? Buffer.from([n]) : Buffer.from([n % 256, n / 256]),
    len: n <= 16 ? 0 : n < 128 ? 1 : 2,
    opcodenum: n == 0 ? 0 : n <= 16 ? 80 + n : n < 128 ? 1 : 2,
  };
}

function opcodeToChunk(op) {
  return { opcodenum: op };
}

// Inscribe function
function inscribe(wallet, address, contentType, data) {
  let txs = [];

  let privateKey = new PrivateKey(wallet.privkey);
  let publicKey = privateKey.toPublicKey();

  let parts = [];
  while (data.length) {
    let part = data.slice(0, Math.min(MAX_CHUNK_LEN, data.length));
    data = data.slice(part.length);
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
    lock.chunks.push(bufferToChunk(publicKey.toBuffer()));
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
      satoshis: 100000,
    });

    let tx = new Transaction();
    if (p2shInput) tx.addInput(p2shInput);
    tx.addOutput(p2shOutput);
    fund(wallet, tx);

    if (p2shInput) {
      let signature = Transaction.sighash.sign(tx, privateKey, Signature.SIGHASH_ALL, 0, lastLock);
      let txsignature = Buffer.concat([signature.toBuffer(), Buffer.from([Signature.SIGHASH_ALL])]);

      let unlock = new Script();
      unlock.chunks = unlock.chunks.concat(lastPartial.chunks);
      unlock.chunks.push(bufferToChunk(txsignature));
      unlock.chunks.push(bufferToChunk(lastLock.toBuffer()));
      tx.inputs[0].setScript(unlock);
    }

    updateWallet(wallet, tx);
    txs.push(tx);

    p2shInput = new Transaction.Input({
      prevTxId: tx.hash,
      outputIndex: 0,
      output: tx.outputs[0],
      script: "",
    });

    p2shInput.clearSignatures = () => {};
    p2shInput.getSignatures = () => {};

    lastLock = lock;
    lastPartial = partial;
  }

  let tx = new Transaction();
  tx.addInput(p2shInput);
  tx.to(address, 100000);
  fund(wallet, tx);

  let signature = Transaction.sighash.sign(tx, privateKey, Signature.SIGHASH_ALL, 0, lastLock);
  let txsignature = Buffer.concat([signature.toBuffer(), Buffer.from([Signature.SIGHASH_ALL])]);

  let unlock = new Script();
  unlock.chunks = unlock.chunks.concat(lastPartial.chunks);
  unlock.chunks.push(bufferToChunk(txsignature));
  unlock.chunks.push(bufferToChunk(lastLock.toBuffer()));
  tx.inputs[0].setScript(unlock);

  updateWallet(wallet, tx);
  txs.push(tx);

  return txs;
}

function fund(wallet, tx) {
  tx.change(wallet.address);
  delete tx._fee;

  for (const utxo of wallet.utxos) {
    if (tx.inputs.length && tx.outputs.length && tx.inputAmount >= tx.outputAmount + tx.getFee()) {
      break;
    }

    delete tx._fee;
    tx.from(utxo);
    tx.change(wallet.address);
    tx.sign(wallet.privkey);
  }

  if (tx.inputAmount < tx.outputAmount + tx.getFee()) {
    throw new Error("Not enough funds");
  }
}

function updateWallet(wallet, tx) {
  wallet.utxos = wallet.utxos.filter((utxo) => {
    for (const input of tx.inputs) {
      if (input.prevTxId.toString("hex") == utxo.txid && input.outputIndex == utxo.vout) {
        return false;
      }
    }
    return true;
  });

  tx.outputs.forEach((output, vout) => {
    if (output.script.toAddress().toString() == wallet.address) {
      wallet.utxos.push({
        txid: tx.hash,
        vout,
        script: output.script.toHex(),
        satoshis: output.satoshis,
      });
    }
  });
}

async function broadcast(tx) {
  const body = {
    jsonrpc: "1.0",
    id: 0,
    method: "sendrawtransaction",
    params: [tx.toString()],
  };

  const options = {
    auth: {
      username: process.env.NODE_RPC_USER,
      password: process.env.NODE_RPC_PASS,
    },
  };

  let retries = 5;
  while (retries > 0) {
    try {
      await axios.post(process.env.NODE_RPC_URL, body, options);
      return { success: true };
    } catch (e) {
      let msg = e.response && e.response.data && e.response.data.error && e.response.data.error.message;
      if (msg && msg.includes("too-long-mempool-chain")) {
        retries--;
        if (retries > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        } else {
          throw new Error("Transaction failed: too-long-mempool-chain");
        }
      } else {
        throw e;
      }
    }
  }
}

async function broadcastAll(txs) {
  const txids = [];
  for (let i = 0; i < txs.length; i++) {
    try {
      await broadcast(txs[i]);
      txids.push(txs[i].hash);
    } catch (e) {
      const msg = e?.response?.data?.error?.message;
      if (msg?.includes("bad-txns-inputs-spent") || msg?.includes("already in block chain")) {
        txids.push(txs[i].hash);
        continue;
      }
      throw e;
    }
  }
  return txids;
}

// API Routes

// Create new wallet
app.post("/api/wallet/create", (req, res) => {
  try {
    const privateKey = new PrivateKey();
    const privkey = privateKey.toWIF();
    const address = privateKey.toAddress().toString();
    const wallet = { privkey, address, utxos: [] };
    
    // Store wallet in session
    const sessionId = generateSessionId();
    walletSessions.set(sessionId, wallet);
    
    res.json({
      success: true,
      sessionId,
      address,
      privkey, // User should save this
      message: "Wallet created successfully. Please save your private key!"
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Import wallet
app.post("/api/wallet/import", (req, res) => {
  try {
    const { privkey } = req.body;
    if (!privkey) {
      return res.status(400).json({ success: false, error: "Private key is required" });
    }
    
    const privateKey = new PrivateKey(privkey);
    const address = privateKey.toAddress().toString();
    const wallet = { privkey, address, utxos: [] };
    
    // Store wallet in session
    const sessionId = generateSessionId();
    walletSessions.set(sessionId, wallet);
    
    res.json({
      success: true,
      sessionId,
      address,
      message: "Wallet imported successfully"
    });
  } catch (error) {
    res.status(500).json({ success: false, error: "Invalid private key: " + error.message });
  }
});

// Sync wallet UTXOs
app.post("/api/wallet/sync", async (req, res) => {
  try {
    const { sessionId } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    const body = {
      jsonrpc: "1.0",
      id: "walletsync",
      method: "listunspent",
      params: [0, 9999999, [wallet.address]],
    };

    const options = {
      auth: {
        username: process.env.NODE_RPC_USER,
        password: process.env.NODE_RPC_PASS,
      },
    };

    const response = await axios.post(process.env.NODE_RPC_URL, body, options);
    const utxos = response.data.result;

    wallet.utxos = utxos.map((utxo) => ({
      txid: utxo.txid,
      vout: utxo.vout,
      script: utxo.scriptPubKey,
      satoshis: Math.round(utxo.amount * 1e8),
    }));

    const balance = wallet.utxos.reduce((acc, curr) => acc + curr.satoshis, 0);

    res.json({
      success: true,
      balance,
      balancePepe: balance / 1e8,
      utxoCount: wallet.utxos.length,
      address: wallet.address
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get wallet balance
app.post("/api/wallet/balance", (req, res) => {
  try {
    const { sessionId } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    const balance = wallet.utxos.reduce((acc, curr) => acc + curr.satoshis, 0);

    res.json({
      success: true,
      balance,
      balancePepe: balance / 1e8,
      utxoCount: wallet.utxos.length,
      address: wallet.address
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Send PEPE
app.post("/api/wallet/send", async (req, res) => {
  try {
    const { sessionId, toAddress, amount } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    const balance = wallet.utxos.reduce((acc, curr) => acc + curr.satoshis, 0);
    if (balance === 0) {
      return res.status(400).json({ success: false, error: "No funds to send" });
    }

    const receiver = new Address(toAddress);
    const satoshis = Math.round(parseFloat(amount) * 1e8);

    let tx = new Transaction();
    if (satoshis) {
      tx.to(receiver, satoshis);
      fund(wallet, tx);
    } else {
      tx.from(wallet.utxos);
      tx.change(receiver);
      tx.sign(wallet.privkey);
    }

    await broadcast(tx);
    updateWallet(wallet, tx);

    res.json({
      success: true,
      txid: tx.hash,
      message: "Transaction sent successfully"
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PRC-20 Deploy
app.post("/api/prc20/deploy", async (req, res) => {
  try {
    const { sessionId, ticker, maxSupply, limitPerMint, toAddress } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    const prc20Tx = {
      p: "prc-20",
      op: "deploy",
      tick: ticker.toLowerCase(),
      max: maxSupply.toString(),
      lim: limitPerMint.toString(),
    };

    const parsedTx = JSON.stringify(prc20Tx);
    const encodedTx = Buffer.from(parsedTx).toString("hex");
    
    const address = new Address(toAddress || wallet.address);
    const data = Buffer.from(encodedTx, "hex");
    const contentType = "text/plain;charset=utf-8";

    const txs = inscribe(wallet, address, contentType, data);
    const txids = await broadcastAll(txs);

    res.json({
      success: true,
      inscriptionTxid: txids[txids.length - 1],
      allTxids: txids,
      message: `PRC-20 token ${ticker} deployed successfully`
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PRC-20 Mint
app.post("/api/prc20/mint", async (req, res) => {
  try {
    const { sessionId, ticker, amount, toAddress, repeat } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    const repeatCount = parseInt(repeat) || 1;
    const results = [];

    for (let i = 0; i < repeatCount; i++) {
      const prc20Tx = {
        p: "prc-20",
        op: "mint",
        tick: ticker.toLowerCase(),
        amt: amount.toString(),
      };

      const parsedTx = JSON.stringify(prc20Tx);
      const encodedTx = Buffer.from(parsedTx).toString("hex");
      
      const address = new Address(toAddress || wallet.address);
      const data = Buffer.from(encodedTx, "hex");
      const contentType = "text/plain;charset=utf-8";

      const txs = inscribe(wallet, address, contentType, data);
      const txids = await broadcastAll(txs);
      
      results.push({
        iteration: i + 1,
        inscriptionTxid: txids[txids.length - 1]
      });
    }

    res.json({
      success: true,
      results,
      message: `PRC-20 token ${ticker} minted ${repeatCount} time(s) successfully`
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PRC-20 Transfer
app.post("/api/prc20/transfer", async (req, res) => {
  try {
    const { sessionId, ticker, amount, toAddress } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    const prc20Tx = {
      p: "prc-20",
      op: "transfer",
      tick: ticker.toLowerCase(),
      amt: amount.toString(),
    };

    const parsedTx = JSON.stringify(prc20Tx);
    const encodedTx = Buffer.from(parsedTx).toString("hex");
    
    const address = new Address(toAddress);
    const data = Buffer.from(encodedTx, "hex");
    const contentType = "text/plain;charset=utf-8";

    const txs = inscribe(wallet, address, contentType, data);
    const txids = await broadcastAll(txs);

    res.json({
      success: true,
      inscriptionTxid: txids[txids.length - 1],
      allTxids: txids,
      message: `PRC-20 token ${ticker} transferred successfully`
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// File Inscription (File Mint)
app.post("/api/inscribe/file", upload.single("file"), async (req, res) => {
  try {
    const { sessionId, toAddress, metadata } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, error: "No file uploaded" });
    }

    const file = req.file;
    const contentType = mime.contentType(file.originalname) || "application/octet-stream";
    const data = file.buffer;

    if (data.length === 0) {
      return res.status(400).json({ success: false, error: "File is empty" });
    }

    if (contentType.length > MAX_SCRIPT_ELEMENT_SIZE) {
      return res.status(400).json({ success: false, error: "Content type too long" });
    }

    const address = new Address(toAddress || wallet.address);
    const txs = inscribe(wallet, address, contentType, data);
    const txids = await broadcastAll(txs);

    res.json({
      success: true,
      inscriptionTxid: txids[txids.length - 1],
      allTxids: txids,
      fileInfo: {
        name: file.originalname,
        size: file.size,
        contentType: contentType
      },
      message: "File inscribed successfully"
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Text/JSON Inscription
app.post("/api/inscribe/text", async (req, res) => {
  try {
    const { sessionId, text, contentType, toAddress } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    if (!text) {
      return res.status(400).json({ success: false, error: "Text content is required" });
    }

    const data = Buffer.from(text);
    const type = contentType || "text/plain;charset=utf-8";
    const address = new Address(toAddress || wallet.address);

    const txs = inscribe(wallet, address, type, data);
    const txids = await broadcastAll(txs);

    res.json({
      success: true,
      inscriptionTxid: txids[txids.length - 1],
      allTxids: txids,
      message: "Text inscribed successfully"
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Pepemap Mint
app.post("/api/inscribe/pepemap", async (req, res) => {
  try {
    const { sessionId, blockHeight, toAddress } = req.body;
    const wallet = walletSessions.get(sessionId);
    
    if (!wallet) {
      return res.status(404).json({ success: false, error: "Wallet session not found" });
    }

    let height = blockHeight;

    // Get current block height if not provided
    if (!height) {
      const response = await axios.post(
        process.env.NODE_RPC_URL,
        {
          jsonrpc: "1.0",
          id: "getblock",
          method: "getblockcount",
          params: [],
        },
        {
          auth: {
            username: process.env.NODE_RPC_USER,
            password: process.env.NODE_RPC_PASS,
          },
        }
      );
      height = response.data.result;
    }

    const pepemapText = `${height}.pepemap`;
    const data = Buffer.from(pepemapText);
    const contentType = "text/plain;charset=utf-8";
    const address = new Address(toAddress || wallet.address);

    const txs = inscribe(wallet, address, contentType, data);
    const txids = await broadcastAll(txs);

    res.json({
      success: true,
      inscriptionTxid: txids[txids.length - 1],
      allTxids: txids,
      pepemap: pepemapText,
      message: `Pepemap ${pepemapText} inscribed successfully`
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get network info
app.get("/api/network/info", async (req, res) => {
  try {
    const response = await axios.post(
      process.env.NODE_RPC_URL,
      {
        jsonrpc: "1.0",
        id: "getinfo",
        method: "getblockchaininfo",
        params: [],
      },
      {
        auth: {
          username: process.env.NODE_RPC_USER,
          password: process.env.NODE_RPC_PASS,
        },
      }
    );

    res.json({
      success: true,
      data: response.data.result,
      feePerKb: FEE_PER_KB,
      network: process.env.TESTNET === "true" ? "testnet" : "mainnet"
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message,
      note: "Could not connect to Pepecoin node. Make sure RPC settings are correct."
    });
  }
});

// Generate session ID
function generateSessionId() {
  return 'sess_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
}

// Serve the main page
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Start server
app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║                                                               ║
║   🐸 PEPE MINTER - Inscription Platform                       ║
║                                                               ║
║   Server running at: http://localhost:${PORT}                   ║
║   Network: ${process.env.TESTNET === "true" ? "TESTNET" : "MAINNET"}                                          ║
║   Fee Rate: ${FEE_PER_KB} satoshis/KB                          ║
║                                                               ║
╚═══════════════════════════════════════════════════════════════╝
  `);
});

module.exports = app;
