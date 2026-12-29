export const MEAL_TIMEZONE = 'Asia/Kolkata';

export const VALID_MEALS = ['Breakfast', 'Lunch', 'Dinner'];

export const WORKING_DAY_TIMINGS = {
  Breakfast: { startMinutes: 7 * 60 + 30, endMinutes: 9 * 60 + 30, startLabel: '7:30 AM', endLabel: '9:30 AM' },
  Lunch: { startMinutes: 11 * 60 + 30, endMinutes: 15 * 60, startLabel: '11:30 AM', endLabel: '3:00 PM' },
  Dinner: { startMinutes: 19 * 60 + 30, endMinutes: 21 * 60 + 30, startLabel: '7:30 PM', endLabel: '9:30 PM' }
};

export const HOLIDAY_OR_SUNDAY_TIMINGS = {
  Breakfast: { startMinutes: 8 * 60, endMinutes: 10 * 60, startLabel: '8:00 AM', endLabel: '10:00 AM' },
  Lunch: { startMinutes: 12 * 60 + 30, endMinutes: 15 * 60, startLabel: '12:30 PM', endLabel: '3:00 PM' },
  Dinner: { startMinutes: 19 * 60 + 30, endMinutes: 21 * 60 + 30, startLabel: '7:30 PM', endLabel: '9:30 PM' }
};

const istPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: MEAL_TIMEZONE,
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

/**
 * Extract date/time components in Asia/Kolkata (IST) for a given Date.
 * @param {Date} [date]
 */
export function getIstDateParts(date = new Date()) {
  const parts = istPartsFormatter.formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const dateIst = `${map.year}-${map.month}-${map.day}`;
  const weekday = map.weekday; // 'Sun', 'Mon', ...
  return {
    dateIst,
    weekday,
    isSunday: weekday === 'Sun',
    hour,
    minute,
    minutesSinceMidnight: hour * 60 + minute
  };
}

/**
 * Build a Set of YYYY-MM-DD holiday strings from holiday objects or strings.
 * @param {Array<{ date: string } | string>} holidays
 */
export function normalizeHolidaySet(holidays = []) {
  const set = new Set();
  for (const item of holidays) {
    const dateStr = typeof item === 'string' ? item : item?.date;
    if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
      set.add(dateStr.trim());
    }
  }
  return set;
}

/**
 * Evaluate whether a meal is currently available in IST.
 * Uses start-inclusive and end-exclusive boundaries: start <= now < end.
 * @param {string} meal
 * @param {Date} [now]
 * @param {Array<{ date: string } | string> | Set<string>} [holidays]
 */
export function evaluateMealAvailability(meal, now = new Date(), holidays = []) {
  if (!VALID_MEALS.includes(meal)) {
    return {
      meal,
      available: false,
      dayType: 'unknown',
      message: 'Invalid meal selection.',
      nextAvailableText: ''
    };
  }

  const holidaySet = holidays instanceof Set ? holidays : normalizeHolidaySet(holidays);
  const ist = getIstDateParts(now);
  const isHoliday = holidaySet.has(ist.dateIst);
  const useHolidaySchedule = ist.isSunday || isHoliday;
  const schedule = useHolidaySchedule ? HOLIDAY_OR_SUNDAY_TIMINGS : WORKING_DAY_TIMINGS;
  const window = schedule[meal];

  const available =
    ist.minutesSinceMidnight >= window.startMinutes &&
    ist.minutesSinceMidnight < window.endMinutes;

  const dayType = isHoliday && ist.isSunday
    ? 'sunday_holiday'
    : isHoliday
      ? 'holiday'
      : ist.isSunday
        ? 'sunday'
        : 'working_day';

  let nextAvailableText = `Available today from ${window.startLabel} to ${window.endLabel}.`;
  if (!available && ist.minutesSinceMidnight >= window.endMinutes) {
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowIst = getIstDateParts(tomorrow);
    const tomorrowHoliday = holidaySet.has(tomorrowIst.dateIst);
    const tomorrowSchedule =
      tomorrowIst.isSunday || tomorrowHoliday ? HOLIDAY_OR_SUNDAY_TIMINGS : WORKING_DAY_TIMINGS;
    const tomorrowWindow = tomorrowSchedule[meal];
    nextAvailableText = `Next available tomorrow from ${tomorrowWindow.startLabel} to ${tomorrowWindow.endLabel}.`;
  }

  return {
    meal,
    available,
    dateIst: ist.dateIst,
    weekday: ist.weekday,
    isSunday: ist.isSunday,
    isHoliday,
    dayType,
    startLabel: window.startLabel,
    endLabel: window.endLabel,
    message: available
      ? `${meal} is currently available (${window.startLabel} – ${window.endLabel}).`
      : `${meal} is currently unavailable.`,
    nextAvailableText
  };
}

/**
 * Evaluate availability for all three meals at once.
 * @param {Date} [now]
 * @param {Array<{ date: string } | string> | Set<string>} [holidays]
 */
export function evaluateAllMeals(now = new Date(), holidays = []) {
  const results = {};
  for (const meal of VALID_MEALS) {
    results[meal] = evaluateMealAvailability(meal, now, holidays);
  }
  return results;
}
