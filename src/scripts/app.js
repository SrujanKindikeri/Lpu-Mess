import '../styles/main.css';
import { requestMealCoupon } from '../services/mealVerification.js';

const STUDENT_ID = '12302886';
const SESSION_STORAGE_KEY = 'mess_meal_active_ticket';
const VALID_MEALS = new Set(['Breakfast', 'Lunch', 'Dinner']);

const menuScreen = document.getElementById('menuScreen');
const receiptScreen = document.getElementById('receiptScreen');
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

let currentMeal = null;
let currentCode = null;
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

function showReceiptView(meal, code, { pushHistory = true } = {}) {
  document.body.classList.add('receipt-open');
  currentMeal = meal;
  currentCode = code;
  receiptMealEl.textContent = meal;
  verificationCodeEl.textContent = code;
  startLiveClock();
  receiptScreen.classList.remove('is-closing');
  menuScreen.style.display = 'none';
  receiptScreen.style.display = 'block';
  restartAcceptedAnimation();
  saveTicketSession(meal, code);
  if (pushHistory && window.history.state?.view !== 'receipt') {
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
  currentMeal = null;
  currentCode = null;
  clearTicketSession();
  if (updateHistory && window.history.state?.view === 'receipt') {
    window.history.back();
  }
  window.scrollTo(0, 0);
}

async function openMeal(meal) {
  if (!VALID_MEALS.has(meal)) return;
  try {
    const result = await requestMealCoupon({ studentId: STUDENT_ID, meal });
    showReceiptView(meal, result.code, { pushHistory: true });
  } catch (error) {
    console.error('Unable to open meal ticket:', error);
  }
}

document.querySelectorAll('.meal').forEach((button) => {
  button.addEventListener('click', (event) => {
    event.preventDefault();
    openMeal(button.dataset.meal);
  });
});

backButton.addEventListener('click', (event) => {
  event.preventDefault();
  if (receiptScreen.style.display === 'block') {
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
  if (receiptScreen.style.display === 'block') {
    showMenuView({ updateHistory: false });
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && receiptScreen.style.display === 'block') {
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
