// Pepe Minter - Frontend Application
class PepeMinter {
    constructor() {
        this.sessionId = null;
        this.walletAddress = null;
        this.selectedFile = null;
        
        this.init();
    }

    init() {
        // Check for existing session
        this.loadSession();
        
        // Initialize event listeners
        this.initNavigation();
        this.initWalletEvents();
        this.initInscribeEvents();
        this.initPRC20Events();
        this.initFileMintEvents();
        
        // Check network status
        this.checkNetworkStatus();
        
        // Update wallet UI
        this.updateWalletUI();
    }

    // Session Management
    loadSession() {
        const savedSession = localStorage.getItem('pepe_session');
        const savedAddress = localStorage.getItem('pepe_address');
        
        if (savedSession && savedAddress) {
            this.sessionId = savedSession;
            this.walletAddress = savedAddress;
        }
    }

    saveSession(sessionId, address) {
        this.sessionId = sessionId;
        this.walletAddress = address;
        localStorage.setItem('pepe_session', sessionId);
        localStorage.setItem('pepe_address', address);
    }

    clearSession() {
        this.sessionId = null;
        this.walletAddress = null;
        localStorage.removeItem('pepe_session');
        localStorage.removeItem('pepe_address');
    }

    // Navigation
    initNavigation() {
        const navTabs = document.querySelectorAll('.nav-tab');
        navTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const targetTab = tab.dataset.tab;
                this.switchTab(targetTab);
            });
        });

        // Sub-tabs for PRC-20
        const subTabs = document.querySelectorAll('.sub-tab');
        subTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const targetSubtab = tab.dataset.subtab;
                this.switchSubTab(targetSubtab);
            });
        });
    }

    switchTab(tabName) {
        // Update nav tabs
        document.querySelectorAll('.nav-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.tab === tabName);
        });

        // Update sections
        document.querySelectorAll('.section').forEach(section => {
            section.classList.toggle('active', section.id === `${tabName}-section`);
        });
    }

    switchSubTab(subtabName) {
        // Update sub-tabs
        document.querySelectorAll('.sub-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.subtab === subtabName);
        });

        // Update content
        document.querySelectorAll('.sub-tab-content').forEach(content => {
            content.classList.toggle('active', content.id === `${subtabName}-content`);
        });
    }

    // Wallet Events
    initWalletEvents() {
        // Create wallet
        document.getElementById('createWalletBtn').addEventListener('click', () => {
            this.createWallet();
        });

        // Import wallet
        document.getElementById('importWalletBtn').addEventListener('click', () => {
            const privkey = document.getElementById('importPrivkey').value.trim();
            if (privkey) {
                this.importWallet(privkey);
            } else {
                this.showToast('Error', 'Please enter a private key', 'error');
            }
        });

        // Sync wallet
        document.getElementById('syncWallet').addEventListener('click', () => {
            this.syncWallet();
        });

        // Disconnect wallet
        document.getElementById('disconnectWallet').addEventListener('click', () => {
            this.disconnectWallet();
        });

        // Confirm saved key
        document.getElementById('confirmSavedKey').addEventListener('click', () => {
            this.closeModal('privkeyModal');
        });

        // Send PEPE
        document.getElementById('sendPepeBtn').addEventListener('click', () => {
            const toAddress = document.getElementById('sendToAddress').value.trim();
            const amount = document.getElementById('sendAmount').value;
            if (toAddress && amount) {
                this.sendPepe(toAddress, amount);
            } else {
                this.showToast('Error', 'Please enter address and amount', 'error');
            }
        });
    }

    // Inscribe Events
    initInscribeEvents() {
        // Text inscription
        document.getElementById('inscribeTextBtn').addEventListener('click', () => {
            const text = document.getElementById('inscribeText').value;
            const contentType = document.getElementById('inscribeContentType').value;
            const toAddress = document.getElementById('inscribeToAddress').value.trim();
            
            if (text) {
                this.inscribeText(text, contentType, toAddress);
            } else {
                this.showToast('Error', 'Please enter text to inscribe', 'error');
            }
        });

        // Pepemap inscription
        document.getElementById('inscribePepemapBtn').addEventListener('click', () => {
            const blockHeight = document.getElementById('pepemapHeight').value;
            const toAddress = document.getElementById('pepemapToAddress').value.trim();
            this.inscribePepemap(blockHeight, toAddress);
        });
    }

    // PRC-20 Events
    initPRC20Events() {
        // Deploy token
        document.getElementById('deployTokenBtn').addEventListener('click', () => {
            const ticker = document.getElementById('deployTicker').value.trim();
            const maxSupply = document.getElementById('deployMaxSupply').value;
            const limitPerMint = document.getElementById('deployLimitPerMint').value;
            const toAddress = document.getElementById('deployToAddress').value.trim();
            
            if (ticker && maxSupply && limitPerMint) {
                this.deployToken(ticker, maxSupply, limitPerMint, toAddress);
            } else {
                this.showToast('Error', 'Please fill all required fields', 'error');
            }
        });

        // Mint token
        document.getElementById('mintTokenBtn').addEventListener('click', () => {
            const ticker = document.getElementById('mintTicker').value.trim();
            const amount = document.getElementById('mintAmount').value;
            const repeat = document.getElementById('mintRepeat').value || 1;
            const toAddress = document.getElementById('mintToAddress').value.trim();
            
            if (ticker && amount) {
                this.mintToken(ticker, amount, repeat, toAddress);
            } else {
                this.showToast('Error', 'Please fill ticker and amount', 'error');
            }
        });

        // Transfer token
        document.getElementById('transferTokenBtn').addEventListener('click', () => {
            const ticker = document.getElementById('transferTicker').value.trim();
            const amount = document.getElementById('transferAmount').value;
            const toAddress = document.getElementById('transferToAddress').value.trim();
            
            if (ticker && amount && toAddress) {
                this.transferToken(ticker, amount, toAddress);
            } else {
                this.showToast('Error', 'Please fill all required fields', 'error');
            }
        });

        // Live preview updates
        ['deployTicker', 'deployMaxSupply', 'deployLimitPerMint'].forEach(id => {
            document.getElementById(id).addEventListener('input', () => this.updateDeployPreview());
        });

        ['mintTicker', 'mintAmount'].forEach(id => {
            document.getElementById(id).addEventListener('input', () => this.updateMintPreview());
        });

        ['transferTicker', 'transferAmount'].forEach(id => {
            document.getElementById(id).addEventListener('input', () => this.updateTransferPreview());
        });
    }

    // File Mint Events
    initFileMintEvents() {
        const fileInput = document.getElementById('fileInput');
        const fileUploadArea = document.getElementById('fileUploadArea');
        const removeFileBtn = document.getElementById('removeFile');
        const inscribeFileBtn = document.getElementById('inscribeFileBtn');

        // File input change
        fileInput.addEventListener('change', (e) => {
            if (e.target.files.length > 0) {
                this.handleFileSelect(e.target.files[0]);
            }
        });

        // Drag and drop
        fileUploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            fileUploadArea.classList.add('drag-over');
        });

        fileUploadArea.addEventListener('dragleave', () => {
            fileUploadArea.classList.remove('drag-over');
        });

        fileUploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            fileUploadArea.classList.remove('drag-over');
            if (e.dataTransfer.files.length > 0) {
                this.handleFileSelect(e.dataTransfer.files[0]);
            }
        });

        // Remove file
        removeFileBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.clearFileSelection();
        });

        // Inscribe file
        inscribeFileBtn.addEventListener('click', () => {
            if (this.selectedFile) {
                const toAddress = document.getElementById('fileMintToAddress').value.trim();
                const metadata = document.getElementById('fileMetadata').value.trim();
                this.inscribeFile(toAddress, metadata);
            }
        });
    }

    // API Methods
    async createWallet() {
        this.showLoading('Creating wallet...');
        
        try {
            const response = await fetch('/api/wallet/create', {
                method: 'POST'
            });
            const data = await response.json();
            
            if (data.success) {
                this.saveSession(data.sessionId, data.address);
                
                // Show private key modal
                document.getElementById('newWalletAddress').textContent = data.address;
                document.getElementById('newWalletPrivkey').textContent = data.privkey;
                this.openModal('privkeyModal');
                
                this.updateWalletUI();
                this.showToast('Success', 'Wallet created successfully!', 'success');
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to create wallet: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async importWallet(privkey) {
        this.showLoading('Importing wallet...');
        
        try {
            const response = await fetch('/api/wallet/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ privkey })
            });
            const data = await response.json();
            
            if (data.success) {
                this.saveSession(data.sessionId, data.address);
                this.updateWalletUI();
                document.getElementById('importPrivkey').value = '';
                this.showToast('Success', 'Wallet imported successfully!', 'success');
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to import wallet: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async syncWallet() {
        if (!this.sessionId) {
            this.showToast('Error', 'No wallet connected', 'error');
            return;
        }

        this.showLoading('Syncing wallet...');
        
        try {
            const response = await fetch('/api/wallet/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId: this.sessionId })
            });
            const data = await response.json();
            
            if (data.success) {
                document.getElementById('walletBalance').textContent = `${data.balancePepe.toFixed(8)} PEPE`;
                document.getElementById('utxoCount').textContent = data.utxoCount;
                this.showToast('Success', 'Wallet synced successfully!', 'success');
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to sync wallet: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    disconnectWallet() {
        this.clearSession();
        this.updateWalletUI();
        this.showToast('Info', 'Wallet disconnected', 'info');
    }

    async sendPepe(toAddress, amount) {
        if (!this.sessionId) {
            this.showToast('Error', 'No wallet connected', 'error');
            return;
        }

        this.showLoading('Sending PEPE...');
        
        try {
            const response = await fetch('/api/wallet/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId: this.sessionId, toAddress, amount })
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `Transaction sent! TXID: ${data.txid.substring(0, 16)}...`, 'success');
                document.getElementById('sendToAddress').value = '';
                document.getElementById('sendAmount').value = '';
                this.syncWallet();
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to send: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async inscribeText(text, contentType, toAddress) {
        if (!this.sessionId) {
            this.showToast('Error', 'Please connect wallet first', 'error');
            return;
        }

        this.showLoading('Inscribing text...');
        
        try {
            const response = await fetch('/api/inscribe/text', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId: this.sessionId, text, contentType, toAddress })
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `Text inscribed! TXID: ${data.inscriptionTxid.substring(0, 16)}...`, 'success');
                document.getElementById('inscribeText').value = '';
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to inscribe: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async inscribePepemap(blockHeight, toAddress) {
        if (!this.sessionId) {
            this.showToast('Error', 'Please connect wallet first', 'error');
            return;
        }

        this.showLoading('Minting Pepemap...');
        
        try {
            const response = await fetch('/api/inscribe/pepemap', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    sessionId: this.sessionId, 
                    blockHeight: blockHeight || null, 
                    toAddress 
                })
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `Pepemap ${data.pepemap} minted! TXID: ${data.inscriptionTxid.substring(0, 16)}...`, 'success');
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to mint pepemap: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async deployToken(ticker, maxSupply, limitPerMint, toAddress) {
        if (!this.sessionId) {
            this.showToast('Error', 'Please connect wallet first', 'error');
            return;
        }

        this.showLoading('Deploying token...');
        
        try {
            const response = await fetch('/api/prc20/deploy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    sessionId: this.sessionId, 
                    ticker, 
                    maxSupply, 
                    limitPerMint, 
                    toAddress 
                })
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `Token ${ticker.toUpperCase()} deployed! TXID: ${data.inscriptionTxid.substring(0, 16)}...`, 'success');
                document.getElementById('deployTicker').value = '';
                document.getElementById('deployMaxSupply').value = '';
                document.getElementById('deployLimitPerMint').value = '';
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to deploy: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async mintToken(ticker, amount, repeat, toAddress) {
        if (!this.sessionId) {
            this.showToast('Error', 'Please connect wallet first', 'error');
            return;
        }

        this.showLoading(`Minting ${ticker.toUpperCase()}... (${repeat}x)`);
        
        try {
            const response = await fetch('/api/prc20/mint', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    sessionId: this.sessionId, 
                    ticker, 
                    amount, 
                    repeat,
                    toAddress 
                })
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `Minted ${amount} ${ticker.toUpperCase()} x${repeat}!`, 'success');
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to mint: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async transferToken(ticker, amount, toAddress) {
        if (!this.sessionId) {
            this.showToast('Error', 'Please connect wallet first', 'error');
            return;
        }

        this.showLoading('Transferring tokens...');
        
        try {
            const response = await fetch('/api/prc20/transfer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    sessionId: this.sessionId, 
                    ticker, 
                    amount, 
                    toAddress 
                })
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `Transferred ${amount} ${ticker.toUpperCase()}! TXID: ${data.inscriptionTxid.substring(0, 16)}...`, 'success');
                document.getElementById('transferTicker').value = '';
                document.getElementById('transferAmount').value = '';
                document.getElementById('transferToAddress').value = '';
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to transfer: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async inscribeFile(toAddress, metadata) {
        if (!this.sessionId) {
            this.showToast('Error', 'Please connect wallet first', 'error');
            return;
        }

        if (!this.selectedFile) {
            this.showToast('Error', 'Please select a file', 'error');
            return;
        }

        this.showLoading('Inscribing file...');
        
        try {
            const formData = new FormData();
            formData.append('file', this.selectedFile);
            formData.append('sessionId', this.sessionId);
            if (toAddress) formData.append('toAddress', toAddress);
            if (metadata) formData.append('metadata', metadata);

            const response = await fetch('/api/inscribe/file', {
                method: 'POST',
                body: formData
            });
            const data = await response.json();
            
            if (data.success) {
                this.showToast('Success', `File inscribed! TXID: ${data.inscriptionTxid.substring(0, 16)}...`, 'success');
                this.clearFileSelection();
            } else {
                this.showToast('Error', data.error, 'error');
            }
        } catch (error) {
            this.showToast('Error', 'Failed to inscribe file: ' + error.message, 'error');
        } finally {
            this.hideLoading();
        }
    }

    // File handling
    handleFileSelect(file) {
        // Check file size (1MB limit)
        if (file.size > 1024 * 1024) {
            this.showToast('Error', 'File size exceeds 1MB limit', 'error');
            return;
        }

        this.selectedFile = file;
        
        // Update UI
        document.querySelector('.upload-placeholder').style.display = 'none';
        document.getElementById('filePreview').style.display = 'block';
        document.getElementById('fileName').textContent = file.name;
        document.getElementById('fileSize').textContent = this.formatFileSize(file.size);
        document.getElementById('fileType').textContent = file.type || 'Unknown';
        document.getElementById('inscribeFileBtn').disabled = false;

        // Show preview if possible
        const previewContent = document.getElementById('previewContent');
        previewContent.innerHTML = '';

        if (file.type.startsWith('image/')) {
            const img = document.createElement('img');
            img.src = URL.createObjectURL(file);
            previewContent.appendChild(img);
        } else if (file.type.startsWith('video/')) {
            const video = document.createElement('video');
            video.src = URL.createObjectURL(file);
            video.controls = true;
            previewContent.appendChild(video);
        } else if (file.type.startsWith('audio/')) {
            const audio = document.createElement('audio');
            audio.src = URL.createObjectURL(file);
            audio.controls = true;
            previewContent.appendChild(audio);
        } else {
            previewContent.innerHTML = '<p style="color: var(--text-secondary);">Preview not available for this file type</p>';
        }
    }

    clearFileSelection() {
        this.selectedFile = null;
        document.getElementById('fileInput').value = '';
        document.querySelector('.upload-placeholder').style.display = 'block';
        document.getElementById('filePreview').style.display = 'none';
        document.getElementById('previewContent').innerHTML = '';
        document.getElementById('inscribeFileBtn').disabled = true;
    }

    formatFileSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(2) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    // Preview updates
    updateDeployPreview() {
        const ticker = document.getElementById('deployTicker').value.toLowerCase() || '';
        const max = document.getElementById('deployMaxSupply').value || '';
        const lim = document.getElementById('deployLimitPerMint').value || '';
        
        const preview = {
            p: 'prc-20',
            op: 'deploy',
            tick: ticker,
            max: max,
            lim: lim
        };
        
        document.getElementById('deployPreview').textContent = JSON.stringify(preview, null, 2);
    }

    updateMintPreview() {
        const ticker = document.getElementById('mintTicker').value.toLowerCase() || '';
        const amt = document.getElementById('mintAmount').value || '';
        
        const preview = {
            p: 'prc-20',
            op: 'mint',
            tick: ticker,
            amt: amt
        };
        
        document.getElementById('mintPreview').textContent = JSON.stringify(preview, null, 2);
    }

    updateTransferPreview() {
        const ticker = document.getElementById('transferTicker').value.toLowerCase() || '';
        const amt = document.getElementById('transferAmount').value || '';
        
        const preview = {
            p: 'prc-20',
            op: 'transfer',
            tick: ticker,
            amt: amt
        };
        
        document.getElementById('transferPreview').textContent = JSON.stringify(preview, null, 2);
    }

    // UI Updates
    updateWalletUI() {
        const walletStatusCard = document.getElementById('walletStatusCard');
        const walletActions = document.getElementById('walletActions');
        const sendCard = document.getElementById('sendCard');

        if (this.sessionId && this.walletAddress) {
            walletStatusCard.style.display = 'block';
            walletActions.style.display = 'none';
            sendCard.style.display = 'block';
            document.getElementById('walletAddress').textContent = this.walletAddress;
        } else {
            walletStatusCard.style.display = 'none';
            walletActions.style.display = 'grid';
            sendCard.style.display = 'none';
        }
    }

    async checkNetworkStatus() {
        const statusDot = document.querySelector('.status-dot');
        const statusText = document.getElementById('networkStatus');

        try {
            const response = await fetch('/api/network/info');
            const data = await response.json();

            if (data.success) {
                statusDot.classList.add('connected');
                statusDot.classList.remove('error');
                statusText.textContent = `${data.network.toUpperCase()} - Block ${data.data.blocks}`;
            } else {
                statusDot.classList.add('error');
                statusDot.classList.remove('connected');
                statusText.textContent = 'Connection Error';
            }
        } catch (error) {
            statusDot.classList.add('error');
            statusDot.classList.remove('connected');
            statusText.textContent = 'Offline';
        }
    }

    // Modal handling
    openModal(modalId) {
        document.getElementById(modalId).classList.add('active');
    }

    closeModal(modalId) {
        document.getElementById(modalId).classList.remove('active');
    }

    // Loading overlay
    showLoading(text = 'Processing...') {
        document.getElementById('loadingText').textContent = text;
        document.getElementById('loadingOverlay').classList.add('active');
    }

    hideLoading() {
        document.getElementById('loadingOverlay').classList.remove('active');
    }

    // Toast notifications
    showToast(title, message, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <div class="toast-title">${title}</div>
            <div class="toast-message">${message}</div>
        `;
        
        container.appendChild(toast);
        
        // Remove after 5 seconds
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(100%)';
            setTimeout(() => toast.remove(), 300);
        }, 5000);
    }
}

// Utility functions
function copyToClipboard(elementId) {
    const element = document.getElementById(elementId);
    const text = element.textContent;
    
    navigator.clipboard.writeText(text).then(() => {
        // Show brief feedback
        const originalText = element.textContent;
        element.style.color = 'var(--success-color)';
        setTimeout(() => {
            element.style.color = '';
        }, 500);
    }).catch(err => {
        console.error('Failed to copy:', err);
    });
}

function togglePassword(inputId) {
    const input = document.getElementById(inputId);
    input.type = input.type === 'password' ? 'text' : 'password';
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.pepeMinter = new PepeMinter();
});
