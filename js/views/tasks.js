// Tasks: tabs «کارهای من», «پیگیری از دیگران», «همه» (managers, CEO, secretary), «انجام‌شده»; search; the list grouped by
// deadline (late, today, tomorrow, later, no deadline); tick to finish; the create dialog.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog } from "../ui.js";
import { fmtDue, dayStart, fa } from "../jalali.js";
import { state, setTitle, counts, ROLE_NAMES } from "../app.js";
import { dueHtml, dueField, REMINDERS, remindAt } from "../datefield.js";

const STATUS = { todo: "انجام نشده", doing: "در حال انجام", done: "انجام شده" };
export const statusPill = s => `<span class="pill ${s}">${STATUS[s]}</span>`;

function groupOf(t, now) {
  if (t.status === "done") return "done";
  if (t.due_at == null) return "none";
  if (t.due_at < now) return "late";
  const d = Math.round((dayStart(t.due_at) - dayStart(now)) / 864e5);
  return d === 0 ? "today" : d === 1 ? "tomorrow" : "later";
}
const GROUPS = [["late", "دارای تأخیر"], ["today", "امروز"], ["tomorrow", "فردا"], ["later", "آینده"], ["none", "بدون مهلت"], ["done", "انجام شده"]];

export function taskRow(t, view) {
  const now = Date.now(), who = view === "mine" ? (t.created_by !== state.me.id ? "از " + esc(t.created_by_name) : "") : t.assignees.map(a => esc(a.name)).join("، ");
  return `<li class="ti ${t.status === "done" ? "done" : ""}" data-task="${t.id}">
    <button class="tick" data-tick="${t.id}" aria-label="${t.status === "done" ? "برگرداندن" : "انجام شد"}" title="${t.status === "done" ? "برگرداندن" : "انجام شد"}">${t.status === "done" ? icon("check") : ""}</button>
    <div class="grow"><div class="t">${t.priority === "high" ? '<span class="pill high">مهم</span> ' : ""}${esc(t.title)}</div>
      <div class="meta">${who ? `<span>${who}</span>` : ""}
        ${t.due_at ? `<span class="pill ${t.overdue ? "late" : groupOf(t, now) === "today" ? "soon" : ""}">${icon("clock")} ${fmtDue(t.due_at)}${t.overdue ? " · " + fa(Math.max(1, Math.round((dayStart(now) - dayStart(t.due_at)) / 864e5))) + " روز تأخیر" : ""}</span>` : ""}
        ${t.checklist.total ? `<span>${icon("list")} ${fa(t.checklist.done)}/${fa(t.checklist.total)}</span>` : ""}
        ${t.comments ? `<span>${icon("chat")} ${fa(t.comments)}</span>` : ""}</div></div>
    <div class="side-r">${t.status === "doing" ? statusPill("doing") : ""}<span class="stack">${t.assignees.slice(0, 3).map(a => avatar(a.name, "s")).join("")}</span></div></li>`;
}

export async function tasksView(page, q) {
  const view = q.get("view") || "mine", done = q.get("status") === "done", only = q.get("group") || "";
  const canAll = ["ceo", "manager", "secretary"].includes(state.me.role);
  setTitle("وظایف", `<button class="btn primary" id="new">${icon("plus")}<span class="hide-phone">وظیفه‌ی تازه</span></button>`);
  $("#new").onclick = () => newTask(() => tasksView(page, q));
  const tabs = [["mine", "کارهای من"], ["follow", state.me.role === "secretary" ? "پیگیری مدیرعامل" : "پیگیری از دیگران"], ...(canAll ? [["all", state.me.role === "ceo" ? "همه" : state.me.role === "manager" ? "تیم من" : "همه‌ی قابل دید"]] : []), ["done", "انجام شده"]];
  const cur = done ? "done" : view;
  page.innerHTML = `<nav class="tabs">${tabs.map(([k, t]) => `<a href="#/tasks?${k === "done" ? "view=all&status=done" : "view=" + k}" class="${k === cur ? "on" : ""}">${t}</a>`).join("")}</nav>
    <div class="row"><input class="in grow" id="q" type="search" placeholder="جستجو در عنوان و شرح…" value="${esc(q.get("q") || "")}" aria-label="جستجو">
      ${only ? `<a class="btn ghost small" href="#/tasks?view=${esc(view)}">نمایش همه</a>` : ""}</div>
    <div id="list"><div class="empty">…</div></div>`;
  const load = async () => {
    const qq = $("#q").value.trim();
    const r = await api(`/api/tasks?view=${encodeURIComponent(done ? "all" : view)}&status=${done ? "done" : "open"}${qq ? "&q=" + encodeURIComponent(qq) : ""}`);
    if (view === "mine" && !done && !qq) counts(r.tasks.length);
    const now = Date.now(), by = {};
    for (const t of r.tasks) (by[groupOf(t, now)] ||= []).push(t);
    const gs = GROUPS.filter(([k]) => by[k] && (!only || k === only));
    $("#list").innerHTML = gs.length ? gs.map(([k, name]) => `<div class="tl-group ${k}">${name} <span class="dim">${fa(by[k].length)}</span></div><ul class="tl">${by[k].map(t => taskRow(t, done ? "all" : view)).join("")}</ul>`).join("")
      : `<div class="empty">${qq ? "چیزی پیدا نشد" : done ? "هنوز کاری تمام نشده" : view === "follow" ? "کار بازی پیش کسی نداری" : "کار بازی نداری"}</div>`;
    $$("[data-task]", page).forEach(li => li.addEventListener("click", e => { if (!e.target.closest("[data-tick]")) location.hash = "#/task/" + li.dataset.task; }));
    $$("[data-tick]", page).forEach(b => b.addEventListener("click", async e => {
      e.stopPropagation();
      const t = r.tasks.find(x => x.id === +b.dataset.tick);
      try { await api(`/api/tasks/${t.id}`, { method: "PATCH", body: { status: t.status === "done" ? "todo" : "done" } }); toast(t.status === "done" ? "برگشت به کارهای باز" : "انجام شد"); load(); }
      catch (x) { toast(x.message); }
    }));
  };
  let tm; $("#q").addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(load, 250); });
  await load();
}

// people picker: chips of active people, grouped by team
function peopleHtml(selected) {
  const teamName = id => (state.teams.find(t => t.id === id) || {}).name || "بدون تیم";
  return `<div class="people" role="group" aria-label="مسئول انجام">${state.people.map(p => `<button type="button" class="chip ${selected.includes(p.id) ? "on" : ""}" data-person="${p.id}" title="${esc(teamName(p.team_id))} · ${ROLE_NAMES[p.role]}">${p.id === state.me.id ? "خودم" : esc(p.name)}</button>`).join("")}</div>`;
}
export function wirePeople(root, { replaceDefault = false } = {}) {
  let touched = false;   // new task: «خودم» is only a default — the first other person picked replaces it (PHONE-QA 2)
  $$("[data-person]", root).forEach(c => c.addEventListener("click", () => {
    const me = root.querySelector(`[data-person="${state.me.id}"]`);
    if (replaceDefault && !touched && c !== me && me?.classList.contains("on") && $$("[data-person].on", root).length === 1) me.classList.remove("on");
    touched = true; c.classList.toggle("on");
  }));
  return () => $$("[data-person].on", root).map(c => +c.dataset.person);
}

export function newTask(after) {
  let getDue, getPeople;
  dialog({ title: "وظیفه‌ی تازه", ok: "ثبت و ارسال",
    body: `<label class="f" for="nt-t">عنوان</label><input class="in" id="nt-t" name="title" maxlength="200" required placeholder="مثلاً: بررسی قرارداد پخش">
      <label class="f" for="nt-d">شرح کامل</label><textarea class="in" id="nt-d" name="description" maxlength="20000" placeholder="هر چه باید بداند تا یادش نرود: جزئیات، قوانین، مدارک…"></textarea>
      <label class="f">مسئول انجام</label>${peopleHtml([state.me.id])}
      <label class="f">مهلت</label>${dueHtml("due", null)}
      <div class="row"><div class="grow"><label class="f" for="nt-r">یادآوری</label><select class="in" id="nt-r" name="remind">${REMINDERS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
        <div class="grow"><label class="f" for="nt-p">اهمیت</label><select class="in" id="nt-p" name="priority"><option value="normal">عادی</option><option value="high">مهم</option><option value="low">کم</option></select></div></div>
      <label class="f" for="nt-c">چک‌لیست (هر خط یک مورد)</label><textarea class="in" id="nt-c" name="checklist" rows="3" placeholder="اختیاری"></textarea>`,
    onOpen: d => { getDue = dueField(d, "due", null); getPeople = wirePeople(d, { replaceDefault: true }); $("#nt-t", d).focus(); },
    onOk: async f => {
      const assignees = getPeople(), due = getDue();
      if (!f.title.value.trim()) return "عنوان را بنویس";
      if (!assignees.length) return "دست‌کم یک نفر را برای انجام انتخاب کن";
      if (f.remind.value && !due) return "برای یادآوری، مهلت بگذار";
      const r = await api("/api/tasks", { method: "POST", body: { title: f.title.value, description: f.description.value, assignees, due_at: due,
        remind_at: remindAt(f.remind.value, due), priority: f.priority.value, checklist: f.checklist.value.split("\n").map(s => s.trim()).filter(Boolean) } });
      toast(assignees.some(a => a !== state.me.id) ? "ثبت شد و برای مسئول فرستاده شد" : "ثبت شد");
      after?.(r.task);
    } });
}
