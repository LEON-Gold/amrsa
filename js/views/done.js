// Done-daily (T3-7): the done tasks the viewer may see, grouped by Tehran day of done_at, newest first.
// Filters: range (presets or a custom Jalali from/to, ≤ 93 days), person (client side, by assignee), label, category; print.
// Query: r=today|yesterday|7|month|prev|30|90|custom, from=/to= (Jalali YYYY-MM-DD, custom), p=person, label=id|none, cat=id.
// Data: GET /api/tasks?view=done&from=&to=[&label=|&no_label=1][&category=] (API-3a).
import { api } from "../api.js";
import { esc, $, $$, icon, avatar } from "../ui.js";
import { parts, fromParts, dayStart, monthLength, MONTHS, fa, fmtTime, fmtLong, fmtDate } from "../jalali.js";
import { state, setTitle } from "../app.js";

const DAY = 864e5;
const RANGES = [["today", "امروز"], ["yesterday", "دیروز"], ["7", "۷ روز اخیر"], ["month", "این ماه"], ["prev", "ماه قبل"], ["30", "۳۰ روز اخیر"], ["90", "۹۰ روز اخیر"], ["custom", "بازه‌ی دلخواه"]];
const key = ms => { const p = parts(ms); return `${p.jy}-${String(p.jm).padStart(2, "0")}-${String(p.jd).padStart(2, "0")}`; };
const unkey = k => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k || ""); return m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= monthLength(+m[1], +m[2]) ? fromParts(+m[1], +m[2], +m[3]) : null; };

// [from, to] in ms (to = the last ms of the last day)
export function rangeOf(r, q, now = Date.now()) {
  const t0 = dayStart(now), end = t0 + DAY - 1, p = parts(now);
  if (r === "today") return [t0, end];
  if (r === "yesterday") return [t0 - DAY, t0 - 1];
  if (r === "30") return [t0 - 29 * DAY, end];
  if (r === "90") return [t0 - 89 * DAY, end];
  if (r === "month") return [fromParts(p.jy, p.jm, 1), end];
  if (r === "prev") { const [y, m] = p.jm === 1 ? [p.jy - 1, 12] : [p.jy, p.jm - 1]; return [fromParts(y, m, 1), fromParts(p.jy, p.jm, 1) - 1]; }
  if (r === "custom") {
    const a = unkey(q.get("from")), b = unkey(q.get("to"));
    if (a != null && b != null && a <= b) return [Math.max(a, b - 92 * DAY), dayStart(b + 12 * 3600e3) + DAY - 1];   // the server takes ≤ 93 days
  }
  return [t0 - 6 * DAY, end];   // «۷ روز اخیر»
}

function dateSel(name, ms) {
  const p = parts(ms), y0 = parts(Date.now()).jy;
  const s = (n, opts, cur, lbl) => `<select class="in" data-k="${name}-${n}" aria-label="${lbl}">${opts.map(([v, t]) => `<option value="${v}"${v === cur ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  return `<span class="dn-date">${s("d", Array.from({ length: 31 }, (_, i) => [i + 1, fa(i + 1)]), p.jd, "روز")}${s("m", MONTHS.map((m, i) => [i + 1, m]), p.jm, "ماه")}${s("y", [y0 - 2, y0 - 1, y0].map(y => [y, fa(y)]), p.jy, "سال")}</span>`;
}

function row(t) {
  const late = t.due_at != null && t.done_at > t.due_at;
  return `<li class="ti done dn-row" data-task="${t.id}">
    <span class="dn-time">${fmtTime(t.done_at)}</span>
    <div class="grow"><div class="t">${t.hidden_title ? '<span class="pill">خصوصی</span> ' : ""}${esc(t.title)} <span class="dn-lb">${labelChips(t.labels || [])}</span></div>
      <div class="meta">${t.assignees?.length ? `<span>${t.assignees.map(a => esc(a.name)).join("، ")}</span>` : ""}
        ${t.category ? `<span class="pill">${esc(t.category.name)}</span>` : ""}
        ${t.due_at != null ? `<span class="${late ? "dn-late" : "dim"}">مهلت ${fmtDate(t.due_at)}${late ? " · با تأخیر" : ""}</span>` : ""}</div></div>
    <span class="stack no-print">${(t.assignees || []).slice(0, 3).map(a => avatar(a.name, "s")).join("")}</span></li>`;
}
let labelChips = ls => ls.map(l => `<span class="pill">${esc(l.name)}</span>`).join(" ");

export async function doneView(page, q) {
  try { labelChips = (await import("../labels.js")).labelChips; } catch {}   // tab 3's shared chips; plain pills until it lands
  const r = RANGES.some(([k]) => k === q.get("r")) ? q.get("r") : "7";
  const [from, to] = rangeOf(r, q), person = +q.get("p") || 0, label = q.get("label") || "", cat = +q.get("cat") || 0;
  setTitle("کارهای انجام‌شده", `<button class="btn ghost" id="dn-print">${icon("print")}<span class="hide-phone">چاپ</span></button>`);
  $("#dn-print").onclick = () => window.print();

  const qs = new URLSearchParams({ view: "done", from, to: to + 1 });   // the server's end is exclusive
  if (label === "none") qs.set("no_label", "1"); else if (+label) qs.set("label", label);
  if (cat) qs.set("category", cat);
  const [res, labels, cats] = await Promise.all([
    api("/api/tasks?" + qs),
    api("/api/labels").then(x => x.labels).catch(() => []),
    api("/api/categories").then(x => x.categories).catch(() => []),
  ]);
  const tasks = (res.tasks || []).filter(t => t.done_at != null && (!person || (t.assignees || []).some(a => a.id === person)));
  const days = new Map();
  for (const t of [...tasks].sort((a, b) => b.done_at - a.done_at)) { const k = dayStart(t.done_at); if (!days.has(k)) days.set(k, []); days.get(k).push(t); }
  const late = tasks.filter(t => t.due_at != null && t.done_at > t.due_at).length;
  const pName = state.people.find(p => p.id === person)?.name, lName = label === "none" ? "بدون برچسب" : labels.find(l => l.id === +label)?.name, cName = cats.find(c => c.id === cat)?.name;
  const rangeText = `${fmtDate(from, true)} تا ${fmtDate(to, true)}`;
  const opt = (v, t, cur) => `<option value="${v}"${String(v) === String(cur) ? " selected" : ""}>${esc(t)}</option>`;

  page.innerHTML = `<div class="dn-root">
    <section class="card dn-f no-print"><div class="card-b">
      <div class="chips dn-r" role="group" aria-label="بازه">${RANGES.map(([k, t]) => `<button type="button" class="chip${k === r ? " on" : ""}" data-r="${k}">${t}</button>`).join("")}</div>
      <div class="dn-custom"${r === "custom" ? "" : " hidden"}><span>از</span>${dateSel("from", from)}<span>تا</span>${dateSel("to", to)}<button class="btn small" id="dn-go">نمایش</button></div>
      <div class="row dn-sel">
        <select class="in" data-f="p" aria-label="همکار">${opt(0, "همه‌ی همکاران", person)}${state.people.map(p => opt(p.id, p.name, person)).join("")}</select>
        <select class="in" data-f="label" aria-label="برچسب">${opt("", "همه‌ی برچسب‌ها", label)}${opt("none", "بدون برچسب", label)}${labels.map(l => opt(l.id, l.name, label)).join("")}</select>
        <select class="in" data-f="cat" aria-label="دسته">${opt(0, "همه‌ی دسته‌ها", cat)}${cats.map(c => opt(c.id, c.name, cat)).join("")}</select>
      </div></div></section>
    <div class="print-only dn-ph"><h1>کارهای انجام‌شده</h1><p>${rangeText}${[pName, lName, cName].filter(Boolean).map(x => " · " + esc(x)).join("")}</p></div>
    <p class="dn-sum"><b>${fa(tasks.length)}</b> کار انجام‌شده${late ? `، <span class="dn-late">${fa(late)} با تأخیر</span>` : ""} <span class="dim">· ${rangeText}</span></p>
    ${days.size ? [...days].map(([d, l]) => `<section class="card dn-day"><div class="card-h"><h2>${fmtLong(d + 12 * 3600e3)}</h2><span class="pill done">${fa(l.length)} کار</span></div>
      <ul class="dn-list">${l.map(row).join("")}</ul></section>`).join("")
      : `<div class="empty">در این بازه کار انجام‌شده‌ای نیست.</div>`}
    <p class="print-only dn-pf">چاپ ${fmtLong(Date.now())} ساعت ${fmtTime(Date.now())}</p></div>`;

  const root = $(".dn-root", page);   // #page outlives every render: listeners go on the fresh root
  const go = patch => {
    const u = new URLSearchParams(location.hash.split("?")[1] || "");
    for (const [k, v] of Object.entries(patch)) v === "" || v == null || v === 0 || v === "0" ? u.delete(k) : u.set(k, v);
    location.hash = "#/done" + (u.toString() ? "?" + u : "");
  };
  const val = (n, part) => +$(`[data-k="${n}-${part}"]`, root).value;
  const pick = n => { const y = val(n, "y"), m = val(n, "m"); return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(val(n, "d"), monthLength(y, m))).padStart(2, "0")}`; };
  $$("[data-r]", root).forEach(b => b.addEventListener("click", () => {
    if (b.dataset.r === "custom") { $(".dn-custom", root).hidden = false; $$("[data-r]", root).forEach(x => x.classList.toggle("on", x === b)); return; }
    go({ r: b.dataset.r === "7" ? "" : b.dataset.r, from: "", to: "" });
  }));
  $("#dn-go", root).addEventListener("click", () => {
    let a = pick("from"), b = pick("to"); if (unkey(a) > unkey(b)) [a, b] = [b, a];
    go({ r: "custom", from: a, to: b });
  });
  $$("[data-f]", root).forEach(s => s.addEventListener("change", () => go({ [s.dataset.f]: s.value })));
  root.addEventListener("click", e => { const t = e.target.closest("[data-task]"); if (t && !e.target.closest("a,button")) location.hash = "#/task/" + t.dataset.task; });
}
