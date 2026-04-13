const TikTokEventsAPI = require('./create-payment').TikTokEventsAPI;
const UtmifyWebhook = require('./create-payment').UtmifyWebhook;

// Store em memória (usar banco real em produção)
const transactions = new Map();

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { transactionId, cardNumber, cardName, cardExpiry, cardCvv, installments } = req.body;

        if (!transactionId) {
            return res.status(400).json({ success: false, error: 'Transaction ID required' });
        }

        const transaction = transactions.get(transactionId);

        if (!transaction) {
            return res.status(404).json({ success: false, error: 'Transação não encontrada' });
        }

        // Validações básicas do cartão
        if (!cardNumber || cardNumber.replace(/\s/g, '').length !== 16) {
            return res.status(400).json({ success: false, error: 'Número de cartão inválido' });
        }

        if (!cardCvv || cardCvv.length < 3) {
            return res.status(400).json({ success: false, error: 'CVV inválido' });
        }

        // Simula processamento aprovado
        transaction.status = 'paid';
        transaction.paidAt = new Date();
        transactions.set(transactionId, transaction);

        // Dispara eventos de tracking
        await Promise.all([
            TikTokEventsAPI.trackEvent({
                event: 'Purchase',
                eventId: transaction.id,
                value: transaction.amount,
                contentType: 'product',
                email: transaction.donorEmail,
                phone: transaction.donorPhone,
                pageUrl: process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}/obrigado.html` : 'http://localhost:3000/obrigado.html',
                ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress,
                userAgent: req.headers['user-agent'],
                timestamp: new Date().toISOString(),
            }),
            UtmifyWebhook.sendConversion(transaction, transaction.utmData),
        ]);

        return res.status(200).json({
            success: true,
            payment: {
                method: 'card',
                installments: installments || 1,
                status: 'approved',
                authorizationCode: 'AUTH' + Math.random().toString(36).substr(2, 6).toUpperCase(),
            },
        });

    } catch (error) {
        console.error('Process Card Error:', error);
        return res.status(500).json({ success: false, error: 'Erro interno do servidor' });
    }
};
