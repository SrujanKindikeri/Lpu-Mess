import '../styles/main.css';
import { QrScannerController } from './qrScanner.js';
import { validateScannedQr } from '../services/mealVerification.js';

const STUDENT_ID = '12302886';
const SESSION_STORAGE_KEY = 'mess_meal_active_ticket';
const VALID_MEALS = new Set(['Breakfast', 'Lunch', 'Dinner']);

const menuScreen = document.getElementById('menuScreen');
const scannerScreen = document.getElementById('scannerScreen');
const receiptScreen = document.getElementById('receiptScreen');

const backButton = document.getElementById('backButton');
const mealCouponTab = document.getElementById('mealCouponTab');
const mealHistoryTab = document.getElementById('mealHistoryTab');

const scannerMealTitleEl = document.getElementById('scannerMealTitle');
const scannerVideoEl = document.getElementById('scannerVideo');
const scannerPlaceholderEl = document.getElementById('scannerPlaceholder');
const scannerPlaceholderTextEl = document.getElementById('scannerPlaceholderText');
const scannerRetryBtn = document.getElementById('scannerRetryBtn');
const scannerFeedbackEl = document.getElementById('scannerFeedback');
const torchButton = document.getElementById('torchButton');
const scannerBackButton = document.getElementById('scannerBackButton');

const receiptMealEl = document.getElementById('receiptMeal');
const mealDateEl = document.getElementById('mealDate');
const mealTimeEl = document.getElementById('mealTime');
const verificationCodeEl = document.getElementById('verificationCode');
const acceptedInnerEl = document.querySelector('.accepted-inner');
const stampEl = document.querySelector('.accepted-stamp');
const stampLabelEl = document.querySelector('.accepted-stamp > span:last-child');
const checkEl = document.querySelector('.check');

let selectedMeal = null;
let currentView = 'menu'; // 'menu' | 'scanner' | 'receipt'
let isValidatingQr = false;
let liveClock = null;

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: true
});

function updateLiveDateTime() {
  const now = new Date();
  mealDateEl.textContent = dateFormatter.format(now);
  mealTimeEl.textContent = timeFormatter.format(now).toUpperCase();
}

function startLiveClock() {
  updateLiveDateTime();
  if (liveClock) {
    clearInterval(liveClock);
  }
  liveClock = setInterval(updateLiveDateTime, 1000);
}

function stopLiveClock() {
  if (liveClock) {
    clearInterval(liveClock);
    liveClock = null;
  }
}

function restartAcceptedAnimation() {
  const animatedEls = [stampEl, stampLabelEl, checkEl];
  animatedEls.forEach((el) => {
    if (el) el.style.animation = 'none';
  });
  if (acceptedInnerEl) {
    void acceptedInnerEl.offsetWidth;
  }
  animatedEls.forEach((el) => {
    if (el) el.style.animation = '';
  });
}

function setScannerFeedback(message = '', type = 'error') {
  if (!message) {
    scannerFeedbackEl.textContent = '';
    scannerFeedbackEl.hidden = true;
    scannerFeedbackEl.classList.remove('is-info');
    return;
  }
  scannerFeedbackEl.textContent = message;
  scannerFeedbackEl.hidden = false;
  scannerFeedbackEl.classList.toggle('is-info', type === 'info');
}

function setScannerPlaceholder(visible, text = '', showRetry = false) {
  scannerPlaceholderEl.hidden = !visible;
  scannerPlaceholderTextEl.textContent = text;
  scannerRetryBtn.hidden = !showRetry;
}

function updateTorchButton(supported, isOn = false) {
  torchButton.hidden = !supported;
  torchButton.classList.toggle('is-on', isOn);
  torchButton.textContent = isOn ? 'Flashlight: On' : 'Flashlight: Off';
}

function saveTicketSession(meal, code) {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ meal, code }));
  } catch {
    // Ignore storage errors in private browsing or restricted contexts.
  }
}

function clearTicketSession() {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function loadTicketSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && VALID_MEALS.has(parsed.meal) && typeof parsed.code === 'string' && parsed.code) {
      return parsed;
    }
  } catch {
    // Ignore invalid session data.
  }
  return null;
}

const qrScanner = new QrScannerController({
  videoEl: scannerVideoEl,
  onReady: () => {
    setScannerPlaceholder(false);
  },
  onError: (message) => {
    setScannerPlaceholder(true, message, true);
  },
  onTorchSupport: (supported) => {
    updateTorchButton(supported, false);
  },
  onDetect: async (qrPayload) => {
    if (currentView !== 'scanner' || isValidatingQr || !selectedMeal) return;
    isValidatingQr = true;
    qrScanner.pause();
    setScannerFeedback('Validating QR code…', 'info');

    try {
      const result = await validateScannedQr({
        studentId: STUDENT_ID,
        meal: selectedMeal,
        qrPayload
      });

      if (currentView !== 'scanner') return;

      if (result.approved && result.code) {
        qrScanner.stop();
        setScannerFeedback('');
        showReceiptView(selectedMeal, result.code, { replaceHistory: true });
      } else {
        setScannerFeedback(result.message || 'Invalid or expired QR code. Please try again.', 'error');
        qrScanner.resume();
      }
    } catch (error) {
      if (currentView !== 'scanner') return;
      console.error('QR validation error:', error);
      setScannerFeedback('Unable to reach validation server. Please check your connection and try again.', 'error');
      qrScanner.resume();
    } finally {
      isValidatingQr = false;
    }
  }
});

function showMenuView({ updateHistory = false } = {}) {
  qrScanner.stop();
  isValidatingQr = false;
  selectedMeal = null;
  currentView = 'menu';

  document.body.classList.remove('receipt-open', 'scanner-open');
  receiptScreen.classList.add('is-closing');
  stopLiveClock();

  scannerScreen.style.display = 'none';
  scannerScreen.setAttribute('aria-hidden', 'true');
  receiptScreen.style.display = 'none';
  menuScreen.style.display = 'block';
  setScannerFeedback('');
  clearTicketSession();

  if (updateHistory && (window.history.state?.view === 'scanner' || window.history.state?.view === 'receipt')) {
    window.history.back();
  }
  window.scrollTo(0, 0);
}

function showScannerView(meal, { pushHistory = true } = {}) {
  if (!VALID_MEALS.has(meal)) return;

  stopLiveClock();
  receiptScreen.classList.add('is-closing');
  receiptScreen.style.display = 'none';
  menuScreen.style.display = 'none';

  selectedMeal = meal;
  currentView = 'scanner';
  isValidatingQr = false;

  document.body.classList.remove('receipt-open');
  document.body.classList.add('scanner-open');

  scannerMealTitleEl.textContent = meal;
  setScannerFeedback('');
  updateTorchButton(false, false);
  setScannerPlaceholder(true, 'Requesting camera permission…', false);

  scannerScreen.style.display = 'block';
  scannerScreen.setAttribute('aria-hidden', 'false');

  if (pushHistory && window.history.state?.view !== 'scanner') {
    window.history.pushState({ view: 'scanner', meal }, '');
  }

  window.scrollTo(0, 0);
  qrScanner.start();
}

function showReceiptView(meal, code, { pushHistory = true, replaceHistory = false } = {}) {
  qrScanner.stop();
  isValidatingQr = false;
  selectedMeal = meal;
  currentView = 'receipt';

  document.body.classList.remove('scanner-open');
  document.body.classList.add('receipt-open');

  scannerScreen.style.display = 'none';
  scannerScreen.setAttribute('aria-hidden', 'true');
  menuScreen.style.display = 'none';

  receiptMealEl.textContent = meal;
  verificationCodeEl.textContent = code;
  startLiveClock();
  receiptScreen.classList.remove('is-closing');
  receiptScreen.style.display = 'block';
  restartAcceptedAnimation();
  saveTicketSession(meal, code);

  if (replaceHistory) {
    window.history.replaceState({ view: 'receipt', meal }, '');
  } else if (pushHistory && window.history.state?.view !== 'receipt') {
    window.history.pushState({ view: 'receipt', meal }, '');
  }
  window.scrollTo(0, 0);
}

document.querySelectorAll('.meal').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    showScannerView(button.dataset.meal, { pushHistory: true });
  });
});

backButton.addEventListener('click', (event) => {
  event.preventDefault();
  if (currentView === 'scanner' || currentView === 'receipt') {
    showMenuView({ updateHistory: true });
  } else if (window.history.length > 1) {
    window.history.back();
  }
});

scannerBackButton.addEventListener('click', (event) => {
  event.preventDefault();
  showMenuView({ updateHistory: true });
});

scannerRetryBtn.addEventListener('click', (event) => {
  event.preventDefault();
  if (currentView === 'scanner') {
    setScannerFeedback('');
    setScannerPlaceholder(true, 'Starting camera…', false);
    qrScanner.start();
  }
});

torchButton.addEventListener('click', async (event) => {
  event.preventDefault();
  const nextOn = await qrScanner.toggleTorch();
  updateTorchButton(true, nextOn);
});

[mealCouponTab, mealHistoryTab].forEach((tab) => {
  if (!tab) return;
  tab.addEventListener('click', (event) => {
    event.preventDefault();
  });
});

window.addEventListener('popstate', () => {
  if (currentView === 'scanner' || currentView === 'receipt') {
    showMenuView({ updateHistory: false });
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (currentView === 'scanner') {
      qrScanner.stop();
    }
    return;
  }

  if (currentView === 'receipt') {
    updateLiveDateTime();
  } else if (currentView === 'scanner' && !qrScanner.isRunning()) {
    setScannerPlaceholder(true, 'Resuming camera…', false);
    qrScanner.start();
  }
});

window.addEventListener('pagehide', () => {
  qrScanner.stop();
});

window.addEventListener('focus', () => {
  if (currentView === 'receipt') {
    updateLiveDateTime();
  }
});

window.addEventListener('pageshow', () => {
  if (currentView === 'receipt') {
    updateLiveDateTime();
  }
});

// Restore already-validated receipt across browser refreshes with live date and time.
const savedTicket = loadTicketSession();
if (savedTicket) {
  showReceiptView(savedTicket.meal, savedTicket.code, { pushHistory: false });
}
