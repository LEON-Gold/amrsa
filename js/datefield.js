// A Jalali deadline field: quick chips (none / today / tomorrow / day after / another day) + day-month-year selects
// + an optional time. Value = ms (Tehran wall clock) or null; no time = end of that day (23:59).
import { parts, fromParts, monthLength, MONTHS, fa } from "./jalali.js";
import { $, $$ } from "./ui.js";

export function dueHtml(name, value) {
  const now = parts(Date.now()), v = value ? parts(value) : null, y0 = now.jy;
  const sel = (n, opts, cur) => `<select class="in" data-p="${n}" aria-label="${n}">${opts.map(([v, t]) => `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  const base = v || now, hasTime = v && !(v.h === 23 && v.mi === 59);
  return `<div class="duef" data-due="${name}">
    <div class="chips" role="group">${[["none", "بدون مهلت"], ["0", "امروز"], ["1", "فردا"], ["2", "پس‌فردا"], ["pick", "تاریخ دیگر"]]
      .map(([k, t]) => `<button type="button" class="chip" data-k="${k}">${t}</button>`).join("")}</div>
    <div class="picker" hidden>
      ${sel("d", Array.from({ length: 31 }, (_, i) => [i + 1, fa(i + 1)]), base.jd)}
      ${sel("m", MONTHS.map((m, i) => [i + 1, m]), base.jm)}
      ${sel("y", [y0 - 1, y0, y0 + 1, y0 + 2].map(y => [y, fa(y)]), base.jy)}
      <input class="in" type="time" data-p="t" aria-label="ساعت" value="${hasTime ? String(v.h).padStart(2, "0") + ":" + String(v.mi).padStart(2, "0") : ""}">
    </div></div>`;
}

// wire the field inside root; returns get() → ms | null
export function dueField(root, name, value) {
  const box = $(`[data-due="${name}"]`, root), pick = $(".picker", box), chips = $$(".chip", box);
  const g = p => $(`[data-p="${p}"]`, box);
  let mode = value ? "pick" : "none";
  const show = k => { mode = k; chips.forEach(c => c.classList.toggle("on", c.dataset.k === k)); pick.hidden = k === "none"; };
  const setDay = off => { const p = parts(Date.now() + off * 864e5); g("d").value = p.jd; g("m").value = p.jm; g("y").value = p.jy; };
  chips.forEach(c => c.addEventListener("click", () => { if (/^\d$/.test(c.dataset.k)) setDay(+c.dataset.k); show(c.dataset.k); }));
  // a day past the month's end snaps back (31 مهر → 30 مهر)
  const clamp = () => { const L = monthLength(+g("y").value, +g("m").value); if (+g("d").value > L) g("d").value = L; };
  g("m").addEventListener("change", clamp); g("y").addEventListener("change", clamp);
  show(mode);
  return () => {
    if (mode === "none") return null;
    clamp();
    const [h, mi] = (g("t").value || "23:59").split(":").map(Number);
    return fromParts(+g("y").value, +g("m").value, +g("d").value, h, mi);
  };
}

// reminder relative to the deadline (or a fixed «tomorrow 9:00» when there is none)
export const REMINDERS = [["", "بدون یادآوری"], ["1h", "یک ساعت قبل از مهلت"], ["morning", "صبح روز مهلت (۹:۰۰)"], ["1d", "یک روز قبل از مهلت"]];
export function remindAt(kind, due) {
  if (!kind || !due) return null;
  if (kind === "1h") return due - 3600e3;
  if (kind === "1d") return due - 864e5;
  if (kind === "morning") { const p = parts(due); return fromParts(p.jy, p.jm, p.jd, 9, 0); }
  return null;
}
