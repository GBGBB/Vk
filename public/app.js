/* ========================================
   VÁRIVEIS GLOBAIS E CONFIGURAÇÕES
======================================== */
const CONFIG = {
    GOAL_AMOUNT: 50000,
    CURRENT_AMOUNT: 37550,
    CAMPAIGN_DEADLINE: '2026-04-30T23:59:59',
    API_BASE_URL: '/api',
    TIKTOK_PIXEL_ID: '69da57d32578a344d302710c',
    UTMIFY_WEBHOOK: 'https://api.utmify.com.br/webhook',
    UTMIFY_API_KEY: 'RmulkGaqKopBoiocsXM9NdV6v7n4HH4sy8xa',
};

let selectedAmount = null;
let currentTransaction = null;

/* ========================================
   TIKTOK PIXEL - CLIENT SIDE
======================================== */
const TikTokPixel = {
    // PageView - disparado automaticamente no load
    pageView: function() {
        if (typeof ttq !== 'undefined') {
            ttq.track('PageView');
        }
    },

    // ViewContent - quando carrega a página da campanha
    viewContent: function() {
        if (typeof ttq !== 'undefined') {
            ttq.track('ViewContent', {
                content_type: 'campaign',
                content_id: 'vaquinha_heloisa',
            });
        }
    },

    // InitiateCheckout - ao clicar em botão de doação
    initiateCheckout: function(amount) {
        if (typeof ttq !== 'undefined') {
            ttq.track('InitiateCheckout', {
                value: amount,
                currency: 'BRL',
                content_type: 'donation',
                content_id: 'doacao_vaquinha',
            });
        }
    },

    // AddPaymentInfo - ao preencher dados de pagamento
    addPaymentInfo: function(amount, paymentMethod) {
        if (typeof ttq !== 'undefined') {
            ttq.track('AddPaymentInfo', {
                value: amount,
                currency: 'BRL',
                content_type: 'donation',
                content_id: 'doacao_vaquinha',
                payment_method: paymentMethod,
            });
        }
    },

    // Purchase - na página /obrigado após confirmação
    purchase: function(transactionId, amount, email, phone) {
        if (typeof ttq !== 'undefined') {
            ttq.track('Purchase', {
                value: amount,
                currency: 'BRL',
                content_type: 'product',
                content_id: 'doacao_vaquinha',
                event_id: transactionId,
                email: email,
                phone: phone,
            });
        }
    },
};

/* ========================================
   UTILITÁRIOS
======================================== */
const Utils = {
    formatCurrency: function(value) {
        return value.toLocaleString('pt-BR', {
            style: 'currency',
            currency: 'BRL',
        });
    },

    generateTransactionId: function() {
        return 'txn_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    },

    // SHA256 hashing para dados do usuário
    sha256: async function(message) {
        const msgBuffer = new TextEncoder().encode(message);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    },

    // Normalizar email para hashing
    normalizeEmail: function(email) {
        if (!email) return '';
        return email.toLowerCase().trim();
    },

    // Format telefone para E.164
    formatPhoneE164: function(phone) {
        if (!phone) return '';
        const cleaned = phone.replace(/\D/g, '');
        if (cleaned.length === 11) {
            return '+55' + cleaned;
        } else if (cleaned.length === 10) {
            return '+55' + cleaned;
        }
        return '+' + cleaned;
    },

    // Capturar dados UTM da sessão
    getUtmData: function() {
        return {
            utm_source: sessionStorage.getItem('utm_source') || '',
            utm_medium: sessionStorage.getItem('utm_medium') || '',
            utm_campaign: sessionStorage.getItem('utm_campaign') || '',
            utm_content: sessionStorage.getItem('utm_content') || '',
            utm_term: sessionStorage.getItem('utm_term') || '',
        };
    },

    // Debounce para performance
    debounce: function(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    },
};

/* ========================================
   GERENCIAMENTO DE DOAÇÕES
======================================== */
const DonationManager = {
    init: function() {
        this.setupAmountButtons();
        this.setupPaymentMethod();
        this.setupFormSubmit();
        this.setupRecentDonations();
        this.updateProgressBar();
    },

    setupAmountButtons: function() {
        const buttons = document.querySelectorAll('.amount-btn');

        buttons.forEach(button => {
            button.addEventListener('click', () => {
                // Remove seleção anterior
                buttons.forEach(btn => btn.classList.remove('selected'));

                // Seleciona novo
                button.classList.add('selected');
                selectedAmount = parseFloat(button.dataset.value);

                // Limpa campo personalizado
                document.getElementById('custom-amount').value = '';

                // Track TikTok Pixel
                TikTokPixel.initiateCheckout(selectedAmount);
            });
        });

        // Campo personalizado
        const customAmountInput = document.getElementById('custom-amount');
        customAmountInput.addEventListener('input', () => {
            buttons.forEach(btn => btn.classList.remove('selected'));
            const value = parseFloat(customAmountInput.value);
            selectedAmount = value || 0;

            if (value > 0) {
                TikTokPixel.initiateCheckout(value);
            }
        });
    },

    setupPaymentMethod: function() {
        const paymentOptions = document.querySelectorAll('input[name="payment"]');

        paymentOptions.forEach(option => {
            option.addEventListener('change', (e) => {
                if (e.target.value === 'pix') {
                    // Highlight no PIX
                    document.querySelector('.pix-highlighted').classList.add('pix-highlighted');
                }
            });
        });
    },

    setupFormSubmit: function() {
        const form = document.getElementById('donation-form');

        form.addEventListener('submit', async (e) => {
            e.preventDefault();

            // Validação
            if (!selectedAmount || selectedAmount < 10) {
                this.showError('Por favor, selecione um valor mínimo de R$10');
                return;
            }

            const donorName = document.getElementById('donor-name').value;
            const donorEmail = document.getElementById('donor-email').value;
            const donorPhone = document.getElementById('donor-phone').value;
            const isAnonymous = document.getElementById('anonymous-donation').checked;
            const paymentMethod = document.querySelector('input[name="payment"]:checked').value;

            if (!donorName || !donorEmail) {
                this.showError('Por favor, preencha nome e e-mail');
                return;
            }

            // Track AddPaymentInfo
            TikTokPixel.addPaymentInfo(selectedAmount, paymentMethod);

            // Cria transação
            currentTransaction = {
                id: Utils.generateTransactionId(),
                amount: selectedAmount,
                donorName,
                donorEmail,
                donorPhone,
                isAnonymous,
                paymentMethod,
                utmData: Utils.getUtmData(),
                createdAt: new Date().toISOString(),
            };

            // Processa pagamento
            await this.processPayment(currentTransaction);
        });
    },

    processPayment: async function(transaction) {
        const submitBtn = document.querySelector('.btn-donate-submit');
        const btnText = submitBtn.querySelector('.btn-text');
        const btnLoader = submitBtn.querySelector('.btn-loader');

        // Estado de loading
        submitBtn.disabled = true;
        btnText.textContent = 'Processando...';
        btnLoader.classList.remove('hidden');

        try {
            const response = await fetch(`${CONFIG.API_BASE_URL}/create-payment`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(transaction),
            });

            const data = await response.json();

            if (data.success) {
                this.openPaymentModal(data.payment, transaction);
            } else {
                throw new Error(data.error || 'Erro ao processar pagamento');
            }
        } catch (error) {
            console.error('Erro:', error);
            this.showError(error.message);
        } finally {
            // Restaura botão
            submitBtn.disabled = false;
            btnText.textContent = 'Confirmar Doação';
            btnLoader.classList.add('hidden');
        }
    },

    openPaymentModal: function(payment, transaction) {
        const modal = document.getElementById('payment-modal');
        const pixContent = document.getElementById('pix-content');
        const cardContent = document.getElementById('card-content');
        const modalAmount = document.getElementById('modal-amount');

        modalAmount.textContent = Utils.formatCurrency(transaction.amount);

        if (transaction.paymentMethod === 'pix') {
            pixContent.classList.remove('hidden');
            cardContent.classList.add('hidden');

            // Render QR Code
            this.renderPixQrCode(payment.pixQrCode);
            document.getElementById('pix-code').value = payment.pixCopyPaste;

            // Inicia polling de status
            this.startPixPolling(transaction.id);
        } else {
            pixContent.classList.add('hidden');
            cardContent.classList.remove('hidden');
        }

        modal.classList.remove('hidden');
    },

    renderPixQrCode: function(qrCodeBase64) {
        const qrContainer = document.getElementById('pix-qr-code');
        qrContainer.innerHTML = `<img src="data:image/png;base64,${qrCodeBase64}" alt="QR Code PIX">`;
    },

    startPixPolling: function(transactionId) {
        const checkInterval = setInterval(async () => {
            try {
                const response = await fetch(`${CONFIG.API_BASE_URL}/check-payment/${transactionId}`);
                const data = await response.json();

                if (data.status === 'paid') {
                    clearInterval(checkInterval);
                    this.handlePaymentSuccess(transactionId, data);
                }
            } catch (error) {
                console.error('Erro ao verificar status:', error);
            }
        }, 3000); // Verifica a cada 3 segundos

        // Timeout após 5 minutos
        setTimeout(() => {
            clearInterval(checkInterval);
        }, 300000);
    },

    handlePaymentSuccess: function(transactionId, data) {
        // Fecha modal
        document.getElementById('payment-modal').classList.add('hidden');

        // Track Purchase (client-side)
        const transaction = currentTransaction;
        TikTokPixel.purchase(
            transactionId,
            transaction.amount,
            transaction.donorEmail,
            transaction.donorPhone
        );

        // Redireciona para página de obrigado
        window.location.href = `/obrigado.html?txn=${transactionId}&amount=${transaction.amount}`;
    },

    showError: function(message) {
        const errorDiv = document.getElementById('payment-error');
        errorDiv.querySelector('p').textContent = message;
        errorDiv.classList.remove('hidden');

        setTimeout(() => {
            errorDiv.classList.add('hidden');
        }, 5000);
    },

    setupRecentDonations: function() {
        // Dados simulados de doações recentes
        const mockDonations = [
            { name: 'Ana M.', amount: 50, time: '3 min atrás' },
            { name: 'Ricardo S.', amount: 100, time: '5 min atrás' },
            { name: 'Juliana P.', amount: 25, time: '8 min atrás' },
            { name: 'Carlos E.', amount: 200, time: '12 min atrás' },
            { name: 'Maria F.', amount: 50, time: '15 min atrás' },
        ];

        const feedContainer = document.getElementById('donations-feed');

        mockDonations.forEach(donation => {
            const item = document.createElement('div');
            item.className = 'donation-feed-item';
            item.innerHTML = `
                <div class="feed-avatar">${donation.name.charAt(0)}</div>
                <div class="feed-info">
                    <div class="feed-name">${donation.name}</div>
                    <div class="feed-amount">${Utils.formatCurrency(donation.amount)}</div>
                </div>
                <div class="feed-time">${donation.time}</div>
            `;
            feedContainer.appendChild(item);
        });
    },

    updateProgressBar: function() {
        const percent = Math.min((CONFIG.CURRENT_AMOUNT / CONFIG.GOAL_AMOUNT) * 100, 100);

        const progressBars = document.querySelectorAll('.progress-bar');
        progressBars.forEach(bar => {
            bar.style.width = `${percent}%`;
        });

        // Anima os números
        this.animateValue('donors-count', 0, 247, 2000);
    },

    animateValue: function(elementId, start, end, duration) {
        const element = document.getElementById(elementId);
        if (!element) return;

        let startTimestamp = null;
        const step = (timestamp) => {
            if (!startTimestamp) startTimestamp = timestamp;
            const progress = Math.min((timestamp - startTimestamp) / duration, 1);
            const value = Math.floor(progress * (end - start) + start);
            element.textContent = value;
            if (progress < 1) {
                window.requestAnimationFrame(step);
            }
        };
        window.requestAnimationFrame(step);
    },
};

/* ========================================
   EXIT INTENT MODAL
======================================== */
const ExitIntent = {
    hasShown: false,

    init: function() {
        // Detecta saída do mouse (desktop)
        document.addEventListener('mouseleave', (e) => {
            if (e.clientY <= 0 && !this.hasShown) {
                this.show();
            }
        });

        // Detecta tentativa de fechar aba (mobile)
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden' && !this.hasShown) {
                // Só mostra se passou pelo menos 30 segundos na página
                if (this.getTimeOnPage() > 30000) {
                    this.show();
                }
            }
        });

        // Fecha modal
        document.getElementById('exit-modal-close').addEventListener('click', () => this.hide());
        document.getElementById('exit-modal-no').addEventListener('click', () => this.hide());

        // Fecha ao clicar fora
        document.getElementById('exit-modal').addEventListener('click', (e) => {
            if (e.target.id === 'exit-modal') {
                this.hide();
            }
        });
    },

    getTimeOnPage: function() {
        if (!this.startTime) {
            this.startTime = Date.now();
        }
        return Date.now() - this.startTime;
    },

    show: function() {
        this.hasShown = true;
        document.getElementById('exit-modal').classList.remove('hidden');

        // Track event
        if (typeof ttq !== 'undefined') {
            ttq.track('CustomEvent', {
                event_name: 'exit_intent_shown',
            });
        }
    },

    hide: function() {
        document.getElementById('exit-modal').classList.add('hidden');
    },
};

function scrollToDonate() {
    document.getElementById('donate').scrollIntoView({ behavior: 'smooth' });
    ExitIntent.hide();
}

/* ========================================
   TOAST NOTIFICATIONS
======================================== */
const ToastNotifications = {
    init: function() {
        // Mensagens de doações
        const messages = [
            '{name} de {city} doou {amount}',
            '{name} acabou de doar {amount}',
            'Nova doação de {amount} de {name}',
            '{name} contribuiu com {amount}',
        ];

        const names = ['Ana', 'Carlos', 'Maria', 'João', 'Pedro', 'Lucia', 'Rafael', 'Fernanda'];
        const cities = ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte', 'Curitiba', 'Porto Alegre', 'Salvador', 'Fortaleza'];
        const amounts = [25, 50, 100, 150, 200];

        // Mostra notificação a cada 15-30 segundos
        const showNotification = () => {
            const message = messages[Math.floor(Math.random() * messages.length)];
            const name = names[Math.floor(Math.random() * names.length)];
            const city = cities[Math.floor(Math.random() * cities.length)];
            const amount = Utils.formatCurrency(amounts[Math.floor(Math.random() * amounts.length)]);

            const text = message
                .replace('{name}', name)
                .replace('{city}', city)
                .replace('{amount}', amount);

            this.show(text);

            // Próxima notificação
            const nextDelay = Math.random() * 15000 + 15000;
            setTimeout(showNotification, nextDelay);
        };

        // Primeira notificação após 10 segundos
        setTimeout(showNotification, 10000);
    },

    show: function(message) {
        const container = document.getElementById('toast-container');

        const toast = document.createElement('div');
        toast.className = 'toast-notification';
        toast.innerHTML = `
            <div class="toast-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/>
                    <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
            </div>
            <div class="toast-content">
                <div class="toast-message">${message}</div>
                <div class="toast-time">Agora mesmo</div>
            </div>
        `;

        container.appendChild(toast);

        // Remove após 5 segundos
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(-100%)';
            setTimeout(() => toast.remove(), 300);
        }, 5000);
    },
};

/* ========================================
   COUNTDOWN TIMER
======================================== */
const CountdownTimer = {
    init: function() {
        const countdownElement = document.getElementById('countdown');
        if (!countdownElement) return;

        const deadline = new Date(countdownElement.dataset.deadline).getTime();

        const updateCountdown = () => {
            const now = new Date().getTime();
            const distance = deadline - now;

            if (distance < 0) {
                // Countdown expirado
                document.getElementById('days').textContent = '00';
                document.getElementById('hours').textContent = '00';
                document.getElementById('minutes').textContent = '00';
                document.getElementById('seconds').textContent = '00';
                return;
            }

            const days = Math.floor(distance / (1000 * 60 * 60 * 24));
            const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
            const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
            const seconds = Math.floor((distance % (1000 * 60)) / 1000);

            document.getElementById('days').textContent = String(days).padStart(2, '0');
            document.getElementById('hours').textContent = String(hours).padStart(2, '0');
            document.getElementById('minutes').textContent = String(minutes).padStart(2, '0');
            document.getElementById('seconds').textContent = String(seconds).padStart(2, '0');
        };

        updateCountdown();
        setInterval(updateCountdown, 1000);
    },
};

/* ========================================
   FAQ ACCORDION
======================================== */
const FAQAccordion = {
    init: function() {
        const faqItems = document.querySelectorAll('.faq-item');

        faqItems.forEach(item => {
            const question = item.querySelector('.faq-question');

            question.addEventListener('click', () => {
                const isActive = item.classList.contains('active');

                // Fecha todos
                faqItems.forEach(i => i.classList.remove('active'));

                // Abre clicado se não estava aberto
                if (!isActive) {
                    item.classList.add('active');
                }
            });
        });
    },
};

/* ========================================
   SCROLL ANIMATIONS
======================================== */
const ScrollAnimations = {
    init: function() {
        const observerOptions = {
            threshold: 0.1,
            rootMargin: '0px 0px -50px 0px',
        };

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('visible');
                }
            });
        }, observerOptions);

        // Observa elementos
        document.querySelectorAll('.feature-card, .testimonial-card, .story-block, .faq-item').forEach(el => {
            el.classList.add('fade-in');
            observer.observe(el);
        });
    },
};

/* ========================================
   COPY PIX CODE
======================================== */
const CopyPixCode = {
    init: function() {
        const copyBtn = document.getElementById('copy-pix');
        if (!copyBtn) return;

        copyBtn.addEventListener('click', async () => {
            const pixCode = document.getElementById('pix-code').value;

            try {
                await navigator.clipboard.writeText(pixCode);

                // Feedback visual
                const originalText = copyBtn.innerHTML;
                copyBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="20 6 9 17 4 12"/>
                    </svg>
                    <span>Copiado!</span>
                `;

                setTimeout(() => {
                    copyBtn.innerHTML = originalText;
                }, 2000);
            } catch (error) {
                console.error('Erro ao copiar:', error);
            }
        });
    },
};

/* ========================================
   PAYMENT MODAL CONTROLS
======================================== */
const PaymentModalControls = {
    init: function() {
        // Fecha modal
        const closeBtn = document.getElementById('payment-modal-close');
        const modal = document.getElementById('payment-modal');

        if (closeBtn && modal) {
            closeBtn.addEventListener('click', () => {
                modal.classList.add('hidden');
            });

            modal.addEventListener('click', (e) => {
                if (e.target.id === 'payment-modal') {
                    modal.classList.add('hidden');
                }
            });
        }

        // Card form submit
        const cardForm = document.getElementById('card-form');
        if (cardForm) {
            cardForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                await this.processCardPayment();
            });
        }
    },

    processCardPayment: async function() {
        const cardNumber = document.getElementById('card-number').value;
        const cardName = document.getElementById('card-name').value;
        const cardExpiry = document.getElementById('card-expiry').value;
        const cardCvv = document.getElementById('card-cvv').value;
        const installments = document.getElementById('card-installments').value;

        if (!cardNumber || !cardName || !cardExpiry || !cardCvv) {
            DonationManager.showError('Por favor, preencha todos os campos');
            return;
        }

        // Validação básica
        if (cardNumber.replace(/\s/g, '').length !== 16) {
            DonationManager.showError('Número de cartão inválido');
            return;
        }

        const submitBtn = document.querySelector('.btn-card-submit');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processando...';

        try {
            // Envia para backend
            const response = await fetch(`${CONFIG.API_BASE_URL}/process-card`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    transactionId: currentTransaction.id,
                    cardNumber,
                    cardName,
                    cardExpiry,
                    cardCvv,
                    installments,
                    amount: currentTransaction.amount,
                }),
            });

            const data = await response.json();

            if (data.success) {
                window.location.href = `/obrigado.html?txn=${currentTransaction.id}&amount=${currentTransaction.amount}`;
            } else {
                throw new Error(data.error || 'Erro ao processar pagamento');
            }
        } catch (error) {
            console.error('Erro:', error);
            this.showError(error.message);
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Pagar Agora';
        }
    },

    showError: function(message) {
        const errorDiv = document.getElementById('payment-error');
        errorDiv.querySelector('p').textContent = message;
        errorDiv.classList.remove('hidden');
    },
};

function retryPayment() {
    document.getElementById('payment-error').classList.add('hidden');
    document.getElementById('pix-content').classList.remove('hidden');
}

/* ========================================
   MOBILE FLOATING BAR VISIBILITY
======================================== */
const MobileBarVisibility = {
    init: function() {
        const mobileBar = document.getElementById('mobile-bar');
        if (!mobileBar) return;

        const donateSection = document.getElementById('donate');

        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                // Esconde barra quando formulário está visível
                if (entry.isIntersecting) {
                    mobileBar.style.display = 'none';
                } else {
                    mobileBar.style.display = 'block';
                }
            });
        }, { threshold: 0.5 });

        observer.observe(donateSection);
    },
};

/* ========================================
   INICIALIZAÇÃO
======================================== */
document.addEventListener('DOMContentLoaded', () => {
    // Inicializa TikTok Pixel
    TikTokPixel.pageView();
    TikTokPixel.viewContent();

    // Inicializa módulos
    DonationManager.init();
    ExitIntent.init();
    ToastNotifications.init();
    CountdownTimer.init();
    FAQAccordion.init();
    ScrollAnimations.init();
    CopyPixCode.init();
    PaymentModalControls.init();
    MobileBarVisibility.init();

    // Console log de carregamento
    console.log('🚀 Vaquinha Solidária - Carregado com sucesso!');
    console.log('📊 TikTok Pixel:', CONFIG.TIKTOK_PIXEL_ID);
    console.log('💰 Meta:', Utils.formatCurrency(CONFIG.GOAL_AMOUNT));
    console.log('📈 Arrecadado:', Utils.formatCurrency(CONFIG.CURRENT_AMOUNT));
});

/* ========================================
   SERVICE WORKER PARA PERFORMANCE
======================================== */
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        // Registrar service worker para cache (opcional)
        // navigator.serviceWorker.register('/sw.js');
    });
}
