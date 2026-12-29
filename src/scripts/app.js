import '../styles/main.css';
import QRCode from 'qrcode';
import {
  fetchMealAvailability,
  getLocalMealAvailability,
  requestMealCoupon,
  submitMealRating
} from '../services/mealVerification.js';
import { startScanner, stopScanner } from './qrScanner.js';

const STUDENT_ID = '12302886';
const SESSION_STORAGE_KEY = 'mess_meal_active_ticket';
const VALID_MEALS = new Set(['Breakfast', 'Lunch', 'Dinner']);

const menuScreen = document.getElementById('menuScreen');
const receiptScreen = document.getElementById('receiptScreen');
const receiptCard = document.getElementById('receiptCard');
const receiptQrImage = document.getElementById('receiptQrImage');
const countdownTimerEl = document.getElementById('countdownTimer');
const approvalHeaderEl = document.getElementById('approvalHeader');
const approvalHeadingEl = document.getElementById('approvalHeading');
const deniedHeaderEl = document.getElementById('deniedHeader');
const deniedHeadingEl = document.querySelector('.denied-heading');
const deniedAnimEl = document.getElementById('deniedAnim');
const verificationFooterEl = document.getElementById('verificationFooter');
const acceptedLabelEl = document.getElementById('acceptedLabel');
const scannerScreen = document.getElementById('scannerScreen');
const scannerVideo = document.getElementById('scannerVideo');
const scannerBox = document.getElementById('scannerBox');
const scannerCloseButton = document.getElementById('scannerCloseButton');
const scannerFeedback = document.getElementById('scannerFeedback');
const scannerFeedbackText = document.getElementById('scannerFeedbackText');
const scannerRetryButton = document.getElementById('scannerRetryButton');
const orientationBanner = document.getElementById('orientationBanner');
const messPassCloseButton = document.getElementById('messPassCloseButton');
const backButton = document.getElementById('backButton');
const mealCouponTab = document.getElementById('mealCouponTab');
const mealHistoryTab = document.getElementById('mealHistoryTab');
const mealAvailabilityNotice = document.getElementById('mealAvailabilityNotice');
const mealAvailabilityTitle = document.getElementById('mealAvailabilityTitle');
const mealAvailabilityTiming = document.getElementById('mealAvailabilityTiming');
const receiptMealEl = document.getElementById('receiptMeal');
const mealDateEl = document.getElementById('mealDate');
const mealTimeEl = document.getElementById('mealTime');
const verificationCodeEl = document.getElementById('verificationCode');
const acceptedInnerEl = document.querySelector('.accepted-inner');
const stampEl = document.querySelector('.accepted-stamp');
const checkEl = document.querySelector('.check');
const checkTickEl = document.querySelector('.check-tick');

const feedbackScreen = document.getElementById('feedbackScreen');
const feedbackCloseBtn = document.getElementById('feedbackCloseBtn');
const feedbackStars = document.querySelectorAll('.feedback-star');
const feedbackMealBtns = document.querySelectorAll('.feedback-meal-btn');
const feedbackCriteriaBtns = document.querySelectorAll('.feedback-criterion');
const feedbackValidationEl = document.getElementById('feedbackValidation');
const feedbackSubmitBtn = document.getElementById('feedbackSubmitBtn');
const feedbackConfirmModal = document.getElementById('feedbackConfirmModal');
const feedbackConfirmOkBtn = document.getElementById('feedbackConfirmOkBtn');
const mealTimeErrorModal = document.getElementById('mealTimeErrorModal');
const mealTimeErrorTitle = document.getElementById('mealTimeErrorTitle');
const mealTimeErrorTiming = document.getElementById('mealTimeErrorTiming');
const mealTimeErrorCloseBtn = document.getElementById('mealTimeErrorCloseBtn');

let pendingMeal = null;
let activeMeal = null;
let liveClock = null;
let countdownInterval = null;
let scannerWindowWatchdog = null;
let activeExpiresAt = 0;
let isScannerOpen = false;
let isCheckingAvailability = false;
let isValidatingScan = false;
let isFeedbackOpen = false;
let isSubmittingFeedback = false;
let selectedRating = 0;
let selectedFeedbackMeal = '';
const selectedCriteria = new Set();

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric'
});

const timeFormatter = new Intl.DateTimeFormat('en-US', {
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

function stopCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

function applyExpiredState() {
  stopCountdown();
  clearTicketSession();
  if (receiptCard) receiptCard.classList.add('is-expired');
  if (countdownTimerEl) countdownTimerEl.textContent = '0';
  if (approvalHeadingEl) approvalHeadingEl.textContent = 'Authorization Expired';
  if (acceptedLabelEl) acceptedLabelEl.textContent = 'EXPIRED';
  if (receiptScreen.style.display === 'block') {
    showMenuView({ updateHistory: true });
  }
}

function restartDeniedAnimation() {
  const deniedEls = [
    document.querySelector('.denied-ring'),
    document.querySelector('.denied-arc'),
    document.querySelector('.denied-circle'),
    document.querySelector('.denied-x-line1'),
    document.querySelector('.denied-x-line2')
  ];
  deniedEls.forEach((el) => {
    if (el) el.style.animation = 'none';
  });
  if (acceptedInnerEl) {
    void acceptedInnerEl.offsetWidth;
  }
  deniedEls.forEach((el) => {
    if (el) el.style.animation = '';
  });
}

function renderAcceptedLetters() {
  if (!acceptedLabelEl) return;
  acceptedLabelEl.innerHTML = '';
  'ACCEPTED'.split('').forEach((char) => {
    const span = document.createElement('span');
    span.className = 'accepted-letter';
    span.textContent = char;
    acceptedLabelEl.appendChild(span);
  });
}

function resetApprovedState() {
  if (receiptCard) receiptCard.classList.remove('is-expired');
  if (approvalHeadingEl) approvalHeadingEl.textContent = 'Meal Approved';
  renderAcceptedLetters();
}

function updateCountdownDisplay() {
  if (!activeExpiresAt) return;
  const remaining = Math.max(0, Math.ceil((activeExpiresAt - Date.now()) / 1000));
  if (countdownTimerEl) {
    countdownTimerEl.textContent = String(remaining);
  }
  if (remaining <= 0) {
    applyExpiredState();
  }
}

function startCountdown(expiresAt) {
  stopCountdown();
  activeExpiresAt = expiresAt;
  resetApprovedState();
  updateCountdownDisplay();
  if (expiresAt > Date.now()) {
    countdownInterval = setInterval(updateCountdownDisplay, 1000);
  }
}

async function renderReceiptQr(qrToken) {
  if (!receiptQrImage || !qrToken) return;
  try {
    const dataUrl = await QRCode.toDataURL(qrToken, {
      width: 280,
      margin: 0,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff'
      }
    });
    receiptQrImage.src = dataUrl;
  } catch (error) {
    console.error('Failed to render QR code:', error);
  }
}

function restartAcceptedAnimation() {
  const animatedEls = [
    stampEl,
    acceptedLabelEl,
    checkEl,
    checkTickEl,
    ...document.querySelectorAll('.accepted-letter')
  ];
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

function saveTicketSession(meal, code, qrToken, expiresAt) {
  try {
    sessionStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ meal, code, qrToken, expiresAt })
    );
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
    if (
      parsed &&
      VALID_MEALS.has(parsed.meal) &&
      typeof parsed.code === 'string' &&
      typeof parsed.qrToken === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed;
    }
    clearTicketSession();
  } catch {
    clearTicketSession();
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
    const expiresAt = Date.now() + result.expiresInSeconds * 1000;
    closeScanner({ updateHistory: false });
    showReceiptView(approvedMeal, result.code, result.qrToken, expiresAt, {
      replaceHistory: true
    });
  } catch (error) {
    isValidatingScan = false;
    const deniedMeal = pendingMeal;
    if (error.code === 'MEAL_UNAVAILABLE') {
      closeScanner({ updateHistory: false });
      showDeniedMessPassView(
        deniedMeal,
        error.message || 'Dear Student, Your selected meal is not available at this time. Please scan during the permitted meal timings.',
        'MEAL_UNAVAILABLE'
      );
      return;
    }
    if (error.code === 'MESS_NOT_ALLOCATED') {
      closeScanner({ updateHistory: false });
      showDeniedMessPassView(
        deniedMeal,
        error.message || 'Dear Student, This mess is not allocated to you. Please report to your concerned Hostel Warden.',
        'MESS_NOT_ALLOCATED'
      );
      return;
    }
    setScannerFeedback(error.message || 'Invalid QR code. Please scan again.');
  }
}

function launchCameraForScanner() {
  if (!pendingMeal) return;
  setScannerFeedback('');
  scannerScreen.classList.remove('is-paused');
  startScanner({
    videoEl: scannerVideo,
    boxEl: scannerBox,
    canScan: () => Boolean(isScannerOpen && pendingMeal),
    onDetected: handleDetectedQr,
    onError: (message) => {
      scannerScreen.classList.add('is-paused');
      setScannerFeedback(message);
    }
  });
}

function showMealUnavailableNotice(info) {
  if (!mealAvailabilityNotice) return;
  if (mealAvailabilityTitle) {
    mealAvailabilityTitle.textContent = info.message || `${info.meal} is currently unavailable.`;
  }
  if (mealAvailabilityTiming) {
    mealAvailabilityTiming.textContent = info.nextAvailableText || '';
  }
  mealAvailabilityNotice.hidden = false;
}

function hideMealUnavailableNotice() {
  if (mealAvailabilityNotice) {
    mealAvailabilityNotice.hidden = true;
  }
}

async function refreshMealAvailability() {
  return fetchMealAvailability();
}

function showMealTimeErrorScreen(info) {
  if (!mealTimeErrorModal) {
    showMealUnavailableNotice(info);
    return;
  }
  if (mealTimeErrorTitle) {
    mealTimeErrorTitle.textContent = info.message || `${info.meal} is currently unavailable.`;
  }
  if (mealTimeErrorTiming) {
    mealTimeErrorTiming.textContent = info.nextAvailableText || '';
  }
  mealTimeErrorModal.hidden = false;
}

function closeMealTimeErrorScreen() {
  if (mealTimeErrorModal) {
    mealTimeErrorModal.hidden = true;
  }
}

function openScanner(meal) {
  if (!VALID_MEALS.has(meal) || isScannerOpen) return;
  hideMealUnavailableNotice();
  closeMealTimeErrorScreen();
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

function showDeniedMessPassView(meal, message, statusCode = 'MEAL_UNAVAILABLE') {
  document.body.classList.add('receipt-open');
  activeMeal = meal;
  receiptMealEl.textContent = meal;
  if (receiptCard) receiptCard.classList.add('is-wrong-time');
  if (approvalHeaderEl) approvalHeaderEl.hidden = true;
  if (deniedHeaderEl) deniedHeaderEl.hidden = false;
  if (deniedHeadingEl) deniedHeadingEl.textContent = message;
  if (deniedAnimEl) deniedAnimEl.hidden = false;
  if (verificationFooterEl) verificationFooterEl.hidden = true;
  verificationCodeEl.textContent = '—';
  const info = getLocalMealAvailability(meal);
  const deniedToken = JSON.stringify({
    status: statusCode,
    meal: meal.toUpperCase(),
    date: info?.dateIst || ''
  });
  renderReceiptQr(deniedToken);
  startLiveClock();
  startCountdown(Date.now() + 30000);
  receiptScreen.classList.remove('is-closing');
  menuScreen.style.display = 'none';
  receiptScreen.style.display = 'block';
  restartDeniedAnimation();
  clearTicketSession();
  if (window.history.state?.view !== 'receipt') {
    window.history.replaceState({ view: 'receipt', meal }, '');
  }
  window.scrollTo(0, 0);
}

function showReceiptView(meal, code, qrToken, expiresAt, { pushHistory = true, replaceHistory = false } = {}) {
  document.body.classList.add('receipt-open');
  activeMeal = meal;
  receiptMealEl.textContent = meal;
  if (receiptCard) receiptCard.classList.remove('is-wrong-time');
  if (approvalHeaderEl) approvalHeaderEl.hidden = false;
  if (deniedHeaderEl) deniedHeaderEl.hidden = true;
  if (deniedAnimEl) deniedAnimEl.hidden = true;
  if (verificationFooterEl) verificationFooterEl.hidden = false;
  verificationCodeEl.textContent = code;
  renderReceiptQr(qrToken);
  startLiveClock();
  startCountdown(expiresAt);
  receiptScreen.classList.remove('is-closing');
  menuScreen.style.display = 'none';
  receiptScreen.style.display = 'block';
  restartAcceptedAnimation();
  saveTicketSession(meal, code, qrToken, expiresAt);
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
  stopCountdown();
  activeExpiresAt = 0;
  receiptScreen.style.display = 'none';
  menuScreen.style.display = 'block';
  pendingMeal = null;
  activeMeal = null;
  clearTicketSession();
  if (updateHistory && window.history.state?.view === 'receipt') {
    window.history.back();
  }
  window.scrollTo(0, 0);
}

function updateStarSelection(value) {
  selectedRating = value;
  feedbackStars.forEach((btn) => {
    const starValue = Number(btn.dataset.star);
    btn.classList.toggle('active', starValue <= value);
  });
}

function updateFeedbackMealSelection(meal) {
  selectedFeedbackMeal = meal;
  feedbackMealBtns.forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.feedbackMeal === meal);
  });
}

function setFeedbackValidation(message) {
  if (!feedbackValidationEl) return;
  if (!message) {
    feedbackValidationEl.textContent = '';
    feedbackValidationEl.hidden = true;
    return;
  }
  feedbackValidationEl.textContent = message;
  feedbackValidationEl.hidden = false;
}

function resetFeedbackForm() {
  updateStarSelection(0);
  updateFeedbackMealSelection('');
  selectedCriteria.clear();
  feedbackCriteriaBtns.forEach((btn) => {
    btn.classList.remove('selected');
    btn.setAttribute('aria-pressed', 'false');
  });
  setFeedbackValidation('');
  isSubmittingFeedback = false;
  if (feedbackSubmitBtn) {
    feedbackSubmitBtn.disabled = false;
    feedbackSubmitBtn.textContent = 'Submit';
  }
}

function openFeedbackScreen() {
  if (!feedbackScreen || isFeedbackOpen) return;
  resetFeedbackForm();
  isFeedbackOpen = true;
  feedbackScreen.hidden = false;
  feedbackScreen.scrollTop = 0;
}

function closeFeedbackScreen() {
  if (!feedbackScreen) return;
  isFeedbackOpen = false;
  isSubmittingFeedback = false;
  feedbackScreen.hidden = true;
  if (feedbackConfirmModal) {
    feedbackConfirmModal.hidden = true;
  }
}

document.querySelectorAll('.meal').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    openScanner(button.dataset.meal);
  });
});

document.querySelectorAll('.rate').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    openFeedbackScreen();
  });
});

feedbackStars.forEach((btn) => {
  btn.addEventListener('click', () => {
    updateStarSelection(Number(btn.dataset.star));
    setFeedbackValidation('');
  });
});

feedbackMealBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    updateFeedbackMealSelection(btn.dataset.feedbackMeal || '');
    setFeedbackValidation('');
  });
});

feedbackCriteriaBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const criterion = btn.dataset.criterion;
    if (!criterion) return;
    if (selectedCriteria.has(criterion)) {
      selectedCriteria.delete(criterion);
      btn.classList.remove('selected');
      btn.setAttribute('aria-pressed', 'false');
    } else {
      selectedCriteria.add(criterion);
      btn.classList.add('selected');
      btn.setAttribute('aria-pressed', 'true');
    }
    setFeedbackValidation('');
  });
});

feedbackCloseBtn?.addEventListener('click', (event) => {
  event.preventDefault();
  closeFeedbackScreen();
});

feedbackConfirmOkBtn?.addEventListener('click', (event) => {
  event.preventDefault();
  closeFeedbackScreen();
});

mealTimeErrorCloseBtn?.addEventListener('click', closeMealTimeErrorScreen);
mealTimeErrorModal?.addEventListener('click', (event) => {
  if (event.target === mealTimeErrorModal) closeMealTimeErrorScreen();
});

feedbackSubmitBtn?.addEventListener('click', async () => {
  if (isSubmittingFeedback) return;

  if (selectedRating < 1 || selectedRating > 5) {
    setFeedbackValidation('Please select a star rating.');
    return;
  }
  if (!selectedFeedbackMeal) {
    setFeedbackValidation('Please select a meal type.');
    return;
  }

  isSubmittingFeedback = true;
  feedbackSubmitBtn.disabled = true;
  feedbackSubmitBtn.textContent = 'Submitting...';
  setFeedbackValidation('');

  try {
    await submitMealRating({
      studentId: STUDENT_ID,
      meal: selectedFeedbackMeal,
      rating: selectedRating,
      criteria: Array.from(selectedCriteria)
    });
    if (feedbackConfirmModal) {
      feedbackConfirmModal.hidden = false;
    } else {
      closeFeedbackScreen();
    }
  } catch (error) {
    setFeedbackValidation(error.message || 'Unable to submit feedback.');
  } finally {
    isSubmittingFeedback = false;
    feedbackSubmitBtn.disabled = false;
    feedbackSubmitBtn.textContent = 'Submit';
  }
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

messPassCloseButton?.addEventListener('click', (event) => {
  event.preventDefault();
  if (receiptScreen.style.display === 'block') {
    showMenuView({ updateHistory: true });
  }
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
    updateCountdownDisplay();
  } else if (!document.hidden) {
    refreshMealAvailability();
  }
});

window.addEventListener('focus', () => {
  if (receiptScreen.style.display === 'block') {
    updateLiveDateTime();
    updateCountdownDisplay();
  } else {
    refreshMealAvailability();
  }
});

window.addEventListener('pageshow', () => {
  if (receiptScreen.style.display === 'block') {
    updateLiveDateTime();
    updateCountdownDisplay();
  }
});

window.addEventListener('hashchange', () => {
  if (window.location.hash.toLowerCase().includes('scanner') && !isScannerOpen) {
    window.history.replaceState(null, '', window.location.pathname);
  }
});

if (window.location.hash.toLowerCase().includes('scanner') || window.location.pathname !== '/') {
  window.history.replaceState(null, '', '/');
}

// Restore open receipt across browser refreshes with live date, time, and remaining validity.
const savedTicket = loadTicketSession();
if (savedTicket) {
  showReceiptView(
    savedTicket.meal,
    savedTicket.code,
    savedTicket.qrToken,
    savedTicket.expiresAt,
    { pushHistory: false }
  );
}

function updateOrientationBanner() {
  if (!orientationBanner) return;
  const isTouchDevice = window.matchMedia?.('(pointer: coarse)').matches;
  const isLandscape = window.innerWidth > window.innerHeight;
  orientationBanner.hidden = !(isTouchDevice && isLandscape);
}

async function requestPortraitOrientation() {
  if (typeof screen === 'undefined' || !screen.orientation?.lock) {
    return;
  }
  try {
    await screen.orientation.lock('portrait');
  } catch {
    // Orientation lock is unsupported or requires fullscreen/gesture on this browser.
  }
}

requestPortraitOrientation();
updateOrientationBanner();
refreshMealAvailability();
setInterval(refreshMealAvailability, 30000);

window.addEventListener('orientationchange', updateOrientationBanner);
window.addEventListener('resize', updateOrientationBanner);
screen.orientation?.addEventListener?.('change', updateOrientationBanner);
document.addEventListener('pointerdown', () => {
  requestPortraitOrientation();
}, { once: true, passive: true });
