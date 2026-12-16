// Dashboard: hello + date; three cards (today / overdue / follow-up from others); my lists; team status for managers
// and the CEO (the CEO also sees every team at a glance).
import { api } from "../api.js";
import { esc, $$, avatar, icon } from "../ui.js";
import { fmtLong, fmtDue, fa } from "../jalali.js";
import { state, setTitle, counts } from "../app.js";
import { newTask } from "./tasks.js";
import { dashCard } from "./reports.js";
import { notesCard, wireNotesCard } from "./notes.js";   // 3d

const hello = () => { const h = (new Date(Date.now() + 3.5 * 3600e3)).getUTCHours(); return h < 12 ? "صبح بخیر" : h < 17 ? "روز بخیر" : "عصر بخیر"; };
const mini = (list, empty) => list.length ? `<ul class="mini">${list.map(t => `<li data-task="${t.id}">
    <span class="t">${esc(t.title)}</span>${t.due_at ? `<span class="pill ${t.due_at < Date.now() ? "late" : "soon"}">${fmtDue(t.due_at)}</span>` : ""}
    <span class="stack">${t.assignees.slice(0, 3).map(a => avatar(a.name, "s")).join("")}</span></li>`).join("")}</ul>` : `<div class="empty">${empty}</div>`;

export async function dashboardView(page) {
  setTitle("داشبورد", `<button class="btn primary" id="new">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'}<span class="hide-phone">وظیفه‌ی تازه</span></button>`);
  document.getElementById("new").onclick = () => newTask(() => dashboardView(page));
  const d = await api("/api/dashboard"), c = d.counts;
  // CEO and managers: today's report card (R-8); a failed report call only leaves the card out
  const live = d.scope !== "none" ? await api("/api/reports/live").catch(() => null) : null;
  const notes = await api("/api/notes?view=active&limit=4").catch(() => null);   // 3d: a failed call only leaves the card out
  counts(c.open);
  const followLabel = state.me.role === "secretary" ? "پیگیری کارهای مدیرعامل" : "قابل پیگیری از دیگران";
  page.innerHTML = `
    <div class="dash-hello"><div><h2>${hello()}، ${esc(state.me.name.split(" ")[0])}</h2><p>${fmtLong(d.now)}</p></div>
      <div class="dash-side"><p class="dim">${c.done_today ? `امروز ${fa(c.done_today)} کار را تمام کرده‌ای` : "امروز هنوز کاری تمام نشده"}</p>
        <a href="#/chat" class="chat-unread"${state.chatUnread ? "" : " hidden"}>${icon("chat")}<span><b id="dash-chat">${fa(state.chatUnread || 0)}</b> پیام نخوانده</span></a>
        ${d.letters.unread || d.letters.waiting ? `<a href="#/letters" class="chat-unread">${icon("mail")}<span>${[d.letters.unread ? `<b>${fa(d.letters.unread)}</b> نامه‌ی نخوانده` : "", d.letters.waiting ? `<b>${fa(d.letters.waiting)}</b> منتظر پاراف تو` : ""].filter(Boolean).join(" · ")}</span></a>` : ""}</div></div>
    <div class="stats">
      <a class="card stat today" href="#/tasks?view=mine&group=today"><span class="n">${fa(c.today)}</span><span class="l">کارهای امروز من</span><span class="s">مهلتشان تا آخر امروز است</span></a>
      <a class="card stat late" href="#/tasks?view=mine&group=late"><span class="n">${fa(c.overdue)}</span><span class="l">دارای تأخیر</span><span class="s">مهلتشان گذشته و تمام نشده‌اند</span></a>
      <a class="card stat follow" href="#/tasks?view=follow"><span class="n">${fa(c.follow)}</span><span class="l">${followLabel}</span><span class="s">${c.follow_overdue ? `${fa(c.follow_overdue)} مورد تأخیر دارد` : "کارهایی که به دیگران داده‌ای"}</span></a>
    </div>
    <div class="dash-cols">
      <section class="card"><div class="card-h"><h2>کارهای من</h2><a class="btn ghost small" href="#/tasks?view=mine">همه</a></div><div class="card-b">
        ${d.overdue.length ? `<div class="tl-group late">دارای تأخیر</div>${mini(d.overdue, "")}` : ""}
        <div class="tl-group">امروز</div>${mini(d.today, "برای امروز کاری با مهلت نداری")}
      </div></section>
      <section class="card"><div class="card-h"><h2>${followLabel}</h2><a class="btn ghost small" href="#/tasks?view=follow">همه</a></div><div class="card-b">
        ${mini(d.follow, "کار بازی پیش کسی نداری")}</div></section>
    </div>
    ${notes ? notesCard(notes) : ""}
    ${live ? dashCard(live) : ""}
    ${d.scope !== "none" ? teamBlock(d) : ""}`;
  $$("[data-go]", page).forEach(li => li.addEventListener("click", () => { location.hash = li.dataset.go; }));
  $$("[data-task]", page).forEach(li => li.addEventListener("click", () => { location.hash = "#/task/" + li.dataset.task; }));
  wireNotesCard(page);
}

function teamBlock(d) {
  const recent = u => u.last_seen && Date.now() - u.last_seen < 5 * 60e3;
  const rows = d.team.map(u => `<tr><td><div class="who">${avatar(u.name, "s")}<span>${esc(u.name)}</span>${recent(u) ? '<i class="online" title="الان آنلاین"></i>' : ""}</div></td>
    <td class="n">${fa(u.open)}</td><td class="n ${u.overdue ? "late" : ""}">${fa(u.overdue)}</td><td class="n">${fa(u.done_today)}</td>
    <td class="n">${u.done30 ? fa(Math.round(100 * (u.done30 - u.late30) / u.done30)) + "٪" : "—"}</td></tr>`).join("");
  return `<section class="card"><div class="card-h"><h2>${d.scope === "all" ? "وضعیت همه‌ی همکاران" : "وضعیت تیم من"}</h2></div><div class="card-b">
    ${d.scope === "all" && d.teams.length ? `<div class="teams">${d.teams.map(t => `<div class="card"><b>${esc(t.name)}</b><div class="nums"><span>${fa(t.people)} نفر</span><span>${fa(t.open)} باز</span>${t.overdue ? `<span class="late">${fa(t.overdue)} تأخیر</span>` : ""}<span>${fa(t.done_today)} امروز</span></div></div>`).join("")}</div>` : ""}
    ${d.team.length ? `<table class="team"><thead><tr><th>همکار</th><th>باز</th><th>تأخیر</th><th>امروز انجام</th><th>به‌موقع (۳۰ روز)</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">کسی در تیم نیست</div>'}
  </div></section>`;
}
