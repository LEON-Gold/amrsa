// Tasks: tabs «کارهای من», «پیگیری از دیگران», «همه» (managers, CEO, secretary), «انجام‌شده»; search; the list grouped by
// deadline (3c: new, late, today, tomorrow, the day after, later, no deadline); tick to finish; the create dialog.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog } from "../ui.js";
import { fmtDue, dayStart, fa } from "../jalali.js";
import { state, setTitle, counts, ROLE_NAMES } from "../app.js";
import { dueHtml, dueField, REMINDERS, remindAt } from "../datefield.js";
import { labelChips } from "../labels.js";
import { loadMeta, metaHtml, wireMeta, fieldError, loadProjects, projectHtml, wireProject } from "./taskform.js";

const STATUS = { todo: "انجام نشده", doing: "در حال انجام", done: "انجام شده" };
export const statusPill = s => `<span class="pill ${s}">${STATUS[s]}</span>`;

function groupOf(t, now) {
  if (t.status === "done") return "done";
  if (t.new) return "new";   // 3c: given to me and not opened yet
  if (t.due_at == null) return "none";
  if (t.due_at < now) return "late";
  const d = Math.round((dayStart(t.due_at) - dayStart(now)) / 864e5);
  return d === 0 ? "today" : d === 1 ? "tomorrow" : d === 2 ? "day2" : "later";
}
const GROUPS = [["new", "جدید"], ["late", "دارای تأخیر"], ["today", "امروز"], ["tomorrow", "فردا"], ["day2", "پس‌فردا"], ["later", "آینده"], ["none", "بدون مهلت"], ["done", "انجام شده"]];

export function taskRow(t, view) {
  const now = Date.now(), who = view === "mine" ? (t.created_by !== state.me.id ? "از " + esc(t.created_by_name) : "") : t.assignees.map(a => esc(a.name)).join("، ");
  return `<li class="ti ${t.status === "done" ? "done" : ""}" data-task="${t.id}">
    <button class="tick" data-tick="${t.id}" aria-label="${t.status === "done" ? "برگرداندن" : "انجام شد"}" title="${t.status === "done" ? "برگرداندن" : "انجام شد"}">${t.status === "done" ? icon("check") : ""}</button>
    <div class="grow"><div class="t">${t.new ? '<span class="pill soon">جدید</span> ' : ""}${t.priority === "high" ? '<span class="pill high">مهم</span> ' : ""}${t.private ? `<span class="dim" title="خصوصی">${icon("lock")}</span> ` : ""}${esc(t.title)}${t.repeat ? ` <span class="dim" title="تکراری">↻</span>` : ""} ${labelChips(t.labels)}</div>
      <div class="meta">${who ? `<span>${who}</span>` : ""}
        ${t.due_at ? `<span class="pill ${t.overdue ? "late" : groupOf(t, now) === "today" ? "soon" : ""}">${icon("clock")} ${fmtDue(t.due_at)}${t.overdue ? " · " + fa(Math.max(1, Math.round((dayStart(now) - dayStart(t.due_at)) / 864e5))) + " روز تأخیر" : ""}</span>` : ""}
        ${t.checklist.total ? `<span>${icon("list")} ${fa(t.checklist.done)}/${fa(t.checklist.total)}</span>` : ""}
        ${t.comments ? `<span>${icon("chat")} ${fa(t.comments)}</span>` : ""}</div></div>
    <div class="side-r">${t.status === "doing" ? statusPill("doing") : ""}<span class="stack">${t.assignees.slice(0, 3).map(a => avatar(a.name, "s")).join("")}</span></div></li>`;
}

export async function tasksView(page, q) {
  const view = q.get("view") || "mine", done = q.get("status") === "done", only = q.get("group") || "", trash = view === "trash";
  const meta = await loadMeta().catch(() => ({ labels: [], categories: [], templates: [] }));
  const fl = q.get("label") || "", fc = q.get("category") || "", fs = q.get("sort") || "due";
  const canAll = ["ceo", "manager", "secretary"].includes(state.me.role);
  setTitle("وظایف", `<button class="btn primary" id="new">${icon("plus")}<span class="hide-phone">وظیفه‌ی تازه</span></button>`);
  $("#new").onclick = () => newTaskDialog({ after: () => tasksView(page, q) });
  const tabs = [["mine", "کارهای من"], ["follow", state.me.role === "secretary" ? "پیگیری مدیرعامل" : "پیگیری از دیگران"], ...(canAll ? [["all", state.me.role === "ceo" ? "همه" : state.me.role === "manager" ? "تیم من" : "همه‌ی قابل دید"]] : []), ["done", "انجام شده"]];
  tabs.push(["trash", "حذف‌شده‌ها"]);
  const cur = done ? "done" : view;
  const go = (k, v) => { const n = new URLSearchParams(q); if (v) n.set(k, v); else n.delete(k); location.hash = "#/tasks?" + n; };
  page.innerHTML = `<nav class="tabs">${tabs.map(([k, t]) => `<a href="#/tasks?${k === "done" ? "view=all&status=done" : "view=" + k}" class="${k === cur ? "on" : ""}">${t}</a>`).join("")}</nav>
    <div class="row tf-links"><a class="btn ghost small" href="#/calendar">${icon("clock")} تقویم</a><a class="btn ghost small" href="#/done">${icon("check")} انجام‌شده روزانه</a><a class="btn ghost small" href="#/settings/tasks">برچسب‌ها و الگوها</a></div>
    ${trash ? "" : `<div class="row tf-filter">
      <select class="in" id="f-label" aria-label="برچسب"><option value="">همه‌ی برچسب‌ها</option><option value="none"${fl === "none" ? " selected" : ""}>بدون برچسب</option>${meta.labels.map(l => `<option value="${l.id}"${String(l.id) === fl ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
      <select class="in" id="f-cat" aria-label="دسته"><option value="">همه‌ی دسته‌ها</option>${meta.categories.map(c => `<option value="${c.id}"${String(c.id) === fc ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
      <select class="in" id="f-sort" aria-label="ترتیب">${[["due", "بر اساس مهلت"], ["priority", "بر اساس اهمیت"], ["weight", "بر اساس وزن"], ["created", "تازه‌ترین"]].map(([v, n]) => `<option value="${v}"${v === fs ? " selected" : ""}>${n}</option>`).join("")}</select></div>`}
    <div class="row"><input class="in grow" id="q" type="search" placeholder="جستجو در عنوان و شرح…" value="${esc(q.get("q") || "")}" aria-label="جستجو">
      ${only ? `<a class="btn ghost small" href="#/tasks?view=${esc(view)}">نمایش همه</a>` : ""}</div>
    <div id="list"><div class="empty">…</div></div>`;
  const load = async () => {
    const qq = $("#q").value.trim();
    const extra = (fl === "none" ? "&no_label=1" : fl ? "&label=" + encodeURIComponent(fl) : "") + (fc ? "&category=" + encodeURIComponent(fc) : "") + (fs !== "due" ? "&sort=" + encodeURIComponent(fs) : "");
    if (trash) return drawTrash(page, qq);
    const r = await api(`/api/tasks?view=${encodeURIComponent(done ? "all" : view)}&status=${done ? "done" : "open"}${qq ? "&q=" + encodeURIComponent(qq) : ""}${extra}`);
    if (view === "mine" && !done && !qq && !extra) counts(r.tasks.length);
    const now = Date.now(), by = {};
    for (const t of r.tasks) (by[groupOf(t, now)] ||= []).push(t);
    const gs = fs !== "due" ? (r.tasks.length ? [["all", "همه"]] : []) : GROUPS.filter(([k]) => by[k] && (!only || k === only));
    if (fs !== "due") by.all = r.tasks;   // another order: one list in that order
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
  $("#f-label")?.addEventListener("change", e => go("label", e.target.value));
  $("#f-cat")?.addEventListener("change", e => go("category", e.target.value));
  $("#f-sort")?.addEventListener("change", e => go("sort", e.target.value === "due" ? "" : e.target.value));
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

// deleted tasks the viewer may bring back (creator or CEO)
async function drawTrash(page, qq) {
  const r = await api("/api/tasks?view=trash"), list = qq ? r.tasks.filter(t => t.title.includes(qq)) : r.tasks;
  $("#list").innerHTML = list.length ? `<ul class="tl">${list.map(t => `<li class="ti"><div class="grow"><div class="t">${esc(t.title)}</div>
    <div class="meta"><span>حذف: ${fmtDue(t.deleted_at)}</span>${t.assignees.length ? `<span>${t.assignees.map(a => esc(a.name)).join("، ")}</span>` : ""}</div></div>
    <button class="btn small" data-restore="${t.id}">برگرداندن</button></li>`).join("")}</ul>` : '<div class="empty">چیزی حذف نشده</div>';
  $$("[data-restore]", page).forEach(b => b.addEventListener("click", async () => {
    try { await api(`/api/tasks/${b.dataset.restore}/restore`, { method: "POST" }); toast("برگشت"); drawTrash(page, qq); } catch (x) { toast(x.message); }
  }));
}

export const newTask = after => newTaskDialog({ after });
// the new-task dialog; due_at presets the deadline (the calendar's «کار تازه در این روز»)
// 3b: project_id / list_id / start_at preset the project, its column and the start (the board's «+» and the project page pass them)
// 3c: title / description pre-fill the form; from_message (a chat message id) is sent with the task (the chat's «ساخت کار»)
export async function newTaskDialog({ title = "", description = "", from_message = null, due_at = null, project_id = null, list_id = null, start_at = null, assignees: preset = null, after } = {}) {   // 3d: assignees preset (a minute decision)
  let getDue, getPeople, getMeta, getProject;
  const [meta, projects] = await Promise.all([loadMeta().catch(() => ({ labels: [], categories: [], templates: [] })), loadProjects()]);
  const pj = project_id ? { project: { id: project_id, name: projects.find(p => p.id === project_id)?.name ?? "پروژه" }, list_id, start_at } : { start_at };
  dialog({ title: "وظیفه‌ی تازه", ok: "ثبت و ارسال",
    body: `<label class="f" for="nt-t">عنوان</label><input class="in" id="nt-t" name="title" maxlength="200" required placeholder="مثلاً: بررسی قرارداد پخش" value="${esc(String(title).slice(0, 200))}">
      <label class="f" for="nt-d">شرح کامل</label><textarea class="in" id="nt-d" name="description" maxlength="20000" placeholder="هر چه باید بداند تا یادش نرود: جزئیات، قوانین، مدارک…">${esc(String(description).slice(0, 20000))}</textarea>
      ${from_message ? '<p class="dim">این کار از یک پیام گفتگو ساخته می‌شود و کارتش در همان گفتگو می‌آید.</p>' : ""}
      <label class="f">مسئول انجام</label>${peopleHtml(Array.isArray(preset) && preset.length ? preset : [state.me.id])}
      <label class="f">مهلت</label>${dueHtml("due", due_at)}
      ${projectHtml(projects, pj, { fixed: !!project_id })}
      <div class="row"><div class="grow"><label class="f" for="nt-r">یادآوری</label><select class="in" id="nt-r" name="remind">${REMINDERS.map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></div>
        <div class="grow"><label class="f" for="nt-p">اهمیت</label><select class="in" id="nt-p" name="priority"><option value="normal">عادی</option><option value="high">مهم</option><option value="low">کم</option></select></div></div>
      <label class="f" for="nt-c">چک‌لیست (هر خط یک مورد)</label><textarea class="in" id="nt-c" name="checklist" rows="3" placeholder="اختیاری"></textarea>
      ${metaHtml(meta, {})}`,
    onOpen: d => { getDue = dueField(d, "due", due_at); getPeople = wirePeople(d, { replaceDefault: true }); getMeta = wireMeta(d, meta, {}); getProject = wireProject(d, pj);
      $("#tf-tpl", d).addEventListener("change", e => { const tp = meta.templates.find(x => x.id === +e.target.value);   // a template fills an empty title / text
        if (tp?.title && !$("#nt-t", d).value.trim()) $("#nt-t", d).value = tp.title; if (tp?.description && !$("#nt-d", d).value.trim()) $("#nt-d", d).value = tp.description; });
      $("#nt-t", d).focus(); },
    onOk: async f => {
      const assignees = getPeople(), due = getDue();
      if (!f.title.value.trim()) return "عنوان را بنویس";
      if (!assignees.length) return "دست‌کم یک نفر را برای انجام انتخاب کن";
      if (f.remind.value && !due) return "برای یادآوری، مهلت بگذار";
      const m = getMeta(due); if (m.error) return m.error;
      const pb = getProject(); if (pb.start_at != null && due != null && pb.start_at > due) return "شروع باید پیش از مهلت باشد";
      if (m.body.remind_every && !f.remind.value) return "برای یادآوری تکراری، زمان یادآوری را هم انتخاب کن";
      let r;
      try { r = await api("/api/tasks", { method: "POST", body: { title: f.title.value, description: f.description.value, assignees, due_at: due,
        remind_at: remindAt(f.remind.value, due), priority: f.priority.value, checklist: f.checklist.value.split("\n").map(s => s.trim()).filter(Boolean), ...m.body, ...pb,
        ...(from_message ? { from_message } : {}) } }); }
      catch (x) { return fieldError(x, meta); }
      toast(assignees.some(a => a !== state.me.id) ? "ثبت شد و برای مسئول فرستاده شد" : "ثبت شد");
      after?.(r.task);
    } });
}
