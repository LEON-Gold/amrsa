import { statusSet } from "../projectrules.js";
import { PRIVATE_TITLE, REMIND_EVERY, checkRepeat, checkValues, nextDue } from "../taskrules.js";
import { memberOf, fromMessage as chatHook } from "./chat.js";
import { MAX_FILE, PRIORITIES, STATUSES, dayStart, db, emit, fail, int, nameOf, next, on, optStr, readFile, str, time, user } from "./core.js";
import { letterVisible } from "./letters.js";
import { fireRules, overdueRules } from "./projects.js";
import { dirty } from "./reporting.js";

// ---- tasks: the same rules as server/tasks.mjs ----
// 3d: minute files and note images are deleted by their own module (minutes.js, notes.js)
export const fileHooks = { del: () => fail(404, "no_file") };
export const assignees = t => db.assignees.filter(a => a.task_id === t.id).map(a => a.user_id);
export function visible(me, t) {
  if (!t || t.deleted_at) return false;
  const who = assignees(t);
  if (me.role === "ceo" || t.created_by === me.id || who.includes(me.id)) return true;
  if (me.role === "manager" && me.team_id != null && [t.created_by, ...who].some(id => user(id)?.team_id === me.team_id)) return true;
  if (me.role === "secretary" && [t.created_by, ...who].some(id => user(id)?.role === "ceo")) return true;
  if (t.project_id != null && projRole(me, t.project_id)) return true;   // 3b: a project's members
  return false;
}
export const projRole = (me, pid) => pid == null ? null : db.pmembers.find(m => m.project_id === pid && m.user_id === me.id)?.role ?? null;
export const inProject = (me, pid) => me.role === "ceo" || !!projRole(me, pid);
export const plistsOf = pid => db.plists.filter(l => l.project_id === pid).sort((a, b) => a.pos - b.pos || a.id - b.id);
export const firstList = (pid, status) => plistsOf(pid).find(l => !status || l.status === status) ?? null;
export const nextPos = lid => Math.max(0, ...db.tasks.filter(t => t.list_id === lid && !t.deleted_at && t.pos != null).map(t => t.pos)) + 1;
const projectOf = (me, v) => { const p = db.projects.find(x => x.id === int(v, "bad_project")); if (!p || !inProject(me, p.id)) fail(400, "bad_project"); return p.id; };
const listOf = (pid, v) => db.plists.find(l => l.id === int(v, "bad_list") && l.project_id === pid) || fail(400, "bad_list");
export const follow = (me, t) => (t.created_by === me.id || (me.role === "secretary" && user(t.created_by)?.role === "ceo"))
  && assignees(t).some(id => id !== t.created_by && id !== me.id);
// a referral's task (B-52): comments and files only for people who may see the letter
const talk = (me, t) => (t.letter_id == null || letterVisible(me, db.letters.find(x => x.id === t.letter_id))) && !(t.private && t.created_by !== me.id && !assignees(t).includes(me.id));
export const task = (me, id) => { const t = db.tasks.find(x => x.id === id); return visible(me, t) ? t : fail(404, "no_task"); };
const isOwnerOf = (me, t) => t.created_by === me.id || me.role === "ceo" || projRole(me, t.project_id) === "manager";
export const isWorker = (me, t) => isOwnerOf(me, t) || assignees(t).includes(me.id);
export const log = (t, me, kind, data = {}) => { db.events.push({ id: next("events"), task_id: t.id, user_id: me.id, kind, data, at: Date.now() });
  const pid = db.tasks.find(x => x.id === t.id)?.project_id, p = pid != null && db.projects?.find(x => x.id === pid); if (p) p.updated_at = Date.now(); };
export const notify = (ids, t, kind, text, except) => { for (const u of new Set(ids)) if (u !== except) db.notes.push({ id: next("notes"), user_id: u, task_id: t.id, kind, text, at: Date.now(), read_at: null }); };
const activeUsers = ids => { if (!Array.isArray(ids) || ids.length > 30) fail(400, "bad_assignees");
  const out = [...new Set(ids.map(x => int(x, "bad_assignees")))]; for (const id of out) if (!user(id)?.active) fail(400, "bad_assignees"); return out; };

// 3a (API-3a.md): labels, category, private title
const labelsOf = id => db.taskLabels.filter(x => x.task_id === id).map(x => db.labels.find(l => l.id === x.label_id)).filter(Boolean)
  .map(({ id, name, color }) => ({ id, name, color })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id));
export const insider = (me, t) => t.created_by === me.id || assignees(t).includes(me.id);
export const hidden = (me, t) => !!t.private && !insider(me, t);
const labelIds = v => { if (!Array.isArray(v) || v.length > 10) fail(400, "bad_label");
  const out = [...new Set(v.map(x => int(x, "bad_label")))]; for (const id of out) if (!db.labels.some(l => l.id === id)) fail(400, "bad_label"); return out; };
const categoryId = v => v == null ? null : (db.categories.find(c => c.id === int(v, "bad_category"))?.id ?? fail(400, "bad_category"));
const weightOf = v => { if (!Number.isInteger(v) || v < 1 || v > 10) fail(400, "bad_weight"); return v; };
const remindEvery = v => { if (v == null) return null; if (!REMIND_EVERY.includes(v)) fail(400, "bad_remind_every"); return v; };
const userOk = id => !!user(id)?.active;
export const setLabels = (taskId, ids) => { db.taskLabels = db.taskLabels.filter(x => x.task_id !== taskId); for (const l of ids) db.taskLabels.push({ task_id: taskId, label_id: l }); };
const noFields = f => f && Object.keys(f).length ? fail(400, "bad_field") : {};
export const told = kind => emit(db.users.filter(u => u.active).map(u => u.id), "meta", { kind });

function listRow(t, me) {
  const cl = db.checklist.filter(c => c.task_id === t.id), h = hidden(me, t), cat = t.category_id ? db.categories.find(c => c.id === t.category_id) : null;
  return { id: t.id, title: h ? PRIVATE_TITLE : t.title, hidden_title: h, private: !!t.private, weight: t.weight, repeat: h ? null : t.repeat ?? null,
    labels: h ? [] : labelsOf(t.id), category: cat && !h ? { id: cat.id, name: cat.name } : null,
    project: t.project_id ? (x => x ? { id: x.id, name: x.name } : null)(db.projects.find(x => x.id === t.project_id)) : null, list_id: t.list_id ?? null, pos: t.pos ?? null, start_at: t.start_at ?? null, status: t.status, priority: t.priority, progress: t.progress, due_at: t.due_at, remind_at: t.remind_at,
    created_by: t.created_by, created_by_name: nameOf(t.created_by), created_at: t.created_at, updated_at: t.updated_at, done_at: t.done_at,
    assignees: assignees(t).map(id => ({ id, name: nameOf(id) })), checklist: h ? { total: 0, done: 0 } : { total: cl.length, done: cl.filter(c => c.done).length },
    comments: h ? 0 : db.comments.filter(c => c.task_id === t.id).length, overdue: t.status !== "done" && t.due_at != null && t.due_at < Date.now(),
    new: t.status !== "done" && t.created_by !== me.id && db.assignees.some(a => a.task_id === t.id && a.user_id === me.id && a.seen_at == null) };   // 3c «جدید»
}
export const full = (me, t, h = hidden(me, t), tk = talk(me, t) && !h, tpl = db.templates.find(x => x.id === t.template_id)) => ({ ...listRow(t, me), description: h ? "" : t.description, letter_id: t.letter_id ?? null,
  from_message: chatHook.link(me, t.from_message_id ?? null),   // 3c
  minute_id: t.minute_id ?? null,   // 3d
  remind_every: t.remind_every ?? null, template: tpl ? { id: tpl.id, name: tpl.name, fields: tpl.fields } : null, fields: h ? {} : t.fields || {},
  can: { edit: isOwnerOf(me, t), work: isWorker(me, t), comment: tk },
  checklist_items: h ? [] : db.checklist.filter(c => c.task_id === t.id).sort((a, b) => a.pos - b.pos || a.id - b.id).map(({ id, text, done, pos }) => ({ id, text, done: !!done, pos })),
  comment_list: !tk ? [] : db.comments.filter(c => c.task_id === t.id).map(c => ({ id: c.id, user_id: c.user_id, body: c.body, created_at: c.created_at, user_name: nameOf(c.user_id) })),
  files: !tk ? [] : db.files.filter(f => f.task_id === t.id).map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, uploaded_by: f.uploaded_by, created_at: f.created_at, uploaded_by_name: nameOf(f.uploaded_by), url: f.url })),
  events: db.events.filter(e => e.task_id === t.id && (tk || !["file_add", "file_remove", "comment"].includes(e.kind)) && (!h || ["status", "assigned", "deleted", "restored"].includes(e.kind))).map(({ id, user_id, kind, data, at }) => ({ id, user_id, kind, data, at, user_name: nameOf(user_id) })) });
const order = (a, b) => (a.status === "done") - (b.status === "done") || (a.due_at == null) - (b.due_at == null) || (a.due_at ?? 0) - (b.due_at ?? 0) || b.id - a.id;

export function remind(now = Date.now()) {
  for (const t of db.tasks) if (t.remind_at != null && t.remind_at <= now && !t.reminded && t.status !== "done" && !t.deleted_at) {
    const who = assignees(t); notify(who.length ? who : [t.created_by], t, "remind", "یادآوری: " + t.title);
    if (t.remind_every) { let n = t.remind_at + t.remind_every * 60e3; while (n <= now) n += t.remind_every * 60e3; t.remind_at = n; } else t.reminded = 1;
  }
  overdueRules(now);   // 3b
}

// 3a: a repeating task was done → its next one (once per due time)
function repeatNext(t, me) {
  const root = t.repeat_of ?? t.id, now = Date.now(), anchor = db.tasks.find(x => x.id === root)?.due_at ?? t.due_at, day0 = dayStart(now);
  let due = nextDue(t.repeat, t.due_at, anchor); for (let i = 0; due < day0 && i < 5000; i++) due = nextDue(t.repeat, due, anchor);
  if (db.tasks.some(x => (x.repeat_of === root || x.id === root) && x.id !== t.id && x.due_at === due)) return null;
  const lead = t.remind_lead ?? (t.remind_at != null && !t.remind_every ? t.due_at - t.remind_at : null);
  const n = { ...t, id: next("tasks"), status: "todo", progress: 0, due_at: due, remind_at: lead != null ? due - lead : null, remind_lead: lead, reminded: 0,
    created_at: now, updated_at: now, done_at: null, deleted_at: null, repeat_of: root, fields: { ...t.fields },
    ...(t.project_id ? (l => ({ list_id: l?.id ?? null, pos: l ? nextPos(l.id) : null, start_at: t.start_at != null && t.due_at != null ? due - (t.due_at - t.start_at) : null }))(firstList(t.project_id, "todo") ?? firstList(t.project_id))
      : { project_id: null, list_id: null, pos: null, start_at: null }) };
  db.tasks.push(n); const who = assignees(t);
  for (const u of who) db.assignees.push({ task_id: n.id, user_id: u });
  setLabels(n.id, labelsOf(t.id).map(l => l.id));
  db.checklist.filter(c => c.task_id === t.id).sort((a, b) => a.pos - b.pos || a.id - b.id).forEach(c => db.checklist.push({ id: next("checklist"), task_id: n.id, text: c.text, done: 0, pos: c.pos }));
  log(n, me, "created", { title: t.title, assignees: who, repeat_of: root }); notify(who, n, "assigned", `تکرار: ${t.title}`, me.id);
  return n.id;
}
// one way a status change ends (server/tasks.mjs statusChanged, B-72): «status» event, «انجام شد», the repeat's next copy
function statusChanged(t, from, to, me) {
  log(t, me, "status", { from, to }); if (to !== "done") return null;
  notify([t.created_by, ...assignees(t)], t, "done", `انجام شد: ${t.title}`, me.id);
  return t.repeat && t.due_at != null ? repeatNext(t, me) : null;
}
// a status (null = keep) set from outside PATCH; at = { list_id, pos } places the card, else it follows to that status's list (server setStatus)
export function setStatus(t, status, me, at = null) {
  const now = Date.now(), set = status ? { ...statusSet(t, status, now) } : {};
  if (at) Object.assign(set, at);
  else if (set.status && t.project_id) { const l = firstList(t.project_id, status); if (l && l.id !== t.list_id) Object.assign(set, { list_id: l.id, pos: nextPos(l.id) }); }
  if (!Object.keys(set).length) return { changed: false, next: null };
  const from = t.status; Object.assign(t, set, { updated_at: now });
  return { changed: !!set.status, next: set.status ? statusChanged(t, from, set.status, me) : null };
}

export function routes() {
  on("GET", "/api/tasks", ({ me, q }) => {
    const view = q.get("view") || (q.get("project") ? "all" : "mine"), s = (q.get("q") || "").trim().slice(0, 100);
    const proj = q.get("project") ? int(q.get("project"), "bad_project") : null;
    const ms = (k, code) => { const v = q.get(k); if (v == null || v === "") return null; const n = Number(v); if (!Number.isSafeInteger(n)) fail(400, code); return n; };
    const dueFrom = ms("due_from", "bad_range"), dueTo = ms("due_to", "bad_range");
    let status = q.get("status") || (dueFrom != null ? "any" : "open"), ok = t => visible(me, t), cmp = order, limit = 500;
    if (view === "trash") { ok = t => !!t.deleted_at && (t.created_by === me.id || me.role === "ceo"); status = "any"; }
    else if (view === "done") { const from = ms("from", "bad_range"), to = ms("to", "bad_range");
      if (from == null || to == null || to <= from || to - from > 93 * 864e5) fail(400, "bad_range");
      ok = t => visible(me, t) && t.status === "done" && t.done_at >= from && t.done_at < to; status = "any"; }
    else if (view === "mine") ok = t => visible(me, t) && assignees(t).includes(me.id);
    else if (view === "follow") ok = t => visible(me, t) && follow(me, t);
    else if (view !== "all") fail(400, "bad_view");
    if (!["open", "done", "any"].includes(status)) fail(400, "bad_status");
    if (dueFrom != null || dueTo != null) { if (dueFrom == null || dueTo == null || dueTo <= dueFrom || dueTo - dueFrom > 62 * 864e5) fail(400, "bad_range"); limit = 1000; }
    const label = q.get("label") ? int(q.get("label"), "bad_label") : null, cat = q.get("category") ? int(q.get("category"), "bad_category") : null;
    const sort = q.get("sort") || "due", byDue = (a, b) => (a.due_at == null) - (b.due_at == null) || (a.due_at ?? 0) - (b.due_at ?? 0) || b.id - a.id;
    if (sort === "created") cmp = (a, b) => b.created_at - a.created_at || b.id - a.id;
    else if (sort === "priority") cmp = (a, b) => ["high", "normal", "low"].indexOf(a.priority) - ["high", "normal", "low"].indexOf(b.priority) || byDue(a, b);
    else if (sort === "weight") cmp = (a, b) => b.weight - a.weight || byDue(a, b);
    else if (sort !== "due") fail(400, "bad_sort");
    if (view === "done") cmp = (a, b) => b.done_at - a.done_at || b.id - a.id;
    if (view === "trash") cmp = (a, b) => b.deleted_at - a.deleted_at;
    const rows = db.tasks.filter(t => ok(t)
      && (status === "any" || (status === "open") === (t.status !== "done"))
      && (dueFrom == null || (t.due_at != null && t.due_at >= dueFrom && t.due_at < dueTo))
      && ((label == null && cat == null && q.get("no_label") !== "1") || !hidden(me, t))
      && (label == null || db.taskLabels.some(x => x.task_id === t.id && x.label_id === label))
      && (q.get("no_label") !== "1" || !db.taskLabels.some(x => x.task_id === t.id))
      && (cat == null || t.category_id === cat) && (proj == null || t.project_id === proj)
      && (!s || ((t.title.includes(s) || t.description.includes(s)) && (!t.private || insider(me, t)))));
    return { tasks: rows.sort(cmp).slice(0, limit).map(t => ({ ...listRow(t, me), ...(view === "trash" ? { deleted_at: t.deleted_at } : {}) })) };
  });
  on("POST", "/api/tasks", ({ me, body: b }) => {
    const title = str(b.title, 200, "bad_title"), description = optStr(b.description, 20000, "bad_description");
    const priority = b.priority ?? "normal"; if (!PRIORITIES.includes(priority)) fail(400, "bad_priority");
    const due_at = time(b.due_at, "bad_due"), remind_at = time(b.remind_at, "bad_remind"), who = activeUsers(b.assignees ?? [me.id]);
    const list = Array.isArray(b.checklist) ? b.checklist.slice(0, 100).map(x => str(x, 300, "bad_checklist")) : [];
    const labels = b.labels != null ? labelIds(b.labels) : [], category_id = categoryId(b.category_id), weight = b.weight != null ? weightOf(b.weight) : 1;
    const repeat = checkRepeat(b.repeat, fail), remind_every = remindEvery(b.remind_every);
    if (repeat && due_at == null) fail(400, "bad_repeat");
    const tpl = b.template_id != null ? (db.templates.find(x => x.id === int(b.template_id, "bad_template") && !x.deleted_at) || fail(400, "bad_template")) : null;
    const fields = tpl ? checkValues(tpl.fields, b.fields, userOk, fail) : noFields(b.fields);
    const project_id = b.project_id != null ? projectOf(me, b.project_id) : null;   // 3b
    const fromMsg = b.from_message != null ? chatHook.check(me, b.from_message) : null;   // 3c
    const plist = project_id == null ? (b.list_id != null ? fail(400, "bad_list") : null) : b.list_id != null ? listOf(project_id, b.list_id) : firstList(project_id);
    const start_at = time(b.start_at, "bad_start"); if (start_at != null && due_at != null && start_at > due_at) fail(400, "bad_start");
    const pos = b.pos != null ? (Number.isFinite(b.pos) ? b.pos : fail(400, "bad_pos")) : plist ? nextPos(plist.id) : null;
    const st = plist?.status ? statusSet({ status: "todo" }, plist.status, Date.now()) : {};
    const now = Date.now(), t = { id: next("tasks"), title, description, status: "todo", priority, progress: 0, due_at, remind_at, reminded: 0,
      created_by: me.id, created_at: now, updated_at: now, done_at: null, deleted_at: null,
      category_id, weight, private: b.private ? 1 : 0, repeat, repeat_of: null, remind_every, remind_lead: remind_at != null && due_at != null ? due_at - remind_at : null, template_id: tpl?.id ?? null, fields,
      project_id, list_id: plist?.id ?? null, pos, start_at, from_message_id: fromMsg, ...st };
    db.tasks.push(t); setLabels(t.id, labels);
    for (const u of who) db.assignees.push({ task_id: t.id, user_id: u, seen_at: null });
    list.forEach((text, pos) => db.checklist.push({ id: next("checklist"), task_id: t.id, text, done: 0, pos }));
    log(t, me, "created", { title, assignees: who, ...(fromMsg ? { from_message: fromMsg } : {}) }); notify(who, t, "assigned", `${me.name}: ${title}`, me.id); dirty(who);
    if (plist) fireRules(t.id, { on: "list", list_id: plist.id }, me);
    for (const l of labels) fireRules(t.id, { on: "label", label_id: l }, me);
    if (fromMsg) chatHook.card(me, fromMsg, t.id);
    return [201, { task: full(me, t) }];
  });
  on("GET", "/api/tasks/:id", ({ me, p }) => { const t = task(me, int(p.id));
    for (const a of db.assignees) if (a.task_id === t.id && a.user_id === me.id && a.seen_at == null) a.seen_at = Date.now();   // 3c: no longer «جدید»
    return { task: full(me, t) }; });
  on("PATCH", "/api/tasks/:id", ({ me, body: b, p }) => {
    const t = task(me, int(p.id)), owner = isOwnerOf(me, t), worker = isWorker(me, t), set = {}, changed = {}, before = assignees(t);
    const need = ok => { if (!ok) fail(403, "not_allowed"); };
    if (b.title !== undefined) { need(owner); set.title = str(b.title, 200, "bad_title"); }
    if (b.description !== undefined) { need(owner); set.description = optStr(b.description, 20000, "bad_description"); }
    if (b.priority !== undefined) { need(owner); if (!PRIORITIES.includes(b.priority)) fail(400, "bad_priority"); set.priority = b.priority; }
    if (b.due_at !== undefined) { need(owner); set.due_at = time(b.due_at, "bad_due"); }
    if (b.remind_at !== undefined) { need(owner); set.remind_at = time(b.remind_at, "bad_remind"); set.reminded = 0; }
    if (b.progress !== undefined) { need(worker); const n = Number(b.progress); if (!Number.isInteger(n) || n < 0 || n > 100) fail(400, "bad_progress"); set.progress = n; }
    if (b.status !== undefined) { need(worker); if (!STATUSES.includes(b.status)) fail(400, "bad_status");
      if (b.status !== t.status) { set.status = b.status; set.done_at = b.status === "done" ? Date.now() : null;
        if (b.status === "done") set.progress = 100; else if (t.status === "done" && b.progress === undefined) set.progress = 0; } }
    if (hidden(me, t) && ["title", "description", "fields", "template_id", "private", "assignees", "project_id"].some(k => b[k] !== undefined)) fail(403, "not_allowed");
    if (b.category_id !== undefined) { need(owner); set.category_id = categoryId(b.category_id); }
    if (b.weight !== undefined) { need(owner); set.weight = weightOf(b.weight); }
    if (b.private !== undefined) { need(owner); set.private = b.private ? 1 : 0; }
    if (b.remind_every !== undefined) { need(owner); set.remind_every = remindEvery(b.remind_every); if (set.remind_every !== t.remind_every) set.reminded = 0; }
    if (b.repeat !== undefined) { need(owner); set.repeat = checkRepeat(b.repeat, fail); }
    if ((b.repeat !== undefined ? set.repeat : t.repeat) && (set.due_at !== undefined ? set.due_at : t.due_at) == null) fail(400, "bad_repeat");
    if (b.fields !== undefined || b.template_id !== undefined) { need(owner);
      const tid = b.template_id !== undefined ? (b.template_id == null ? null : int(b.template_id, "bad_template")) : t.template_id;
      const tpl = tid == null ? null : db.templates.find(x => x.id === tid) || fail(400, "bad_template");
      if (tpl?.deleted_at && tid !== t.template_id) fail(400, "bad_template");
      set.template_id = tpl?.id ?? null; set.fields = tpl ? checkValues(tpl.fields, b.fields ?? {}, userOk, fail) : noFields(b.fields); }
    if (set.remind_at !== undefined || set.due_at !== undefined) { const ra = set.remind_at !== undefined ? set.remind_at : t.remind_at, da = set.due_at !== undefined ? set.due_at : t.due_at;
      set.remind_lead = ra != null && da != null ? da - ra : null; }
    const newLabels = b.labels !== undefined ? (need(owner), labelIds(b.labels)) : null;
    if (b.project_id !== undefined) { const to = b.project_id == null ? null : projectOf(me, b.project_id);
      need(to == null || to === t.project_id ? owner : t.created_by === me.id || me.role === "ceo"); set.project_id = to;   // B-71
      if (to !== t.project_id) { const l = to ? firstList(to) : null; set.list_id = l?.id ?? null; set.pos = l ? nextPos(l.id) : null;
        if (l?.status && b.status === undefined && b.list_id === undefined) Object.assign(set, statusSet({ ...t, ...set }, l.status, Date.now())); } }   // B-76
    const pid = set.project_id !== undefined ? set.project_id : t.project_id, member = pid != null && inProject(me, pid);
    if (b.list_id !== undefined) { need(owner || member); if (pid == null) fail(400, "bad_list"); const l = listOf(pid, b.list_id); set.list_id = l.id;
      if (b.pos === undefined && l.id !== t.list_id) set.pos = nextPos(l.id);
      if (l.status && b.status === undefined) Object.assign(set, statusSet({ ...t, ...set }, l.status, Date.now())); }
    if (b.pos !== undefined) { need(owner || member); if (typeof b.pos !== "number" || !Number.isFinite(b.pos)) fail(400, "bad_pos"); set.pos = b.pos; }
    if (b.start_at !== undefined) { need(owner); set.start_at = time(b.start_at, "bad_start"); }
    { const s0 = set.start_at !== undefined ? set.start_at : t.start_at, d0 = set.due_at !== undefined ? set.due_at : t.due_at; if (s0 != null && d0 != null && s0 > d0) fail(400, "bad_start"); }
    if (set.status !== undefined && b.list_id === undefined && pid != null && set.list_id === undefined) {
      const l = firstList(pid, set.status); if (l && l.id !== t.list_id) { set.list_id = l.id; set.pos = nextPos(l.id); } }
    const newWho = b.assignees !== undefined ? (need(owner), activeUsers(b.assignees)) : null;
    if (newWho && t.letter_id != null) { const old = assignees(t), lt = db.letters.find(x => x.id === t.letter_id);
      for (const u of newWho) if (!old.includes(u) && !letterVisible(user(u), lt)) fail(400, "letter_hidden"); }
    for (const k of Object.keys(set)) if (!["reminded", "done_at", "fields", "template_id", "repeat", "remind_lead", "pos"].includes(k) && set[k] !== t[k]) changed[k] = { from: t[k], to: set[k] };
    if (set.fields !== undefined && JSON.stringify(set.fields) !== JSON.stringify(t.fields)) changed.fields = { changed: true };
    if (set.repeat !== undefined && JSON.stringify(set.repeat) !== JSON.stringify(t.repeat)) changed.repeat = { from: t.repeat, to: set.repeat };
    Object.assign(t, set); if (Object.keys(set).length) t.updated_at = Date.now();
    let nextId = null;
    if (changed.status) nextId = statusChanged(t, changed.status.from, changed.status.to, me);
    if (newLabels) { const old = labelsOf(t.id).map(l => l.id).sort((x, y) => x - y), nw = [...newLabels].sort((x, y) => x - y);
      if (old.join() !== nw.join()) { setLabels(t.id, newLabels); changed.labels = { from: old, to: nw }; } }
    const rest = Object.fromEntries(Object.entries(changed).filter(([k]) => k !== "status")); if (Object.keys(rest).length) log(t, me, "edited", rest);
    if (newWho) { const old = assignees(t), added = newWho.filter(u => !old.includes(u)), removed = old.filter(u => !newWho.includes(u));
      if (added.length || removed.length) {
        db.assignees = db.assignees.filter(a => !(a.task_id === t.id && removed.includes(a.user_id)));
        for (const u of added) db.assignees.push({ task_id: t.id, user_id: u });
        log(t, me, "assigned", { added, removed }); notify(added, t, "assigned", `${me.name}: ${t.title}`, me.id); t.updated_at = Date.now(); } }
    if (changed.status || changed.due_at || newWho) dirty([...assignees(t), ...before]);
    if (nextId) dirty(assignees(db.tasks.find(x => x.id === nextId)));
    if (changed.list_id && t.list_id != null) fireRules(t.id, { on: "list", list_id: t.list_id }, me);
    if (changed.labels) for (const l of changed.labels.to.filter(x => !changed.labels.from.includes(x))) fireRules(t.id, { on: "label", label_id: l }, me);
    return { task: full(me, t), ...(nextId ? { next_id: nextId } : {}) };
  });

  on("DELETE", "/api/tasks/:id", ({ me, p }) => { const t = task(me, int(p.id)); if (!isOwnerOf(me, t)) fail(403, "not_allowed");
    t.deleted_at = t.updated_at = Date.now(); log(t, me, "deleted"); dirty(assignees(t)); return { ok: true }; });
  on("POST", "/api/tasks/:id/restore", ({ me, p }) => { const t = db.tasks.find(x => x.id === int(p.id) && x.deleted_at);
    if (!t || !isOwnerOf(me, t)) fail(404, "no_task"); t.deleted_at = null; t.updated_at = Date.now(); log(t, me, "restored"); dirty(assignees(t)); return { task: full(me, t) }; });
  on("POST", "/api/tasks/:id/comments", ({ me, body, p }) => { const t = task(me, int(p.id)), text = str(body.body, 5000, "bad_comment"); if (!talk(me, t)) fail(403, "letter_hidden");
    const c = { id: next("comments"), task_id: t.id, user_id: me.id, body: text, created_at: Date.now() }; db.comments.push(c);
    log(t, me, "comment", { id: c.id }); notify([t.created_by, ...assignees(t)], t, "comment", `${me.name} روی «${t.title}» نوشت`, me.id); t.updated_at = Date.now();
    return [201, { comment: { id: c.id, user_id: me.id, user_name: me.name, body: text, created_at: c.created_at } }]; });
  on("POST", "/api/tasks/:id/checklist", ({ me, body, p }) => { const t = task(me, int(p.id)); if (!isWorker(me, t) || hidden(me, t)) fail(403, "not_allowed");
    const text = str(body.text, 300, "bad_checklist"), mine = db.checklist.filter(c => c.task_id === t.id); if (mine.length >= 100) fail(400, "too_many");
    const c = { id: next("checklist"), task_id: t.id, text, done: 0, pos: Math.max(-1, ...mine.map(x => x.pos)) + 1 }; db.checklist.push(c);
    log(t, me, "checklist_add", { text }); return [201, { item: { id: c.id, text, done: false, pos: c.pos } }]; });
  on("PATCH", "/api/tasks/:id/checklist/:cid", ({ me, body: b, p }) => { const t = task(me, int(p.id)); if (!isWorker(me, t) || hidden(me, t)) fail(403, "not_allowed");
    const c = db.checklist.find(x => x.id === int(p.cid) && x.task_id === t.id) || fail(404, "no_item");
    const done = b.done === undefined ? !!c.done : !!b.done, text = b.text === undefined ? c.text : str(b.text, 300, "bad_checklist");
    if (done !== !!c.done) log(t, me, "checklist_tick", { text, done }); if (text !== c.text) log(t, me, "checklist_edit", { from: c.text, to: text });
    c.done = done ? 1 : 0; c.text = text; return { item: { id: c.id, text, done, pos: c.pos } }; });
  on("DELETE", "/api/tasks/:id/checklist/:cid", ({ me, p }) => { const t = task(me, int(p.id)); if (!isWorker(me, t) || hidden(me, t)) fail(403, "not_allowed");
    const c = db.checklist.find(x => x.id === int(p.cid) && x.task_id === t.id) || fail(404, "no_item");
    db.checklist = db.checklist.filter(x => x !== c); log(t, me, "checklist_remove", { text: c.text }); return { ok: true }; });
  on("POST", "/api/tasks/:id/files", async ({ me, raw, headers, p }) => { const t = task(me, int(p.id)); if (!isWorker(me, t)) fail(403, "not_allowed"); if (!talk(me, t)) fail(403, "letter_hidden");
    const type = String(headers["Content-Type"] || raw?.type || "").split(";")[0].trim().toLowerCase();
    if (!/^(image\/(jpeg|png|gif|webp)|application\/pdf|text\/plain)$/.test(type)) fail(415, "bad_type");
    let name; try { name = decodeURIComponent(String(headers["X-File-Name"] || "")); } catch { fail(400, "bad_name"); }
    name = name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 150); if (!name) fail(400, "bad_name");
    if (!raw?.size) fail(400, "empty"); if (raw.size > MAX_FILE) fail(413, "too_large");
    if (db.files.filter(f => f.task_id === t.id).length >= 20) fail(400, "too_many");
    const url = await readFile(raw);
    const f = { id: next("files"), task_id: t.id, name, type, size: raw.size, url, uploaded_by: me.id, created_at: Date.now() }; db.files.push(f);
    log(t, me, "file_add", { name }); fireRules(t.id, { on: "file" }, me); return [201, { file: { id: f.id, name, type, size: f.size } }]; });
  on("DELETE", "/api/files/:id", ({ me, p }) => { const f = db.files.find(x => x.id === int(p.id)) || fail(404, "no_file");
    if (f.letter_id != null) { const l = db.letters.find(x => x.id === f.letter_id); if (!letterVisible(me, l)) fail(404, "no_file");
      if (l.created_by !== me.id) fail(404, "no_file"); if (l.sent_at) fail(409, "already_sent"); db.files = db.files.filter(x => x !== f); return { ok: true }; }
    if (f.minute_id != null || f.note_id != null) return fileHooks.del(me, f);   // 3d: set by minutes.js / notes.js
    if (f.task_id == null) { const m = db.messages.find(x => x.id === f.message_id); if (!m || m.deleted_at || !memberOf(me.id, m.conversation_id)) fail(404, "no_file"); fail(400, "delete_the_message"); }
    const t = task(me, f.task_id); if (f.uploaded_by !== me.id && !isOwnerOf(me, t)) fail(403, "not_allowed");
    db.files = db.files.filter(x => x !== f); log(t, me, "file_remove", { name: f.name }); return { ok: true }; });

  on("GET", "/api/notifications", ({ me }) => { const mine = db.notes.filter(n => n.user_id === me.id);
    return { items: mine.slice(-50).reverse().map(({ id, task_id, letter_id, report_day, conversation_id, message_id, minute_id, kind, text, at, read_at }) => ({ id, task_id: task_id ?? null, letter_id: letter_id ?? null, report_day: report_day ?? null, conversation_id: conversation_id ?? null, message_id: message_id ?? null, minute_id: minute_id ?? null, kind, text, at, read_at })), unread: mine.filter(n => !n.read_at).length }; });
  on("POST", "/api/notifications/read", ({ me, body }) => { const ids = body.all ? null : new Set((Array.isArray(body.ids) ? body.ids : []).map(Number));
    for (const n of db.notes) if (n.user_id === me.id && !n.read_at && (!ids || ids.has(n.id))) n.read_at = Date.now(); return { ok: true }; });
}
