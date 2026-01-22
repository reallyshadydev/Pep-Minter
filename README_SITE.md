# Pepe Minter Web Interface

A web-based interface for minting PRC-20 tokens and inscribing files on the Pepecoin network.

## Features

- **Wallet Management**: Create new wallets or import existing ones (WIF).
- **PRC-20 Operations**: Deploy, Mint, and Transfer PRC-20 tokens.
- **File Inscription**: Upload and inscribe files (images, videos, etc.) up to 1MB.
- **Bulk Minting**: Support for repeated mint operations.

## Setup

1.  **Install Dependencies**:
    ```bash
    npm install
    ```

2.  **Environment Variables**:
    Ensure your `.env` file is configured with the following:
    ```env
    NODE_RPC_URL=http://127.0.0.1:1337
    NODE_RPC_USER=your_user
    NODE_RPC_PASS=your_password
    FEE_PER_KB=100000000
    PORT=3000
    ```

3.  **Run the Server**:
    ```bash
    node server.js
    ```

4.  **Access the Site**:
    Open [http://localhost:3000](http://localhost:3000) in your browser.

## Architecture

-   **Frontend**: HTML/CSS/JS in `public/`. Uses a browserified version of `bitcore-lib-pepe` for client-side transaction signing.
-   **Backend**: `server.js` (Express). Proxies RPC calls to the Pepecoin node and handles file uploads.

## Security Note

Private keys are stored in `localStorage` in the browser. They are never sent to the server. Ensure you are using this on a trusted machine and clear your wallet (Logout) when done on public devices.
