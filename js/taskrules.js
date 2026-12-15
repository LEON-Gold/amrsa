// Phase 3a task rules (engineering/API-3a.md), pure and shared by the server (server/taskmeta.mjs, tasks.mjs) and the demo
// mock, so both check the same way: label colours, the repeat rule + the next due date (Tehran / Jalali calendar),
// template fields and their values. Every check calls fail(status, code, extra) — the server's or the mock's.
import { parts, fromParts, monthLength } from "./jalali.js";

export const COLORS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "gray"];
export const FIELD_TYPES = ["text", "textarea", "number", "amount", "datetime", "date", "user", "choice", "multi", "checkbox", "toggle", "rating", "phone", "email", "url", "national_id"];
export const REMIND_EVERY = [60, 180, 1440, 10080];   // minutes: 1 h, 3 h, a day, a week
export const PRIVATE_TITLE = "کار خصوصی";
const DAY = 864e5;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// a repeat rule from the body → the stored rule (or null); see API-3a.md
export function checkRepeat(r, fail) {
  if (r == null) return null;
  if (typeof r !== "object" || Array.isArray(r)) fail(400, "bad_repeat");
  const n = r.n ?? 1;
  if (r.every === "day" && isInt(n, 1, 30)) return { every: "day", n };
  if (r.every === "week" && isInt(n, 1, 4) && Array.isArray(r.days) && r.days.length && r.days.length <= 7 && r.days.every(d => isInt(d, 0, 6)))
    return { every: "week", n, days: [...new Set(r.days)].sort() };
  if (r.every === "month" && isInt(n, 1, 12) && (isInt(r.day, 1, 31) || r.day === "first" || r.day === "last")) return { every: "month", n, day: r.day };
  if (r.every === "year" && n === 1) return { every: "year", n: 1 };
  fail(400, "bad_repeat");
}

// the next due date after `due` (ms) for a stored rule; the time of day is kept. Months and years follow the Jalali calendar:
// day 31 in a 30-day month → its last day; «last» = the month's last day (Esfand 29 or 30)
// anchor: the first due of the series (a year rule keeps its day: Esfand 30 stays 30 in leap years)
export function nextDue(rule, due, anchor = due) {
  const p = parts(due), at = (jy, jm, jd) => fromParts(jy, jm, jd, p.h, p.mi);
  if (rule.every === "day") return due + rule.n * DAY;
  if (rule.every === "week") {
    const week0 = due - ((p.wd + 1) % 7) * DAY;   // the Saturday of due's week (Iranian week)
    for (let k = 1; k <= 7 * rule.n + 7; k++) {
      const t = due + k * DAY, w = Math.floor((t - week0) / (7 * DAY) + 1e-9);
      if (w % rule.n === 0 && rule.days.includes(parts(t).wd)) return t;
    }
    return due + 7 * rule.n * DAY;
  }
  if (rule.every === "month") {
    const dayIn = (jy, jm) => { const len = monthLength(jy, jm); return rule.day === "first" ? 1 : rule.day === "last" ? len : Math.min(rule.day, len); };
    const here = at(p.jy, p.jm, dayIn(p.jy, p.jm)); if (here > due) return here;   // day 25, due on the 20th → the 25th of this month
    const m0 = p.jm - 1 + rule.n, jy = p.jy + Math.floor(m0 / 12), jm = (m0 % 12) + 1, len = monthLength(jy, jm);
    return at(jy, jm, rule.day === "first" ? 1 : rule.day === "last" ? len : Math.min(rule.day, len));
  }
  const a = parts(anchor);
  return at(p.jy + 1, p.jm, Math.min(a.jm === p.jm ? a.jd : p.jd, monthLength(p.jy + 1, p.jm)));   // year
}

// a template's field list from the body → the stored list
export function checkFields(fields, fail) {
  if (!Array.isArray(fields) || fields.length > 30) fail(400, "bad_template");
  const keys = new Set();
  return fields.map(f => {
    if (!f || typeof f !== "object" || typeof f.key !== "string" || !/^[a-z0-9_]{1,30}$/.test(f.key) || keys.has(f.key)) fail(400, "bad_template", { field: f?.key });
    keys.add(f.key);
    if (typeof f.label !== "string" || !f.label.trim() || f.label.length > 80 || !FIELD_TYPES.includes(f.type)) fail(400, "bad_template", { field: f.key });
    const out = { key: f.key, label: f.label.trim(), type: f.type, required: !!f.required };
    if (f.type === "choice" || f.type === "multi") {
      if (!Array.isArray(f.options) || !f.options.length || f.options.length > 30 || f.options.some(o => typeof o !== "string" || !o.trim() || o.length > 80)) fail(400, "bad_template", { field: f.key });
      out.options = [...new Set(f.options.map(o => o.trim()))];
    }
    if (f.type === "rating") { const max = f.max ?? 5; if (!isInt(max, 3, 10)) fail(400, "bad_template", { field: f.key }); out.max = max; }
    return out;
  });
}

// Iranian national ID: 10 digits, check digit (not all digits equal)
export function nationalIdOk(s) {
  if (!/^\d{10}$/.test(s) || /^(\d)\1{9}$/.test(s)) return false;
  const sum = [...s.slice(0, 9)].reduce((a, d, i) => a + +d * (10 - i), 0) % 11, c = +s[9];
  return sum < 2 ? c === sum : c === 11 - sum;
}
const latin = s => String(s).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x06F0).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x0660);

// values for a template's fields → the stored values; userOk(id) says whether a user id is a real active person
export function checkValues(defs, values, userOk, fail) {
  if (values != null && (typeof values !== "object" || Array.isArray(values))) fail(400, "bad_field");
  const v = values || {}, out = {};
  for (const k of Object.keys(v)) if (!defs.some(f => f.key === k)) fail(400, "bad_field", { field: k });
  for (const f of defs) {
    let x = v[f.key];
    const empty = x == null || x === "" || (Array.isArray(x) && !x.length) || (f.type === "checkbox" && x === false && f.required);
    if (empty) { if (f.required) fail(400, "field_required", { field: f.key }); continue; }
    const bad = () => fail(400, "bad_field", { field: f.key });
    switch (f.type) {
      case "text": if (typeof x !== "string" || x.length > 300) bad(); x = x.trim(); break;
      case "textarea": if (typeof x !== "string" || x.length > 5000) bad(); x = x.trim(); break;
      case "number": if (typeof x !== "number" || !Number.isFinite(x) || Math.abs(x) > 1e15) bad(); break;
      case "amount": if (!Number.isSafeInteger(x) || x < 0) bad(); break;
      case "date": case "datetime": if (!Number.isSafeInteger(x) || x < Date.UTC(1990, 0, 1) || x > Date.UTC(2100, 0, 1)) bad(); break;
      case "user": if (!Number.isSafeInteger(x) || !userOk(x)) bad(); break;
      case "choice": if (!f.options.includes(x)) bad(); break;
      case "multi": if (!Array.isArray(x) || x.some(o => !f.options.includes(o))) bad(); x = [...new Set(x)]; break;
      case "checkbox": case "toggle": if (typeof x !== "boolean") bad(); break;
      case "rating": if (!isInt(x, 1, f.max ?? 5)) bad(); break;
      case "phone": { if (typeof x !== "string") bad(); x = latin(x).replace(/[\s-]/g, ""); if (!/^(09\d{9}|0[1-8]\d{9})$/.test(x)) bad(); break; }
      case "email": if (typeof x !== "string" || x.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x.trim())) bad(); x = x.trim(); break;
      case "url": { if (typeof x !== "string" || x.length > 500) bad(); let u; try { u = new URL(x.trim()); } catch { bad(); } if (!["http:", "https:"].includes(u.protocol)) bad(); x = u.href; break; }
      case "national_id": { if (typeof x !== "string") bad(); x = latin(x).trim(); if (!nationalIdOk(x)) bad(); break; }
      default: bad();
    }
    out[f.key] = x;
  }
  return out;
}
