// One task: full text, status/progress, checklist, files, comments and the full change history (who, what, when).
import { api, fileHref } from "../api.js";
import { DEMO } from "../config.js";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "../ui.js";
import { fmtDue, fmtLong, fmtTime, ago, fa } from "../jalali.js";
import { state, setTitle, personName } from "../app.js";
import { statusPill, wirePeople } from "./tasks.js";
import { dueHtml, dueField } from "../datefield.js";
import { labelChips } from "../labels.js";
import { repeatText, fieldValue } from "./taskprint.js";
import { loadMeta, metaHtml, wireMeta, fieldError, loadProjects, projectHtml, wireProject } from "./taskform.js";
import { shareTaskDialog } from "./share.js";
const EVERY_MIN = { 60: "هر ساعت", 180: "هر ۳ ساعت", 1440: "هر روز", 10080: "هر هفته" };

const PRI = { low: "کم", normal: "عادی", high: "مهم" };
const FIELD = { title: "عنوان", description: "شرح", priority: "اهمیت", due_at: "مهلت", remind_at: "یادآوری", progress: "پیشرفت", category_id: "دسته", weight: "وزن",
  private: "خصوصی بودن", repeat: "تکرار", remind_every: "یادآوری تکراری", labels: "برچسب‌ها", fields: "فیلدهای سفارشی",
  project_id: "پروژه", list_id: "ستون", start_at: "شروع" };
const ACT = { move: "جابه‌جایی ستون", label: "برچسب", assign: "سپردن", status: "وضعیت", priority: "اهمیت", message: "پیام در گروه پروژه" };   // 3b rule / button actions
const STATUS = { todo: "انجام نشده", doing: "در حال انجام", done: "انجام شده" };
const size = n => n < 1024 * 1024 ? fa(Math.max(1, Math.round(n / 1024))) + " کیلوبایت" : fa((n / 1048576).toFixed(1)) + " مگابایت";

function eventText(e) {
  const d = e.data || {};
  switch (e.kind) {
    case "created": return d.from_message ? "وظیفه را از یک پیام گفتگو ساخت" : "وظیفه را ساخت";
    case "shared": { const n = +d.count || d.to?.length || 1; return `کار را به ${fa(n)} گفتگو فرستاد`; }   // 3c: a count only, never room names
    case "status": return `وضعیت را از «${STATUS[d.from]}» به «${STATUS[d.to]}» برد`;
    case "edited": return Object.entries(d).map(([k, v]) => k === "due_at" ? `مهلت را ${v.to ? "به " + fmtDue(v.to) : "برداشت"}` : k === "progress" ? `پیشرفت را ${fa(v.to)}٪ کرد` : k === "priority" ? `اهمیت را «${PRI[v.to]}» کرد` : `${FIELD[k] || k} را عوض کرد`).join("؛ ");
    case "assigned": return [d.added?.length ? "به " + d.added.map(id => esc(personName(id))).join("، ") + " سپرد" : "", d.removed?.length ? d.removed.map(id => esc(personName(id))).join("، ") + " را برداشت" : ""].filter(Boolean).join("؛ ");
    case "comment": return "نظر نوشت";
    case "checklist_add": return `مورد «${esc(d.text)}» را افزود`;
    case "checklist_tick": return `مورد «${esc(d.text)}» را ${d.done ? "تیک زد" : "باز کرد"}`;
    case "checklist_edit": return `مورد «${esc(d.from)}» را به «${esc(d.to)}» تغییر داد`;
    case "checklist_remove": return `مورد «${esc(d.text)}» را حذف کرد`;
    case "file_add": return `فایل «${esc(d.name)}» را پیوست کرد`;
    case "file_remove": return `فایل «${esc(d.name)}» را برداشت`;
    case "rule": return `قانون خودکار «${esc(d.rule)}» اجرا شد: ${(d.actions || []).map(a => ACT[a] || esc(a)).join("، ")}`;
    case "button": return `دکمه‌ی «${esc(d.button)}» را زد: ${(d.actions || []).map(a => ACT[a] || esc(a)).join("، ")}`;
    case "deleted": return "وظیفه را حذف کرد"; case "restored": return "وظیفه را برگرداند";
    default: return esc(e.kind);
  }
}

export async function taskView(page, id) {
  const { task: t } = await api(`/api/tasks/${id}`);
  // 3b: the project's lists (the column's name) and buttons; a person who sees the task without being in the project gets only its name
  const proj = t.project ? await api(`/api/projects/${t.project.id}`).then(r => r.project).catch(() => null) : null;
  const col = proj?.lists.find(l => l.id === t.list_id), buttons = t.can.work && !t.hidden_title ? proj?.buttons || [] : [];
  const share = !t.hidden_title && !t.deleted_at;   // 3c: a masked task can't be shared (API-3c, 403)
  setTitle("وظیفه", `<button class="btn ghost small" id="copy" title="کپی پیوند" aria-label="کپی پیوند">${icon("clip")}</button><a class="btn ghost small" href="#/task/${t.id}/print" title="چاپ" aria-label="چاپ">${icon("print")}</a><a class="btn ghost small" href="#/tasks">بازگشت<span class="hide-phone"> به فهرست</span></a>`);
  const tf = t.template?.fields || [], shown = tf.filter(f => t.fields?.[f.key] != null);
  const feed = [...t.comment_list.map(c => ({ at: c.created_at, html: `${avatar(c.user_name, "s")}<div><b>${esc(c.user_name)}</b> <span class="dim">${ago(c.created_at)}</span><div class="body">${esc(c.body)}</div></div>` })),
    ...t.events.filter(e => e.kind !== "comment").map(e => ({ at: e.at, html: `${avatar(e.user_name, "s")}<div class="ev"><b>${esc(e.user_name)}</b> ${eventText(e)} <span class="dim">· ${ago(e.at)}</span></div>` }))]
    .sort((a, b) => a.at - b.at);
  page.innerHTML = `<div class="detail">
    <div class="grid-main">
      <section class="card"><div class="card-b">
        <div class="row">${statusPill(t.status)}${t.priority === "high" ? '<span class="pill high">مهم</span>' : ""}${t.overdue ? '<span class="pill late">دارای تأخیر</span>' : ""}${t.private ? `<span class="pill">${icon("lock")} خصوصی</span>` : ""}${labelChips(t.labels)}</div>
        <h2 class="task-title">${esc(t.title)}</h2>
        ${t.hidden_title ? '<p class="dim">این کار خصوصی است؛ عنوان، شرح، چک‌لیست و گفتگوی آن فقط برای ثبت‌کننده و مسئولانش است.</p>' : ""}
        ${t.letter_id ? `<p><a href="#/letters/${t.letter_id}">${icon("mail")} نامه‌ای که این کار از آن ارجاع شده</a></p>` : ""}
        ${t.from_message ? `<p><a href="#/chat/${+t.from_message.conversation_id}?m=${+t.from_message.message_id}">${icon("chat")} از پیام گفتگو</a></p>` : ""}
        ${t.description ? `<div class="desc">${esc(t.description)}</div>` : '<p class="dim">شرحی ندارد</p>'}
        ${t.can.work ? `<div class="row act">
          ${t.status !== "doing" && t.status !== "done" ? '<button class="btn" data-st="doing">شروع کار</button>' : ""}
          ${t.status !== "done" ? `<button class="btn primary" data-st="done">${icon("check")} انجام شد</button>` : '<button class="btn" data-st="todo">برگرداندن به باز</button>'}
          ${t.status !== "done" ? `<label class="dim prog-l">پیشرفت <select class="in small-in" id="prog">${[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(v => `<option value="${v}"${v === t.progress ? " selected" : ""}>${fa(v)}٪</option>`).join("")}</select></label>` : ""}
        </div>` : ""}
        ${buttons.length ? `<div class="row act pj-btns">${buttons.map(b => `<button class="btn small lb-${esc(b.color)}" data-pbtn="${b.id}">${esc(b.name)}</button>`).join("")}</div>` : ""}
      </div></section>

      <section class="card"><div class="card-h"><h2>چک‌لیست</h2><span class="dim">${fa(t.checklist_items.filter(c => c.done).length)} از ${fa(t.checklist_items.length)}</span></div><div class="card-b">
        ${t.checklist_items.map(c => `<div class="check ${c.done ? "done" : ""}"><input type="checkbox" data-c="${c.id}" ${c.done ? "checked" : ""} ${t.can.work ? "" : "disabled"} aria-label="${esc(c.text)}"><span>${esc(c.text)}</span>${t.can.work ? `<button class="btn ghost small x" data-cdel="${c.id}" aria-label="حذف">${icon("x")}</button>` : ""}</div>`).join("") || '<div class="dim">موردی نیست</div>'}
        ${t.can.work ? '<form class="row add-c" id="addc"><input class="in grow" name="text" maxlength="300" placeholder="مورد تازه…" aria-label="مورد تازه"><button class="btn small">افزودن</button></form>' : ""}
      </div></section>

      <section class="card"><div class="card-h"><h2>گفتگو و سابقه</h2></div><div class="card-b">
        <ul class="feed">${feed.map(x => `<li>${x.html}</li>`).join("")}</ul>
        ${t.can.comment || t.hidden_title ? "" : '<p class="dim">گفتگو در خود نامه است (این کار از ارجاع یک نامه ساخته شده).</p>'}
        ${!t.can.comment ? "" : `<form id="cm" class="cm"><textarea class="in" name="body" rows="2" maxlength="5000" placeholder="نظر یا گزارش بنویس…" aria-label="نظر"></textarea><div class="row"><button class="btn primary small">ارسال</button></div></form>`}
      </div></section>
    </div>

    <aside class="facts-col">
      <section class="card"><div class="card-b"><dl class="facts">
        <div><dt>مسئول انجام</dt><dd>${t.assignees.map(a => `<div class="who">${avatar(a.name, "s")}${esc(a.name)}</div>`).join("") || "—"}</dd></div>
        ${t.project ? `<div><dt>پروژه</dt><dd>${proj ? `<a href="#/project/${t.project.id}">${esc(t.project.name)}</a>` : esc(t.project.name)}${col ? ` · ${esc(col.name)}` : ""}</dd></div>` : ""}
        ${t.start_at ? `<div><dt>شروع</dt><dd>${fmtLong(t.start_at)}</dd></div>` : ""}
        <div><dt>مهلت</dt><dd>${t.due_at ? `${fmtLong(t.due_at)}${fmtTime(t.due_at) !== "۲۳:۵۹" ? "، ساعت " + fmtTime(t.due_at) : ""}` : "بدون مهلت"}</dd></div>
        ${t.remind_at ? `<div><dt>یادآوری</dt><dd>${fmtDue(t.remind_at)}</dd></div>` : ""}
        ${t.remind_every ? `<div><dt>یادآوری تکراری</dt><dd>${EVERY_MIN[t.remind_every] || ""} تا انجام</dd></div>` : ""}
        ${t.repeat ? `<div><dt>تکرار</dt><dd>${esc(repeatText(t.repeat))}</dd></div>` : ""}
        ${t.category ? `<div><dt>دسته</dt><dd>${esc(t.category.name)}</dd></div>` : ""}
        ${t.weight && t.weight !== 1 ? `<div><dt>وزن</dt><dd>${fa(t.weight)} از ۱۰</dd></div>` : ""}
        ${shown.map(f => `<div><dt>${esc(f.label)}</dt><dd${["phone", "email", "url", "national_id"].includes(f.type) ? ' dir="ltr"' : ""}>${f.type === "url" ? `<a href="${esc(t.fields[f.key])}" target="_blank" rel="noopener noreferrer">${esc(t.fields[f.key])}</a>` : esc(fieldValue(f, t.fields[f.key]))}</dd></div>`).join("")}
        <div><dt>پیشرفت</dt><dd><progress class="prog" max="100" value="${t.progress}"></progress> ${fa(t.progress)}٪</dd></div>
        <div><dt>ثبت‌کننده</dt><dd>${esc(t.created_by_name)} · ${ago(t.created_at)}</dd></div>
        ${t.done_at ? `<div><dt>انجام شد</dt><dd>${ago(t.done_at)}</dd></div>` : ""}
      </dl>
      ${share || t.can.edit ? `<div class="row act">${share ? `<button class="btn small" id="share">${icon("chat")}<span>ارسال به گفتگو</span></button>` : ""}${t.can.edit ? `<button class="btn small" id="edit">ویرایش</button><button class="btn small danger" id="del">حذف</button>` : ""}</div>` : ""}</div></section>

      <section class="card"><div class="card-h"><h2>پیوست‌ها</h2></div><div class="card-b">
        <ul class="files">${t.files.map(f => `<li>${icon("clip")}<a href="${esc(fileHref(f))}" target="_blank" rel="noopener">${esc(f.name)}</a><span class="dim">${size(f.size)}</span>${t.can.edit || f.uploaded_by === state.me.id ? `<button class="btn ghost small" data-fdel="${f.id}" aria-label="حذف فایل">${icon("x")}</button>` : ""}</li>`).join("") || '<li class="dim">فایلی نیست</li>'}</ul>
        ${t.can.work && t.can.comment ? `<label class="btn small">${icon("clip")} افزودن فایل<input type="file" id="file" hidden></label><div class="dim">${DEMO ? "نسخه نمایشی: تا ۲ مگابایت؛ عکس، PDF، متن" : "تا ۱۰ مگابایت: عکس، PDF، ورد، اکسل، پاورپوینت"}</div>` : ""}
      </div></section>
    </aside></div>`;

  const again = () => taskView(page, id), act = fn => async (...a) => { try { await fn(...a); again(); } catch (x) { toast(x.message); } };
  $$("[data-st]", page).forEach(b => b.addEventListener("click", act(() => api(`/api/tasks/${id}`, { method: "PATCH", body: { status: b.dataset.st } }))));
  $$("[data-pbtn]", page).forEach(b => b.addEventListener("click", act(() => api(`/api/tasks/${id}/buttons/${b.dataset.pbtn}`, { method: "POST" }))));
  $("#prog", page)?.addEventListener("change", act(e => api(`/api/tasks/${id}`, { method: "PATCH", body: { progress: +e.target.value } })));
  $$("[data-c]", page).forEach(c => c.addEventListener("change", act(() => api(`/api/tasks/${id}/checklist/${c.dataset.c}`, { method: "PATCH", body: { done: c.checked } }))));
  $$("[data-cdel]", page).forEach(b => b.addEventListener("click", act(() => api(`/api/tasks/${id}/checklist/${b.dataset.cdel}`, { method: "DELETE" }))));
  $("#addc", page)?.addEventListener("submit", act(e => { e.preventDefault(); const v = e.target.text.value.trim(); if (v) return api(`/api/tasks/${id}/checklist`, { method: "POST", body: { text: v } }); }));
  $("#cm", page)?.addEventListener("submit", act(e => { e.preventDefault(); const v = e.target.body.value.trim(); if (!v) throw new Error("متن نظر خالی است"); return api(`/api/tasks/${id}/comments`, { method: "POST", body: { body: v } }); }));
  $("#file", page)?.addEventListener("change", act(async e => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 10 << 20) throw new Error("فایل بزرگ‌تر از ۱۰ مگابایت است");
    toast("در حال بارگذاری…");
    await api(`/api/tasks/${id}/files`, { method: "POST", raw: f, headers: { "Content-Type": f.type || "application/octet-stream", "X-File-Name": encodeURIComponent(f.name) } });
  }));
  $$("[data-fdel]", page).forEach(b => b.addEventListener("click", act(async () => { if (await confirmBox("حذف فایل", "این فایل از وظیفه برداشته شود؟", "حذف")) await api(`/api/files/${b.dataset.fdel}`, { method: "DELETE" }); })));
  $("#del", page)?.addEventListener("click", async () => {
    if (!await confirmBox("حذف وظیفه", "این وظیفه حذف شود؟ (سابقه‌اش می‌ماند و قابل برگشت است)", "حذف")) return;
    try { await api(`/api/tasks/${id}`, { method: "DELETE" }); toast("حذف شد"); location.hash = "#/tasks"; } catch (x) { toast(x.message); }
  });
  $("#edit", page)?.addEventListener("click", () => editTask(t, again));
  $("#share", page)?.addEventListener("click", async () => { if (await shareTaskDialog(t)) again(); });
  $("#copy")?.addEventListener("click", async () => {   // a link to this task (it opens only for people who may see it)
    const url = location.href.split("#")[0] + "#/task/" + t.id;
    try { await navigator.clipboard.writeText(url); toast("پیوند کپی شد"); } catch { prompt("پیوند این کار:", url); }
  });
}

async function editTask(t, after) {
  let getDue, getPeople, getMeta, getProject;
  const [meta, projects] = await Promise.all([loadMeta().catch(() => ({ labels: [], categories: [], templates: [] })), loadProjects()]), h = t.hidden_title;   // private, not mine: its text stays hidden and untouched
  dialog({ title: "ویرایش وظیفه", ok: "ذخیره",
    body: `${h ? "" : `<label class="f">عنوان</label><input class="in" name="title" maxlength="200" value="${esc(t.title)}">
      <label class="f">شرح کامل</label><textarea class="in" name="description" maxlength="20000">${esc(t.description)}</textarea>`}
      <label class="f"${h ? " hidden" : ""}>مسئول انجام</label><div class="people" role="group"${h ? " hidden" : ""}>${state.people.map(p => `<button type="button" class="chip ${t.assignees.some(a => a.id === p.id) ? "on" : ""}" data-person="${p.id}">${p.id === state.me.id ? "خودم" : esc(p.name)}</button>`).join("")}</div>
      <label class="f">مهلت</label>${dueHtml("due", t.due_at)}
      <label class="f">اهمیت</label><select class="in" name="priority">${Object.entries(PRI).map(([k, v]) => `<option value="${k}"${k === t.priority ? " selected" : ""}>${v}</option>`).join("")}</select>
      ${projectHtml(projects, t)}
      ${metaHtml(meta, t)}`,
    onOpen: d => { getDue = dueField(d, "due", t.due_at); getPeople = wirePeople(d); getMeta = wireMeta(d, meta, t); getProject = wireProject(d, t);
      if (h) [...d.querySelectorAll("#tf-tpl, .tf-fields, label[for=tf-tpl]"), $("#tf-priv", d).closest("label")].forEach(e => e.hidden = true); },
    onOk: async f => {
      const assignees = getPeople(); if (!assignees.length) return "دست‌کم یک نفر را برای انجام انتخاب کن";
      const due = getDue(), m = getMeta(due); if (m.error) return m.error;
      if (m.body.remind_every && !t.remind_at) return "یادآوری تکراری از زمان یادآوری شروع می‌شود؛ این کار یادآوری ندارد";
      const pb = getProject(); if (pb.start_at != null && due != null && pb.start_at > due) return "شروع باید پیش از مهلت باشد";
      const body = { ...(h ? {} : { title: f.title.value, description: f.description.value, assignees }), due_at: due, priority: f.priority.value, ...m.body };
      if ("project_id" in pb && pb.project_id !== (t.project?.id ?? null)) body.project_id = pb.project_id;   // 3b: only what changed
      if (pb.list_id != null && pb.list_id !== t.list_id) body.list_id = pb.list_id;
      if ("start_at" in pb && pb.start_at !== (t.start_at ?? null)) body.start_at = pb.start_at;
      const norm = o => JSON.stringify(Object.keys(o || {}).sort().map(k => [k, o[k]]));
      if (h) { delete body.fields; delete body.template_id; delete body.private; }
      else if ((m.body.template_id ?? null) === (t.template?.id ?? null) && norm(m.body.fields) === norm(t.fields)) { delete body.fields; delete body.template_id; }   // unchanged: never re-checked or wiped
      try { await api(`/api/tasks/${t.id}`, { method: "PATCH", body }); } catch (x) { return fieldError(x, meta); }
      toast("ذخیره شد"); after();
    } });
}
