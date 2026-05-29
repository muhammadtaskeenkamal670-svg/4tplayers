// Frontend integration with backend API
(function(){
  // Safe DOM getters (may return null if element not present on page)
  const form = document.getElementById('businessForm');
  const serviceType = document.getElementById('serviceType');
  const salePrice = document.getElementById('salePrice');
  const listingMonths = document.getElementById('listingMonths');
  const calculatorResult = document.getElementById('calculatorResult');
  const accountFields = document.querySelector('.account-fields');
  const gameFields = document.querySelector('.game-fields');

  const authForm = document.getElementById('authForm');
  const authResult = document.getElementById('authResult');
  const authTabs = document.querySelectorAll('.tab-button');
  const usernameInput = document.getElementById('username');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const roleInput = document.getElementById('userRole');
  const authUsernameField = document.querySelector('.auth-username');
  const authRoleField = document.querySelector('.auth-role');

  const paymentForm = document.getElementById('paymentForm');
  const paymentAmount = document.getElementById('paymentAmount');
  const paymentMethod = document.getElementById('paymentMethod');
  const paymentResult = document.getElementById('paymentResult');

  const stripeOrderId = document.getElementById('stripeOrderId');
  const stripeCheckoutButton = document.getElementById('stripeCheckoutButton');
  const stripeStatus = document.getElementById('stripeStatus');
  const STRIPE_PUBLISHABLE_KEY = 'pk_test_51Tbjpa1ot8RQOV526WClTytNSzBy2PsQgtNDzN0VMUjvJOFlJ5B9oGYVvofiSQ4hkuVCWGNvJ3MsY84LcUDFTosi00CW5AW0Ju';
  const stripe = (typeof Stripe !== 'undefined') ? Stripe(STRIPE_PUBLISHABLE_KEY) : null;

  let authMode = 'signup';
  let authToken = localStorage.getItem('4tp_token') || null;

  function formatCurrency(value) {
    return `$${Number(value).toFixed(2)}`;
  }

  function updateFieldVisibility() {
    if (!serviceType) return;
    const type = serviceType.value;
    if (type === 'account') {
      if (accountFields) accountFields.classList.remove('hidden');
      if (gameFields) gameFields.classList.add('hidden');
    } else {
      if (accountFields) accountFields.classList.add('hidden');
      if (gameFields) gameFields.classList.remove('hidden');
    }
  }

  async function callCalculate(payload) {
    try {
      const res = await fetch('/api/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      return await res.json();
    } catch (err) {
      return null;
    }
  }

  async function renderCalcResultFromServer(service, price, months) {
    if (!calculatorResult) return;
    const data = await callCalculate({ service, price, months });
    if (!data || data.error) {
      calculatorResult.innerHTML = '<p>Unable to compute at the moment.</p>';
      return;
    }
    if (service === 'account') {
      calculatorResult.innerHTML = `
        <p><strong>Sale price:</strong> ${formatCurrency(price)}</p>
        <p><strong>Seller commission (6%):</strong> ${formatCurrency(data.sellerFee)}</p>
        <p><strong>Buyer commission (6%):</strong> ${formatCurrency(data.buyerFee)}</p>
        <p><strong>Seller receives:</strong> ${formatCurrency(data.sellerReceives)}</p>
        <p><strong>Buyer pays:</strong> ${formatCurrency(data.buyerPays)}</p>
        <p><strong>Platform revenue:</strong> ${formatCurrency(data.platformRevenue)}</p>
      `;
    } else {
      calculatorResult.innerHTML = `
        <p><strong>Monthly game listing fee:</strong> ${formatCurrency(data.monthlyFee)}</p>
        <p><strong>Listing duration:</strong> ${data.months} month(s)</p>
        <p><strong>Total monthly charge:</strong> ${formatCurrency(data.total)}</p>
        <p>The platform earns a recurring $5 per month from each active game listing.</p>
      `;
    }
  }

  function renderAuthResult(message) {
    if (!authResult) return;
    authResult.innerHTML = `<p>${message}</p>`;
  }

  function renderPaymentResult(message) {
    if (!paymentResult) return;
    paymentResult.innerHTML = `<p>${message}</p>`;
  }

  function renderStripeStatus(message) {
    if (!stripeStatus) return;
    stripeStatus.innerHTML = `<p>${message}</p>`;
  }

  async function createStripeCheckoutSession(orderId) {
    try {
      const res = await fetch(`/api/order/${orderId}/create-checkout-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        return { error: data.error || 'Unable to create Stripe checkout session' };
      }
      return data;
    } catch (err) {
      return { error: 'Network error while creating checkout session.' };
    }
  }

  if (stripeCheckoutButton) {
    stripeCheckoutButton.addEventListener('click', async function (event) {
      event.preventDefault();
      if (!stripeOrderId) { renderStripeStatus('Enter a valid order ID.'); return; }
      const orderId = stripeOrderId.value;
      if (!orderId) {
        renderStripeStatus('Enter a valid order ID.');
        return;
      }
      if (!authToken) {
        renderStripeStatus('Please sign in before paying with Stripe.');
        return;
      }

      renderStripeStatus('Creating Stripe checkout session...');
      const result = await createStripeCheckoutSession(orderId);
      if (result.error) {
        renderStripeStatus(result.error);
        return;
      }

      renderStripeStatus('Redirecting to Stripe...');
      if (result.url) {
        window.location.href = result.url;
        return;
      }
      if (result.sessionId && stripe) {
        const { error } = await stripe.redirectToCheckout({ sessionId: result.sessionId });
        if (error) {
          renderStripeStatus(error.message);
        }
      }
    });
  }

  async function signupRequest(username, email, password, role) {
    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, email, password, role })
      });
      const data = await res.json();
      if (!res.ok) return data.error || 'Sign up failed';
      authToken = data.token;
      localStorage.setItem('4tp_token', authToken);
      return `${data.message} Hello ${data.user.username}.`;
    } catch (err) {
      return 'Network error during sign up.';
    }
  }

  async function loginRequest(email, password) {
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) return data.error || 'Login failed';
      authToken = data.token;
      localStorage.setItem('4tp_token', authToken);
      return `${data.message} Welcome back ${data.user.username}.`;
    } catch (err) {
      return 'Network error during login.';
    }
  }

  async function processPaymentRequest(amount, method) {
    try {
      const res = await fetch('/api/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${authToken}` },
        body: JSON.stringify({ amount, method })
      });
      const data = await res.json();
      if (!res.ok) return data.error || 'Payment failed';
      return `${data.message}: charged ${formatCurrency(data.amount)} (fee ${formatCurrency(data.fee)}). Total ${formatCurrency(data.total)}.`;
    } catch (err) {
      return 'Network error during payment.';
    }
  }

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!serviceType || !calculatorResult) return;
      const type = serviceType.value;

      if (type === 'account') {
        const price = parseFloat(salePrice ? salePrice.value : 0);
        if (Number.isNaN(price) || price <= 0) {
          calculatorResult.innerHTML = '<p>Please enter a valid sale price above $0.</p>';
          return;
        }
        renderCalcResultFromServer('account', price, 0);
      } else {
        const months = parseInt(listingMonths ? listingMonths.value : '0', 10);
        if (Number.isNaN(months) || months <= 0) {
          calculatorResult.innerHTML = '<p>Please enter a valid number of months (1 or greater).</p>';
          return;
        }
        renderCalcResultFromServer('game', 0, months);
      }
    });
  }

  if (authTabs && authTabs.length) {
    authTabs.forEach((tab) => {
      tab.addEventListener('click', () => setAuthMode(tab.dataset.action));
    });
  }

  function setAuthMode(mode) {
    authMode = mode;
    if (authTabs && authTabs.length) {
      authTabs.forEach((tab) => {
        tab.classList.toggle('active', tab.dataset.action === mode);
      });
    }
    if (mode === 'login') {
      if (authUsernameField) authUsernameField.classList.add('hidden');
      if (authRoleField) authRoleField.classList.add('hidden');
      if (authForm) authForm.querySelector('button').textContent = 'Login';
    } else {
      if (authUsernameField) authUsernameField.classList.remove('hidden');
      if (authRoleField) authRoleField.classList.remove('hidden');
      if (authForm) authForm.querySelector('button').textContent = 'Sign Up';
    }
    renderAuthResult('Use your account credentials to continue.');
  }

  if (authForm) {
    authForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const email = emailInput ? emailInput.value : '';
      const password = passwordInput ? passwordInput.value : '';
      if (authMode === 'signup') {
        const username = usernameInput ? usernameInput.value : '';
        const role = roleInput ? roleInput.value : '';
        renderAuthResult('Creating account...');
        const msg = await signupRequest(username, email, password, role);
        renderAuthResult(msg);
      } else {
        renderAuthResult('Logging in...');
        const msg = await loginRequest(email, password);
        renderAuthResult(msg);
      }
    });
  }

  if (paymentForm) {
    paymentForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const amount = parseFloat(paymentAmount ? paymentAmount.value : '0');
      const method = paymentMethod ? paymentMethod.value : 'credit';
      if (Number.isNaN(amount) || amount <= 0) {
        renderPaymentResult('Enter a valid amount greater than $0.');
        return;
      }
      renderPaymentResult('Processing payment...');
      const msg = await processPaymentRequest(amount, method);
      renderPaymentResult(msg);
    });
  }

  if (serviceType) {
    serviceType.addEventListener('change', updateFieldVisibility);
    updateFieldVisibility();
  }

  // initialize auth UI only if auth UI exists
  if (authTabs && authTabs.length && authForm) setAuthMode('signup');
})();
