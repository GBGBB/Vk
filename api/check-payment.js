const transactions = new Map();

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const transactionId = req.query.id || req.url.split('/').pop();

    if (!transactionId) {
        return res.status(400).json({ error: 'Transaction ID required' });
    }

    try {
        // Em produção, consultar banco de dados real
        const transaction = transactions.get(transactionId);

        if (!transaction) {
            return res.status(404).json({ status: 'not_found' });
        }

        if (transaction.status === 'paid') {
            return res.status(200).json({ status: 'paid', amount: transaction.amount });
        }

        // Simula aprovação após 10 segundos para PIX
        const timeSinceCreation = Date.now() - transaction.createdAt.getTime();
        if (timeSinceCreation > 10000 && transaction.paymentMethod === 'pix') {
            transaction.status = 'paid';
            transactions.set(transactionId, transaction);
            return res.status(200).json({ status: 'paid', amount: transaction.amount });
        }

        return res.status(200).json({ status: 'pending' });

    } catch (error) {
        console.error('Check Payment Error:', error);
        return res.status(500).json({ status: 'error', error: error.message });
    }
};
