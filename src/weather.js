// Today's weather from Open-Meteo (free, no key): the 7 AM temperature and the highest rain chance
// between 8 AM and 9 PM. Fetched once a day and kept on the device; yesterday's copy is used if the
// service is down, and the outfit rules simply skip weather when there is nothing at all.

import { daysBetween, localDate, parseDate } from './dates.js';

const CACHE_KEY = 'wardrobe.weather';
const TIMEOUT_MS = 8000;
const RAIN_FROM_HOUR = 8;
const RAIN_TO_HOUR = 21;

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch {
    return null;
  }
}

function writeCache(value) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // storage full or blocked: weather is simply fetched again next time
  }
}

/** Reads Open-Meteo's hourly arrays. Returns { date, temp7, rainMax } or throws. */
export function parseForecast(json, date) {
  const hourly = json && json.hourly;
  if (!hourly || !Array.isArray(hourly.time)) throw new Error('Unexpected weather response');
  const rows = hourly.time
    .map((time, i) => ({ time: String(time), temp: hourly.temperature_2m?.[i], rain: hourly.precipitation_probability?.[i] }))
    .filter((row) => row.time.startsWith(date));
  const day = rows.length ? rows : hourly.time.map((time, i) => ({ time: String(time), temp: hourly.temperature_2m?.[i], rain: hourly.precipitation_probability?.[i] }));
  const hourOf = (row) => Number(row.time.slice(11, 13));
  const seven = day.find((row) => hourOf(row) === 7);
  const rainValues = day
    .filter((row) => hourOf(row) >= RAIN_FROM_HOUR && hourOf(row) <= RAIN_TO_HOUR && typeof row.rain === 'number')
    .map((row) => row.rain);
  return {
    date,
    temp7: seven && typeof seven.temp === 'number' ? Math.round(seven.temp * 10) / 10 : null,
    rainMax: rainValues.length ? Math.max(...rainValues) : null,
  };
}

/**
 * Returns { date, temp7, rainMax, stale } or null when no forecast is available at all.
 * stale = true when it is an older cached copy because today's fetch failed.
 */
export async function getWeather(settings, now = new Date()) {
  const date = localDate(now);
  const key = `${date}|${settings.lat}|${settings.lon}`;
  const cached = readCache();
  if (cached && cached.key === key) return { ...cached.weather, stale: false };

  const params = new URLSearchParams({
    latitude: String(settings.lat),
    longitude: String(settings.lon),
    hourly: 'temperature_2m,precipitation_probability',
    timezone: 'auto',
    forecast_days: '1',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Open-Meteo HTTP ${response.status}`);
    const weather = parseForecast(await response.json(), date);
    writeCache({ key, weather });
    return { ...weather, stale: false };
  } catch {
    // Yesterday's forecast for the same place is a fair stand-in; anything older is not.
    const usable = cached && String(cached.key).endsWith(`|${settings.lat}|${settings.lon}`)
      && daysBetween(parseDate(cached.weather.date), now) === 1;
    return usable ? { ...cached.weather, stale: true } : null;
  } finally {
    clearTimeout(timer);
  }
}

/** Applies the owner's thresholds. known = false means the weather rules are skipped. */
export function weatherRules(weather, settings) {
  if (!weather) return { known: false, cold: false, rainy: false };
  return {
    known: true,
    cold: weather.temp7 !== null && weather.temp7 < settings.sweater_below_c,
    rainy: weather.rainMax !== null && weather.rainMax >= settings.rain_prob_pct,
    temp7: weather.temp7,
    rainMax: weather.rainMax,
    stale: Boolean(weather.stale),
    date: weather.date,
  };
}
