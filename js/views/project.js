// One project (phase 3b, T3b-11): header (name, status, chat) + tabs tasks | board | calendar | gantt | stats | settings.
// Board, calendar and gantt are tab 2's modules (loaded on demand). Everything from the server is text: escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, toast, dialog, confirmBox } from "../ui.js";
import { fa } from "../jalali.js";
import { state, setTitle } from "../app.js";
import { colorOf, labelChip } from "../labels.js";
import { dueField } from "../datefield.js";
import * as T from "./tasks.js";
import { PSTATUS, colorPickHtml, memberPickHtml, readMembers, pjErr, dateHtml } from "./projects.js";

const TABS = [["tasks", "کارها"], ["board", "بورد"], ["calendar", "تقویم"], ["gantt", "گانت"], ["stats", "آمار"], ["settings", "تنظیمات"]];
const STATUS_FA = { todo: "انجام نشده", doing: "در حال انجام", done: "انجام شده" };
const PRIO_FA = { high: "مهم", normal: "عادی", low: "کم" };
const MAX_ACTIONS = 5, MAX_ROWS = 500;
const IMPORT_ERR = { bad_title: "عنوان ندارد یا بلندتر از ۲۰۰ حرف است", bad_description: "شرح خیلی بلند است", bad_assignee: "این مسئول عضو پروژه نیست",
  bad_due: "مهلت درست نیست (مثل ۱۴۰۵-۰۹-۲۵)", bad_start: "شروع درست نیست یا بعد از مهلت است", bad_list: "چنین فهرستی در پروژه نیست",
  bad_label: "چنین برچسبی نیست", bad_priority: "اولویت: مهم، عادی یا کم", bad_row: "ردیف خالی یا خراب است" };

export async function projectView(page, id, q = new URLSearchParams()) {
  id = +id;
  let project;
  try { ({ project } = await api(`/api/projects/${id}`)); }
  catch (x) { setTitle("پروژه"); page.innerHTML = `<p class="empty">${esc(pjErr(x))} <a href="#/projects">برگشت به پروژه‌ها</a></p>`; return; }
  const can = project.can || {};
  const tabs = TABS.filter(([k]) => k !== "settings" || can.edit);
  const tab = tabs.some(([k]) => k === q.get("tab")) ? q.get("tab") : "tasks";
  setTitle(project.name, project.conversation_id ? `<a class="btn ghost" href="#/chat/${+project.conversation_id}">${icon("chat")}<span class="hide-phone">گفتگوی پروژه</span></a>` : "");
  page.innerHTML = `<div class="pj-head pj-${colorOf(project.color)}">
      <span class="pill ${project.status === "active" ? "doing" : project.status === "done" ? "done" : ""}">${PSTATUS[project.status] || esc(project.status)}</span>
      ${project.archived_at ? '<span class="pill">بایگانی</span>' : ""}
      <a class="dim pj-back" href="#/projects">همه‌ی پروژه‌ها</a>
      ${project.description ? `<p class="pj-desc dim">${esc(project.description)}</p>` : ""}</div>
    <nav class="tabs pj-tabs" aria-label="بخش‌های پروژه">${tabs.map(([k, n]) => `<a href="#/project/${id}?tab=${k}"${k === tab ? ' class="on" aria-current="page"' : ""}>${n}</a>`).join("")}</nav>
    <div id="pjbody"></div>`;
  const el = $("#pjbody", page);
  const reload = () => projectView(page, id, q);
  try {
    if (tab === "tasks") await tasksTab(el, project, reload);
    else if (tab === "stats") await statsTab(el, project);
    else if (tab === "settings") await settingsTab(el, project, reload);
    else await moduleTab(el, project, tab, reload);
  } catch (x) { el.innerHTML = `<p class="empty">${esc(pjErr(x))}</p>`; }
}

// board / calendar / gantt live in tab 2's files
async function moduleTab(el, project, tab, reload) {
  const [file, fn] = { board: ["./board.js", "projectBoard"], calendar: ["./calendar.js", "projectCalendar"], gantt: ["./gantt.js", "projectGantt"] }[tab];
  let mod; try { mod = await import(file); } catch { mod = null; }
  if (!mod || typeof mod[fn] !== "function") { el.innerHTML = `<p class="empty">این بخش هنوز آماده نیست.</p>`; return; }
  await mod[fn](el, project, { reload });
}

// ---- tasks ----
async function tasksTab(el, project, reload) {
  el.innerHTML = `<div class="row pj-tbar">${project.can?.add_task ? `<button class="btn primary" id="pjnt">${icon("plus")} وظیفه‌ی تازه</button>` : ""}
    <label class="dim pj-showdone"><input type="checkbox" id="pjdone"> کارهای انجام‌شده هم</label></div><div id="pjtl"><p class="empty">در حال آوردن…</p></div>`;
  const load = async () => {
    const qs = new URLSearchParams({ project: project.id, view: "all" }); if ($("#pjdone", el).checked) qs.set("status", "any");
    const { tasks } = await api("/api/tasks?" + qs);
    const box = $("#pjtl", el), listName = Object.fromEntries((project.lists || []).map(l => [l.id, l.name]));
    if (!tasks.length) { box.innerHTML = `<p class="empty">${project.can?.add_task ? "هنوز کاری در این پروژه نیست. با «وظیفه‌ی تازه» شروع کن." : "کاری در این پروژه نیست."}</p>`; return; }
    const by = {}; for (const t of tasks) (by[t.list_id ?? 0] ||= []).push(t);
    const order = [...(project.lists || []).map(l => l.id).filter(k => by[k]), ...Object.keys(by).map(Number).filter(k => !listName[k])];
    box.innerHTML = order.map(k => `<div class="tl-group">${esc(listName[k] || "بدون فهرست")} <span class="dim">${fa(by[k].length)}</span></div><ul class="tl">${by[k].map(t => T.taskRow(t, "all")).join("")}</ul>`).join("");
    $$("[data-task]", box).forEach(li => li.addEventListener("click", e => { if (!e.target.closest("[data-tick]")) location.hash = "#/task/" + li.dataset.task; }));
    $$("[data-tick]", box).forEach(b => b.addEventListener("click", async e => {
      e.stopPropagation(); const t = tasks.find(x => x.id === +b.dataset.tick);
      try { await api(`/api/tasks/${t.id}`, { method: "PATCH", body: { status: t.status === "done" ? "todo" : "done" } }); toast(t.status === "done" ? "برگشت به کارهای باز" : "انجام شد"); load(); }
      catch (x) { toast(pjErr(x)); }
    }));
  };
  $("#pjdone", el).addEventListener("change", () => load().catch(x => toast(pjErr(x))));
  const nb = $("#pjnt", el); if (nb) nb.onclick = () => T.newTaskDialog({ project_id: project.id, after: load });
  await load();
}

// ---- stats ----
const seg = (n, total, cls, name) => n ? `<span class="pj-seg ${cls}" data-w="${(100 * n / total).toFixed(2)}" title="${name}: ${fa(n)}"></span>` : "";
function statusBar(label, S) {
  const open = Math.max(0, S.total - S.done - S.overdue), t = Math.max(1, S.total);
  return `<div class="pj-sb"><div class="pj-sb-h"><b>${label}</b><span class="dim">${fa(S.total)} کار</span></div>
    <div class="pj-stack" role="img" aria-label="${label}: ${fa(S.done)} انجام شده، ${fa(S.overdue)} دارای تأخیر، ${fa(open)} باز">${seg(S.done, t, "ok", "انجام شده")}${seg(S.overdue, t, "late", "دارای تأخیر")}${seg(open, t, "open", "باز")}</div>
    <div class="pj-sb-l"><span><i class="pj-key ok"></i>${fa(S.done)} انجام شده</span><span><i class="pj-key late"></i>${fa(S.overdue)} دارای تأخیر</span><span><i class="pj-key open"></i>${fa(open)} باز</span></div></div>`;
}
async function statsTab(el, project) {
  const s = await api(`/api/projects/${project.id}/stats`), A = s.all || { total: 0, done: 0, overdue: 0, open_with_due: 0, open_no_due: 0 };
  const w = s.weight || { done: 0, total: 0 }, pct = w.total ? Math.round(100 * w.done / w.total) : 0;
  const lists = Object.fromEntries((project.lists || []).map(l => [l.id, l.name])), maxL = Math.max(1, ...(s.by_list || []).map(r => r.n));
  const row = (k, S) => `<tr><th scope="row">${k}</th><td>${fa(S.total)}</td><td>${fa(S.done)}</td><td>${fa(S.overdue)}</td><td>${fa(Math.max(0, S.total - S.done - S.overdue))}</td></tr>`;
  el.innerHTML = `<section class="card pj-hero"><div class="card-b"><div class="pj-pct">${fa(pct)}٪</div><div class="dim">پیشرفت وزنی (کارهای مهم وزن بیشتری دارند)</div>
      <progress class="prog" max="${Math.max(1, w.total)}" value="${w.done}" aria-label="پیشرفت وزنی"></progress></div></section>
    <div class="pj-kpis">${[["همه‌ی کارها", A.total, ""], ["انجام شده", A.done, "ok"], ["دارای تأخیر", A.overdue, "late"], ["باز با مهلت", A.open_with_due, ""], ["باز بی‌مهلت", A.open_no_due, ""]]
      .map(([n, v, c]) => `<div class="card pj-kpi"><div class="pj-kv ${c}">${fa(v || 0)}</div><div class="dim">${n}</div></div>`).join("")}</div>
    <section class="card"><div class="card-h">کارهای من و دیگران</div><div class="card-b">${statusBar("کارهای من", s.mine)}${statusBar("کارهای دیگران", s.others)}
      <details class="pj-tv"><summary>جدول</summary><table class="pj-table"><thead><tr><th></th><th>همه</th><th>انجام شده</th><th>تأخیر</th><th>باز</th></tr></thead>
        <tbody>${row("من", s.mine)}${row("دیگران", s.others)}${row("همه", A)}</tbody></table></details></div></section>
    <section class="card"><div class="card-h">کارها در هر فهرست</div><div class="card-b">${(s.by_list || []).length ? `<div class="pj-bars">${s.by_list.map(r => `<div class="pj-bar-r"><span class="pj-bar-n">${esc(lists[r.list_id] || "بدون فهرست")}</span><span class="pj-bar-t"><span class="pj-bar-f" data-w="${(100 * r.n / maxL).toFixed(2)}"></span></span><b>${fa(r.n)}</b></div>`).join("")}</div>` : '<p class="empty">هنوز کاری نیست.</p>'}</div></section>
    <section class="card"><div class="card-h">به تفکیک افراد</div><div class="card-b">${(s.by_person || []).length ? `<table class="pj-table"><thead><tr><th>نفر</th><th>باز</th><th>انجام شده</th><th>تأخیر</th></tr></thead><tbody>${s.by_person.map(p => `<tr><th scope="row">${esc(p.name)}</th><td>${fa(p.open)}</td><td>${fa(p.done)}</td><td${p.overdue ? ' class="late"' : ""}>${fa(p.overdue)}</td></tr>`).join("")}</tbody></table>` : '<p class="empty">هنوز کسی کاری ندارد.</p>'}</div></section>`;
  $$("[data-w]", el).forEach(x => { x.style.width = x.dataset.w + "%"; });   // widths from JS: CSP blocks inline style attributes
}

// ---- settings ----
async function settingsTab(el, project, reload) {
  const labels = (await api("/api/labels").catch(() => ({ labels: [] }))).labels || [];
  const ctx = { project, labels, reload };
  el.innerHTML = `<div class="pj-set"><section class="card"><div class="card-h">مشخصات</div><form class="card-b" id="pjedit">
      <label class="f" for="pe-n">نام</label><input class="in" id="pe-n" name="name" maxlength="80" required value="${esc(project.name)}">
      <label class="f" for="pe-d">شرح</label><textarea class="in" id="pe-d" name="description" maxlength="5000" rows="3">${esc(project.description || "")}</textarea>
      <label class="f">رنگ</label>${colorPickHtml(project.color)}
      <label class="f" for="pe-s">وضعیت</label><select class="in" id="pe-s" name="status">${Object.entries(PSTATUS).map(([k, n]) => `<option value="${k}"${k === project.status ? " selected" : ""}>${n}</option>`).join("")}</select>
      <div class="row"><div class="grow"><label class="f">شروع</label>${dateHtml("pe-start", project.start_at)}</div><div class="grow"><label class="f">پایان</label>${dateHtml("pe-end", project.end_at)}</div></div>
      <div class="row"><button class="btn primary">ذخیره</button><span class="grow"></span><button type="button" class="btn ghost" id="pe-arch">${project.archived_at ? "بیرون آوردن از بایگانی" : "بایگانی کردن"}</button></div></form></section>
    <section class="card"><div class="card-h">اعضا</div><div class="card-b">${memberPickHtml(project.members.map(m => ({ user_id: m.id, role: m.role })))}<button class="btn" id="pe-mem">ذخیره‌ی اعضا</button></div></section>
    <section class="card"><div class="card-h">فهرست‌ها (ستون‌های بورد)</div><div class="card-b" id="pe-lists"></div></section>
    <section class="card"><div class="card-h">قانون‌ها <span class="dim">وقتی چیزی شد، خودکار کاری بکن</span></div><div class="card-b" id="pe-rules"></div></section>
    <section class="card"><div class="card-h">دکمه‌ها <span class="dim">چند کار با یک دکمه روی هر وظیفه</span></div><div class="card-b" id="pe-btns"></div></section>
    <section class="card"><div class="card-h">آوردن کارها از اکسل</div><div class="card-b" id="pe-imp"></div></section></div>`;
  const getS = dueField(el, "pe-start", project.start_at), getE = dueField(el, "pe-end", project.end_at);
  $("#pjedit", el).addEventListener("submit", async e => {
    e.preventDefault(); const f = e.target, name = f.name.value.trim(); if (!name) return toast("نام پروژه را بنویس");
    const start_at = getS(), end_at = getE(); if (start_at && end_at && end_at < start_at) return toast("پایان پیش از شروع است");
    try { await api(`/api/projects/${project.id}`, { method: "PATCH", body: { name, description: f.description.value, color: f.color.value, status: f.status.value, start_at, end_at } }); toast("ذخیره شد"); reload(); }
    catch (x) { toast(pjErr(x)); }
  });
  $("#pe-arch", el).onclick = async () => {
    const on = !project.archived_at;
    if (on && !await confirmBox("بایگانی پروژه", "پروژه از فهرست فعال‌ها بیرون می‌رود و گفتگویش فقط‌خواندنی می‌ماند.", "بایگانی کن")) return;
    try { await api(`/api/projects/${project.id}`, { method: "PATCH", body: { archived: on } }); toast(on ? "بایگانی شد" : "از بایگانی بیرون آمد"); reload(); } catch (x) { toast(pjErr(x)); }
  };
  $("#pe-mem", el).onclick = async () => {
    const m = readMembers(el); if (!m.some(x => x.role === "manager")) return toast("دست‌کم یک مدیر پروژه لازم است");
    try { await api(`/api/projects/${project.id}/members`, { method: "PUT", body: m }); toast("اعضا ذخیره شد"); reload(); } catch (x) { toast(pjErr(x)); }
  };
  listsBox($("#pe-lists", el), ctx);
  rulesBox($("#pe-rules", el), ctx);
  buttonsBox($("#pe-btns", el), ctx);
  importBox($("#pe-imp", el), ctx);
}

function listsBox(box, { project, reload }) {
  const L = [...(project.lists || [])].sort((a, b) => a.pos - b.pos);
  box.innerHTML = `<ul class="pj-rows">${L.map((l, i) => `<li data-lid="${l.id}"><span class="grow">${esc(l.name)}${l.status ? ` <span class="pill ${l.status}">${STATUS_FA[l.status] || ""}</span>` : ""}</span>
      <button class="btn small ghost" data-up${i ? "" : " disabled"} aria-label="بالاتر">↑</button><button class="btn small ghost" data-down${i < L.length - 1 ? "" : " disabled"} aria-label="پایین‌تر">↓</button>
      <button class="btn small ghost" data-ren>نام</button><button class="btn small ghost danger" data-del${L.length > 1 ? "" : " disabled"} aria-label="پاک کردن ${esc(l.name)}">${icon("x")}</button></li>`).join("")}</ul>
    <button class="btn" data-add>${icon("plus")} فهرست تازه</button>`;
  const listDialog = (l) => dialog({ title: l ? "تغییر فهرست" : "فهرست تازه", ok: "ثبت",
    body: `<label class="f" for="pl-n">نام</label><input class="in" id="pl-n" name="name" maxlength="40" required value="${esc(l?.name || "")}">
      <label class="f" for="pl-s">کارت‌هایی که به این فهرست می‌آیند</label><select class="in" id="pl-s" name="status"><option value="">وضعیتشان عوض نشود</option>${Object.entries(STATUS_FA).map(([k, n]) => `<option value="${k}"${l?.status === k ? " selected" : ""}>${n} شوند</option>`).join("")}</select>`,
    onOk: async f => { const name = f.name.value.trim(); if (!name) return "نام را بنویس";
      const body = { name, status: f.status.value || null };
      try { await api(l ? `/api/project-lists/${l.id}` : `/api/projects/${project.id}/lists`, { method: l ? "PATCH" : "POST", body }); } catch (x) { return pjErr(x); } reload(); } });
  $("[data-add]", box).onclick = () => listDialog(null);
  $$("li[data-lid]", box).forEach((li, i) => {
    // pos is an integer on the server: swap the two, then renumber 0…n-1 (only the lists whose place changed are sent)
    const l = L[i], swap = async j => { const o = [...L]; [o[i], o[j]] = [o[j], o[i]];
      try { for (const [k, x] of o.entries()) if (x.pos !== k) await api(`/api/project-lists/${x.id}`, { method: "PATCH", body: { pos: k } }); reload(); } catch (x) { toast(pjErr(x)); } };
    $("[data-up]", li).onclick = () => swap(i - 1); $("[data-down]", li).onclick = () => swap(i + 1);
    $("[data-ren]", li).onclick = () => listDialog(l);
    $("[data-del]", li).onclick = async () => { if (!await confirmBox("پاک کردن فهرست", `کارت‌های «${l.name}» به فهرست دیگری می‌روند.`, "پاک کن")) return;
      try { await api(`/api/project-lists/${l.id}`, { method: "DELETE" }); reload(); } catch (x) { toast(pjErr(x)); } };
  });
}

// ---- rules + buttons: the same action rows ----
const ACTIONS = [["move", "ببر به فهرست"], ["label", "برچسب بزن"], ["assign", "بسپار به"], ["status", "وضعیت را بکن"], ["priority", "اولویت را بکن"], ["message", "پیام در گفتگوی پروژه"]];
function actionValueHtml(a, { project, labels }) {
  const sel = (key, opts, cur) => `<select class="in" data-k="${key}" aria-label="مقدار">${opts.map(([v, n]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
  switch (a.do) {
    case "move": return sel("list_id", (project.lists || []).map(l => [l.id, l.name]), a.list_id);
    case "label": return labels.length ? sel("label_id", labels.map(l => [l.id, l.name]), a.label_id) : '<span class="dim">هنوز برچسبی نیست</span>';
    case "assign": return sel("user_id", project.members.map(m => [m.id, m.name]), a.user_id);
    case "status": return sel("status", Object.entries(STATUS_FA), a.status);
    case "priority": return sel("priority", Object.entries(PRIO_FA), a.priority);
    default: return `<input class="in" data-k="text" maxlength="300" placeholder="متن پیام" aria-label="متن پیام" value="${esc(a.text || "")}">`;
  }
}
function actionsEditor(box, ctx, initial) {
  let acts = initial.length ? initial.map(a => ({ ...a })) : [{ do: "move" }];
  const read = () => $$(".pj-act", box).map(r => { const a = { do: $("[data-do]", r).value }, v = $("[data-k]", r);
    if (v) a[v.dataset.k] = v.dataset.k === "text" || v.dataset.k === "status" || v.dataset.k === "priority" ? v.value : +v.value; return a; });
  const draw = () => {
    box.innerHTML = acts.map((a, i) => `<div class="pj-act"><select class="in" data-do aria-label="کار ${fa(i + 1)}">${ACTIONS.map(([k, n]) => `<option value="${k}"${k === a.do ? " selected" : ""}>${n}</option>`).join("")}</select>
      <span class="pj-act-v">${actionValueHtml(a, ctx)}</span><button type="button" class="btn small ghost" data-rm aria-label="برداشتن"${acts.length > 1 ? "" : " disabled"}>${icon("x")}</button></div>`).join("")
      + `<button type="button" class="btn small" data-more${acts.length >= MAX_ACTIONS ? " disabled" : ""}>${icon("plus")} کار دیگر (تا ${fa(MAX_ACTIONS)})</button>`;
    $$(".pj-act", box).forEach((r, i) => {
      $("[data-do]", r).onchange = e => { acts = read(); acts[i] = { do: e.target.value }; draw(); };
      $("[data-rm]", r).onclick = () => { acts = read(); acts.splice(i, 1); draw(); };
    });
    $("[data-more]", box).onclick = () => { acts = read(); if (acts.length < MAX_ACTIONS) acts.push({ do: "move" }); draw(); };
  };
  draw();
  return () => { const a = read();
    for (const x of a) { if (x.do === "message" && !x.text?.trim()) return "متن پیام را بنویس"; if (x.do === "label" && !x.label_id) return "برچسبی برای زدن نیست"; if (x.do === "move" && !x.list_id) return "فهرستی نیست"; }
    return a; };
}
const actText = (a, { project, labels }) => {
  const n = ACTIONS.find(x => x[0] === a.do)?.[1] || a.do;
  const v = a.do === "move" ? (project.lists || []).find(l => l.id === a.list_id)?.name : a.do === "label" ? labels.find(l => l.id === a.label_id)?.name
    : a.do === "assign" ? project.members.find(m => m.id === a.user_id)?.name : a.do === "status" ? STATUS_FA[a.status] : a.do === "priority" ? PRIO_FA[a.priority] : a.text;
  return `${n}: «${esc(v || "؟")}»`;
};
const WHEN = [["list", "کارتی به این فهرست آمد"], ["label", "این برچسب زده شد"], ["file", "فایلی پیوست شد"], ["overdue", "مهلت گذشت و کار باز ماند"]];
const whenText = (w, { project, labels }) => { const n = WHEN.find(x => x[0] === w?.on)?.[1] || "";
  return w?.on === "list" ? `${n}: «${esc((project.lists || []).find(l => l.id === w.list_id)?.name || "؟")}»` : w?.on === "label" ? `${n}: «${esc(labels.find(l => l.id === w.label_id)?.name || "؟")}»` : n; };

function rulesBox(box, ctx) {
  const { project, labels, reload } = ctx, R = project.rules || [];
  box.innerHTML = (R.length ? `<ul class="pj-rows">${R.map(r => `<li data-rid="${r.id}"><div class="grow"><b>${esc(r.name)}</b>${r.active === false ? ' <span class="pill">خاموش</span>' : ""}
      <div class="dim">وقتی ${whenText(r.when, ctx)} ← ${(r.then || []).map(a => actText(a, ctx)).join("، ")}</div></div>
      <button class="btn small ghost" data-tg>${r.active === false ? "روشن کن" : "خاموش کن"}</button><button class="btn small ghost" data-ed>تغییر</button><button class="btn small ghost danger" data-del aria-label="پاک کردن ${esc(r.name)}">${icon("x")}</button></li>`).join("")}</ul>`
    : '<p class="empty">قانونی نیست. مثلاً: «وقتی کارتی به فهرست انجام‌شده آمد، در گفتگو خبر بده».</p>') + `<button class="btn" data-add>${icon("plus")} قانون تازه</button>`;
  const ruleDialog = r => { let getThen;
    const wSel = (w) => { const on = w?.on || "list";
      return `<select class="in" name="on" aria-label="وقتی">${WHEN.map(([k, n]) => `<option value="${k}"${k === on ? " selected" : ""}>${n}</option>`).join("")}</select>
        <select class="in" name="wlist" aria-label="کدام فهرست"${on === "list" ? "" : " hidden"}>${(project.lists || []).map(l => `<option value="${l.id}"${l.id === w?.list_id ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
        <select class="in" name="wlabel" aria-label="کدام برچسب"${on === "label" ? "" : " hidden"}>${labels.map(l => `<option value="${l.id}"${l.id === w?.label_id ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select>`; };
    dialog({ title: r ? "تغییر قانون" : "قانون تازه", ok: "ثبت",
      body: `<label class="f" for="pr-n">نام</label><input class="in" id="pr-n" name="name" maxlength="80" required value="${esc(r?.name || "")}" placeholder="مثلاً: خبر کار تمام‌شده">
        <label class="f">وقتی</label><div class="pj-when">${wSel(r?.when)}</div><label class="f">آن‌وقت (تا ${fa(MAX_ACTIONS)} کار)</label><div class="pj-acts"></div>`,
      onOpen: d => { getThen = actionsEditor($(".pj-acts", d), ctx, r?.then || []);
        const on = $("[name=on]", d); on.onchange = () => { $("[name=wlist]", d).hidden = on.value !== "list"; $("[name=wlabel]", d).hidden = on.value !== "label"; }; },
      onOk: async f => {
        const name = f.name.value.trim(); if (!name) return "نام قانون را بنویس";
        const when = { on: f.on.value }; if (when.on === "list") when.list_id = +f.wlist.value; if (when.on === "label") { if (!f.wlabel.value) return "برچسبی نیست"; when.label_id = +f.wlabel.value; }
        const then = getThen(); if (typeof then === "string") return then;
        try { await api(r ? `/api/project-rules/${r.id}` : `/api/projects/${project.id}/rules`, { method: r ? "PATCH" : "POST", body: { name, when, then } }); } catch (x) { return pjErr(x); } toast("قانون ذخیره شد"); reload(); } });
  };
  $("[data-add]", box).onclick = () => ruleDialog(null);
  $$("li[data-rid]", box).forEach((li, i) => { const r = R[i];
    $("[data-ed]", li).onclick = () => ruleDialog(r);
    $("[data-tg]", li).onclick = async () => { try { await api(`/api/project-rules/${r.id}`, { method: "PATCH", body: { active: r.active === false } }); reload(); } catch (x) { toast(pjErr(x)); } };
    $("[data-del]", li).onclick = async () => { if (!await confirmBox("پاک کردن قانون", `«${r.name}» پاک شود؟`, "پاک کن")) return;
      try { await api(`/api/project-rules/${r.id}`, { method: "DELETE" }); reload(); } catch (x) { toast(pjErr(x)); } };
  });
}

function buttonsBox(box, ctx) {
  const { project, reload } = ctx, B = project.buttons || [];
  box.innerHTML = (B.length ? `<ul class="pj-rows">${B.map(b => `<li data-bid="${b.id}"><div class="grow">${labelChip({ name: b.name, color: b.color })}
      <div class="dim">${(b.actions || []).map(a => actText(a, ctx)).join("، ")}</div></div>
      <button class="btn small ghost" data-ed>تغییر</button><button class="btn small ghost danger" data-del aria-label="پاک کردن ${esc(b.name)}">${icon("x")}</button></li>`).join("")}</ul>`
    : '<p class="empty">دکمه‌ای نیست. مثلاً «تحویل به مالی»: ببر به فهرست مالی + بسپار به حسابدار.</p>') + `<button class="btn" data-add>${icon("plus")} دکمه‌ی تازه</button>`;
  const btnDialog = b => { let getA;
    dialog({ title: b ? "تغییر دکمه" : "دکمه‌ی تازه", ok: "ثبت",
      body: `<label class="f" for="pb-n">نام دکمه</label><input class="in" id="pb-n" name="name" maxlength="30" required value="${esc(b?.name || "")}">
        <label class="f">رنگ</label>${colorPickHtml(b?.color || "blue")}<label class="f">کارها (تا ${fa(MAX_ACTIONS)})</label><div class="pj-acts"></div>`,
      onOpen: d => { getA = actionsEditor($(".pj-acts", d), ctx, b?.actions || []); },
      onOk: async f => { const name = f.name.value.trim(); if (!name) return "نام دکمه را بنویس";
        const actions = getA(); if (typeof actions === "string") return actions;
        try { await api(b ? `/api/project-buttons/${b.id}` : `/api/projects/${project.id}/buttons`, { method: b ? "PATCH" : "POST", body: { name, color: f.color.value, actions } }); } catch (x) { return pjErr(x); } toast("دکمه ذخیره شد"); reload(); } });
  };
  $("[data-add]", box).onclick = () => btnDialog(null);
  $$("li[data-bid]", box).forEach((li, i) => { const b = B[i];
    $("[data-ed]", li).onclick = () => btnDialog(b);
    $("[data-del]", li).onclick = async () => { if (!await confirmBox("پاک کردن دکمه", `«${b.name}» پاک شود؟`, "پاک کن")) return;
      try { await api(`/api/project-buttons/${b.id}`, { method: "DELETE" }); reload(); } catch (x) { toast(pjErr(x)); } };
  });
}

// ---- import: pasted CSV / TSV (from Excel) with a header row ----
const COLS = ["title", "description", "assignee", "due", "start", "list", "labels", "priority"];
const COL_FA = { title: "عنوان", description: "شرح", assignee: "مسئول", due: "مهلت", start: "شروع", list: "فهرست", labels: "برچسب‌ها", priority: "اولویت" };
const ALIAS = { "عنوان": "title", "شرح": "description", "توضیح": "description", "مسئول": "assignee", "انجام‌دهنده": "assignee", "مهلت": "due", "سررسید": "due", "شروع": "start", "فهرست": "list", "لیست": "list", "ستون": "list", "برچسب": "labels", "برچسب‌ها": "labels", "اولویت": "priority" };
export function parseTable(text) {
  text = String(text || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const first = text.split("\n", 1)[0], sep = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === "") q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
export function rowsFromTable(table) {
  const [head = [], ...body] = table, norm = h => { const k = h.trim().toLowerCase().replace(/\s+/g, ""); return COLS.includes(k) ? k : ALIAS[h.trim().replace(/\s+/g, "")] || ALIAS[h.trim()] || null; };
  const keys = head.map(norm);
  if (!keys.includes("title")) return { error: "ردیف اول باید نام ستون‌ها باشد و ستون «عنوان» (title) داشته باشد." };
  const unknown = head.filter((h, i) => !keys[i] && h.trim());
  const rows = body.map(r => { const o = {}; keys.forEach((k, i) => { if (k && (r[i] ?? "").trim()) o[k] = r[i].trim(); }); return o; });
  return { rows, keys: COLS.filter(k => keys.includes(k)), unknown };
}
function importBox(box, { project, reload }) {
  box.innerHTML = `<p class="dim">از اکسل یا گوگل‌شیت ردیف‌ها را کپی کن و این‌جا بچسبان. ردیف اول نام ستون‌ها: ${COLS.map(k => `${COL_FA[k]} (${k})`).join("، ")}. تا ${fa(MAX_ROWS)} ردیف.</p>
    <textarea class="in pj-paste" rows="6" aria-label="ردیف‌های چسبانده‌شده" placeholder="عنوان&#9;مسئول&#9;مهلت&#10;تماس با پخش‌کننده&#9;sales1&#9;1405-09-25"></textarea>
    <div class="row"><button class="btn" data-check>بررسی</button><button class="btn primary" data-make hidden>ساختن</button></div><div class="pj-prev"></div>`;
  const ta = $("textarea", box), prev = $(".pj-prev", box), make = $("[data-make]", box);
  let parsed = null;
  ta.oninput = () => { make.hidden = true; parsed = null; };
  $("[data-check]", box).onclick = async () => {
    const p = rowsFromTable(parseTable(ta.value)); make.hidden = true; parsed = null;
    if (p.error) { prev.innerHTML = `<p class="empty">${p.error}</p>`; return; }
    if (!p.rows.length) { prev.innerHTML = '<p class="empty">ردیفی زیر سرستون‌ها نیست.</p>'; return; }
    if (p.rows.length > MAX_ROWS) { prev.innerHTML = `<p class="empty">${fa(p.rows.length)} ردیف است؛ بیشتر از ${fa(MAX_ROWS)} نمی‌شود. در چند نوبت بیاور.</p>`; return; }
    let r; try { r = await api(`/api/projects/${project.id}/import`, { method: "POST", body: { rows: p.rows, dry: true } }); } catch (x) { prev.innerHTML = `<p class="empty">${esc(pjErr(x))}</p>`; return; }
    const err = Object.fromEntries((r.errors || []).map(e => [e.row, e.error])), ok = p.rows.length - Object.keys(err).length;
    prev.innerHTML = `<p>${fa(ok)} ردیف درست${Object.keys(err).length ? ` · <span class="late-t">${fa(Object.keys(err).length)} ردیف خطا دارد و ساخته نمی‌شود</span>` : ""}${p.unknown.length ? ` · ستون‌های ناشناخته کنار گذاشته شد: ${p.unknown.map(esc).join("، ")}` : ""}</p>
      <div class="pj-tscroll"><table class="pj-table"><thead><tr><th>#</th>${p.keys.map(k => `<th>${COL_FA[k]}</th>`).join("")}<th>بررسی</th></tr></thead><tbody>
      ${p.rows.map((o, i) => { const e = err[i + 1] ?? err[String(i + 1)]; return `<tr${e ? ' class="bad"' : ""}><td>${fa(i + 1)}</td>${p.keys.map(k => `<td>${esc(o[k] || "")}</td>`).join("")}<td>${e ? esc(IMPORT_ERR[e] || e) : "✓"}</td></tr>`; }).join("")}</tbody></table></div>`;
    if (ok) { parsed = p.rows; make.hidden = false; make.textContent = `ساختن ${fa(ok)} کار`; }
  };
  make.onclick = async () => {
    if (!parsed) return; make.disabled = true;
    try { const r = await api(`/api/projects/${project.id}/import`, { method: "POST", body: { rows: parsed } }); toast(`${fa(r.created)} کار ساخته شد`); ta.value = ""; prev.innerHTML = ""; make.hidden = true; parsed = null; reload(); }
    catch (x) { toast(pjErr(x)); } finally { make.disabled = false; }
  };
}
