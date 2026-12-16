// «اَمرسا» page: login, the shell (sidebar / bottom bar on phones, notifications) and the router (#/…).
import { api, whenLoggedOut } from "./api.js";
import { onChange, startLive, stopLive } from "./live.js";
import { DEMO } from "./config.js";
// the sample accounts of the demo (made-up people, js/demo/seed.js); all with the password below
const DEMO_PASS = "demo-pass-1";
const DEMO_ACCTS = [["owner", "مدیر سامانه"], ["ceo", "مدیرعامل"], ["secretary", "منشی"], ["sales.mgr", "مدیر فروش"], ["sales1", "کارمند فروش"], ["fin.mgr", "مدیر مالی"]];
const demoBadge = () => DEMO ? '<span class="demo-badge">نسخه نمایشی</span>' : "";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "./ui.js";
import { fmtLong, ago, fa } from "./jalali.js";
import { dashboardView } from "./views/dashboard.js";
import { tasksView } from "./views/tasks.js";
import { taskView } from "./views/task.js";
import { usersView } from "./views/users.js";
import { chatView } from "./views/chat.js";
import { lettersView, letterView, letterEdit, letterPrint } from "./views/letters.js";
import { reportsLive, reportDays, reportDay } from "./views/reports.js";

export const APP_NAME = "اَمرسا";
export const ROLE_NAMES = { ceo: "مدیرعامل", manager: "مدیر", secretary: "منشی", member: "کارمند" };
const root = $("#root");
export const state = { me: null, team: null, people: [], teams: [] };
export const personName = id => (state.people.find(p => p.id === id) || {}).name || "";

// ---------- login ----------
function loginScreen(msg = "") {
  document.title = `ورود · ${APP_NAME}`;
  root.innerHTML = `<main class="login"><form class="card" novalidate>
    <div class="brand brand-login"><img class="brand-logo" src="logo.png" alt="سام آرای" width="150" height="173"><div class="brand-name">${APP_NAME} ${demoBadge()}</div><div class="brand-sub">مدیریت کار تیم‌های سام آرای افق</div></div>
    <label class="f" for="u">نام کاربری</label><input class="in" id="u" name="username" dir="ltr" autocomplete="username" autocapitalize="off" spellcheck="false" required>
    <label class="f" for="p">رمز</label><input class="in" id="p" name="password" type="password" dir="ltr" autocomplete="current-password" required>
    <div class="err" role="alert">${esc(msg)}</div>
    <button class="btn primary" type="submit">ورود</button>
    ${DEMO ? `<div class="demo-accts"><p class="dim">نسخه نمایشی: همه‌ی نام‌ها و کارها ساختگی است و فقط در همین مرورگر می‌ماند. با یکی از این نقش‌ها وارد شو:</p>
      <div class="chips">${DEMO_ACCTS.map(([u, t]) => `<button type="button" class="chip" data-acct="${u}">${t}</button>`).join("")}</div></div>`
      : '<p class="dim">حساب را مدیر سامانه می‌سازد. رمز را فراموش کردی؟ به او بگو.</p>'}</form></main>`;
  const f = $("form", root);
  $("#u").focus();
  $$("[data-acct]", root).forEach(b => b.addEventListener("click", () => { f.username.value = b.dataset.acct; f.password.value = DEMO_PASS; f.requestSubmit(); }));
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const b = $("button", f), err = $(".err", f); b.disabled = true; err.textContent = "";
    try { await api("/api/login", { method: "POST", body: { username: f.username.value, password: f.password.value } }); await boot(); }
    catch (x) { err.textContent = x.code === "too_many" ? (x.data.seconds < 90 ? `تلاش زیاد بود؛ ${fa(x.data.seconds)} ثانیه‌ی دیگر دوباره امتحان کن` : `تلاش زیاد بود؛ ${fa(x.data.minutes)} دقیقه‌ی دیگر دوباره امتحان کن`) : x.message; b.disabled = false; f.password.select(); }
  });
}
whenLoggedOut(() => { stopLive(); state.me = null; loginScreen("نشست تمام شد؛ دوباره وارد شو"); });

// ---------- shell ----------
const NAV = () => [
  ["#/", "home", "داشبورد"],
  ["#/tasks", "tasks", "وظایف"],
  ["#/projects", "project", "پروژه‌ها"],   // 3b
  ["#/letters", "mail", "نامه‌ها"],
  ["#/chat", "chat", "گفتگو"],
  ["#/minutes", "minutes", "صورتجلسه‌ها", "desk"],   // 3d (desk: not in the phone bottom bar; phones reach it from the dashboard, chat and the bell)
  ["#/notes", "note", "یادداشت‌ها", "desk"],   // 3d
  ["#/reports", "report", "گزارش‌ها"],   // everyone: the server shows a member only themselves
  ...(state.me.is_admin ? [["#/users", "users", "کاربران"]] : []),
];
function shell() {
  const me = state.me;
  root.innerHTML = `<div class="shell">
    <aside class="side" aria-label="منو">
      <div class="brand"><img class="brand-mark-img" src="brand-mark.png" alt="" width="34" height="34"><div><div class="brand-name">${APP_NAME} ${demoBadge()}</div><div class="brand-sub">سام آرای افق</div></div></div>
      <nav class="nav">${NAV().map(([h, i, t, x]) => `<a href="${h}" data-nav="${h}"${x ? ` class="${x}"` : ""}>${icon(i)}<span>${t}</span>${i === "tasks" ? '<span class="count" id="navcount" hidden></span>' : i === "chat" ? '<span class="count" id="chatcount" hidden></span>' : i === "mail" ? '<span class="count" id="lettercount" hidden></span>' : ""}</a>`).join("")}</nav>
      <div class="side-foot"><div class="me-chip">${avatar(me.name)}<div><b>${esc(me.name)}</b><span>${ROLE_NAMES[me.role]}${state.team ? " · " + esc(state.team.name) : ""}</span></div></div>
        <button id="pw">تغییر رمز</button><button id="out">خروج</button>${DEMO ? '<button id="reset">از نو (داده‌ی نمایشی)</button>' : ""}</div>
    </aside>
    <div class="main"><header class="top"><h1 id="title"></h1><span id="topx"></span>
      <button class="btn ghost small phone-only" id="out2" type="button">خروج</button>
      <button class="bell" id="bell" aria-label="اعلان‌ها">${icon("bell")}<span class="dot" id="dot" hidden></span></button></header>
      <div class="notes card" id="notes" hidden></div>
      <main class="page" id="page"></main></div></div>`;
  $("#out").onclick = $("#out2").onclick = async () => { await api("/api/logout", { method: "POST" }).catch(() => {}); stopLive(); state.me = null; loginScreen(); };   // #out2: the phone's (PHONE-QA 1)
  $("#pw").onclick = changePassword;
  if (DEMO) $("#reset").onclick = async () => { if (!(await confirmBox("از نو", "همه‌ی تغییرهای این نسخه نمایشی پاک شود و داده‌ی نمونه برگردد؟", "از نو"))) return;
    (await import("./demo/server.js")).resetDemo(); location.hash = ""; location.reload(); };
  $("#bell").onclick = toggleNotes;
  document.addEventListener("click", e => { const n = $("#notes"); if (n && !n.hidden && !n.contains(e.target) && !$("#bell").contains(e.target)) n.hidden = true; });
}
function changePassword() {
  dialog({ title: "تغییر رمز", ok: "تغییر", body: `<label class="f">رمز فعلی</label><input class="in" name="old" type="password" dir="ltr" autocomplete="current-password">
    <label class="f">رمز تازه (دست‌کم ۸ حرف)</label><input class="in" name="n1" type="password" dir="ltr" autocomplete="new-password">
    <label class="f">تکرار رمز تازه</label><input class="in" name="n2" type="password" dir="ltr" autocomplete="new-password">
    <p class="dim">بقیه‌ی دستگاه‌هایت از حساب بیرون می‌روند.</p>`,
    onOk: async f => { if (f.n1.value !== f.n2.value) return "دو رمز تازه یکی نیست";
      await api("/api/me/password", { method: "POST", body: { old: f.old.value, new: f.n1.value } }); toast("رمز عوض شد"); } });
}

// ---------- notifications ----------
let notes = { items: [], unread: 0 };
export async function refreshNotes() {
  try { notes = await api("/api/notifications"); } catch { return; }
  const d = $("#dot"); if (!d) return;
  d.hidden = !notes.unread; d.textContent = notes.unread > 99 ? "۹۹+" : Number(notes.unread).toLocaleString("fa-IR");
}
async function toggleNotes() {
  const box = $("#notes"); if (!box.hidden) { box.hidden = true; return; }
  await refreshNotes();
  box.innerHTML = `<div class="card-h"><h2>اعلان‌ها</h2>${notes.unread ? '<button class="btn ghost small" id="readall">خواندن همه</button>' : ""}</div>
    ${notes.items.length ? `<ul>${notes.items.map(n => `<li class="${n.read_at ? "" : "unread"}" data-id="${n.id}" data-task="${n.task_id || ""}" data-letter="${n.letter_id || ""}" data-day="${n.report_day || ""}" data-conv="${n.conversation_id || ""}" data-msg="${n.message_id || ""}" data-minute="${n.minute_id || ""}">${esc(n.text)}<div class="dim">${ago(n.at)}</div></li>`).join("")}</ul>` : '<div class="empty">اعلانی نیست</div>'}`;
  box.hidden = false;
  $("#readall", box)?.addEventListener("click", async () => { await api("/api/notifications/read", { method: "POST", body: { all: true } }); box.hidden = true; refreshNotes(); });
  $$("li", box).forEach(li => li.addEventListener("click", async () => {
    await api("/api/notifications/read", { method: "POST", body: { ids: [+li.dataset.id] } }).catch(() => {});
    box.hidden = true; refreshNotes(); if (li.dataset.task) location.hash = "#/task/" + li.dataset.task; else if (li.dataset.letter) location.hash = "#/letters/" + li.dataset.letter; else if (li.dataset.day) location.hash = "#/reports/day/" + li.dataset.day;
    else if (li.dataset.minute) location.hash = "#/minutes/" + li.dataset.minute;   // 3d: sign a minute
    else if (li.dataset.conv) location.hash = "#/chat/" + li.dataset.conv + (li.dataset.msg ? "?m=" + li.dataset.msg : "");   // 3c: a mention
  }));
}

// ---------- router ----------
export function setTitle(t, extra = "") { $("#title").textContent = t; $("#topx").innerHTML = extra; document.title = `${t} · ${APP_NAME}`; }
export async function loadPeople() { const r = await api("/api/people"); state.people = r.people; state.teams = r.teams; }
// unread chat messages: the nav badge (and the dashboard reads state.chatUnread)
export async function refreshChat() {
  try { const r = await api("/api/chat/conversations"); state.chatUnread = r.unread; } catch { return; }
  const c = $("#chatcount"); if (c) { c.hidden = !state.chatUnread; c.textContent = Number(state.chatUnread).toLocaleString("fa-IR"); }
  const d = $("#dash-chat"); if (d) { d.textContent = Number(state.chatUnread).toLocaleString("fa-IR"); d.closest("a").hidden = !state.chatUnread; }
}
addEventListener("amrsa:chat-unread", () => refreshChat());
// letters: the nav badge = unread letters + letters waiting for my paraph (the dashboard shows both)
export async function refreshLetters() {
  let d; try { d = (await api("/api/dashboard")).letters; } catch { return; }
  state.letters = d; const n = d.attention, c = $("#lettercount");
  if (c) { c.hidden = !n; c.textContent = Number(n).toLocaleString("fa-IR"); }
}
export const counts = n => { const c = $("#navcount"); if (c) { c.hidden = !n; c.textContent = Number(n).toLocaleString("fa-IR"); } };

// live = a refresh because something changed elsewhere: keep the scroll place
async function route(live) {
  if (!state.me) return;
  const y = scrollY;
  const [path, qs] = location.hash.replace(/^#/, "").split("?"), q = new URLSearchParams(qs || "");
  $$(".nav a").forEach(a => { const h = a.dataset.nav.slice(1); a.classList.toggle("on", h === "/" ? path === "/" || path === "" : path.startsWith(h) || (h === "/tasks" && /^\/(task\/|calendar|done|settings\/tasks)/.test(path)) || (h === "/chat" && path === "/settings/polls") || (h === "/projects" && path.startsWith("/project/"))); });
  const page = $("#page"); page.innerHTML = ""; $("#notes").hidden = true;
  try {
    const m = path.match(/^\/task\/(\d+)$/);
    if (m) await taskView(page, +m[1]);
    else if (path === "/tasks") await tasksView(page, q);
    else if (/^\/task\/\d+\/print$/.test(path)) await (await import("./views/taskprint.js")).taskPrint(page, +path.split("/")[2]);   // 3a
    else if (path === "/calendar") await (await import("./views/calendar.js")).calendarView(page, q);
    else if (path === "/done") await (await import("./views/done.js")).doneView(page, q);
    else if (path === "/settings/tasks") await (await import("./views/taskmeta.js")).taskMetaView(page, q);
    else if (path === "/projects") await (await import("./views/projects.js")).projectsView(page, q);   // 3b (tab 3)
    else if (/^\/project\/\d+$/.test(path)) await (await import("./views/project.js")).projectView(page, +path.split("/")[2], q);
    else if (path === "/letters") await lettersView(page, q);
    else if (path === "/letters/new") await letterEdit(page, null, q);
    else if (/^\/letters\/edit\/\d+$/.test(path)) await letterEdit(page, +path.split("/")[3], q);
    else if (/^\/letters\/\d+\/print$/.test(path)) await letterPrint(page, +path.split("/")[2]);
    else if (/^\/letters\/\d+$/.test(path)) await letterView(page, +path.split("/")[2]);
    else if (path === "/reports") await reportsLive(page, q);
    else if (path === "/reports/days") await reportDays(page, q);
    else if (/^\/reports\/day\/\d{4}-\d{2}-\d{2}$/.test(path)) await reportDay(page, path.split("/")[3]);
    else if (path === "/chat" || path.startsWith("/chat/")) await chatView(page, +(path.split("/")[2] || 0) || null, q);   // 3c: q.get("m") = jump to a message
    else if (path === "/minutes") await (await import("./views/minutes.js")).minutesView(page, q);   // 3d
    else if (path === "/minutes/new" || /^\/minutes\/\d+$/.test(path)) await (await import("./views/minutes.js")).minuteView(page, path === "/minutes/new" ? "new" : +path.split("/")[2], q);
    else if (/^\/minutes\/\d+\/print$/.test(path)) await (await import("./views/minuteprint.js")).minutePrint(page, +path.split("/")[2]);
    else if (path === "/notes") await (await import("./views/notes.js")).notesView(page, q);   // 3d
    else if (path === "/settings/polls") await (await import("./views/polltemplates.js")).pollTemplatesView(page, q);   // 3c
    else if (path === "/users" && state.me.is_admin) await usersView(page);
    else await dashboardView(page);
  } catch (e) { if (e.status !== 401) page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  window.scrollTo(0, live === true ? y : 0);
}

async function boot() {
  try { const r = await api("/api/me"); state.me = r.user; state.team = r.team; }
  catch (e) { if (e.status === 401 || !state.me) return loginScreen(e.status === 401 ? "" : e.message); }
  await loadPeople();
  shell(); route(); refreshNotes(); refreshChat(); refreshLetters(); startLive();
}
addEventListener("hashchange", () => { document.querySelectorAll("dialog[open]").forEach(d => { d.close(); d.remove(); }); route(); });   // PHONE-QA 3
let chatT, letterT, reportT, dragT;
const home0 = () => location.hash === "" || location.hash === "#/";
// something changed elsewhere: the bell always; the page only if it shows that thing and nobody is typing or in a dialog
onChange(({ type, data }) => {
  if (!state.me) return;
  if (type === "replaced") return toast("این برگه دیگر خودکار به‌روز نمی‌شود (برگه‌های دیگری باز است). برای به‌روز شدن، صفحه را دوباره باز کن.");
  refreshNotes();
  if (type === "chat" || type === "sync") { clearTimeout(chatT); chatT = setTimeout(refreshChat, 300); }
  if (type === "letter" || type === "sync") { clearTimeout(letterT); letterT = setTimeout(refreshLetters, 300); }   // the mail badge, on every screen
  if (type === "note" || type === "tick" || type === "chat") return;   // the chat screen applies its own events
  if (location.hash.startsWith("#/chat")) return;
  if (type === "meta" && data?.kind === "poll_templates") { if (location.hash.startsWith("#/settings/polls") && !document.querySelector("dialog[open]")) route(true); return; }   // 3c
  if (type === "meta" && !/^#\/(tasks|settings\/tasks|calendar|done)/.test(location.hash)) return;   // 3a: labels / categories / templates changed
  if (type === "project") { const pm = location.hash.match(/^#\/project\/(\d+)/);   // 3b: only the project list or that project's page
    if (!(location.hash.startsWith("#/projects") || (pm && +pm[1] === data.id))) return; }
  if (type === "notes" && !location.hash.startsWith("#/notes") && !home0()) return;   // 3d: my notes (the page or the dashboard shortcut)
  if (/^#\/minutes/.test(location.hash) && document.querySelector(".mn-ed.dirty")) return;   // 3d: an unsaved minute editor
  if (type === "minute") { const mm = location.hash.match(/^#\/minutes\/(\d+)/); if (!(location.hash === "#/minutes" || location.hash.startsWith("#/minutes?") || (mm && +mm[1] === data.id && !/\/print/.test(location.hash)))) return; }
  if (/^#\/(task\/\d+\/print)/.test(location.hash)) return;   // never re-draw a sheet being printed
  if (/^#\/letters\/(new|edit|\d+\/print)/.test(location.hash)) return;   // never re-draw a letter being written or printed
  const lm = location.hash.match(/^#\/letters\/(\d+)/);
  const home = location.hash === "" || location.hash === "#/";   // the dashboard shows letter counts too
  if (type === "letter" && !home && (lm ? +lm[1] !== data.id : !location.hash.startsWith("#/letters"))) return;
  if (type === "task" && location.hash.startsWith("#/letters")) return;
  const busy = () => document.querySelector("dialog[open]") || document.querySelector(".bd-root.dragging")   // B-74: never re-draw a board mid-drag
    || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "");
  // reports: the 17:00 record of a day never changes (only its own "snapshot" redraws it); the live page and the dashboard
  // refetch once after a burst of "report" events (the server already sends them at most every 5 s)
  const rd = location.hash.match(/^#\/reports\/day\/([\d-]+)/);
  if (rd) { if (!(type === "report" && data.kind === "snapshot" && data.day === rd[1])) return; }
  else if (location.hash.startsWith("#/reports/days")) { if (!(type === "report" && data.kind === "snapshot") && type !== "sync") return; }
  if (type === "report") {
    if (!rd && !home && !location.hash.startsWith("#/reports")) return;
    clearTimeout(reportT); const redraw = () => { if (busy()) reportT = setTimeout(redraw, 3000); else route(true); };   // typing: try again later
    reportT = setTimeout(redraw, 600); return;
  }
  const m = location.hash.match(/^#\/task\/(\d+)/);
  if (!(!m || type === "sync" || +m[1] === data.id)) return;
  if (document.querySelector(".bd-root.dragging")) {   // B-74: a card is held — re-draw once it is dropped
    clearTimeout(dragT); const again = () => { if (document.querySelector(".bd-root.dragging")) dragT = setTimeout(again, 800); else if (!busy()) route(true); };
    dragT = setTimeout(again, 800); return;
  }
  if (!busy()) route(true);
});
export const today = () => fmtLong(Date.now());
boot();
