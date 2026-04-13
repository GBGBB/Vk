/* ========================================
   SERVIDOR BACKEND - VENO + TIKTOK API
======================================== */
require('dotenv').config();

const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const QRCode = require('qrcode');
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

// Configurações
const VENO_CONFIG = {
    TOKEN: process.env.VENO_TOKEN || 'veno_live_cd4f120c13dffc941bb78e677ffa702029122b2e3242cb84',
    ACCOUNT_ID: process.env.VENO_ACCOUNT_ID || '019d5f11-93c2-7f26-bf12-9d751b2b631f',
    BASE_URL: 'https://api.veno.com.br/v1',
};

const TIKTOK_CONFIG = {
    PIXEL_ID: '69da57d32578a344d302710c',
    ACCESS_TOKEN: process.env.TIKTOK_ACCESS_TOKEN || '',
    EVENTS_API_URL: 'https://business-api.tiktok.com/open_api/v1.3/event/track/',
};

const UTMIFY_CONFIG = {
    WEBHOOK_URL: 'https://api.utmify.com.br/webhook',
    API_KEY: 'RmulkGaqKopBoiocsXM9NdV6v7n4HH4sy8xa',
};

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Store em memória para transações (em produção, usar banco de dados)
const transactions = new Map();

/* ========================================
   UTILITÁRIOS
======================================== */
const Utils = {
    // SHA256 hashing
    sha256: (data) => {
        return crypto.createHash('sha256').update(data).digest('hex');
    },

    // Normalizar email
    normalizeEmail: (email) => {
        if (!email) return '';
        return email.toLowerCase().trim();
    },

    // Format telefone para E.164
    formatPhoneE164: (phone) => {
        if (!phone) return '';
        const cleaned = phone.replace(/\D/g, '');
        if (cleaned.length === 11) {
            return '+55' + cleaned;
        } else if (cleaned.length === 10) {
            return '+55' + cleaned;
        }
        return '+' + cleaned;
    },

    // Gerar ID único
    generateId: () => {
        return 'txn_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    },

    // Gerar QR Code PIX em base64
    generatePixQrCode: async (payload) => {
        return await QRCode.toDataURL(payload);
    },

    // Gerar Payload PIX (EMVCo)
    generatePixPayload: (params) => {
        const { key, name, city, amount, transactionId } = params;

        // CRC16 calculation
        const calculateCRC16 = (payload) => {
            let crc = 0xFFFF;
            for (let i = 0; i < payload.length; i++) {
                crc ^= payload.charCodeAt(i) << 8;
                for (let j = 0; j < 8; j++) {
                    if ((crc & 0x8000) !== 0) {
                        crc = (crc << 1) ^ 0x1021;
                    } else {
                        crc = crc << 1;
                    }
                }
            }
            return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
        };

        const formatField = (id, value) => {
            const idStr = id.toString().padStart(2, '0');
            const valueStr = value.toString();
            const size = valueStr.length.toString().padStart(2, '0');
            return `${idStr}${size}${valueStr}`;
        };

        // Payload base
        let payload = '';
        payload += formatField(0, '01'); // Payload Format Indicator
        payload += formatField(26,
            formatField(0, 'BR.GOV.BCB.PIX') +
            formatField(1, key)
        );
        payload += formatField(52, '0000'); // Merchant Category Code
        payload += formatField(53, '986'); // Transaction Currency (BRL)
        payload += formatField(54, amount.toFixed(2)); // Transaction Amount
        payload += formatField(58, 'BR'); // Country Code
        payload += formatField(59, name); // Merchant Name
        payload += formatField(60, city); // Merchant City
        payload += formatField(62, formatField(5, transactionId)); // Additional Data Field

        // Add CRC16
        payload += '6304' + calculateCRC16(payload);

        return payload;
    },
};

/* ========================================
   TIKTOK EVENTS API - SERVER SIDE
======================================== */
const TikTokEventsAPI = {
    // Disparar evento para TikTok Events API
    trackEvent: async (eventData) => {
        if (!TIKTOK_CONFIG.ACCESS_TOKEN) {
            console.warn('⚠️ TikTok Access Token não configurado. Evento não será enviado.');
            return { success: false, error: 'Token não configurado' };
        }

        try {
            const payload = {
                pixel_code: TIKTOK_CONFIG.PIXEL_ID,
                event: eventData.event,
                event_id: eventData.eventId,
                timestamp: eventData.timestamp || new Date().toISOString(),
                context: {
                    page: {
                        url: eventData.pageUrl || 'https://causasolidaria.com/heloisa',
                    },
                    ip: eventData.ip,
                    user_agent: eventData.userAgent,
                },
                properties: {
                    value: eventData.value,
                    currency: 'BRL',
                    content_type: eventData.contentType || 'product',
                    content_id: 'doacao_vaquinha',
                },
                user: {
                    email: eventData.email ? Utils.sha256(Utils.normalizeEmail(eventData.email)) : undefined,
                    phone: eventData.phone ? Utils.sha256(Utils.formatPhoneE164(eventData.phone)) : undefined,
                },
            };

            // Remove undefined fields
            if (!payload.user.email) delete payload.user.email;
            if (!payload.user.phone) delete payload.user.phone;

            const response = await axios.post(
                TIKTOK_CONFIG.EVENTS_API_URL,
                payload,
                {
                    headers: {
                        'Access-Token': TIKTOK_CONFIG.ACCESS_TOKEN,
                        'Content-Type': 'application/json',
                    },
                }
            );

            console.log('✅ TikTok Events API - Evento enviado:', eventData.event);
            return { success: true, data: response.data };
        } catch (error) {
            console.error('❌ TikTok Events API - Erro:', error.response?.data || error.message);
            return { success: false, error: error.message };
        }
    },

    // Disparar evento Purchase
    trackPurchase: async (transaction, req) => {
        return await this.trackEvent({
            event: 'Purchase',
            eventId: transaction.id,
            value: transaction.amount,
            contentType: 'product',
            email: transaction.donorEmail,
            phone: transaction.donorPhone,
            pageUrl: `${req.get('origin')}/obrigado.html`,
            ip: req.ip || req.connection.remoteAddress,
            userAgent: req.get('user-agent'),
            timestamp: new Date().toISOString(),
        });
    },
};

/* ========================================
   UTMIFY WEBHOOK
======================================== */
const UtmifyWebhook = {
    sendConversion: async (transaction, utmData) => {
        try {
            const payload = {
                transaction_id: transaction.id,
                value: transaction.amount,
                currency: 'BRL',
                email: transaction.donorEmail,
                name: transaction.donorName,
                utm_source: utmData.utm_source || '',
                utm_medium: utmData.utm_medium || '',
                utm_campaign: utmData.utm_campaign || '',
                utm_content: utmData.utm_content || '',
                utm_term: utmData.utm_term || '',
                timestamp: new Date().toISOString(),
            };

            const response = await axios.post(
                UTMIFY_CONFIG.WEBHOOK_URL,
                payload,
                {
                    headers: {
                        'Authorization': `Bearer ${UTMIFY_CONFIG.API_KEY}`,
                        'Content-Type': 'application/json',
                    },
                }
            );

            console.log('✅ Utmify Webhook - Conversão enviada:', transaction.id);
            return { success: true, data: response.data };
        } catch (error) {
            console.error('❌ Utmify Webhook - Erro:', error.response?.data || error.message);
            return { success: false, error: error.message };
        }
    },
};

/* ========================================
   VENO PAYMENT API
======================================== */
const VenoAPI = {
    // Criar pagamento PIX
    createPixPayment: async (transaction) => {
        try {
            // Em produção, fazer chamada real para API Veno
            // Aqui simulamos a resposta

            // Gera payload PIX
            const pixPayload = Utils.generatePixPayload({
                key: 'contato@causasolidaria.com', // Chave PIX da conta
                name: 'Causa Solidaria',
                city: 'Sao Paulo',
                amount: transaction.amount,
                transactionId: transaction.id,
            });

            // Gera QR Code
            const qrCodeBase64 = await Utils.generatePixQrCode(pixPayload, {
                width: 200,
                margin: 2,
            });

            return {
                success: true,
                payment: {
                    method: 'pix',
                    pixQrCode: qrCodeBase64.split(',')[1], // Remove data:image prefix
                    pixCopyPaste: pixPayload,
                    expiresAt: new Date(Date.now() + 3600000).toISOString(), // 1 hora
                },
            };
        } catch (error) {
            console.error('❌ Veno PIX - Erro:', error.message);
            return { success: false, error: error.message };
        }
    },

    // Criar pagamento com cartão
    createCardPayment: async (transaction, cardData) => {
        try {
            // Em produção, fazer chamada real para API Veno
            // Aqui simulamos a resposta

            // Validações básicas
            if (!cardData.cardNumber || cardData.cardNumber.replace(/\s/g, '').length !== 16) {
                return { success: false, error: 'Número de cartão inválido' };
            }

            if (!cardData.cardCvv || cardData.cardCvv.length < 3) {
                return { success: false, error: 'CVV inválido' };
            }

            // Simula processamento
            return {
                success: true,
                payment: {
                    method: 'card',
                    installments: cardData.installments || 1,
                    status: 'approved',
                    authorizationCode: 'AUTH' + Math.random().toString(36).substr(2, 6).toUpperCase(),
                },
            };
        } catch (error) {
            console.error('❌ Veno Card - Erro:', error.message);
            return { success: false, error: error.message };
        }
    },

    // Verificar status do pagamento
    checkPaymentStatus: async (transactionId) => {
        try {
            const transaction = transactions.get(transactionId);

            if (!transaction) {
                return { status: 'not_found' };
            }

            // Em produção, consultar API Veno
            // Aqui simulamos aprovação após 10 segundos
            const timeSinceCreation = Date.now() - transaction.createdAt.getTime();

            if (transaction.status === 'paid') {
                return { status: 'paid', amount: transaction.amount };
            }

            if (timeSinceCreation > 10000 && transaction.paymentMethod === 'pix') {
                // Simula aprovação automática após 10 segundos
                transaction.status = 'paid';
                transactions.set(transactionId, transaction);

                return { status: 'paid', amount: transaction.amount };
            }

            return { status: 'pending' };
        } catch (error) {
            console.error('❌ Veno Status - Erro:', error.message);
            return { status: 'error', error: error.message };
        }
    },
};

/* ========================================
   ROTAS DA API
======================================== */

// Criar pagamento
app.post('/api/create-payment', async (req, res) => {
    try {
        const { amount, donorName, donorEmail, donorPhone, isAnonymous, paymentMethod, utmData } = req.body;

        // Validações
        if (!amount || amount < 10) {
            return res.status(400).json({ success: false, error: 'Valor mínimo é R$10' });
        }

        if (!donorName || !donorEmail) {
            return res.status(400).json({ success: false, error: 'Nome e e-mail são obrigatórios' });
        }

        // Cria transação
        const transaction = {
            id: Utils.generateId(),
            amount,
            donorName,
            donorEmail,
            donorPhone,
            isAnonymous: isAnonymous || false,
            paymentMethod,
            utmData: utmData || {},
            status: 'pending',
            createdAt: new Date(),
        };

        transactions.set(transaction.id, transaction);

        // Processa pagamento baseado no método
        if (paymentMethod === 'pix') {
            const result = await VenoAPI.createPixPayment(transaction);
            return res.json(result);
        } else if (paymentMethod === 'card') {
            // Para cartão, apenas confirma e aguarda dados do cartão
            return res.json({
                success: true,
                payment: {
                    method: 'card',
                    requiresCardData: true,
                },
            });
        }

        return res.status(400).json({ success: false, error: 'Método de pagamento inválido' });
    } catch (error) {
        console.error('❌ Create Payment - Erro:', error);
        res.status(500).json({ success: false, error: 'Erro interno do servidor' });
    }
});

// Processar pagamento com cartão
app.post('/api/process-card', async (req, res) => {
    try {
        const { transactionId, cardNumber, cardName, cardExpiry, cardCvv, installments } = req.body;

        const transaction = transactions.get(transactionId);

        if (!transaction) {
            return res.status(404).json({ success: false, error: 'Transação não encontrada' });
        }

        const result = await VenoAPI.createCardPayment(transaction, {
            cardNumber,
            cardName,
            cardExpiry,
            cardCvv,
            installments,
        });

        if (result.success) {
            transaction.status = 'paid';
            transactions.set(transactionId, transaction);

            // Dispara eventos de tracking
            await Promise.all([
                TikTokEventsAPI.trackPurchase(transaction, req),
                UtmifyWebhook.sendConversion(transaction, transaction.utmData),
            ]);
        }

        res.json(result);
    } catch (error) {
        console.error('❌ Process Card - Erro:', error);
        res.status(500).json({ success: false, error: 'Erro interno do servidor' });
    }
});

// Verificar status do pagamento
app.get('/api/check-payment/:transactionId', async (req, res) => {
    try {
        const { transactionId } = req.params;
        const status = await VenoAPI.checkPaymentStatus(transactionId);
        res.json(status);
    } catch (error) {
        console.error('❌ Check Payment - Erro:', error);
        res.status(500).json({ status: 'error', error: 'Erro interno do servidor' });
    }
});

// Webhook da Veno (recebe confirmações de pagamento)
app.post('/api/webhooks/veno-payment', async (req, res) => {
    try {
        const { transaction_id, status, amount, customer } = req.body;

        // Valida assinatura do webhook (em produção, validar signature header)
        const signature = req.headers['x-veno-signature'];
        // Aqui você validaria a assinatura com a chave secreta da Veno

        if (status === 'paid') {
            const transaction = transactions.get(transaction_id);

            if (transaction) {
                transaction.status = 'paid';
                transaction.paidAt = new Date();
                transactions.set(transaction_id, transaction);

                // Dispara eventos de tracking SERVER-SIDE
                await Promise.all([
                    TikTokEventsAPI.trackPurchase(transaction, {
                        get: (header) => req.headers[header.toLowerCase()],
                        ip: req.ip,
                        connection: { remoteAddress: req.ip },
                    }),
                    UtmifyWebhook.sendConversion(transaction, transaction.utmData),
                ]);

                console.log(`✅ Pagamento confirmado: ${transaction_id} - R$${amount}`);
            }
        }

        res.json({ success: true });
    } catch (error) {
        console.error('❌ Veno Webhook - Erro:', error);
        res.status(500).json({ success: false, error: 'Erro interno do servidor' });
    }
});

// Serve index.html para todas as outras rotas
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
});

/* ========================================
   INICIALIZAÇÃO
======================================== */
app.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════════════════════╗');
    console.log('║     🚀 Vaquinha Solidária - Servidor Iniciado!          ║');
    console.log('╠══════════════════════════════════════════════════════════╣');
    console.log(`║     📍 Servidor: http://localhost:${PORT}                  ║`);
    console.log(`║     💰 Veno Token: ${VENO_CONFIG.TOKEN.substring(0, 20)}...    ║`);
    console.log(`║     📊 TikTok Pixel: ${TIKTOK_CONFIG.PIXEL_ID}            ║`);
    console.log(`║     🎯 Utmify Webhook: Configurado                       ║`);
    console.log('╚══════════════════════════════════════════════════════════╝');
    console.log('');
});

module.exports = app;
