// Project gantt (T3b-9): one row per task, a bar from start_at to due_at on a Jalali day or week scale; time runs
// right → left (RTL). No start → a one-day bar on the due day; no due → listed under «بدون زمان». Today line; tap → task.
// Data: GET /api/tasks?project=ID&view=all&status=any (API-3b).
import { api } from "../api.js";
import { esc, $ } from "../ui.js";
import { parts, dayStart, MONTHS, fa, fmtDate } from "../jalali.js";
import { statusPill } from "./tasks.js";

const DAY = 864e5, SCALES = { day: 34, week: 10 };
const kind = (t, now) => t.status === "done" ? "done" : t.due_at < now ? "late" : t.status === "doing" ? "doing" : "todo";

export async function projectGantt(el, project, { scale: want } = {}) {
  const r = await api(`/api/tasks?project=${project.id}&view=all&status=any`);
  const now = Date.now(), all = r.tasks || [];
  const timed = all.filter(t => t.due_at != null).map(t => {
    const s = dayStart(t.start_at != null && t.start_at <= t.due_at ? t.start_at : t.due_at), e = dayStart(t.due_at);
    return { t, s, e };
  }).sort((a, b) => a.s - b.s || a.e - b.e || a.t.id - b.t.id);
  const none = all.filter(t => t.due_at == null);

  let html = "";
  if (timed.length) {
    const t0 = dayStart(now);
    let a = Math.min(t0, ...timed.map(x => x.s)) - 3 * DAY, b = Math.max(t0, ...timed.map(x => x.e)) + 3 * DAY;
    if (project.start_at) a = Math.min(a, dayStart(project.start_at)); if (project.end_at) b = Math.max(b, dayStart(project.end_at));
    const n = Math.round((b - a) / DAY) + 1, scale = want || (n > 75 ? "week" : "day"), w = SCALES[scale];
    const x = ms => Math.round((dayStart(ms) - a) / DAY) * w;   // inline-start offset (right edge in RTL)
    // header: months on top, then day numbers (day scale) or week starts (Saturday) (week scale)
    const months = [], ticks = [];
    for (let i = 0; i < n; i++) {
      const p = parts(a + i * DAY + 12 * 3600e3);
      if (i === 0 || p.jd === 1) months.push({ i, t: `${MONTHS[p.jm - 1]} ${fa(p.jy)}` });
      if (scale === "day") ticks.push(`<span class="gt-tk${p.wd === 5 ? " fri" : ""}${a + i * DAY === t0 ? " now" : ""}" data-s="inset-inline-start:${i * w}px;width:${w}px">${fa(p.jd)}</span>`);
      else if (p.wd === 6) ticks.push(`<span class="gt-tk wk" data-s="inset-inline-start:${i * w}px">${fa(p.jd)}</span>`);
    }
    months.forEach((m, k) => { m.w = ((months[k + 1]?.i ?? n) - m.i) * w; });
    const W = n * w, today = x(now) + w / 2;
    const row = ({ t, s, e }) => {
      const k = kind(t, now), len = Math.round((e - s) / DAY) + 1;
      return `<div class="gt-r" data-task="${t.id}" role="button" tabindex="0">
        <div class="gt-n"><span class="gt-k ${k}" aria-hidden="true"></span><span class="gt-tt">${t.hidden_title ? '<span class="pill">خصوصی</span> ' : ""}${esc(t.title)}</span></div>
        <div class="gt-tr" data-s="width:${W}px"><span class="gt-now" data-s="inset-inline-start:${today}px"></span>
          <span class="gt-b ${k}" data-s="inset-inline-start:${x(s) + 2}px;width:${len * w - 4}px" title="${esc(t.title)} · ${fmtDate(s)}${len > 1 ? " تا " + fmtDate(e) : ""}">${len * w > 70 ? `<span>${esc(t.title)}</span>` : ""}</span></div></div>`;
    };
    html = `<div class="gt-bar"><div class="chips" role="group" aria-label="مقیاس">${[["day", "روزانه"], ["week", "هفتگی"]].map(([k, t]) => `<button type="button" class="chip${k === scale ? " on" : ""}" data-scale="${k}">${t}</button>`).join("")}</div>
        <span class="dim gt-leg"><span class="gt-k todo"></span>انجام نشده <span class="gt-k doing"></span>در حال انجام <span class="gt-k late"></span>تأخیر <span class="gt-k done"></span>انجام شده</span></div>
      <div class="gt">
        <div class="gt-r gt-hd"><div class="gt-n">کار</div><div class="gt-tr" data-s="width:${W}px">
          <div class="gt-ms">${months.map(m => `<span data-s="inset-inline-start:${m.i * w}px;width:${m.w}px">${m.t}</span>`).join("")}</div>
          <div class="gt-ds">${ticks.join("")}</div><span class="gt-now" data-s="inset-inline-start:${today}px"></span></div></div>
        ${timed.map(row).join("")}</div>`;
  }
  el.innerHTML = `<div class="gt-root">${html || `<div class="empty">هنوز هیچ کاری از این پروژه مهلت ندارد.</div>`}
    ${none.length ? `<section class="card gt-none"><div class="card-h"><h2>بدون زمان</h2><span class="pill">${fa(none.length)}</span></div>
      <ul class="gt-nl">${none.map(t => `<li data-task="${t.id}" role="button" tabindex="0"><span class="gt-k ${kind(t, now)}" aria-hidden="true"></span><span class="grow">${t.hidden_title ? '<span class="pill">خصوصی</span> ' : ""}${esc(t.title)}</span>${statusPill(t.status)}</li>`).join("")}</ul></section>` : ""}</div>`;
  const root = $(".gt-root", el), g = $(".gt", root);
  root.querySelectorAll("[data-s]").forEach(e => { e.style.cssText = e.dataset.s; });   // CSP: no style attributes in markup; CSSOM is fine
  if (g) {   // bring today into view (RTL: scrollLeft is 0 at the right edge and goes negative)
    const now_ = $(".gt-hd .gt-now", g), gr = g.getBoundingClientRect(), nr = now_.getBoundingClientRect();
    g.scrollLeft += nr.left - (gr.left + gr.width / 2);
  }
  root.addEventListener("click", e => {
    const s = e.target.closest("[data-scale]"); if (s) return projectGantt(el, project, { scale: s.dataset.scale });
    const t = e.target.closest("[data-task]"); if (t) location.hash = "#/task/" + t.dataset.task;
  });
  root.addEventListener("keydown", e => { const t = e.target.closest?.("[data-task]"); if (t && e.key === "Enter") location.hash = "#/task/" + t.dataset.task; });
}
