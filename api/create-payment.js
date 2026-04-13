const crypto = require('crypto');
const QRCode = require('qrcode');

// Configurações
const VENO_CONFIG = {
    TOKEN: process.env.VENO_TOKEN || 'veno_live_cd4f120c13dffc941bb78e677ffa702029122b2e3242cb84',
    ACCOUNT_ID: process.env.VENO_ACCOUNT_ID || '019d5f11-93c2-7f26-bf12-9d751b2b631f',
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

// Store em memória (em produção usar banco como Redis/Supabase)
const transactions = new Map();

// Utils
const Utils = {
    sha256: (data) => crypto.createHash('sha256').update(data).digest('hex'),
    normalizeEmail: (email) => email ? email.toLowerCase().trim() : '',
    formatPhoneE164: (phone) => {
        if (!phone) return '';
        const cleaned = phone.replace(/\D/g, '');
        return cleaned.length >= 10 ? '+55' + cleaned : '+' + cleaned;
    },
    generateId: () => 'txn_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),

    generatePixPayload: (params) => {
        const { key, name, city, amount, transactionId } = params;

        const calculateCRC16 = (payload) => {
            let crc = 0xFFFF;
            for (let i = 0; i < payload.length; i++) {
                crc ^= payload.charCodeAt(i) << 8;
                for (let j = 0; j < 8; j++) {
                    crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1;
                }
            }
            return (crc & 0xFFFF).toString(16).toUpperCase().padStart(4, '0');
        };

        const formatField = (id, value) => {
            const idStr = id.toString().padStart(2, '0');
            const valueStr = value.toString();
            return `${idStr}${valueStr.length.toString().padStart(2, '0')}${valueStr}`;
        };

        let payload = '';
        payload += formatField(0, '01');
        payload += formatField(26, formatField(0, 'BR.GOV.BCB.PIX') + formatField(1, key));
        payload += formatField(52, '0000');
        payload += formatField(53, '986');
        payload += formatField(54, amount.toFixed(2));
        payload += formatField(58, 'BR');
        payload += formatField(59, name);
        payload += formatField(60, city);
        payload += formatField(62, formatField(5, transactionId));
        payload += '6304' + calculateCRC16(payload);

        return payload;
    },
};

// TikTok Events API
const TikTokEventsAPI = {
    trackEvent: async (eventData) => {
        if (!TIKTOK_CONFIG.ACCESS_TOKEN) return { success: false };

        try {
            const payload = {
                pixel_code: TIKTOK_CONFIG.PIXEL_ID,
                event: eventData.event,
                event_id: eventData.eventId,
                timestamp: eventData.timestamp || new Date().toISOString(),
                context: {
                    page: { url: eventData.pageUrl },
                    ip: eventData.ip,
                    user_agent: eventData.userAgent,
                },
                properties: {
                    value: eventData.value,
                    currency: 'BRL',
                    content_type: eventData.contentType || 'product',
                    content_id: 'doacao_vaquinha',
                },
                user: {},
            };

            if (eventData.email) payload.user.email = Utils.sha256(Utils.normalizeEmail(eventData.email));
            if (eventData.phone) payload.user.phone = Utils.sha256(Utils.formatPhoneE164(eventData.phone));

            await fetch(TIKTOK_CONFIG.EVENTS_API_URL, {
                method: 'POST',
                headers: {
                    'Access-Token': TIKTOK_CONFIG.ACCESS_TOKEN,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(payload),
            });

            return { success: true };
        } catch (error) {
            console.error('TikTok API Error:', error);
            return { success: false };
        }
    },
};

// Utmify Webhook
const UtmifyWebhook = {
    sendConversion: async (transaction, utmData) => {
        try {
            await fetch(UTMIFY_CONFIG.WEBHOOK_URL, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${UTMIFY_CONFIG.API_KEY}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    transaction_id: transaction.id,
                    value: transaction.amount,
                    currency: 'BRL',
                    email: transaction.donorEmail,
                    name: transaction.donorName,
                    ...utmData,
                    timestamp: new Date().toISOString(),
                }),
            });
            return { success: true };
        } catch (error) {
            console.error('Utmify Error:', error);
            return { success: false };
        }
    },
};

// Handler principal
module.exports = async (req, res) => {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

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

        // Processa PIX
        if (paymentMethod === 'pix') {
            const pixPayload = Utils.generatePixPayload({
                key: 'contato@causasolidaria.com',
                name: 'Causa Solidaria',
                city: 'Sao Paulo',
                amount: transaction.amount,
                transactionId: transaction.id,
            });

            const qrCodeBase64 = await QRCode.toDataURL(pixPayload, { width: 200, margin: 2 });

            return res.status(200).json({
                success: true,
                payment: {
                    method: 'pix',
                    pixQrCode: qrCodeBase64.split(',')[1],
                    pixCopyPaste: pixPayload,
                    expiresAt: new Date(Date.now() + 3600000).toISOString(),
                },
            });
        }

        // Processa Cartão
        if (paymentMethod === 'card') {
            return res.status(200).json({
                success: true,
                payment: {
                    method: 'card',
                    requiresCardData: true,
                },
            });
        }

        return res.status(400).json({ success: false, error: 'Método de pagamento inválido' });

    } catch (error) {
        console.error('Create Payment Error:', error);
        return res.status(500).json({ success: false, error: 'Erro interno do servidor' });
    }
};
