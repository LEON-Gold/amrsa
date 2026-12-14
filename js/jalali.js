// Jalali (Persian) calendar: conversion both ways (the jalaali algorithm, checked against Intl's Persian calendar in
// test/jalali.test.mjs) and the app's date words. Time zone: Tehran, UTC+3:30 (no DST since 2022).
export const TEHRAN = 3.5 * 3600e3;
const div = (a, b) => ~~(a / b), mod = (a, b) => a - ~~(a / b) * b;
const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
function jalCal(jy) {
  const gy = jy + 621; let leapJ = -14, jp = BREAKS[0], jm, jump = 0, n;
  for (let i = 1; i < BREAKS.length; i++) {
    jm = BREAKS[i]; jump = jm - jp; if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4); jp = jm;
  }
  n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150, march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4); if (leap === -1) leap = 4;
  return { leap, gy, march };
}
const g2d = (gy, gm, gd) => div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408 - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
function d2g(jdn) {
  let j = 4 * jdn + 139361631; j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308, gd = div(mod(i, 153), 5) + 1, gm = mod(div(i, 153), 12) + 1;
  return { gy: div(j, 1461) - 100100 + div(8 - gm, 6), gm, gd };
}
export function toJalali(gy, gm, gd) {
  const jdn = g2d(gy, gm, gd); let jy = gy - 621; const r = jalCal(jy); let k = jdn - g2d(gy, 3, r.march);
  if (k >= 0) { if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 }; k -= 186; }
  else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}
export function toGregorian(jy, jm, jd) {
  const r = jalCal(jy), jdn = g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  return d2g(jdn);
}
export const monthLength = (jy, jm) => jm <= 6 ? 31 : jm <= 11 ? 30 : jalCal(jy).leap === 0 ? 30 : 29;
export const MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];
export const WEEKDAYS = ["یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه", "شنبه"];

// a moment (ms) → its Tehran wall-clock parts in Jalali
export function parts(ms) {
  const d = new Date(ms + TEHRAN), j = toJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return { ...j, h: d.getUTCHours(), mi: d.getUTCMinutes(), wd: d.getUTCDay() };
}
// Jalali date + Tehran time → ms
export function fromParts(jy, jm, jd, h = 0, mi = 0) { const g = toGregorian(jy, jm, jd); return Date.UTC(g.gy, g.gm - 1, g.gd, h, mi) - TEHRAN; }
export const dayStart = ms => { const p = parts(ms); return fromParts(p.jy, p.jm, p.jd); };

export const fa = n => Number(n).toLocaleString("fa-IR", { useGrouping: false });
const digits = s => String(s).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
const two = n => digits(String(n).padStart(2, "0"));
export const fmtTime = ms => { const p = parts(ms); return `${two(p.h)}:${two(p.mi)}`; };
export const fmtDate = (ms, withYear = false) => { const p = parts(ms); return `${fa(p.jd)} ${MONTHS[p.jm - 1]}${withYear ? " " + fa(p.jy) : ""}`; };
export const fmtLong = ms => { const p = parts(ms); return `${WEEKDAYS[p.wd]} ${fa(p.jd)} ${MONTHS[p.jm - 1]} ${fa(p.jy)}`; };
// «امروز ۱۴:۰۰», «فردا», «۳ روز تأخیر», «۲۵ آذر»
export function fmtDue(ms, now = Date.now()) {
  const days = Math.round((dayStart(ms) - dayStart(now)) / 864e5), t = fmtTime(ms), tt = t === "۲۳:۵۹" ? "" : " " + t;
  if (days === 0) return "امروز" + tt;
  if (days === 1) return "فردا" + tt;
  if (days === 2) return "پس‌فردا" + tt;
  if (days === -1) return "دیروز" + tt;
  const p = parts(ms), np = parts(now);
  return fmtDate(ms, p.jy !== np.jy) + tt;
}
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "همین الان";
  if (s < 3600) return fa(Math.floor(s / 60)) + " دقیقه پیش";
  if (s < 86400 && dayStart(ms) === dayStart(now)) return "امروز " + fmtTime(ms);
  if (dayStart(ms) === dayStart(now) - 864e5) return "دیروز " + fmtTime(ms);
  return fmtDate(ms, parts(ms).jy !== parts(now).jy) + " " + fmtTime(ms);
}
