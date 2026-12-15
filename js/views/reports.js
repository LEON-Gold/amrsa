// Reports (phase 1d, DESIGN-1b-1d §4, ADR-015/016/018): the live report of today (#/reports) with «امروز چه کردم»,
// the past days with a simple week view (#/reports/days) and one day's 17:00 record, printable A4 (#/reports/day/YYYY-MM-DD).
// Who is in the lists is decided by the server (CEO all, manager own team, others only themselves). Everything is escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast } from "../ui.js";
import { fmtTime, fmtLong, fmtDate, fmtDue, fa, WEEKDAYS, parts } from "../jalali.js";
import { state, setTitle, ROLE_NAMES } from "../app.js";
import { BUCKETS, TEHRAN, DAY } from "../buckets.js";
import { DEMO } from "../config.js";

const H = 3600e3, M = 60e3;
// bucket → [label, pill class, short label for the counts line]
export const BK = {
  overdue: ["دارای تأخیر", "late", "تأخیر"], done_late: ["انجام با تأخیر", "soon", "دیر انجام شد"],
  doing: ["در حال انجام", "doing", "در حال انجام"], todo: ["انجام نشده", "todo", "انجام نشده"], done_on_time: ["انجام به‌موقع", "done", "به‌موقع"],
};
// 'YYYY-MM-DD' (Tehran day) ↔ ms of its start
export const keyStart = k => Date.parse(k + "T00:00:00Z") - TEHRAN;
const keyOf = ms => new Date(ms + TEHRAN).toISOString().slice(0, 10);
const dayLong = k => fmtLong(keyStart(k) + H);
// «۲ روز و ۳ ساعت دیر», «۴۵ دقیقه دیر»
export function lateText(ms) {
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / H), m = Math.floor((ms % H) / M);
  const p = d ? [`${fa(d)} روز`, h && `${fa(h)} ساعت`] : h ? [`${fa(h)} ساعت`, m && `${fa(m)} دقیقه`] : [`${fa(Math.max(1, m))} دقیقه`];
  return p.filter(Boolean).join(" و ") + " دیر";
}
// what the «زمان» cell says for a task of the day that starts at d0; abs = absolute dates (the record), else relative to now
function whenText(t, d0, abs) {
  if (t.bucket === "overdue") return t.due_at != null && t.due_at >= d0 ? "امروز گذشته" : `${fa(t.overdue_days)} روز تأخیر`;
  if (t.bucket === "done_late") return lateText(t.late_ms);
  if (t.bucket === "done_on_time") return t.done_at ? "انجام " + fmtTime(t.done_at) : "انجام شد";
  if (t.due_at == null) return "بی‌مهلت";
  return "مهلت " + (abs ? `${fmtDate(t.due_at)} ${fmtTime(t.due_at)}` : fmtDue(t.due_at));
}
const countsLine = c => { const on = BUCKETS.filter(b => c[b]);
  return on.length ? on.map(b => `<span class="pill ${BK[b][1]}">${fa(c[b])} ${BK[b][2]}</span>`).join("") : '<span class="dim">امروز کاری ندارد</span>'; };
const byTeam = people => { const g = new Map(); for (const p of people) { const k = p.team_name || "بدون تیم"; if (!g.has(k)) g.set(k, []); g.get(k).push(p); } return [...g]; };
const tabs = on => `<nav class="tabs no-print"><a href="#/reports" class="${on === "live" ? "on" : ""}">امروز</a><a href="#/reports/days" class="${on === "days" ? "on" : ""}">روزهای گذشته</a></nav>`;
const totalsHtml = (t, cls = "") => `<div class="rp-totals ${cls}">${BUCKETS.map(b => `<div class="rp-tot ${BK[b][1]}"><b>${fa(t[b] || 0)}</b><span>${BK[b][0]}</span></div>`).join("")}</div>`;

// ---------- today, live ----------
let draft = null;   // { user, day, text }: what was typed in «امروز چه کردم» and not saved yet (survives a live redraw)
export async function reportsLive(page, q) {
  const team = q.get("team") || "";
  // demo only: make today's 17:00 record now, so a visitor can see the day page without waiting
  setTitle("گزارش‌ها", DEMO ? '<button class="btn small" id="rpsnap">ساخت گزارش ۱۷ همین حالا</button>' : "");
  $("#rpsnap")?.addEventListener("click", async () => {
    const day = (await import("../demo/server.js")).snapshotNow();
    if (day) location.hash = "#/reports/day/" + day; else toast("امروز روز کاری نیست یا گزارش ساعت ۱۷ قبلاً ثبت شده");
  });
  const [r, mine] = await Promise.all([api("/api/reports/live" + (team ? "?team=" + encodeURIComponent(team) : "")), api("/api/daily-reports/mine")]);
  const status = !r.work_day ? `<span class="pill">${r.holiday ? "تعطیل رسمی: " + esc(r.holiday) : "امروز روز کاری نیست"}</span>`
    : r.snapshot_at ? `<a class="pill done" href="#/reports/day/${esc(r.day)}">گزارش کامل ساعت ${fmtTime(r.snapshot_at)} ثبت شد؛ دیدن</a>`
    : r.cutoff ? `<span class="dim">گزارش کامل امروز ساعت ${fmtTime(r.cutoff)} ثبت می‌شود</span>` : "";
  page.innerHTML = `${tabs("live")}
    <div class="rp-head"><b>${fmtLong(r.now)}</b>${status}</div>
    ${mineCard(mine)}
    ${r.scope === "all" && r.teams.length > 1 ? `<div class="row rp-filter no-print"><label class="dim" for="rpteam">تیم</label><select class="in" id="rpteam"><option value="">همه‌ی تیم‌ها</option>${r.teams.map(t => `<option value="${t.id}"${String(t.id) === team ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>` : ""}
    ${r.scope !== "self" ? totalsHtml(r.totals) : ""}
    ${r.people.length ? byTeam(r.people).map(([name, list]) => `${r.scope !== "self" ? `<h2 class="rp-team">${esc(name)} <span class="dim">${fa(list.length)} نفر</span></h2>` : ""}${list.map(p => personBlock(p, r.day_start ?? keyStart(r.day), false)).join("")}`).join("")
      : '<div class="empty">کسی در این فهرست نیست</div>'}`;
  $("#rpteam")?.addEventListener("change", e => { location.hash = "#/reports" + (e.target.value ? "?team=" + e.target.value : ""); });
  wireMine(page, mine);
}

function mineCard(m) {
  const rep = m.report;
  return `<section class="card rp-mine no-print"><div class="card-h"><h2>امروز چه کردم</h2>${m.exempt ? '<span class="pill">برای مدیرعامل اختیاری</span>' : ""}</div><div class="card-b">
    <textarea class="in rp-text" id="rpbody" maxlength="5000" rows="4" aria-label="امروز چه کردم" placeholder="کارهایی که امروز کردی را کوتاه بنویس…"${m.editable ? "" : " disabled"}></textarea>
    <div class="row rp-act"><button class="btn primary" id="rpsave"${m.editable ? "" : " disabled"}>${icon("check")}<span>${rep ? "ذخیره‌ی تغییر" : "ذخیره"}</span></button>
      <span class="dim" id="rpstate">${mineState(rep)}</span></div>
    <div class="err" role="alert" id="rperr"></div></div></section>`;
}
const mineState = rep => rep ? `ذخیره شد، ساعت ${fmtTime(rep.updated_at)}${rep.late ? ' <span class="pill soon">بعد از ۱۷</span>' : ""}` : "هنوز ننوشته‌ای · فقط تا آخر امروز قابل نوشتن است";

function wireMine(page, m) {
  const ta = $("#rpbody", page), btn = $("#rpsave", page), err = $("#rperr", page);
  if (!ta) return;
  ta.value = draft && draft.day === m.day && draft.user === state.me.id ? draft.text : m.report?.body ?? "";   // never another person's text (shared PC)
  ta.addEventListener("input", () => { draft = { user: state.me.id, day: m.day, text: ta.value }; });
  btn.addEventListener("click", async () => {
    const text = ta.value.trim(); err.textContent = "";
    if (!text) { err.textContent = "متن گزارش خالی است"; return; }
    if (text.length > 5000) { err.textContent = "متن گزارش بیشتر از ۵۰۰۰ حرف است"; return; }
    btn.disabled = true;
    try {
      const r = await api("/api/daily-reports/mine", { method: "PUT", body: { body: text, day: m.day } });
      draft = null; m.report = r.report; $("#rpstate", page).innerHTML = mineState(r.report); $("span", btn).textContent = "ذخیره‌ی تغییر";
      toast("گزارش امروز ذخیره شد");
      const mineBlock = $(`[data-person="${state.me.id}"] .rp-note`, page);   // my own block below shows the new text at once
      if (mineBlock) mineBlock.outerHTML = noteHtml({ body: r.report.body, late_edit: r.report.late }, false, false);
    } catch (x) { err.textContent = x.code === "day_closed" ? "روز عوض شده؛ گزارش آن روز بسته شد. صفحه را دوباره باز کن." : x.message; }
    finally { btn.disabled = false; }
  });
}

// the daily report under a person: text, «بعد از ۱۷», or «ننوشته»
function noteHtml(rep, exempt, record) {
  if (!rep) return `<div class="rp-note none">${exempt ? '<span class="dim">گزارش روزانه: برای مدیرعامل اختیاری است</span>' : '<span class="pill late">ننوشته</span> <span class="dim">گزارش روزانه ننوشته</span>'}</div>`;
  const late = record ? rep.late : rep.late_edit;
  return `<div class="rp-note"><div class="rp-note-h">امروز چه کردم${late ? ' <span class="pill soon">بعد از ۱۷</span>' : ""}${rep.updated_at ? `<span class="dim">ساعت ${fmtTime(rep.updated_at)}</span>` : ""}</div><div class="rp-body">${esc(rep.body)}</div></div>`;
}

function personBlock(p, d0) {
  const id = p.id ?? p.user_id;
  return `<section class="card rp-person" data-person="${id}"><div class="rp-p-h">${avatar(p.name)}<div class="grow"><b>${esc(p.name)}</b>
      <span class="dim">${ROLE_NAMES[p.role] || ""}${p.team_name ? " · " + esc(p.team_name) : ""}</span></div><div class="rp-counts">${countsLine(p.counts)}</div></div>
    ${p.tasks.length ? `<ul class="rp-tasks">${p.tasks.map(t => `<li class="rp-task ${t.bucket}"><span class="pill ${BK[t.bucket][1]}">${BK[t.bucket][0]}</span>
      <a class="t" href="#/task/${t.task_id}">${t.priority === "high" ? '<span class="pill high">مهم</span> ' : ""}${esc(t.title)}</a>
      <span class="rp-when">${whenText(t, d0, false)}</span>
      <span class="dim rp-meta">${t.bucket === "doing" || (t.bucket === "overdue" && t.progress) ? fa(t.progress) + "٪ · " : ""}${t.created_by_name ? "از " + esc(t.created_by_name) : ""}</span></li>`).join("")}</ul>` : ""}
    ${noteHtml(p.report, p.report_exempt, false)}</section>`;
}

// ---------- past days + a simple week view ----------
export async function reportDays(page, q) {
  setTitle("گزارش‌ها");
  const to = /^\d{4}-\d{2}-\d{2}$/.test(q.get("to") || "") ? q.get("to") : "";
  const r = await api("/api/reports/days" + (to ? "?to=" + to : ""));
  const today = keyOf(Date.now()), week = r.days.slice(-7);
  const prev = keyOf(keyStart(r.from) - DAY), next = keyOf(keyStart(r.to) + 30 * DAY);
  page.innerHTML = `${tabs("days")}
    <section class="card rp-week"><div class="card-h"><h2>هفته‌ی اخیر</h2><span class="dim hide-phone">از ${fmtDate(keyStart(week[0].day) + H)} تا ${fmtDate(keyStart(week.at(-1).day) + H)}</span></div>
      <div class="card-b">${weekTable(week, today)}
      <p class="dim rp-legend"><span class="rp-n ok">۰</span> کار انجام‌شده (به‌موقع و با تأخیر) <span class="rp-n late">۰</span> کار دارای تأخیر <span class="rp-n wrote">✓</span> گزارش روزانه نوشته</p></div></section>
    <section class="card"><div class="card-h"><h2>روزها</h2><span class="dim">${fmtDate(keyStart(r.from) + H)} تا ${fmtDate(keyStart(r.to) + H, true)}</span></div>
      <ul class="rp-days">${[...r.days].reverse().map(d => dayRow(d, today)).join("")}</ul>
      <div class="row rp-pager"><a class="btn ghost small" href="#/reports/days?to=${prev}">۳۰ روز قبل‌تر</a>${r.to < today ? `<a class="btn ghost small" href="#/reports/days${next >= today ? "" : "?to=" + next}">۳۰ روز بعد</a>` : ""}</div></section>`;
  $$("[data-day]", page).forEach(li => li.addEventListener("click", () => { location.hash = "#/reports/day/" + li.dataset.day; }));
}
const restWord = d => d.holiday ? "تعطیل: " + esc(d.holiday) : "تعطیل";
function dayRow(d, today) {
  const done = d.totals.done_on_time + d.totals.done_late, need = d.people.filter(p => p.role !== "ceo"), wrote = need.filter(p => p.report).length;
  const body = d.recorded ? `<span class="pill late">${fa(d.totals.overdue)} تأخیر</span><span class="pill done">${fa(done)} انجام</span><span class="pill doing">${fa(d.totals.doing)} در حال انجام</span>
      <span class="dim">گزارش روزانه: ${fa(wrote)} از ${fa(need.length)} نفر</span>`
    : !d.work_day ? `<span class="pill">${restWord(d)}</span>` : d.day === today ? '<span class="dim">هنوز ثبت نشده</span>' : '<span class="pill late">ثبت نشد</span>';
  return `<li class="rp-day${d.recorded ? "" : " off"}" data-day="${esc(d.day)}" tabindex="0" role="link"><b>${dayLong(d.day)}</b><span class="rp-day-b">${body}</span></li>`;
}
function weekTable(week, today) {
  const people = new Map();
  for (const d of week) for (const p of d.people) if (!people.has(p.user_id)) people.set(p.user_id, p);
  const list = [...people.values()].sort((a, b) => (a.team_name || "ي").localeCompare(b.team_name || "ي", "fa") || a.name.localeCompare(b.name, "fa"));
  const cols = [...week].reverse();   // newest first: on a phone it is the column in view (R-9 QA)
  const head = cols.map(d => { const p = parts(keyStart(d.day) + H); return `<th><a href="#/reports/day/${esc(d.day)}">${WEEKDAYS[p.wd]}<br><span class="dim">${fa(p.jd)}/${fa(p.jm)}</span></a></th>`; }).join("");
  const cell = (d, id) => {
    if (!d.recorded) return `<td class="rp-c off">${!d.work_day ? "تعطیل" : d.day === today ? "—" : "ثبت نشد"}</td>`;
    const p = d.people.find(x => x.user_id === id); if (!p) return '<td class="rp-c off">—</td>';
    const done = p.counts.done_on_time + p.counts.done_late;
    return `<td class="rp-c"><span class="rp-n ok" title="انجام‌شده">${fa(done)}</span>${p.counts.overdue ? `<span class="rp-n late" title="دارای تأخیر">${fa(p.counts.overdue)}</span>` : ""}${p.report ? '<span class="rp-n wrote" title="گزارش روزانه نوشته">✓</span>' : ""}</td>`;
  };
  if (!list.length) return '<div class="empty">در این هفته گزارشی ثبت نشده</div>';
  return `<div class="table-wrap"><table class="rp-wk"><thead><tr><th>همکار</th>${head}</tr></thead><tbody>${list.map(p => `<tr><td class="rp-who">${esc(p.name)}${p.team_name ? `<span class="dim">${esc(p.team_name)}</span>` : ""}</td>${cols.map(d => cell(d, p.user_id)).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// ---------- one day: the 17:00 record (A4, RTL) ----------
export async function reportDay(page, day) {
  const r = await api("/api/reports/days/" + day);
  setTitle("گزارش روز", `${r.recorded ? `<button class="btn primary" id="doprint">${icon("print")}<span>چاپ</span></button>` : ""}<a class="btn ghost" href="#/reports/days">بازگشت</a>`);
  if (!r.recorded) {
    const today = keyOf(Date.now());
    const why = !r.work_day ? (r.holiday ? `تعطیل رسمی (${esc(r.holiday)})؛ در روز تعطیل گزارشی ثبت نمی‌شود.` : "روز کاری نیست؛ در روز تعطیل گزارشی ثبت نمی‌شود.")
      : day === today ? 'گزارش کامل امروز هنوز ثبت نشده. تا آن وقت <a href="#/reports">گزارش زنده‌ی امروز</a> را ببین.'
      : day > today ? "این روز هنوز نرسیده." : "ثبت نشد: آن روز سامانه در ساعت گزارش روشن نبود. گزارشی ساخته نمی‌شود.";
    page.innerHTML = `<section class="card lt-card"><h2>${dayLong(day)}</h2><p class="${r.work_day && day < today ? "rp-missing" : "muted"}">${why}</p></section>`;
    return;
  }
  const d0 = keyStart(day), lateRun = r.taken_at - r.due_at > 5 * M;
  page.innerHTML = `<div class="print-sheet rp-sheet">
    <header class="ps-head"><div><b>سام آرای افق</b><div>گزارش کار روز</div></div>
      <div class="ps-no">${dayLong(day)}<br>ثبت: ساعت ${fmtTime(r.taken_at)}${lateRun ? " (دیرتر از موعد " + fmtTime(r.due_at) + ")" : ""}</div></header>
    <table class="ps-tl rp-sum"><thead><tr>${BUCKETS.map(b => `<th>${BK[b][0]}</th>`).join("")}</tr></thead><tbody><tr>${BUCKETS.map(b => `<td>${fa(r.totals[b])}</td>`).join("")}</tr></tbody></table>
    ${r.people.length ? byTeam(r.people).map(([name, list]) => `<h3 class="rp-ps-team">${esc(name)}</h3>${list.map(p => sheetPerson(p, d0)).join("")}`).join("") : "<p>کسی در این گزارش نیست.</p>"}
    <footer class="ps-foot">چاپ: ${esc(fmtLong(Date.now()))} · ترتیب کارها: دارای تأخیر، انجام با تأخیر، در حال انجام، انجام نشده، انجام به‌موقع</footer></div>`;
  $("#doprint").onclick = () => print();
}
function sheetPerson(p, d0) {
  const c = p.counts;
  return `<section class="rp-ps">
    <h4>${esc(p.name)} <span>${ROLE_NAMES[p.role] || ""}</span></h4>
    <p class="rp-ps-c">${BUCKETS.map(b => `${BK[b][0]}: ${fa(c[b])}`).join(" · ")}</p>
    ${p.tasks.length ? `<table class="ps-tl"><thead><tr><th>کار</th><th>وضعیت</th><th>زمان</th><th>پیشرفت</th><th>از طرف</th></tr></thead><tbody>${p.tasks.map(t => `<tr class="${t.bucket}">
      <td>${esc(t.title)}</td><td>${BK[t.bucket][0]}</td><td>${whenText(t, d0, true)}</td><td>${fa(t.progress)}٪</td><td>${esc(t.created_by_name || "")}</td></tr>`).join("")}</tbody></table>` : "<p class=\"rp-ps-none\">کاری در این روز نداشت.</p>"}
    <div class="rp-ps-note"><b>امروز چه کردم${p.report?.late ? " (بعد از ۱۷)" : ""}:</b> ${p.report ? `<span class="rp-body">${esc(p.report.body)}</span>` : p.role === "ceo" ? "—" : "ننوشته"}</div>
    ${p.late_edit ? `<div class="rp-ps-note later"><b>ویرایش بعد از ۱۷ (ساعت ${fmtTime(p.late_edit.updated_at)}):</b> <span class="rp-body">${esc(p.late_edit.body)}</span></div>` : ""}
  </section>`;
}

// ---------- dashboard card (R-8): today's totals + the 3 people with the most overdue tasks ----------
export function dashCard(r) {
  const top = r.people.filter(p => p.counts.overdue).sort((a, b) => b.counts.overdue - a.counts.overdue || a.name.localeCompare(b.name, "fa")).slice(0, 3);
  const need = r.people.filter(p => !p.report_exempt), wrote = need.filter(p => p.report).length;
  return `<section class="card rp-dash"><div class="card-h"><h2>گزارش امروز</h2><a class="btn ghost small" href="#/reports">گزارش کامل</a></div><div class="card-b">
    ${totalsHtml(r.totals, "small")}
    <div class="tl-group late">بیشترین تأخیر</div>
    ${top.length ? `<ul class="mini">${top.map(p => `<li data-go="#/reports"><span class="who">${avatar(p.name, "s")}<span>${esc(p.name)}</span></span><span class="t dim">${esc(p.team_name || "")}</span><span class="pill late">${fa(p.counts.overdue)} کار با تأخیر</span></li>`).join("")}</ul>`
      : '<div class="empty">امروز کسی کار دارای تأخیر ندارد</div>'}
    <p class="dim rp-wrote">گزارش روزانه: ${fa(wrote)} از ${fa(need.length)} نفر نوشته‌اند</p></div></section>`;
}
