require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(bodyParser.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Multer setup for file uploads
const upload = multer({
    limits: { fileSize: 1024 * 1024 }, // 1MB limit
    storage: multer.memoryStorage()
});

// RPC Configuration
const RPC_URL = process.env.NODE_RPC_URL;
const RPC_USER = process.env.NODE_RPC_USER;
const RPC_PASS = process.env.NODE_RPC_PASS;
const FEE_PER_KB = process.env.FEE_PER_KB ? parseInt(process.env.FEE_PER_KB) : 100000000; // Default to 1 PEPE if not set

if (!RPC_URL || !RPC_USER || !RPC_PASS) {
    console.error("❌ CRITICAL ERROR: NODE_RPC_URL, NODE_RPC_USER, and NODE_RPC_PASS are required in .env");
    // process.exit(1); // Don't exit, just warn for now to allow development if env is missing
}

const rpcAuth = {
    username: RPC_USER,
    password: RPC_PASS
};

// API Endpoints

// Get Fee Rate
app.get('/api/fee', (req, res) => {
    res.json({ feePerKb: FEE_PER_KB });
});

// Get UTXOs
app.get('/api/utxo/:address', async (req, res) => {
    const address = req.params.address;
    try {
        const body = {
            jsonrpc: "1.0",
            id: "listunspent",
            method: "listunspent",
            params: [0, 9999999, [address]]
        };

        const response = await axios.post(RPC_URL, body, { auth: rpcAuth });
        
        if (response.data.error) {
            throw new Error(response.data.error.message);
        }

        const utxos = response.data.result.map(utxo => ({
            txid: utxo.txid,
            vout: utxo.vout,
            script: utxo.scriptPubKey,
            satoshis: Math.round(utxo.amount * 1e8) // Convert PEPE to satoshis
        }));

        res.json(utxos);
    } catch (error) {
        console.error("Error fetching UTXOs:", error.message);
        res.status(500).json({ error: error.message });
    }
});

// Broadcast Transaction
app.post('/api/broadcast', async (req, res) => {
    const { rawtx } = req.body;
    if (!rawtx) {
        return res.status(400).json({ error: "rawtx is required" });
    }

    try {
        const body = {
            jsonrpc: "1.0",
            id: "sendrawtransaction",
            method: "sendrawtransaction",
            params: [rawtx]
        };

        const response = await axios.post(RPC_URL, body, { auth: rpcAuth });

        if (response.data.error) {
            throw new Error(response.data.error.message);
        }

        res.json({ txid: response.data.result });
    } catch (error) {
        console.error("Error broadcasting transaction:", error.message);
        // Handle specific errors like mempool chain too long
        if (error.response && error.response.data && error.response.data.error) {
             return res.status(500).json({ error: error.response.data.error.message });
        }
        res.status(500).json({ error: error.message });
    }
});

// File Upload Helper (returns hex and mime type)
app.post('/api/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
    }

    const hex = req.file.buffer.toString('hex');
    const mimetype = req.file.mimetype;

    res.json({
        hex,
        mimetype,
        size: req.file.size
    });
});

// Start Server
app.listen(port, () => {
    console.log(`Server running on port ${port}`);
});
