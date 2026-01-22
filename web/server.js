"use strict";

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const axios = require("axios");
const dotenv = require("dotenv");

dotenv.config();

const dogecore = require("../bitcore-lib-pepe");
const { PrivateKey, Address, Transaction, Script, Opcode } = dogecore;
const { Hash, Signature } = dogecore.crypto;

const DEFAULT_FEE_PER_KB = 18000000;
const FEE_PER_KB = parseInt(process.env.FEE_PER_KB || DEFAULT_FEE_PER_KB, 10);

if (!Number.isFinite(FEE_PER_KB) || FEE_PER_KB <= 0) {
  throw new Error("FEE_PER_KB must be a positive integer.");
}

Transaction.FEE_PER_KB = FEE_PER_KB;

if (process.env.TESTNET === "true") {
  dogecore.Networks.defaultNetwork = dogecore.Networks.testnet;
}

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 },
});

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const wallets = new Map();

function newWalletId() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex");
}

function getWallet(walletId) {
  if (!walletId || !wallets.has(walletId)) {
    const error = new Error("Wallet not found. Create or import again.");
    error.status = 404;
    throw error;
  }
  return wallets.get(walletId);
}

function satoshisToPepe(satoshis) {
  return (satoshis / 1e8).toFixed(8);
}

function walletSummary(wallet) {
  const balance = wallet.utxos.reduce((sum, utxo) => sum + utxo.satoshis, 0);
  return {
    address: wallet.address,
    balanceSatoshis: balance,
    balancePepe: satoshisToPepe(balance),
    utxoCount: wallet.utxos.length,
    simulated: Boolean(wallet.simulated),
  };
}

function toBoolean(value) {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    return value.toLowerCase() === "true" || value === "1";
  }
  return false;
}

function rpcEnabled() {
  return Boolean(process.env.NODE_RPC_URL && process.env.NODE_RPC_USER && process.env.NODE_RPC_PASS);
}

async function rpcCall(method, params) {
  if (!rpcEnabled()) {
    const error = new Error("RPC is not configured. Set NODE_RPC_URL, NODE_RPC_USER, NODE_RPC_PASS.");
    error.status = 400;
    throw error;
  }

  const body = { jsonrpc: "1.0", id: "pepe", method, params };
  const options = {
    auth: {
      username: process.env.NODE_RPC_USER,
      password: process.env.NODE_RPC_PASS,
    },
  };

  const response = await axios.post(process.env.NODE_RPC_URL, body, options);
  if (response.data && response.data.error) {
    const error = new Error(response.data.error.message || "RPC error");
    error.status = 502;
    throw error;
  }

  return response.data.result;
}

async function syncWalletUtxos(wallet) {
  const utxos = await rpcCall("listunspent", [0, 9999999, [wallet.address]]);
  wallet.utxos = utxos.map((utxo) => ({
    txid: utxo.txid,
    vout: utxo.vout,
    script: utxo.scriptPubKey,
    satoshis: Math.round(utxo.amount * 1e8),
  }));
  wallet.simulated = false;
  return walletSummary(wallet);
}

function addSimulatedFunds(wallet, amountPepe) {
  const amount = Number(amountPepe);
  if (!Number.isFinite(amount) || amount <= 0) {
    const error = new Error("Simulation amount must be a positive number.");
    error.status = 400;
    throw error;
  }

  const satoshis = Math.round(amount * 1e8);
  const address = new Address(wallet.address);
  const script = Script.buildPublicKeyHashOut(address).toHex();
  wallet.utxos.push({
    txid: crypto.randomBytes(32).toString("hex"),
    vout: wallet.utxos.length,
    script,
    satoshis,
    simulated: true,
  });
  wallet.simulated = true;
  return walletSummary(wallet);
}

function clearSimulatedFunds(wallet) {
  wallet.utxos = wallet.utxos.filter((utxo) => !utxo.simulated);
  wallet.simulated = false;
  return walletSummary(wallet);
}

const MAX_SCRIPT_ELEMENT_SIZE = 520;
const MAX_CHUNK_LEN = 240;
const MAX_PAYLOAD_LEN = 1500;

function bufferToChunk(buffer, type) {
  const buf = Buffer.from(buffer, type);
  return {
    buf: buf.length ? buf : undefined,
    len: buf.length,
    opcodenum: buf.length <= 75 ? buf.length : buf.length <= 255 ? 76 : 77,
  };
}

function numberToChunk(number) {
  return {
    buf: number <= 16 ? undefined : number < 128 ? Buffer.from([number]) : Buffer.from([number % 256, number / 256]),
    len: number <= 16 ? 0 : number < 128 ? 1 : 2,
    opcodenum: number === 0 ? 0 : number <= 16 ? 80 + number : number < 128 ? 1 : 2,
  };
}

function opcodeToChunk(op) {
  return { opcodenum: op };
}

function inscribe(wallet, address, contentType, data) {
  if (!contentType || contentType.length > MAX_SCRIPT_ELEMENT_SIZE) {
    throw new Error("Content type is missing or too long.");
  }

  if (!data || !data.length) {
    throw new Error("No inscription data provided.");
  }

  const txs = [];
  const privateKey = new PrivateKey(wallet.privkey);
  const publicKey = privateKey.toPublicKey();

  let remaining = Buffer.from(data);
  const parts = [];
  while (remaining.length) {
    const part = remaining.slice(0, Math.min(MAX_CHUNK_LEN, remaining.length));
    remaining = remaining.slice(part.length);
    parts.push(part);
  }

  const inscription = new Script();
  inscription.chunks.push(bufferToChunk("ord"));
  inscription.chunks.push(numberToChunk(parts.length));
  inscription.chunks.push(bufferToChunk(contentType));
  parts.forEach((part, index) => {
    inscription.chunks.push(numberToChunk(parts.length - index - 1));
    inscription.chunks.push(bufferToChunk(part));
  });

  let p2shInput;
  let lastLock;
  let lastPartial;

  while (inscription.chunks.length) {
    const partial = new Script();

    if (txs.length === 0) {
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

    const lock = new Script();
    lock.chunks.push(bufferToChunk(publicKey.toBuffer()));
    lock.chunks.push(opcodeToChunk(Opcode.OP_CHECKSIGVERIFY));
    partial.chunks.forEach(() => {
      lock.chunks.push(opcodeToChunk(Opcode.OP_DROP));
    });
    lock.chunks.push(opcodeToChunk(Opcode.OP_TRUE));

    const lockhash = Hash.ripemd160(Hash.sha256(lock.toBuffer()));
    const p2sh = new Script();
    p2sh.chunks.push(opcodeToChunk(Opcode.OP_HASH160));
    p2sh.chunks.push(bufferToChunk(lockhash));
    p2sh.chunks.push(opcodeToChunk(Opcode.OP_EQUAL));

    const p2shOutput = new Transaction.Output({
      script: p2sh,
      satoshis: 100000,
    });

    const tx = new Transaction();
    if (p2shInput) {
      tx.addInput(p2shInput);
    }
    tx.addOutput(p2shOutput);
    fund(wallet, tx);

    if (p2shInput) {
      const signature = Transaction.sighash.sign(tx, privateKey, Signature.SIGHASH_ALL, 0, lastLock);
      const txsignature = Buffer.concat([signature.toBuffer(), Buffer.from([Signature.SIGHASH_ALL])]);

      const unlock = new Script();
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

  const finalTx = new Transaction();
  finalTx.addInput(p2shInput);
  finalTx.to(address, 100000);
  fund(wallet, finalTx);

  const signature = Transaction.sighash.sign(finalTx, privateKey, Signature.SIGHASH_ALL, 0, lastLock);
  const txsignature = Buffer.concat([signature.toBuffer(), Buffer.from([Signature.SIGHASH_ALL])]);

  const unlock = new Script();
  unlock.chunks = unlock.chunks.concat(lastPartial.chunks);
  unlock.chunks.push(bufferToChunk(txsignature));
  unlock.chunks.push(bufferToChunk(lastLock.toBuffer()));
  finalTx.inputs[0].setScript(unlock);

  updateWallet(wallet, finalTx);
  txs.push(finalTx);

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
    throw new Error("Not enough funds to complete inscription.");
  }
}

function updateWallet(wallet, tx) {
  wallet.utxos = wallet.utxos.filter((utxo) => {
    for (const input of tx.inputs) {
      if (input.prevTxId.toString("hex") === utxo.txid && input.outputIndex === utxo.vout) {
        return false;
      }
    }
    return true;
  });

  tx.outputs.forEach((output, vout) => {
    if (output.script.toAddress().toString() === wallet.address) {
      wallet.utxos.push({
        txid: tx.hash,
        vout,
        script: output.script.toHex(),
        satoshis: output.satoshis,
      });
    }
  });
}

async function broadcastAll(txs, retry) {
  for (const tx of txs) {
    while (true) {
      try {
        await rpcCall("sendrawtransaction", [tx.toString()]);
        break;
      } catch (error) {
        const message = error.message || "";
        if (retry && message.includes("too-long-mempool-chain")) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        } else {
          throw error;
        }
      }
    }
  }
}

async function mintInscription(wallet, destination, contentType, data, options) {
  const address = new Address(destination);
  const txs = inscribe(wallet, address, contentType, data);
  const canBroadcast = rpcEnabled() && !options.simulate;

  if (!canBroadcast && !options.simulate && !rpcEnabled()) {
    const error = new Error("RPC not configured. Enable simulation or configure RPC to broadcast.");
    error.status = 400;
    throw error;
  }

  if (canBroadcast) {
    await broadcastAll(txs, true);
  }

  return {
    inscriptionTxId: txs.length > 1 ? txs[1].hash : txs[0].hash,
    txids: txs.map((tx) => tx.hash),
    txCount: txs.length,
    simulated: !canBroadcast,
  };
}

app.get("/api/status", (req, res) => {
  res.json({
    status: "ok",
    network: dogecore.Networks.defaultNetwork.name,
    feePerKb: Transaction.FEE_PER_KB,
    rpcEnabled: rpcEnabled(),
  });
});

app.post("/api/wallet/create", (req, res, next) => {
  try {
    const privateKey = new PrivateKey();
    const wallet = {
      privkey: privateKey.toWIF(),
      address: privateKey.toAddress().toString(),
      utxos: [],
      simulated: false,
    };
    const walletId = newWalletId();
    wallets.set(walletId, wallet);
    res.json({
      walletId,
      address: wallet.address,
      privkey: wallet.privkey,
      summary: walletSummary(wallet),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/wallet/import", (req, res, next) => {
  try {
    const { wif } = req.body || {};
    if (!wif) {
      const error = new Error("WIF private key is required.");
      error.status = 400;
      throw error;
    }
    const privateKey = new PrivateKey(wif);
    const wallet = {
      privkey: privateKey.toWIF(),
      address: privateKey.toAddress().toString(),
      utxos: [],
      simulated: false,
    };
    const walletId = newWalletId();
    wallets.set(walletId, wallet);
    res.json({
      walletId,
      address: wallet.address,
      summary: walletSummary(wallet),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/wallet/balance", (req, res, next) => {
  try {
    const { walletId } = req.body || {};
    const wallet = getWallet(walletId);
    res.json(walletSummary(wallet));
  } catch (error) {
    next(error);
  }
});

app.post("/api/wallet/sync", async (req, res, next) => {
  try {
    const { walletId } = req.body || {};
    const wallet = getWallet(walletId);
    const summary = await syncWalletUtxos(wallet);
    res.json(summary);
  } catch (error) {
    next(error);
  }
});

app.post("/api/wallet/simulate", (req, res, next) => {
  try {
    const { walletId, amountPepe } = req.body || {};
    const wallet = getWallet(walletId);
    const summary = addSimulatedFunds(wallet, amountPepe);
    res.json(summary);
  } catch (error) {
    next(error);
  }
});

app.post("/api/wallet/clear-simulated", (req, res, next) => {
  try {
    const { walletId } = req.body || {};
    const wallet = getWallet(walletId);
    const summary = clearSimulatedFunds(wallet);
    res.json(summary);
  } catch (error) {
    next(error);
  }
});

app.post("/api/inscribe/prc20", async (req, res, next) => {
  try {
    const { walletId, op, tick, max, lim, amt, repeat, address, simulate } = req.body || {};
    const wallet = getWallet(walletId);
    const simulateFlag = toBoolean(simulate);

    if (!op) {
      const error = new Error("Operation is required.");
      error.status = 400;
      throw error;
    }

    const normalizedTick = String(tick || "").trim().toLowerCase();
    if (!normalizedTick) {
      const error = new Error("Ticker is required.");
      error.status = 400;
      throw error;
    }

    const payload = { p: "prc-20", op: op.toLowerCase(), tick: normalizedTick };
    if (payload.op === "deploy") {
      if (!max || !lim) {
        const error = new Error("Deploy requires max supply and limit per mint.");
        error.status = 400;
        throw error;
      }
      payload.max = String(max);
      payload.lim = String(lim);
    } else if (payload.op === "mint" || payload.op === "transfer") {
      if (!amt) {
        const error = new Error(`${payload.op} requires an amount.`);
        error.status = 400;
        throw error;
      }
      payload.amt = String(amt);
    } else {
      const error = new Error("Unsupported PRC-20 operation.");
      error.status = 400;
      throw error;
    }

    const destination = address || wallet.address;
    const iterations = Math.max(1, parseInt(repeat || 1, 10));

    const results = [];
    for (let i = 0; i < iterations; i += 1) {
      const result = await mintInscription(
        wallet,
        destination,
        "text/plain;charset=utf-8",
        Buffer.from(JSON.stringify(payload)),
        { simulate: simulateFlag }
      );
      results.push(result);
    }

    res.json({
      op: payload.op,
      tick: payload.tick,
      iterations,
      simulated: simulateFlag || !rpcEnabled(),
      results,
      wallet: walletSummary(wallet),
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/inscribe/file", upload.single("file"), async (req, res, next) => {
  try {
    const { walletId, name, description, tags, address, simulate } = req.body || {};
    const wallet = getWallet(walletId);
    const simulateFlag = toBoolean(simulate);

    if (!req.file) {
      const error = new Error("File upload is required.");
      error.status = 400;
      throw error;
    }

    const tagsList = String(tags || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);

    const sha256 = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
    const metadata = {
      p: "pepinals",
      op: "file-mint",
      name: name || req.file.originalname,
      description: description || "",
      tags: tagsList,
      mime: req.file.mimetype || "application/octet-stream",
      size: req.file.size,
      sha256,
      encoding: "base64",
      createdAt: new Date().toISOString(),
      data: req.file.buffer.toString("base64"),
    };

    const destination = address || wallet.address;
    const result = await mintInscription(
      wallet,
      destination,
      "application/json;charset=utf-8",
      Buffer.from(JSON.stringify(metadata)),
      { simulate: simulateFlag }
    );

    res.json({
      type: "file-mint",
      fileName: metadata.name,
      mime: metadata.mime,
      size: metadata.size,
      simulated: simulateFlag || !rpcEnabled(),
      result,
      wallet: walletSummary(wallet),
    });
  } catch (error) {
    next(error);
  }
});

app.use((error, req, res, next) => {
  const status = error.status || 500;
  res.status(status).json({
    error: error.message || "Unexpected error",
  });
});

const PORT = process.env.WEB_PORT ? parseInt(process.env.WEB_PORT, 10) : 3000;
app.listen(PORT, () => {
  console.log(`Pepe Minter web server running on http://localhost:${PORT}`);
});
