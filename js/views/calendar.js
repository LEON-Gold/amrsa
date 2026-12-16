// Calendar (T3-6): a Jalali month grid, week from Saturday. Each task sits on its Tehran due day (23:59 stays on that day).
// Tap a day: its tasks show under the grid with «کار تازه در این روز»; the ＋ in a cell (desktop) opens the dialog directly.
// Query: m=YYYY-MM (Jalali month), d=day (selected). Data: GET /api/tasks?due_from=&due_to= (API-3a).
// projectCalendar (3b, T3b-9): the same grid inside a project tab, &project=ID, new tasks preset to the project;
// the month lives in the tab (no hash change), so the project shell keeps its own route.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar } from "../ui.js";
import { parts, fromParts, monthLength, MONTHS, WEEKDAYS, fa, fmtTime, fmtLong } from "../jalali.js";
import { setTitle } from "../app.js";
import * as T from "./tasks.js";   // newTaskDialog comes from tab 1; namespace import so this page loads before it lands

const HEAD = ["ش", "ی", "د", "س", "چ", "پ", "ج"];
const col = wd => (wd + 1) % 7;   // parts().wd: 0 = Sunday → Saturday-first column
const endOfDay = (y, m, d) => fromParts(y, m, d, 23, 59);
let labelChips = () => "";
import("../labels.js").then(m => { labelChips = m.labelChips; }).catch(() => {});

function kind(t, now) { return t.status === "done" ? "done" : t.due_at < now ? "late" : t.status === "doing" ? "doing" : "todo"; }

export function openNew(due_at, after, extra = {}) {
  if (typeof T.newTaskDialog === "function") return T.newTaskDialog({ due_at, after, ...extra });
  return T.newTask(after);   // fallback until tasks.js exports newTaskDialog
}

const monthOf = m => {
  const np = parts(Date.now()), mm = /^(\d{4})-(\d{1,2})$/.exec(m || "");
  let jy = mm ? +mm[1] : np.jy, jm = mm ? +mm[2] : np.jm;
  if (jm < 1 || jm > 12 || jy < 1300 || jy > 1500) { jy = np.jy; jm = np.jm; }
  return [jy, jm];
};

export async function calendarView(page, q) {
  const [jy, jm] = monthOf(q.get("m"));
  setTitle("تقویم", `<button class="btn primary" id="new">${icon("plus")}<span class="hide-phone">وظیفه‌ی تازه</span></button>`);
  const reload = () => calendarView(page, new URLSearchParams(location.hash.split("?")[1] || ""));
  $("#new").onclick = () => openNew(null, reload);
  await month(page, { jy, jm, sel: +q.get("d") || 0, after: reload,
    href: (y, m) => m ? `#/calendar?m=${y}-${m}` : "#/calendar",
    onSel: (y, m, d) => { const u = new URLSearchParams(location.hash.split("?")[1] || ""); u.set("m", `${y}-${m}`); u.set("d", d); history.replaceState(null, "", "#/calendar?" + u); } });
}

// inside a project tab: el is the tab body; the month is kept here, not in the hash
export async function projectCalendar(el, project) {
  let cur = monthOf(""), sel = 0;
  const draw = () => month(el, { jy: cur[0], jm: cur[1], sel, project, after: draw,
    go: (y, m) => { cur = y ? [y, m] : monthOf(""); sel = 0; draw(); }, onSel: (y, m, d) => { sel = d; } });
  await draw();
}

async function month(page, { jy, jm, sel, project, after, href, go, onSel }) {
  const now = Date.now(), np = parts(now);
  const len = monthLength(jy, jm), from = fromParts(jy, jm, 1);
  const [ny, nm] = jm === 12 ? [jy + 1, 1] : [jy, jm + 1], [py, pm] = jm === 1 ? [jy - 1, 12] : [jy, jm - 1];
  const to = fromParts(ny, nm, 1) - 1;
  const reload = after, extra = project ? { project_id: project.id } : {};
  const nav = (y, m, label, inner) => href ? `<a class="btn ghost small" href="${href(y, m)}"${label ? ` aria-label="${label}"` : ""}>${inner}</a>`
    : `<button type="button" class="btn ghost small" data-go="${y ? y + "-" + m : ""}"${label ? ` aria-label="${label}"` : ""}>${inner}</button>`;

  const r = await api(`/api/tasks?due_from=${from}&due_to=${to + 1}${project ? "&project=" + project.id : ""}`);   // the server's end is exclusive
  const byDay = Array.from({ length: len + 1 }, () => []);
  for (const t of r.tasks || []) {
    if (t.due_at == null || t.due_at < from || t.due_at > to) continue;
    const p = parts(t.due_at); if (p.jy === jy && p.jm === jm) byDay[p.jd].push(t);
  }
  byDay.forEach(l => l.sort((a, b) => a.due_at - b.due_at || a.id - b.id));
  const isThis = np.jy === jy && np.jm === jm;
  sel = sel || (isThis ? np.jd : 0); if (sel > len) sel = 0;

  const first = col(parts(from).wd), cells = [];
  for (let i = 0; i < first; i++) cells.push(`<div class="cal-d out" aria-hidden="true"></div>`);
  for (let d = 1; d <= len; d++) {
    const l = byDay[d], c = (first + d - 1) % 7, late = l.filter(t => kind(t, now) === "late").length;
    cells.push(`<div class="cal-d${c === 6 ? " fri" : ""}${isThis && d === np.jd ? " today" : ""}${d === sel ? " sel" : ""}" data-d="${d}" role="button" tabindex="0"
        aria-label="${fa(d)} ${MONTHS[jm - 1]}${l.length ? "، " + fa(l.length) + " کار" : ""}">
      <div class="cal-n"><b>${fa(d)}</b><button class="cal-add" data-add="${d}" aria-label="کار تازه در ${fa(d)} ${MONTHS[jm - 1]}" title="کار تازه در این روز">${icon("plus")}</button></div>
      <ul class="cal-ts">${l.slice(0, 3).map(t => `<li class="cal-t ${kind(t, now)}" data-task="${t.id}" title="${esc(t.title)}">${esc(t.title)}</li>`).join("")}</ul>
      ${l.length > 3 ? `<span class="cal-more">${fa(l.length - 3)} کار دیگر</span>` : ""}
      ${l.length ? `<span class="cal-dots" aria-hidden="true">${fa(l.length)}${late ? `<i class="late"></i>` : ""}</span>` : ""}</div>`);
  }
  while (cells.length % 7) cells.push(`<div class="cal-d out" aria-hidden="true"></div>`);   // fill the last week row
  page.innerHTML = `<div class="cal-root"><section class="card cal">
    <div class="card-h cal-h">
      ${nav(py, pm, "ماه قبل", `<span aria-hidden="true">→</span><span>${MONTHS[pm - 1]}</span>`)}
      <h2>${MONTHS[jm - 1]} ${fa(jy)}</h2>
      ${isThis ? "" : nav(0, 0, "", "امروز")}
      ${nav(ny, nm, "ماه بعد", `<span>${MONTHS[nm - 1]}</span><span aria-hidden="true">←</span>`)}
    </div>
    <div class="cal-g">${HEAD.map((h, i) => `<div class="cal-w${i === 6 ? " fri" : ""}" title="${WEEKDAYS[(i + 6) % 7]}">${h}</div>`).join("")}${cells.join("")}</div>
    <p class="dim cal-leg"><span class="cal-t todo">انجام نشده</span><span class="cal-t doing">در حال انجام</span><span class="cal-t late">دارای تأخیر</span><span class="cal-t done">انجام شده</span></p>
  </section>
  <section class="card cal-day"></section></div>`;
  const root = $(".cal-root", page);   // listeners on the fresh root: #page outlives every render

  const day = $(".cal-day", root);
  const showDay = d => {
    sel = d; $$(".cal-d.sel", root).forEach(e => e.classList.remove("sel")); $(`.cal-d[data-d="${d}"]`, root)?.classList.add("sel");
    onSel?.(jy, jm, d);
    if (!d) { day.hidden = true; return; }
    day.hidden = false; const l = byDay[d];
    day.innerHTML = `<div class="card-h"><h2>${fmtLong(fromParts(jy, jm, d, 12))}</h2>
        <button class="btn primary small" data-add="${d}">${icon("plus")}<span>کار تازه در این روز</span></button></div>
      ${l.length ? `<ul class="cal-list">${l.map(t => `<li class="ti ${t.status === "done" ? "done" : ""}" data-task="${t.id}">
          <span class="cal-k ${kind(t, now)}" aria-hidden="true"></span>
          <div class="grow"><div class="t">${t.hidden_title ? '<span class="pill">خصوصی</span> ' : ""}${esc(t.title)} ${t.labels ? labelChips(t.labels) : ""}</div>
            <div class="meta"><span>${fmtTime(t.due_at) === "۲۳:۵۹" ? "تا پایان روز" : "ساعت " + fmtTime(t.due_at)}</span>
              ${t.assignees?.length ? `<span>${t.assignees.map(a => esc(a.name)).join("، ")}</span>` : ""}
              ${T.statusPill ? T.statusPill(t.status) : ""}${kind(t, now) === "late" ? '<span class="pill late">تأخیر</span>' : ""}</div></div>
          <span class="stack">${(t.assignees || []).slice(0, 3).map(a => avatar(a.name, "s")).join("")}</span></li>`).join("")}</ul>`
        : `<p class="dim cal-empty">برای این روز کاری نیست.</p>`}`;
  };
  showDay(sel);

  root.addEventListener("click", e => {
    const add = e.target.closest("[data-add]");
    if (add) { e.stopPropagation(); return openNew(endOfDay(jy, jm, +add.dataset.add), reload, extra); }
    const g = e.target.closest("[data-go]");
    if (g) { const [y, m] = g.dataset.go.split("-"); return go(+y || 0, +m || 0); }
    const t = e.target.closest("[data-task]");
    if (t) { location.hash = "#/task/" + t.dataset.task; return; }
    const c = e.target.closest(".cal-d[data-d]");
    if (c) { showDay(+c.dataset.d); if (matchMedia("(max-width: 860px)").matches) day.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  root.addEventListener("keydown", e => {
    const c = e.target.closest?.(".cal-d[data-d]"); if (c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); showDay(+c.dataset.d); }
  });
}
