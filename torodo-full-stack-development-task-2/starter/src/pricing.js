// Slot prices in paise. booking-rules.md section 2.
import { readFileSync } from 'node:fs';
import { weekdayOf } from './ist.js';

const BASE_PAISE = {
  box_cricket: { offPeak: 80000, peak: 140000, late: 100000 },
  football_5: { offPeak: 100000, peak: 160000, late: 100000 },
};

const SPECIAL_DATES_FILE = new URL('../data/special-dates.json', import.meta.url);

// Read once at startup (section 2: office restarts after editing special-dates.json).
const special = JSON.parse(readFileSync(SPECIAL_DATES_FILE, 'utf8'));
const specialDates = new Set(special.dates.map((entry) => entry.date));
const surchargePaise = special.surchargePaise;

/** Price in paise of the one-hour slot starting at `hour` (IST) on `date` (YYYY-MM-DD). */
export function priceFor(pitch, date, hour) {
  const table = BASE_PAISE[pitch.sport];
  let price = table.offPeak;
  if (hour >= 17) price = table.peak;
  if (hour >= 23) price = table.late;

  const weekday = weekdayOf(date);
  if (weekday === 'Sat' || weekday === 'Sun' || specialDates.has(date)) {
    price += surchargePaise;
  }
  return price;
}
