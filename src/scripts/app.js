import '../styles/main.css';
import { requestMealCoupon } from '../services/mealVerification.js';
import { startScanner, stopScanner } from './qrScanner.js';

const STUDENT_ID = '12302886';
const SESSION_STORAGE_KEY = 'mess_meal_active_ticket';
const VALID_MEALS = new Set(['Breakfast', 'Lunch', 'Dinner']);

const menuScreen = document.getElementById('menuScreen');
const receiptScreen = document.getElementById('receiptScreen');
const scannerScreen = document.getElementById('scannerScreen');
const scannerVideo = document.getElementById('scannerVideo');
const scannerBox = document.getElementById('scannerBox');
const scannerCloseButton = document.getElementById('scannerCloseButton');
const scannerFeedback = document.getElementById('scannerFeedback');
const scannerFeedbackText = document.getElementById('scannerFeedbackText');
const scannerRetryButton = document.getElementById('scannerRetryButton');
const orientationBanner = document.getElementById('orientationBanner');
const backButton = document.getElementById('backButton');
const mealCouponTab = document.getElementById('mealCouponTab');
const mealHistoryTab = document.getElementById('mealHistoryTab');
const receiptMealEl = document.getElementById('receiptMeal');
const mealDateEl = document.getElementById('mealDate');
const mealTimeEl = document.getElementById('mealTime');
const verificationCodeEl = document.getElementById('verificationCode');
const acceptedInnerEl = document.querySelector('.accepted-inner');
const stampEl = document.querySelector('.accepted-stamp');
const stampLabelEl = document.querySelector('.accepted-stamp > span:last-child');
const checkEl = document.querySelector('.check');

let pendingMeal = null;
let liveClock = null;
let isScannerOpen = false;
let isValidatingScan = false;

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
    if (parsed && VALID_MEALS.has(parsed.meal) && typeof parsed.code === 'string') {
      return parsed;
    }
  } catch {
    // Ignore invalid session data.
  }
  return null;
}

function setScannerFeedback(message) {
  if (!message) {
    scannerFeedback.hidden = true;
    scannerFeedbackText.textContent = '';
    return;
  }
  scannerFeedbackText.textContent = message;
  scannerFeedback.hidden = false;
}

function closeScanner({ updateHistory = false } = {}) {
  if (!isScannerOpen) return;
  isScannerOpen = false;
  isValidatingScan = false;
  stopScanner(scannerVideo);
  scannerScreen.classList.remove('is-paused');
  scannerScreen.hidden = true;
  document.body.classList.remove('scanner-open');
  setScannerFeedback('');
  if (updateHistory && window.history.state?.view === 'scanner') {
    window.history.back();
  }
}

async function handleDetectedQr(qrPayload) {
  if (!isScannerOpen || isValidatingScan || !pendingMeal) return;
  isValidatingScan = true;
  scannerScreen.classList.add('is-paused');

  try {
    const result = await requestMealCoupon({
      studentId: STUDENT_ID,
      meal: pendingMeal,
      qrPayload
    });
    const approvedMeal = pendingMeal;
    closeScanner({ updateHistory: false });
    showReceiptView(approvedMeal, result.code, { replaceHistory: true });
  } catch (error) {
    isValidatingScan = false;
    setScannerFeedback(error.message || 'Invalid QR code. Please scan again.');
  }
}

function launchCameraForScanner() {
  setScannerFeedback('');
  scannerScreen.classList.remove('is-paused');
  startScanner({
    videoEl: scannerVideo,
    boxEl: scannerBox,
    onDetected: handleDetectedQr,
    onError: (message) => {
      scannerScreen.classList.add('is-paused');
      setScannerFeedback(message);
    }
  });
}

function openScanner(meal) {
  if (!VALID_MEALS.has(meal) || isScannerOpen) return;
  pendingMeal = meal;
  isScannerOpen = true;
  isValidatingScan = false;
  document.body.classList.add('scanner-open');
  scannerScreen.hidden = false;
  if (window.history.state?.view !== 'scanner') {
    window.history.pushState({ view: 'scanner', meal }, '');
  }
  launchCameraForScanner();
}

function showReceiptView(meal, code, { pushHistory = true, replaceHistory = false } = {}) {
  document.body.classList.add('receipt-open');
  receiptMealEl.textContent = meal;
  verificationCodeEl.textContent = code;
  startLiveClock();
  receiptScreen.classList.remove('is-closing');
  menuScreen.style.display = 'none';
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

function showMenuView({ updateHistory = false } = {}) {
  document.body.classList.remove('receipt-open');
  receiptScreen.classList.add('is-closing');
  stopLiveClock();
  receiptScreen.style.display = 'none';
  menuScreen.style.display = 'block';
  pendingMeal = null;
  clearTicketSession();
  if (updateHistory && window.history.state?.view === 'receipt') {
    window.history.back();
  }
  window.scrollTo(0, 0);
}

document.querySelectorAll('.meal').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    openScanner(button.dataset.meal);
  });
});

scannerCloseButton.addEventListener('click', (event) => {
  event.preventDefault();
  closeScanner({ updateHistory: true });
});

scannerRetryButton.addEventListener('click', (event) => {
  event.preventDefault();
  if (!isScannerOpen) return;
  isValidatingScan = false;
  launchCameraForScanner();
});

backButton.addEventListener('click', (event) => {
  event.preventDefault();
  if (isScannerOpen) {
    closeScanner({ updateHistory: true });
  } else if (receiptScreen.style.display === 'block') {
    showMenuView({ updateHistory: true });
  } else if (window.history.length > 1) {
    window.history.back();
  }
});

[mealCouponTab, mealHistoryTab].forEach((tab) => {
  if (!tab) return;
  tab.addEventListener('click', (event) => {
    event.preventDefault();
  });
});

window.addEventListener('popstate', () => {
  if (isScannerOpen) {
    closeScanner({ updateHistory: false });
  } else if (receiptScreen.style.display === 'block') {
    showMenuView({ updateHistory: false });
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && isScannerOpen) {
    stopScanner(scannerVideo);
    scannerScreen.classList.add('is-paused');
  } else if (!document.hidden && isScannerOpen && !isValidatingScan && scannerFeedback.hidden) {
    launchCameraForScanner();
  } else if (!document.hidden && receiptScreen.style.display === 'block') {
    updateLiveDateTime();
  }
});

window.addEventListener('focus', () => {
  if (receiptScreen.style.display === 'block') {
    updateLiveDateTime();
  }
});

window.addEventListener('pageshow', () => {
  if (receiptScreen.style.display === 'block') {
    updateLiveDateTime();
  }
});

// Restore open receipt across browser refreshes with live date and time.
const savedTicket = loadTicketSession();
if (savedTicket) {
  showReceiptView(savedTicket.meal, savedTicket.code, { pushHistory: false });
}

function updateOrientationBanner() {
  if (!orientationBanner) return;
  const isTouchDevice = window.matchMedia?.('(pointer: coarse)').matches;
  const isPortrait = window.innerHeight > window.innerWidth;
  orientationBanner.hidden = !(isTouchDevice && isPortrait);
}

async function requestLandscapeOrientation() {
  if (typeof screen === 'undefined' || !screen.orientation?.lock) {
    return;
  }
  try {
    await screen.orientation.lock('landscape');
  } catch {
    // Orientation lock is unsupported or requires fullscreen/gesture on this browser.
  }
}

requestLandscapeOrientation();
updateOrientationBanner();

window.addEventListener('orientationchange', updateOrientationBanner);
window.addEventListener('resize', updateOrientationBanner);
screen.orientation?.addEventListener?.('change', updateOrientationBanner);
document.addEventListener('pointerdown', () => {
  requestLandscapeOrientation();
}, { once: true, passive: true });
