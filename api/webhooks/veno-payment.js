const TikTokEventsAPI = require('../create-payment').TikTokEventsAPI;
const UtmifyWebhook = require('../create-payment').UtmifyWebhook;

// Store em memória (usar banco real em produção)
const transactions = new Map();

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Veno-Signature');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { transaction_id, status, amount, customer } = req.body;
        const signature = req.headers['x-veno-signature'];

        // TODO: Validar assinatura da Veno em produção
        // const isValidSignature = verifyVenoSignature(signature, req.body);

        if (status === 'paid') {
            const transaction = transactions.get(transaction_id);

            if (transaction) {
                transaction.status = 'paid';
                transaction.paidAt = new Date();
                transactions.set(transaction_id, transaction);

                // Dispara eventos server-side
                await Promise.all([
                    TikTokEventsAPI.trackEvent({
                        event: 'Purchase',
                        eventId: transaction.id,
                        value: transaction.amount,
                        contentType: 'product',
                        email: transaction.donorEmail,
                        phone: transaction.donorPhone,
                        ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress,
                        userAgent: req.headers['user-agent'],
                        timestamp: new Date().toISOString(),
                    }),
                    UtmifyWebhook.sendConversion(transaction, transaction.utmData),
                ]);

                console.log(`✅ Pagamento confirmado: ${transaction_id} - R$${amount}`);
            }
        }

        return res.status(200).json({ success: true });

    } catch (error) {
        console.error('Veno Webhook Error:', error);
        return res.status(500).json({ success: false, error: 'Erro interno do servidor' });
    }
};
