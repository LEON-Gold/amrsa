// The in-browser mock of the API for the GitHub Pages demo (ADR-017). Same paths, same response shapes and the same rules
// as app/server (visibility ADR-006, follow-up ADR-019, edit rights, owner-only roles ADR-021); the data lives in localStorage
// and is made up. test/contract.test.mjs keeps the shapes equal to the real server.
import { seed } from "./seed.js";
import { seedChat } from "./seed-chat.js";
import { seedLetters } from "./seed-letters.js";
import { seedReports } from "./seed-reports.js";
import { personDay, takeSnapshot, ensureReportTables, holidayOf, dayKey, dayOf, weekday, settings, snapshotDue, BUCKETS, DAY } from "./reports.js";
import { searchCopy as faNorm, searchWords as faWords, snippet } from "../fa.js";
import { COLORS, checkFields, checkRepeat, nextDue, checkValues, REMIND_EVERY, PRIVATE_TITLE } from "../taskrules.js";

const KEY = "amrsa-demo-v1", SKEY = "amrsa-demo-session";
const TEHRAN = 3.5 * 3600e3, dayStart = t => Math.floor((t + TEHRAN) / 864e5) * 864e5 - TEHRAN;
const ROLES = ["ceo", "manager", "secretary", "member"], STATUSES = ["todo", "doing", "done"], PRIORITIES = ["low", "normal", "high"];
const OWNER_ROLES = ["ceo", "secretary", "manager"];
const MAX_FILE = 2 << 20;   // localStorage is small: 2 MB per file in the demo (10 MB on the real server)

let db = null;
// read from localStorage on every call: other tabs of this browser may have changed it
const load = () => { try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; } if (!db?.users) { db = seed(Date.now()); } if (!db.convs) { seedChat(db, Date.now()); save(); } if (!db.letters) { seedLetters(db, Date.now()); save(); }
  if (!db.snaps) { seedReports(db, Date.now(), env); save(); }
  if (!db.labels) { db.labels = []; db.categories = []; db.templates = []; db.taskLabels = []; }   // 3a
  for (const x of db.snapTasks || []) if (x.private == null) x.private = 0;
  for (const t of db.tasks) if (t.weight == null) Object.assign(t, { category_id: null, weight: 1, private: 0, repeat: null, repeat_of: null, remind_every: null, template_id: null, fields: {} });
  return db; };
// phase 1d: the reports read this clock and these settings (tests fix them, like the server's createApp({ clock, env }))
let clock = Date.now, env = {};
export const configure = (o = {}) => { if ("clock" in o) clock = o.clock || Date.now; if ("env" in o) env = o.env || {}; };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { throw err(413, "too_large"); } };
export const resetDemo = () => { localStorage.removeItem(KEY); localStorage.removeItem(SKEY); db = null; };

class Fail { constructor(status, error, extra) { this.status = status; this.data = { error, ...extra }; } }
const err = (s, e, x) => new Fail(s, e, x);
const fail = (s, e, x) => { throw err(s, e, x); };
const next = k => (db.seq[k] = (db.seq[k] || 0) + 1);
const int = (v, code = "bad_id") => { const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) fail(400, code); return n; };
const str = (v, max, code) => { if (typeof v !== "string") fail(400, code); const s = v.trim(); if (!s || s.length > max) fail(400, code); return s; };
const optStr = (v, max, code) => { if (v == null || v === "") return ""; if (typeof v !== "string" || v.length > max) fail(400, code); return v.trim(); };
const time = (v, code) => { if (v === null || v === undefined || v === "") return null; const n = Number(v);
  if (!Number.isSafeInteger(n) || n < Date.UTC(2020, 0, 1) || n > Date.UTC(2100, 0, 1)) fail(400, code); return n; };
const latin = s => String(s ?? "").replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
const userKey = s => latin(s).trim().toLowerCase();

// ---- people ----
const pub = u => u && ({ id: u.id, username: u.username, name: u.name, role: u.role, team_id: u.team_id, is_admin: !!u.is_admin, is_owner: !!u.is_owner, active: !!u.active, last_seen: u.last_seen });
const user = id => db.users.find(u => u.id === id);
const nameOf = id => user(id)?.name;
const meNow = () => { const id = Number(localStorage.getItem(SKEY)); const u = id && user(id); return u && u.active ? u : null; };

// ---- tasks: the same rules as server/tasks.mjs ----
const assignees = t => db.assignees.filter(a => a.task_id === t.id).map(a => a.user_id);
function visible(me, t) {
  if (!t || t.deleted_at) return false;
  const who = assignees(t);
  if (me.role === "ceo" || t.created_by === me.id || who.includes(me.id)) return true;
  if (me.role === "manager" && me.team_id != null && [t.created_by, ...who].some(id => user(id)?.team_id === me.team_id)) return true;
  if (me.role === "secretary" && [t.created_by, ...who].some(id => user(id)?.role === "ceo")) return true;
  return false;
}
const follow = (me, t) => (t.created_by === me.id || (me.role === "secretary" && user(t.created_by)?.role === "ceo"))
  && assignees(t).some(id => id !== t.created_by && id !== me.id);
// a referral's task (B-52): comments and files only for people who may see the letter
const talk = (me, t) => (t.letter_id == null || letterVisible(me, db.letters.find(x => x.id === t.letter_id))) && !(t.private && t.created_by !== me.id && !assignees(t).includes(me.id));
const task = (me, id) => { const t = db.tasks.find(x => x.id === id); return visible(me, t) ? t : fail(404, "no_task"); };
const isOwnerOf = (me, t) => t.created_by === me.id || me.role === "ceo";
const isWorker = (me, t) => isOwnerOf(me, t) || assignees(t).includes(me.id);
const log = (t, me, kind, data = {}) => db.events.push({ id: next("events"), task_id: t.id, user_id: me.id, kind, data, at: Date.now() });
const notify = (ids, t, kind, text, except) => { for (const u of new Set(ids)) if (u !== except) db.notes.push({ id: next("notes"), user_id: u, task_id: t.id, kind, text, at: Date.now(), read_at: null }); };
const activeUsers = ids => { if (!Array.isArray(ids) || ids.length > 30) fail(400, "bad_assignees");
  const out = [...new Set(ids.map(x => int(x, "bad_assignees")))]; for (const id of out) if (!user(id)?.active) fail(400, "bad_assignees"); return out; };

// 3a (API-3a.md): labels, category, private title
const labelsOf = id => db.taskLabels.filter(x => x.task_id === id).map(x => db.labels.find(l => l.id === x.label_id)).filter(Boolean)
  .map(({ id, name, color }) => ({ id, name, color })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id));
const insider = (me, t) => t.created_by === me.id || assignees(t).includes(me.id);
const hidden = (me, t) => !!t.private && !insider(me, t);
const labelIds = v => { if (!Array.isArray(v) || v.length > 10) fail(400, "bad_label");
  const out = [...new Set(v.map(x => int(x, "bad_label")))]; for (const id of out) if (!db.labels.some(l => l.id === id)) fail(400, "bad_label"); return out; };
const categoryId = v => v == null ? null : (db.categories.find(c => c.id === int(v, "bad_category"))?.id ?? fail(400, "bad_category"));
const weightOf = v => { if (!Number.isInteger(v) || v < 1 || v > 10) fail(400, "bad_weight"); return v; };
const remindEvery = v => { if (v == null) return null; if (!REMIND_EVERY.includes(v)) fail(400, "bad_remind_every"); return v; };
const userOk = id => !!user(id)?.active;
const setLabels = (taskId, ids) => { db.taskLabels = db.taskLabels.filter(x => x.task_id !== taskId); for (const l of ids) db.taskLabels.push({ task_id: taskId, label_id: l }); };
const noFields = f => f && Object.keys(f).length ? fail(400, "bad_field") : {};
const told = kind => emit(db.users.filter(u => u.active).map(u => u.id), "meta", { kind });

function listRow(t, me) {
  const cl = db.checklist.filter(c => c.task_id === t.id), h = hidden(me, t), cat = t.category_id ? db.categories.find(c => c.id === t.category_id) : null;
  return { id: t.id, title: h ? PRIVATE_TITLE : t.title, hidden_title: h, private: !!t.private, weight: t.weight, repeat: h ? null : t.repeat ?? null,
    labels: h ? [] : labelsOf(t.id), category: cat && !h ? { id: cat.id, name: cat.name } : null, status: t.status, priority: t.priority, progress: t.progress, due_at: t.due_at, remind_at: t.remind_at,
    created_by: t.created_by, created_by_name: nameOf(t.created_by), created_at: t.created_at, updated_at: t.updated_at, done_at: t.done_at,
    assignees: assignees(t).map(id => ({ id, name: nameOf(id) })), checklist: h ? { total: 0, done: 0 } : { total: cl.length, done: cl.filter(c => c.done).length },
    comments: h ? 0 : db.comments.filter(c => c.task_id === t.id).length, overdue: t.status !== "done" && t.due_at != null && t.due_at < Date.now() };
}
const full = (me, t, h = hidden(me, t), tk = talk(me, t) && !h, tpl = db.templates.find(x => x.id === t.template_id)) => ({ ...listRow(t, me), description: h ? "" : t.description, letter_id: t.letter_id ?? null,
  remind_every: t.remind_every ?? null, template: tpl ? { id: tpl.id, name: tpl.name, fields: tpl.fields } : null, fields: h ? {} : t.fields || {},
  can: { edit: isOwnerOf(me, t), work: isWorker(me, t), comment: tk },
  checklist_items: h ? [] : db.checklist.filter(c => c.task_id === t.id).sort((a, b) => a.pos - b.pos || a.id - b.id).map(({ id, text, done, pos }) => ({ id, text, done: !!done, pos })),
  comment_list: !tk ? [] : db.comments.filter(c => c.task_id === t.id).map(c => ({ id: c.id, user_id: c.user_id, body: c.body, created_at: c.created_at, user_name: nameOf(c.user_id) })),
  files: !tk ? [] : db.files.filter(f => f.task_id === t.id).map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, uploaded_by: f.uploaded_by, created_at: f.created_at, uploaded_by_name: nameOf(f.uploaded_by), url: f.url })),
  events: db.events.filter(e => e.task_id === t.id && (tk || !["file_add", "file_remove", "comment"].includes(e.kind)) && (!h || ["status", "assigned", "deleted", "restored"].includes(e.kind))).map(({ id, user_id, kind, data, at }) => ({ id, user_id, kind, data, at, user_name: nameOf(user_id) })) });
const order = (a, b) => (a.status === "done") - (b.status === "done") || (a.due_at == null) - (b.due_at == null) || (a.due_at ?? 0) - (b.due_at ?? 0) || b.id - a.id;

function remind(now = Date.now()) {
  for (const t of db.tasks) if (t.remind_at != null && t.remind_at <= now && !t.reminded && t.status !== "done" && !t.deleted_at) {
    const who = assignees(t); notify(who.length ? who : [t.created_by], t, "remind", "یادآوری: " + t.title);
    if (t.remind_every) { let n = t.remind_at + t.remind_every * 60e3; while (n <= now) n += t.remind_every * 60e3; t.remind_at = n; } else t.reminded = 1;
  }
}
const readFile = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(err(400, "empty")); r.readAsDataURL(blob); });

// ---- the routes ----
const R = [];
const on = (method, path, fn, open) => R.push({ method, re: new RegExp("^" + path.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), fn, open });

on("POST", "/api/login", ({ body }) => {
  const u = db.users.find(x => x.username === userKey(body.username));
  if (!u || !u.active || String(body.password ?? "") !== u.password) fail(401, "bad_login");
  localStorage.setItem(SKEY, String(u.id)); u.last_seen = Date.now();
  return { user: pub(u) };
}, true);
on("POST", "/api/logout", () => { localStorage.removeItem(SKEY); return { ok: true }; });
on("GET", "/api/me", ({ me }) => ({ user: pub(me), team: db.teams.find(t => t.id === me.team_id) ? { id: me.team_id, name: db.teams.find(t => t.id === me.team_id).name } : null }));
on("POST", "/api/me/password", ({ me, body }) => {
  if (String(body.old ?? "") !== me.password) fail(403, "bad_old");
  if (typeof body.new !== "string" || latin(body.new).length < 8 || body.new.length > 200) fail(400, "weak_password");
  me.password = body.new; return { ok: true };
});
on("GET", "/api/people", () => ({ people: db.users.filter(u => u.active).map(({ id, name, role, team_id, last_seen }) => ({ id, name, role, team_id, last_seen })).sort((a, b) => a.name.localeCompare(b.name, "fa")),
  teams: db.teams.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fa")) }));

const admin = me => { if (!me.is_admin) fail(403, "admin_only"); };
on("GET", "/api/admin/users", ({ me }) => { admin(me);
  return { users: [...db.users].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name, "fa")).map(pub), teams: [...db.teams].sort((a, b) => a.name.localeCompare(b.name, "fa")) }; });
on("POST", "/api/admin/users", ({ me, body: b }) => { admin(me);
  if (!me.is_owner && (b.is_admin || OWNER_ROLES.includes(b.role))) fail(403, "owner_only");
  const username = userKey(b.username), role = b.role || "member";
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) fail(400, "bad_username");
  const name = str(b.name, 80, "bad_name");
  if (typeof b.password !== "string" || latin(b.password).length < 8) fail(400, "weak_password");
  if (!ROLES.includes(role)) fail(400, "bad_role");
  const team_id = b.team_id == null || b.team_id === "" ? null : int(b.team_id, "bad_team");
  if (team_id != null && !db.teams.some(t => t.id === team_id)) fail(400, "bad_team");
  if (db.users.some(u => u.username === username)) fail(409, "username_taken");
  const u = { id: next("users"), username, name, password: b.password, role, team_id, is_admin: b.is_admin ? 1 : 0, is_owner: 0, active: 1, last_seen: null, created_at: Date.now() };
  db.users.push(u); syncChat(); return [201, { user: pub(u) }];
});
on("PATCH", "/api/admin/users/:id", ({ me, body: b, p }) => { admin(me);
  const u = user(int(p.id)) || fail(404, "no_user");
  if (!me.is_owner && u.id !== me.id && (u.is_owner || u.is_admin || OWNER_ROLES.includes(u.role))) fail(403, "owner_only");
  if (((b.role !== undefined && b.role !== u.role) || (b.is_admin !== undefined && !!b.is_admin !== !!u.is_admin)) && !me.is_owner) fail(403, "owner_only");
  const set = {};
  if (b.name !== undefined) set.name = str(b.name, 80, "bad_name");
  if (b.role !== undefined) { if (!ROLES.includes(b.role)) fail(400, "bad_role"); set.role = b.role; }
  if (b.team_id !== undefined) { if (b.team_id === null || b.team_id === "") set.team_id = null;
    else { const t = int(b.team_id, "bad_team"); if (!db.teams.some(x => x.id === t)) fail(400, "bad_team"); set.team_id = t; } }
  if (b.is_admin !== undefined) { if (u.id === me.id && !b.is_admin) fail(400, "keep_own_admin"); set.is_admin = b.is_admin ? 1 : 0; }
  if (b.active !== undefined) { if (u.id === me.id && !b.active) fail(400, "keep_own_account"); set.active = b.active ? 1 : 0; }
  if (typeof b.password === "string" && b.password) { if (latin(b.password).length < 8) fail(400, "weak_password"); set.password = b.password; }
  const was = u.role; Object.assign(u, set); if ("team_id" in set || "active" in set) syncChat();
  if ("role" in set && ["ceo", "manager"].includes(was) && !["ceo", "manager"].includes(set.role)) handOver(u.id);
  return { user: pub(u) };
});
on("POST", "/api/admin/teams", ({ me, body }) => { admin(me);
  const name = str(body.name, 60, "bad_name"); if (db.teams.some(t => t.name === name)) fail(409, "team_exists");
  const t = { id: next("teams"), name, created_at: Date.now() }; db.teams.push(t); syncChat(); return [201, { team: { id: t.id, name } }];
});
on("PATCH", "/api/admin/teams/:id", ({ me, body, p }) => { admin(me);
  const t = db.teams.find(x => x.id === int(p.id)) || fail(404, "no_team"), name = str(body.name, 60, "bad_name");
  if (db.teams.some(x => x.name === name && x.id !== t.id)) fail(409, "team_exists");
  t.name = name; syncChat(); return { team: { id: t.id, name } };
});

on("GET", "/api/tasks", ({ me, q }) => {
  const view = q.get("view") || "mine", s = (q.get("q") || "").trim().slice(0, 100);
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
    && (cat == null || t.category_id === cat)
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
  const now = Date.now(), t = { id: next("tasks"), title, description, status: "todo", priority, progress: 0, due_at, remind_at, reminded: 0,
    created_by: me.id, created_at: now, updated_at: now, done_at: null, deleted_at: null,
    category_id, weight, private: b.private ? 1 : 0, repeat, repeat_of: null, remind_every, remind_lead: remind_at != null && due_at != null ? due_at - remind_at : null, template_id: tpl?.id ?? null, fields };
  db.tasks.push(t); setLabels(t.id, labels);
  for (const u of who) db.assignees.push({ task_id: t.id, user_id: u });
  list.forEach((text, pos) => db.checklist.push({ id: next("checklist"), task_id: t.id, text, done: 0, pos }));
  log(t, me, "created", { title, assignees: who }); notify(who, t, "assigned", `${me.name}: ${title}`, me.id); dirty(who);
  return [201, { task: full(me, t) }];
});
on("GET", "/api/tasks/:id", ({ me, p }) => ({ task: full(me, task(me, int(p.id))) }));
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
  if (hidden(me, t) && ["title", "description", "fields", "template_id", "private", "assignees"].some(k => b[k] !== undefined)) fail(403, "not_allowed");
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
  const newWho = b.assignees !== undefined ? (need(owner), activeUsers(b.assignees)) : null;
  if (newWho && t.letter_id != null) { const old = assignees(t), lt = db.letters.find(x => x.id === t.letter_id);
    for (const u of newWho) if (!old.includes(u) && !letterVisible(user(u), lt)) fail(400, "letter_hidden"); }
  for (const k of Object.keys(set)) if (!["reminded", "done_at", "fields", "template_id", "repeat", "remind_lead"].includes(k) && set[k] !== t[k]) changed[k] = { from: t[k], to: set[k] };
  if (set.fields !== undefined && JSON.stringify(set.fields) !== JSON.stringify(t.fields)) changed.fields = { changed: true };
  if (set.repeat !== undefined && JSON.stringify(set.repeat) !== JSON.stringify(t.repeat)) changed.repeat = { from: t.repeat, to: set.repeat };
  Object.assign(t, set); if (Object.keys(set).length) t.updated_at = Date.now();
  let nextId = null;
  if (changed.status) { log(t, me, "status", changed.status); if (set.status === "done") notify([t.created_by, ...assignees(t)], t, "done", `انجام شد: ${t.title}`, me.id);
    if (set.status === "done" && t.repeat && t.due_at != null) nextId = repeatNext(t, me); }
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
  return { task: full(me, t), ...(nextId ? { next_id: nextId } : {}) };
});
// 3a: a repeating task was done → its next one (once per due time)
function repeatNext(t, me) {
  const root = t.repeat_of ?? t.id, now = Date.now(), anchor = db.tasks.find(x => x.id === root)?.due_at ?? t.due_at, day0 = dayStart(now);
  let due = nextDue(t.repeat, t.due_at, anchor); for (let i = 0; due < day0 && i < 5000; i++) due = nextDue(t.repeat, due, anchor);
  if (db.tasks.some(x => (x.repeat_of === root || x.id === root) && x.id !== t.id && x.due_at === due)) return null;
  const lead = t.remind_lead ?? (t.remind_at != null && !t.remind_every ? t.due_at - t.remind_at : null);
  const n = { ...t, id: next("tasks"), status: "todo", progress: 0, due_at: due, remind_at: lead != null ? due - lead : null, remind_lead: lead, reminded: 0,
    created_at: now, updated_at: now, done_at: null, deleted_at: null, repeat_of: root, fields: { ...t.fields } };
  db.tasks.push(n); const who = assignees(t);
  for (const u of who) db.assignees.push({ task_id: n.id, user_id: u });
  setLabels(n.id, labelsOf(t.id).map(l => l.id));
  db.checklist.filter(c => c.task_id === t.id).sort((a, b) => a.pos - b.pos || a.id - b.id).forEach(c => db.checklist.push({ id: next("checklist"), task_id: n.id, text: c.text, done: 0, pos: c.pos }));
  log(n, me, "created", { title: t.title, assignees: who, repeat_of: root }); notify(who, n, "assigned", `تکرار: ${t.title}`, me.id);
  return n.id;
}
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
  log(t, me, "file_add", { name }); return [201, { file: { id: f.id, name, type, size: f.size } }]; });
on("DELETE", "/api/files/:id", ({ me, p }) => { const f = db.files.find(x => x.id === int(p.id)) || fail(404, "no_file");
  if (f.letter_id != null) { const l = db.letters.find(x => x.id === f.letter_id); if (!letterVisible(me, l)) fail(404, "no_file");
    if (l.created_by !== me.id) fail(404, "no_file"); if (l.sent_at) fail(409, "already_sent"); db.files = db.files.filter(x => x !== f); return { ok: true }; }
  if (f.task_id == null) { const m = db.messages.find(x => x.id === f.message_id); if (!m || m.deleted_at || !memberOf(me.id, m.conversation_id)) fail(404, "no_file"); fail(400, "delete_the_message"); }
  const t = task(me, f.task_id); if (f.uploaded_by !== me.id && !isOwnerOf(me, t)) fail(403, "not_allowed");
  db.files = db.files.filter(x => x !== f); log(t, me, "file_remove", { name: f.name }); return { ok: true }; });

on("GET", "/api/notifications", ({ me }) => { const mine = db.notes.filter(n => n.user_id === me.id);
  return { items: mine.slice(-50).reverse().map(({ id, task_id, letter_id, report_day, kind, text, at, read_at }) => ({ id, task_id: task_id ?? null, letter_id: letter_id ?? null, report_day: report_day ?? null, kind, text, at, read_at })), unread: mine.filter(n => !n.read_at).length }; });
on("POST", "/api/notifications/read", ({ me, body }) => { const ids = body.all ? null : new Set((Array.isArray(body.ids) ? body.ids : []).map(Number));
  for (const n of db.notes) if (n.user_id === me.id && !n.read_at && (!ids || ids.has(n.id))) n.read_at = Date.now(); return { ok: true }; });

// ---- chat: the same rules as server/chat.mjs (members only, groups by CEO/manager, team groups, «اطلاعیه‌ها» CEO only) ----
const MAX_GROUP = 50, EDIT_WINDOW = 24 * 3600e3;
// at most 20 chat writes in 10 s per person (in memory, like the server)
const recent = new Map();
const throttle = me => { const now = Date.now(), list = (recent.get(me.id) || []).filter(t => now - t < 10e3);
  if (list.length >= 20) fail(429, "too_fast"); list.push(now); recent.set(me.id, list); };
// B-36: a demoted manager / CEO hands the groups they made to the CEO (as on the server)
function handOver(uid) {
  const ceo = db.users.filter(u => u.role === "ceo" && u.active && u.id !== uid).sort((a, b) => a.is_owner - b.is_owner || a.id - b.id)[0]?.id;   // the real CEO before an owner who is also a CEO
  for (const c of db.convs.filter(c => c.kind === "group" && c.created_by === uid)) {
    const mm = memberOf(uid, c.id); if (mm?.role !== "admin") continue; mm.role = "member";
    if (ceo) { const cm = memberOf(ceo, c.id); if (cm) cm.role = "admin"; else db.members.push({ conversation_id: c.id, user_id: ceo, role: "admin", source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 }); }
    else { const rest = db.members.filter(x => x.conversation_id === c.id && x.user_id !== uid); if (rest.length && !rest.some(x => x.role === "admin")) rest.sort((a, b) => a.joined_at - b.joined_at || a.user_id - b.user_id)[0].role = "admin"; }
    live(c.id, { type: "conversation" });
  }
}
// team groups and «اطلاعیه‌ها» follow teams and accounts (like syncChat on the server)
function syncChat() {
  const now = Date.now();
  for (const t of db.teams) { const c = db.convs.find(x => x.kind === "team" && x.team_id === t.id);
    if (c) c.title = t.name; else db.convs.push({ id: next("convs"), kind: "team", title: t.name, team_id: t.id, direct_key: null, created_by: null, created_at: now, last_message_id: 0, last_message_at: null }); }
  const want = new Set();
  for (const u of db.users.filter(u => u.active)) for (const c of db.convs) if ((c.kind === "team" && c.team_id === u.team_id) || c.kind === "announce") want.add(c.id + ":" + u.id);
  const synced = c => c && (c.kind === "team" || c.kind === "announce");
  db.members = db.members.filter(m => m.source !== "team" || !synced(convOf(m.conversation_id)) || want.has(m.conversation_id + ":" + m.user_id));
  for (const k of want) { const [cid, uid] = k.split(":").map(Number); if (!memberOf(uid, cid)) db.members.push({ conversation_id: cid, user_id: uid, role: "member", source: "team", joined_at: now, last_read_id: 0, last_read_at: null, muted: 0 }); }
}
const convOf = id => db.convs.find(c => c.id === id);
const memberOf = (uid, cid) => db.members.find(m => m.conversation_id === cid && m.user_id === uid);
const mineConv = (me, cid) => { const c = convOf(cid); if (!c || !memberOf(me.id, cid)) fail(404, "no_conversation"); return c; };
const memberIdsOf = cid => db.members.filter(m => m.conversation_id === cid).map(m => m.user_id);
const chatAdmin = (me, c) => c.kind === "group" ? memberOf(me.id, c.id)?.role === "admin"
  : c.kind === "team" ? me.role === "ceo" || (me.role === "manager" && me.team_id === c.team_id) : c.kind === "announce" ? me.role === "ceo" : false;
const canPost = (me, c) => c.kind !== "announce" || me.role === "ceo";
// live in the demo: this tab and the other tabs of this browser (all signed in as the same person)
const chan = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("amrsa-demo") : null;   // browser only (Node has one too and it would keep a test alive)
// events wait until the change is saved: a page that reacts at once must read the new state, not the old one
let pending = [];
const emit = (to, type, data) => { const me = meNow(); if (me && to.includes(me.id)) pending.push({ type, data }); };
const flush = () => { const evs = pending; pending = [];
  for (const ev of evs) {   // the channel also reaches this tab (another BroadcastChannel object), so only one of the two
    if (chan) chan.postMessage(ev);
    else if (typeof dispatchEvent === "function" && typeof CustomEvent === "function") dispatchEvent(new CustomEvent("amrsa:demo", { detail: ev }));
  } };
const live = (cid, data, extra = []) => emit([...memberIdsOf(cid), ...extra], "chat", { conversation_id: cid, ...data });
const fileOf = mid => db.files.find(f => f.message_id === mid);
const messageRow = m => { const f = fileOf(m.id);
  return { id: m.id, conversation_id: m.conversation_id, user_id: m.user_id, user_name: m.user_id ? nameOf(m.user_id) : null, kind: m.kind,
    body: m.deleted_at ? "" : m.body, reply_to: m.reply_to, created_at: m.created_at, edited_at: m.edited_at, deleted: !!m.deleted_at,
    file: f && !m.deleted_at ? { id: f.id, name: f.name, type: f.type, size: f.size, url: f.url } : null }; };
function addMessage(c, uid, kind, body, replyTo = null) {
  const now = Date.now(), m = { id: next("messages"), conversation_id: c.id, user_id: uid, kind, body, reply_to: replyTo, created_at: now, edited_at: null, deleted_at: null };
  db.messages.push(m); c.last_message_id = m.id; c.last_message_at = now;
  const mm = uid && memberOf(uid, c.id); if (mm) { mm.last_read_id = m.id; mm.last_read_at = now; }
  return m;
}
const sys = (c, text) => addMessage(c, null, "system", text);
function summary(me, c) {
  const m = memberOf(me.id, c.id), others = db.members.filter(x => x.conversation_id === c.id && x.user_id !== me.id).map(x => user(x.user_id)).filter(Boolean)
    .map(u => ({ id: u.id, name: u.name, last_seen: u.last_seen }));
  const last = c.last_message_id ? db.messages.find(x => x.id === c.last_message_id) : null;
  const unread = db.messages.filter(x => x.conversation_id === c.id && x.id > m.last_read_id && x.kind !== "system" && !x.deleted_at && x.user_id !== me.id && x.user_id != null).length;
  return { id: c.id, kind: c.kind, team_id: c.team_id, title: c.kind === "direct" ? (others[0]?.name ?? "—") : c.title, with: c.kind === "direct" ? others[0] ?? null : null,
    members: others.length + 1, last: last ? messageRow(last) : null, last_message_at: c.last_message_at, unread, muted: !!m.muted,
    can: { post: canPost(me, c), admin: chatAdmin(me, c), leave: c.kind === "group" } };
}
const chatUsers = ids => { if (!Array.isArray(ids) || ids.length > MAX_GROUP) fail(400, "bad_members");
  const out = [...new Set(ids.map(x => int(x, "bad_members")))]; for (const id of out) if (!user(id)?.active) fail(400, "bad_members"); return out; };

on("GET", "/api/chat/conversations", ({ me }) => {
  const list = db.convs.filter(c => memberOf(me.id, c.id)).sort((a, b) => (b.last_message_at ?? b.created_at) - (a.last_message_at ?? a.created_at) || b.id - a.id).map(c => summary(me, c));
  return { conversations: list, unread: list.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) };
});
on("POST", "/api/chat/direct", ({ me, body }) => {
  const other = int(body.user_id, "bad_user"); if (other === me.id || !user(other)?.active) fail(400, "bad_user");
  const key = [me.id, other].sort((a, b) => a - b).join(":");
  let c = db.convs.find(x => x.direct_key === key);
  if (c) return { conversation: summary(me, c) };
  c = { id: next("convs"), kind: "direct", title: null, team_id: null, direct_key: key, created_by: me.id, created_at: Date.now(), last_message_id: 0, last_message_at: null };
  db.convs.push(c);
  for (const u of [me.id, other]) db.members.push({ conversation_id: c.id, user_id: u, role: "member", source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 });
  return [201, { conversation: summary(me, c) }];
});
on("POST", "/api/chat/groups", ({ me, body }) => {
  throttle(me);
  if (me.role !== "ceo" && me.role !== "manager") fail(403, "not_allowed");
  const title = str(body.title, 80, "bad_title"), people = chatUsers(body.members ?? []).filter(u => u !== me.id);
  if (people.length + 1 > MAX_GROUP) fail(400, "bad_members");
  const c = { id: next("convs"), kind: "group", title, team_id: null, direct_key: null, created_by: me.id, created_at: Date.now(), last_message_id: 0, last_message_at: null };
  db.convs.push(c);
  db.members.push({ conversation_id: c.id, user_id: me.id, role: "admin", source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 });
  for (const u of people) db.members.push({ conversation_id: c.id, user_id: u, role: "member", source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 });
  sys(c, `${me.name} گروه «${title}» را ساخت`); live(c.id, { type: "conversation" });
  return [201, { conversation: summary(me, c) }];
});
on("PATCH", "/api/chat/conversations/:id", ({ me, body, p }) => {
  throttle(me); const c = mineConv(me, int(p.id)), title = str(body.title, 80, "bad_title");
  if (c.kind !== "group" || !chatAdmin(me, c)) fail(403, "not_allowed");
  c.title = title; sys(c, `${me.name} نام گروه را «${title}» کرد`); live(c.id, { type: "conversation" });
  return { conversation: summary(me, c) };
});
on("POST", "/api/chat/conversations/:id/members", ({ me, body, p }) => {
  throttle(me); const c = mineConv(me, int(p.id));
  if (!["group", "team"].includes(c.kind)) fail(400, "bad_kind");
  if (!chatAdmin(me, c)) fail(403, "not_allowed");
  const add = chatUsers(body.add ?? []), remove = (Array.isArray(body.remove) ? body.remove : []).map(x => int(x, "bad_members")), removed = [];
  for (const u of add) if (!memberOf(u, c.id)) { db.members.push({ conversation_id: c.id, user_id: u, role: "member", source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 }); sys(c, `${me.name}، ${nameOf(u)} را به گفتگو افزود`); }
  if (db.members.filter(m => m.conversation_id === c.id && m.source === "manual").length > MAX_GROUP) fail(400, "bad_members");   // team members don't count
  for (const u of remove) { const m = memberOf(u, c.id); if (!m) continue;
    if (c.kind === "team" && m.source === "team") fail(400, "team_member"); if (u === me.id) fail(400, "use_leave");
    db.members = db.members.filter(x => x !== m); sys(c, `${me.name}، ${nameOf(u)} را از گفتگو برداشت`); removed.push(u); }
  live(c.id, { type: "conversation" }); if (removed.length) emit(removed, "chat", { conversation_id: c.id, type: "removed" });
  return { conversation: summary(me, c) };
});
on("POST", "/api/chat/conversations/:id/leave", ({ me, p }) => {
  const c = mineConv(me, int(p.id)); if (c.kind !== "group") fail(400, "bad_kind");
  db.members = db.members.filter(x => !(x.conversation_id === c.id && x.user_id === me.id));
  const rest = db.members.filter(x => x.conversation_id === c.id);
  if (rest.length && !rest.some(x => x.role === "admin")) rest.sort((a, b) => a.joined_at - b.joined_at || a.user_id - b.user_id)[0].role = "admin";
  sys(c, `${me.name} از گفتگو بیرون رفت`);
  live(c.id, { type: "conversation" }); emit([me.id], "chat", { conversation_id: c.id, type: "removed" });
  return { ok: true };
});
on("GET", "/api/chat/conversations/:id/messages", ({ me, p, q }) => {
  const c = mineConv(me, int(p.id)), limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 50));
  const all = db.messages.filter(m => m.conversation_id === c.id).sort((a, b) => a.id - b.id);
  let rows;
  if (q.get("after")) { const a = int(q.get("after")); rows = all.filter(m => m.id > a).slice(0, limit); }
  else { const b = q.get("before") ? int(q.get("before")) : Infinity; rows = all.filter(m => m.id < b).slice(-limit); }
  const reads = db.members.filter(m => m.conversation_id === c.id).map(m => ({ user_id: m.user_id, name: nameOf(m.user_id), last_read_id: m.last_read_id, last_read_at: m.last_read_at }));
  return { conversation: summary(me, c), messages: rows.map(messageRow), reads, more: rows.length === limit };
});
on("POST", "/api/chat/conversations/:id/messages", ({ me, body, p }) => {
  const c = mineConv(me, int(p.id)); if (!canPost(me, c)) fail(403, "announce_ceo_only"); throttle(me);
  const text = str(body.body, 5000, "bad_message");
  let replyTo = null; if (body.reply_to != null) { replyTo = int(body.reply_to, "bad_reply"); if (!db.messages.some(m => m.id === replyTo && m.conversation_id === c.id)) fail(400, "bad_reply"); }
  const m = messageRow(addMessage(c, me.id, "text", text, replyTo));
  live(c.id, { type: "message", message: m }); colleague(me, c);
  return [201, { message: m }];
});
on("POST", "/api/chat/conversations/:id/files", async ({ me, raw, headers, p }) => {
  const c = mineConv(me, int(p.id)); if (!canPost(me, c)) fail(403, "announce_ceo_only"); throttle(me);
  const type = String(headers["Content-Type"] || raw?.type || "").split(";")[0].trim().toLowerCase();
  if (!/^(image\/(jpeg|png|gif|webp)|application\/pdf|text\/plain)$/.test(type)) fail(415, "bad_type");
  let name; try { name = decodeURIComponent(String(headers["X-File-Name"] || "")); } catch { fail(400, "bad_name"); }
  name = name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 150); if (!name) fail(400, "bad_name");
  if (!raw?.size) fail(400, "empty"); if (raw.size > MAX_FILE) fail(413, "too_large");
  const url = await readFile(raw);
  const msg = addMessage(c, me.id, "file", name);
  db.files.push({ id: next("files"), task_id: null, message_id: msg.id, name, type, size: raw.size, url, uploaded_by: me.id, created_at: Date.now() });
  const m = messageRow(msg); live(c.id, { type: "message", message: m });
  return [201, { message: m }];
});
on("PATCH", "/api/chat/messages/:id", ({ me, body, p }) => {
  throttle(me); const m = db.messages.find(x => x.id === int(p.id)) || fail(404, "no_message"); mineConv(me, m.conversation_id);
  if (m.user_id !== me.id || m.kind !== "text" || m.deleted_at) fail(403, "not_allowed");
  if (Date.now() - m.created_at > EDIT_WINDOW) fail(403, "edit_too_late");
  m.body = str(body.body, 5000, "bad_message"); m.edited_at = Date.now();
  const out = messageRow(m); live(m.conversation_id, { type: "edit", message: out }); return { message: out };
});
on("DELETE", "/api/chat/messages/:id", ({ me, p }) => {
  const m = db.messages.find(x => x.id === int(p.id)) || fail(404, "no_message"), c = mineConv(me, m.conversation_id);
  if (m.kind === "system" || m.deleted_at) fail(400, "not_allowed");
  if (m.user_id !== me.id && !chatAdmin(me, c)) fail(403, "not_allowed");
  m.deleted_at = Date.now(); m.body = ""; db.files = db.files.filter(f => f.message_id !== m.id);
  const out = messageRow(m); live(m.conversation_id, { type: "delete", message: out }); return { message: out };
});
on("POST", "/api/chat/conversations/:id/read", ({ me, body, p }) => {
  const c = mineConv(me, int(p.id)), m = memberOf(me.id, c.id), upTo = int(body.up_to, "bad_id");
  const to = Math.max(m.last_read_id, Math.min(upTo, c.last_message_id));
  if (to !== m.last_read_id) { m.last_read_id = to; m.last_read_at = Date.now(); live(c.id, { type: "read", user_id: me.id, up_to: to }); }
  return { last_read_id: to };
});
on("GET", "/api/chat/messages/:id/seen", ({ me, p }) => {
  const m = db.messages.find(x => x.id === int(p.id)) || fail(404, "no_message"); mineConv(me, m.conversation_id);
  const seen = db.members.filter(x => x.conversation_id === m.conversation_id && x.last_read_id >= m.id && x.user_id !== m.user_id)
    .sort((a, b) => (a.last_read_at ?? 0) - (b.last_read_at ?? 0)).map(x => ({ user_id: x.user_id, name: nameOf(x.user_id), last_read_at: x.last_read_at }));
  return { seen, total: memberIdsOf(m.conversation_id).filter(u => u !== m.user_id).length };
});

// the demo's scripted colleague: in a direct chat the other person reads your message, then answers (browser only)
const REPLIES = ["دریافت شد، رسیدگی می‌کنم.", "باشه، تا آخر وقت خبر می‌دهم.", "ممنون، دیدم."];
function colleague(me, c) {
  if (c.kind !== "direct" || typeof window === "undefined") return;
  const other = memberIdsOf(c.id).find(u => u !== me.id); if (!other) return;
  const act = (ms, fn) => setTimeout(() => { db = null; load(); const cc = convOf(c.id); if (!cc) return; fn(cc); save(); flush(); }, ms);
  act(1500, cc => { const m = memberOf(other, cc.id); if (!m) return; m.last_read_id = cc.last_message_id; m.last_read_at = Date.now(); live(cc.id, { type: "read", user_id: other, up_to: cc.last_message_id }); });
  act(3500, cc => { const m = messageRow(addMessage(cc, other, "text", REPLIES[cc.last_message_id % REPLIES.length])); live(cc.id, { type: "message", message: m }); });
}

// ---- letters: the same rules as server/letters.mjs (LETTER_VISIBLE, drafts, frozen after send, paraph, referral, search) ----
const L_PRI = ["normal", "urgent", "very_urgent"];
const referralTitle = id => "ارجاع نامه‌ی شماره " + String(id).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
const lrecs = id => db.lrec.filter(r => r.letter_id === id).sort((a, b) => ({ to: 0, cc: 1, referral: 2 }[a.kind] - { to: 0, cc: 1, referral: 2 }[b.kind]) || a.added_at - b.added_at || a.user_id - b.user_id);
const lrow = (me, id) => db.lrec.find(r => r.letter_id === id && r.user_id === me.id);
function letterVisible(me, l) {
  if (!l || l.deleted_at) return false;
  if (l.created_by === me.id) return true;
  if (!l.sent_at) return false;
  const who = [l.created_by, ...lrecs(l.id).map(r => r.user_id)];
  if (lrow(me, l.id) || me.role === "ceo") return true;
  if (me.role === "manager" && me.team_id != null && who.some(id => user(id)?.team_id === me.team_id)) return true;
  if (me.role === "secretary" && who.some(id => user(id)?.role === "ceo")) return true;
  return false;
}
const letterOf = (me, id) => { const l = db.letters.find(x => x.id === id); return letterVisible(me, l) ? l : fail(404, "no_letter"); };
const draftOf = (me, id) => { const l = letterOf(me, id); if (l.created_by !== me.id) fail(404, "no_letter"); if (l.sent_at) fail(409, "already_sent"); return l; };
const lpeople = (ids, code) => { if (!Array.isArray(ids) || ids.length > 50) fail(400, code);
  const out = [...new Set(ids.map(x => int(x, code)))]; for (const id of out) if (!user(id)?.active) fail(400, code); return out; };
const involvesCeo = l => [l.created_by, ...lrecs(l.id).map(r => r.user_id)].some(id => user(id)?.role === "ceo");
function lcan(me, l) {
  const r = lrow(me, l.id), open = l.state === "open", sent = !!l.sent_at, mineDraft = !sent && l.created_by === me.id;
  const actor = !!(sent && open && (me.role === "ceo" || (r && r.kind !== "cc")));
  return { edit: mineDraft, send: mineDraft, delete: mineDraft, paraph: actor,
    refer: actor || (sent && open && me.role === "secretary" && involvesCeo(l)),
    close: sent && open && (l.created_by === me.id || me.role === "ceo"), reopen: sent && !open && (l.created_by === me.id || me.role === "ceo"),
    archive: sent && !!r, archived: !!r?.archived_at };
}
function lfull(me, l) {
  const c = lcan(me, l), seeReads = l.created_by === me.id || c.paraph;
  const reply = l.reply_to ? db.letters.find(x => x.id === l.reply_to) : null;
  return { id: l.id, subject: l.subject, body: l.body, priority: l.priority, state: l.state, created_at: l.created_at, updated_at: l.updated_at,
    sent_at: l.sent_at, closed_at: l.closed_at, reply_to: reply && letterVisible(me, reply) ? { id: reply.id, subject: reply.subject } : null,
    sender: { id: l.created_by, name: nameOf(l.created_by) },
    recipients: lrecs(l.id).map(r => ({ id: r.user_id, name: nameOf(r.user_id), kind: r.kind, added_at: r.added_at, read_at: seeReads ? r.read_at : null })),
    actions: db.lact.filter(a => a.letter_id === l.id).sort((a, b) => a.id - b.id).map(a => ({ id: a.id, kind: a.kind, decision: a.decision, text: a.text, due_at: a.due_at, at: a.at, task_id: a.task_id,
      user: { id: a.user_id, name: nameOf(a.user_id), office: user(a.user_id)?.role === "secretary" }, targets: a.targets.map(id => ({ id, name: nameOf(id) })) })),
    files: db.files.filter(f => f.letter_id === l.id).map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, uploaded_by: f.uploaded_by, created_at: f.created_at, url: f.url })),
    can: c };
}
function lrowOut(me, l, snip) {
  const rs = lrecs(l.id), r = rs.find(x => x.user_id === me.id);
  const waiting = !!(l.sent_at && l.state === "open" && r && r.kind !== "cc" && !db.lact.some(a => a.letter_id === l.id && a.user_id === me.id && a.kind === "paraph" && a.at >= r.added_at));
  return { id: l.id, subject: l.subject, priority: l.priority, state: l.state, sent_at: l.sent_at, updated_at: l.updated_at,
    sender: { id: l.created_by, name: nameOf(l.created_by) }, to: rs.filter(x => x.kind === "to").map(x => nameOf(x.user_id)).slice(0, 3), people: rs.length,
    files: db.files.filter(f => f.letter_id === l.id).length, unread: !!(l.sent_at && r && !r.read_at), waiting, ...(snip !== undefined ? { snippet: snip } : {}) };
}
const lnotify = (ids, l, kind, text, except) => { const to = [...new Set(ids)].filter(u => u !== except);
  for (const u of to) db.notes.push({ id: next("notes"), user_id: u, task_id: null, letter_id: l.id, kind, text, at: Date.now(), read_at: null }); emit(to, "note", { letter_id: l.id, kind }); };
const lparties = l => [l.created_by, ...lrecs(l.id).map(r => r.user_id)];
const ltell = (l, kind) => emit(lparties(l), "letter", { id: l.id, kind });
const lsetRecipients = (id, to, cc) => { db.lrec = db.lrec.filter(r => r.letter_id !== id);
  for (const u of to) db.lrec.push({ letter_id: id, user_id: u, kind: "to", via_action: null, added_at: Date.now(), read_at: null, archived_at: null });
  for (const u of cc) if (!to.includes(u)) db.lrec.push({ letter_id: id, user_id: u, kind: "cc", via_action: null, added_at: Date.now(), read_at: null, archived_at: null }); };
function lfields(b, me, l = null) {
  const out = {};
  if (!l || b.subject !== undefined) out.subject = str(b.subject, 200, "bad_subject");
  if (!l || b.body !== undefined) out.body = optStr(b.body, 20000, "bad_body");
  if (!l || b.priority !== undefined) { const p = b.priority ?? "normal"; if (!L_PRI.includes(p)) fail(400, "bad_priority"); out.priority = p; }
  if (!l && b.reply_to != null) out.reply_to = letterOf(me, int(b.reply_to, "bad_reply")).id;
  if (!l || b.to !== undefined) out.to = lpeople(b.to ?? [], "bad_to").filter(u => u !== me.id);
  if (!l || b.cc !== undefined) out.cc = lpeople(b.cc ?? [], "bad_cc").filter(u => u !== me.id);
  return out;
}
const lhay = l => faNorm([l.subject, l.body, ...db.lact.filter(a => a.letter_id === l.id).map(a => a.text), nameOf(l.created_by), ...lrecs(l.id).map(r => nameOf(r.user_id))].join(" \n "));
const lnotes = id => db.lact.filter(a => a.letter_id === id).sort((a, b) => a.id - b.id).map(a => a.text ?? "").join("\n");
const LBOX = {
  inbox: (me, l) => l.sent_at && lrow(me, l.id) && !lrow(me, l.id).archived_at,
  archive: (me, l) => l.sent_at && lrow(me, l.id)?.archived_at,
  sent: (me, l) => l.sent_at && l.created_by === me.id,
  drafts: (me, l) => !l.sent_at && l.created_by === me.id,
  all: (me, l) => !!l.sent_at,
};
on("GET", "/api/letters", ({ me, q }) => {
  const box = q.get("box") || "inbox"; if (!LBOX[box]) fail(400, "bad_box");
  let rows = db.letters.filter(l => letterVisible(me, l) && LBOX[box](me, l));
  if (q.get("unread") === "1") rows = rows.filter(l => lrow(me, l.id) && !lrow(me, l.id).read_at);
  if (q.get("from")) { const f = int(q.get("from"), "bad_from"); rows = rows.filter(l => l.created_by === f); }
  if (q.get("since")) { const t = time(q.get("since"), "bad_since"); rows = rows.filter(l => (l.sent_at ?? l.updated_at) >= t); }
  if (q.get("until")) { const t = time(q.get("until"), "bad_until"); rows = rows.filter(l => (l.sent_at ?? l.updated_at) < t); }
  const st = q.get("state"); if (st) { if (!["open", "closed"].includes(st)) fail(400, "bad_state"); rows = rows.filter(l => l.state === st); }
  const text = (q.get("q") || "").slice(0, 200);
  if (text.trim()) {
    const words = faWords(text); if (!words.length) return { letters: [] };
    rows = rows.filter(l => { const h = " " + lhay(l).replace(/[^\p{L}\p{N}]+/gu, " "); return words.every(w => h.includes(" " + w)); }).slice(0, 50);
    return { letters: rows.map(l => lrowOut(me, l, snippet([l.body, l.subject, () => lnotes(l.id)], words))) };
  }
  rows.sort((a, b) => (b.sent_at ?? b.updated_at) - (a.sent_at ?? a.updated_at) || b.id - a.id);
  return { letters: rows.slice(0, 100).map(l => lrowOut(me, l)) };
});
on("POST", "/api/letters", ({ me, body }) => {
  const f = lfields(body, me), now = Date.now();
  const l = { id: next("letters"), subject: f.subject, body: f.body, priority: f.priority, reply_to: f.reply_to ?? null, created_by: me.id, created_at: now, updated_at: now, sent_at: null, state: "open", closed_at: null, deleted_at: null };
  db.letters.push(l); lsetRecipients(l.id, f.to, f.cc);
  return [201, { letter: lfull(me, l) }];
});
on("GET", "/api/letters/:id", ({ me, p }) => {
  const l = letterOf(me, int(p.id)), r = lrow(me, l.id);
  if (l.sent_at && r && !r.read_at) { r.read_at = Date.now(); emit([l.created_by], "letter", { id: l.id, kind: "read" }); }
  return { letter: lfull(me, l) };
});
on("PATCH", "/api/letters/:id", ({ me, body, p }) => {
  const l = draftOf(me, int(p.id)), f = lfields(body, me, l);
  for (const k of ["subject", "body", "priority"]) if (k in f) l[k] = f[k];
  l.updated_at = Date.now();
  if ("to" in f || "cc" in f) { const cur = lrecs(l.id); lsetRecipients(l.id, f.to ?? cur.filter(r => r.kind === "to").map(r => r.user_id), f.cc ?? cur.filter(r => r.kind === "cc").map(r => r.user_id)); }
  return { letter: lfull(me, l) };
});
on("DELETE", "/api/letters/:id", ({ me, p }) => { const l = draftOf(me, int(p.id)); l.deleted_at = Date.now(); db.files = db.files.filter(f => f.letter_id !== l.id); return { ok: true }; });
on("POST", "/api/letters/:id/files", async ({ me, raw, headers, p }) => {
  const l0 = draftOf(me, int(p.id));
  const type = String(headers["Content-Type"] || raw?.type || "").split(";")[0].trim().toLowerCase();
  if (!/^(image\/(jpeg|png|gif|webp)|application\/pdf|text\/plain)$/.test(type)) fail(415, "bad_type");
  let name; try { name = decodeURIComponent(String(headers["X-File-Name"] || "")); } catch { fail(400, "bad_name"); }
  name = name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 150); if (!name) fail(400, "bad_name");
  if (!raw?.size) fail(400, "empty"); if (raw.size > MAX_FILE) fail(413, "too_large");
  const url = await readFile(raw);
  const l = draftOf(me, l0.id);
  if (db.files.filter(f => f.letter_id === l.id).length >= 10) fail(400, "too_many_files");
  const f = { id: next("files"), task_id: null, message_id: null, letter_id: l.id, name, type, size: raw.size, url, uploaded_by: me.id, created_at: Date.now() };
  db.files.push(f); l.updated_at = Date.now();
  return [201, { file: { id: f.id, name, type, size: f.size } }];
});
on("POST", "/api/letters/:id/send", ({ me, p }) => {
  const l = draftOf(me, int(p.id)), rs = lrecs(l.id);
  if (!rs.some(r => r.kind === "to")) fail(400, "no_recipient");
  if (rs.some(r => !user(r.user_id)?.active)) fail(400, "bad_to");
  const now = Date.now(); l.sent_at = now; l.updated_at = now; for (const r of rs) r.added_at = now;
  lnotify(rs.map(r => r.user_id), l, "letter", `${me.name}: ${l.subject}`, me.id); ltell(l, "new");
  return { letter: lfull(me, l) };
});
on("POST", "/api/letters/:id/paraph", ({ me, body, p }) => {
  const l = letterOf(me, int(p.id)); if (!lcan(me, l).paraph) fail(403, "not_allowed");
  if (db.lact.filter(x => x.letter_id === l.id && x.kind === "paraph").length >= 200) fail(400, "too_many_paraphs");
  if (!["approve", "disapprove"].includes(body.decision)) fail(400, "bad_decision");
  const text = optStr(body.text, 4000, "bad_text");
  db.lact.push({ id: next("lact"), letter_id: l.id, user_id: me.id, kind: "paraph", decision: body.decision, text, targets: [], due_at: null, task_id: null, at: Date.now() });
  l.updated_at = Date.now();
  lnotify(lparties(l), l, "paraph", `${me.name} ${body.decision === "approve" ? "تأیید کرد" : "تأیید نکرد"}: ${l.subject}`, me.id); ltell(l, "paraph");
  return [201, { letter: lfull(me, l) }];
});
on("POST", "/api/letters/:id/refer", ({ me, body, p }) => {
  const l = letterOf(me, int(p.id)); if (!lcan(me, l).refer) fail(403, "not_allowed");
  const targets = lpeople(body.to ?? [], "bad_to").filter(u => u !== me.id); if (!targets.length) fail(400, "bad_to");
  const text = optStr(body.text, 4000, "bad_text"), due_at = time(body.due_at, "bad_due"), now = Date.now();
  if (db.lact.filter(x => x.letter_id === l.id && x.kind === "referral").length >= 50) fail(400, "too_many_referrals");
  const known = new Set(lrecs(l.id).map(r => r.user_id)); if (known.size + targets.filter(u => !known.has(u)).length > 200) fail(400, "too_many_people");
  const a = { id: next("lact"), letter_id: l.id, user_id: me.id, kind: "referral", decision: null, text, targets, due_at, task_id: null, at: now };
  db.lact.push(a);
  const others = lparties(l).filter(u => !targets.includes(u));
  for (const u of targets) { const r = lrow({ id: u }, l.id);   // already on it: a cc becomes a referral, paraph due again, out of the archive
    if (r) Object.assign(r, { kind: r.kind === "cc" ? "referral" : r.kind, via_action: a.id, added_at: now, archived_at: null, read_at: null });
    else db.lrec.push({ letter_id: l.id, user_id: u, kind: "referral", via_action: a.id, added_at: now, read_at: null, archived_at: null }); }
  if (due_at) {
    const title = referralTitle(l.id);
    const t = { id: next("tasks"), title, description: "", status: "todo", priority: l.priority === "normal" ? "normal" : "high", progress: 0, due_at, remind_at: null,
      created_by: me.id, created_at: now, updated_at: now, done_at: null, deleted_at: null, letter_id: l.id };
    db.tasks.push(t); for (const u of targets) db.assignees.push({ task_id: t.id, user_id: u });
    db.events.push({ id: next("events"), task_id: t.id, user_id: me.id, kind: "created", data: { title, assignees: targets, letter_id: l.id }, at: now });
    a.task_id = t.id; emit([me.id, ...targets], "task", { id: t.id, kind: "created", by: me.id });
  }
  l.updated_at = now;
  lnotify(targets, l, "referral", `${me.name} ارجاع داد: ${l.subject}`, me.id);
  lnotify(others, l, "referral_info", `${me.name} نامه را ارجاع داد: ${l.subject}`, me.id);
  ltell(l, "referral");
  return [201, { letter: lfull(me, l) }];
});
const lstate = kind => ({ me, p }) => {
  const l = letterOf(me, int(p.id)); if (!lcan(me, l)[kind]) fail(403, "not_allowed");
  db.lact.push({ id: next("lact"), letter_id: l.id, user_id: me.id, kind, decision: null, text: "", targets: [], due_at: null, task_id: null, at: Date.now() });
  l.state = kind === "close" ? "closed" : "open"; l.closed_at = kind === "close" ? Date.now() : null; l.updated_at = Date.now();
  lnotify(lparties(l), l, kind, `${me.name} ${kind === "close" ? "نامه را مختومه کرد" : "نامه را دوباره باز کرد"}: ${l.subject}`, me.id); ltell(l, kind);
  return { letter: lfull(me, l) };
};
on("POST", "/api/letters/:id/close", lstate("close"));
on("POST", "/api/letters/:id/reopen", lstate("reopen"));
on("POST", "/api/letters/:id/archive", ({ me, body, p }) => {
  const l = letterOf(me, int(p.id)); if (!lcan(me, l).archive) fail(403, "not_allowed");
  lrow(me, l.id).archived_at = body.archived === false ? null : Date.now();
  return { letter: lfull(me, l) };
});
const letterCounts = me => { let unread = 0, waiting = 0, attention = 0;
  for (const l of db.letters) { const r = lrow(me, l.id); if (!r || r.archived_at || !l.sent_at || !letterVisible(me, l)) continue; const x = lrowOut(me, l); if (x.unread) unread++; if (x.waiting) waiting++; if (x.unread || x.waiting) attention++; }
  return { unread, waiting, attention }; };

// ---- phase 1d: reports, daily reports, holidays, the 17:00 record (server/reports.mjs, daily.mjs, jobs.mjs) ----
const SNAPSHOT_TEXT = "گزارش کامل امروز آماده است", MAX_RANGE_DAYS = 93, MAX_BODY = 5000, BURST = 20, BURST_WIN = 60e3;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;                   // SQLite's text order (code points), not the Persian collation
const nullsLast = (a, b) => (a == null) - (b == null) || (a == null ? 0 : cmp(a, b));
const teamName = id => db.teams.find(t => t.id === id)?.name ?? null;
// REPORT_SCOPE: CEO everyone, manager own team (and self), member/secretary only themselves; is_admin gives nothing extra
const inScope = (me, id, team) => id === me.id || me.role === "ceo" || (me.role === "manager" && me.team_id != null && team === me.team_id);
// SSE "report" {kind:"dirty"} to the CEO(s) and the team managers of these people (the server debounces it by 5 s)
function dirty(ids) {
  const to = new Set(db.users.filter(u => u.role === "ceo" && u.active).map(u => u.id));
  for (const id of new Set(ids)) { const p = user(id); if (p?.team_id != null) for (const m of db.users) if (m.role === "manager" && m.active && m.team_id === p.team_id) to.add(m.id); }
  emit([...to], "report", { kind: "dirty" });
}
const workDay = key => settings(env).workDays.includes(weekday(dayOf(key))) && holidayOf(db, key) == null;
const dayInfo = key => ({ day: key, work_day: workDay(key), holiday: holidayOf(db, key) });
const dueOfDay = key => { const d0 = dayOf(key); return d0 == null || !workDay(key) ? null : snapshotDue(d0, settings(env)); };
const dayArg = (v, code = "bad_day") => { const d0 = dayOf(v); if (d0 == null) fail(400, code); return d0; };
const dayKeys = (from0, to0) => { const out = []; for (let t = from0; t <= to0; t += DAY) out.push(dayKey(t)); return out; };
const dailyOf = (uid, key) => db.daily.find(r => r.user_id === uid && r.day === key) || null;
const takenAt = key => { const ts = db.snaps.filter(s => s.day === key).map(s => s.taken_at); return ts.length ? Math.min(...ts) : null; };
const cutoff = (key, d0) => takenAt(key) ?? (workDay(key) ? snapshotDue(d0, settings(env)) : null);
const liveReport = (uid, key, cut) => { const r = dailyOf(uid, key); return r && { body: r.body, updated_at: r.updated_at, late_edit: cut != null && r.updated_at > cut }; };
const countsOf = s => ({ overdue: s.n_overdue, done_late: s.n_done_late, doing: s.n_doing, todo: s.n_todo, done_on_time: s.n_done_on_time });
const sum = list => Object.fromEntries(BUCKETS.map(b => [b, list.reduce((n, x) => n + (x ? x[b] : 0), 0)]));
const byTeamName = (a, b) => nullsLast(a.team_name, b.team_name) || cmp(a.name, b.name) || (a.user_id ?? a.id) - (b.user_id ?? b.id);
const mask = (me, uid, list) => me.id === uid ? list : list.map(t => { const c = db.tasks.find(x => x.id === t.task_id);   // 3a: private then or now; its maker and people see it
  return (t.private || c?.private) && !(c && insider(me, c)) ? { ...t, title: PRIVATE_TITLE } : t; });
const snapTasksOf = (key, uid) => db.snapTasks.filter(t => t.day === key && t.user_id === uid)
  .sort((a, b) => BUCKETS.indexOf(a.bucket) - BUCKETS.indexOf(b.bucket) || (a.due_at == null) - (b.due_at == null) || (a.due_at ?? 0) - (b.due_at ?? 0) || a.task_id - b.task_id)
  .map(({ task_id, title, private: p0, priority, progress, due_at, done_at, created_by_name, bucket, late_ms, overdue_days }) => ({ task_id, title, private: p0 ?? 0, priority, progress, due_at, done_at, created_by_name, bucket, late_ms, overdue_days }));

on("GET", "/api/reports/live", ({ me, q }) => {
  const at = clock(), d0 = dayOf(dayKey(at)), key = dayKey(at), t = q.get("team");
  const team = t == null || t === "" ? null : int(t, "bad_team");
  const all = db.users.filter(u => u.active && inScope(me, u.id, u.team_id ?? null))
    .map(u => ({ id: u.id, name: u.name, role: u.role, team_id: u.team_id ?? null, team_name: teamName(u.team_id) })).sort(byTeamName);
  const teams = [...new Map(all.filter(u => u.team_id != null).map(u => [u.team_id, { id: u.team_id, name: u.team_name }])).values()];
  const cut = cutoff(key, d0);
  const people = all.filter(u => team == null || u.team_id === team).map(u => { const p = personDay(db, u.id, at);
    return { ...u, counts: p.counts, tasks: mask(me, u.id, p.tasks), report: liveReport(u.id, key, cut), report_exempt: u.role === "ceo" }; });
  return { now: at, day: key, day_start: d0, ...dayInfo(key), snapshot_at: takenAt(key), cutoff: cut,
    scope: me.role === "ceo" ? "all" : me.role === "manager" && me.team_id ? "team" : "self", team, teams, totals: sum(people.map(p => p.counts)), people };
});
on("GET", "/api/reports/days", ({ me, q }) => {
  const g = k => q.get(k) || null;
  const to0 = g("to") ? dayArg(g("to")) : dayOf(dayKey(clock())), from0 = g("from") ? dayArg(g("from")) : to0 - 29 * DAY;
  if (from0 > to0) fail(400, "bad_range");
  if (Math.round((to0 - from0) / DAY) + 1 > MAX_RANGE_DAYS) fail(400, "range_too_long", { max: MAX_RANGE_DAYS });
  const from = dayKey(from0), to = dayKey(to0);
  const rows = db.snaps.filter(s => s.day >= from && s.day <= to && inScope(me, s.user_id, s.team_id ?? null));
  const days = dayKeys(from0, to0).map(k => {
    const people = rows.filter(s => s.day === k).sort(byTeamName).map(s => ({ user_id: s.user_id, name: s.name, role: s.role, team_id: s.team_id, team_name: s.team_name,
      counts: countsOf(s), report: s.report_body != null, report_later: s.report_body == null && !!dailyOf(s.user_id, k) }));
    const t = takenAt(k);
    return { ...dayInfo(k), recorded: t != null, taken_at: t, totals: sum(people.map(p => p.counts)), people };
  });
  return { from, to, days };
});
on("GET", "/api/reports/days/:day", ({ me, p }) => {
  const key = p.day, due = snapshotDue(dayArg(key), settings(env)), t = takenAt(key);
  if (t == null) return { ...dayInfo(key), recorded: false };
  const people = db.snaps.filter(s => s.day === key && inScope(me, s.user_id, s.team_id ?? null)).sort(byTeamName).map(s => { const now = dailyOf(s.user_id, key);
    return { user_id: s.user_id, name: s.name, role: s.role, team_id: s.team_id, team_name: s.team_name, taken_at: s.taken_at, counts: countsOf(s),
      tasks: mask(me, s.user_id, snapTasksOf(key, s.user_id)),
      report: s.report_body == null ? null : { body: s.report_body, updated_at: s.report_at, late: s.report_at > due },
      late_edit: now && now.updated_at > s.taken_at ? { body: now.body, updated_at: now.updated_at } : null }; });
  return { ...dayInfo(key), recorded: true, due_at: due, taken_at: t, totals: sum(people.map(x => x.counts)), people };
});
on("GET", "/api/reports/person/:id", ({ me, p, q }) => {
  const id = int(p.id), n = q.get("days"), days = n == null || n === "" ? 30 : Number(n);
  if (!Number.isSafeInteger(days) || days < 1 || days > MAX_RANGE_DAYS) fail(400, "bad_days", { max: MAX_RANGE_DAYS });
  const u = user(id); if (!u || !inScope(me, u.id, u.team_id ?? null)) fail(404, "no_person");
  const person = { id: u.id, name: u.name, role: u.role, team_id: u.team_id ?? null, team_name: teamName(u.team_id), active: !!u.active };
  const at = clock(), key = dayKey(at), d0 = dayOf(key), from0 = d0 - (days - 1) * DAY, from = dayKey(from0);
  const rows = new Map(db.snaps.filter(s => s.user_id === id && s.day >= from && s.day <= key && inScope(me, s.user_id, s.team_id ?? null)).map(s => [s.day, s]));
  const list = dayKeys(from0, d0).reverse().map(k => { const s = rows.get(k), now = s ? dailyOf(id, k) : null;
    return { ...dayInfo(k), recorded: !!s, taken_at: s?.taken_at ?? null, counts: s ? countsOf(s) : null,
      report: s && s.report_body != null ? { body: s.report_body, updated_at: s.report_at, late: s.report_at > snapshotDue(dayOf(k), settings(env)) } : null,
      late_edit: now && now.updated_at > s.taken_at ? { body: now.body, updated_at: now.updated_at } : null }; });
  const pd = person.active ? personDay(db, id, at) : null;
  return { person, from, to: key, today: pd && { day: key, counts: pd.counts, tasks: mask(me, id, pd.tasks), report: liveReport(id, key, cutoff(key, d0)) },
    totals: sum(list.map(d => d.counts)), days: list };
});

// «امروز چه کردم»: one per person per Tehran day, written and edited only that day; the CEO is exempt
const dailyRecent = new Map();
const dailyThrottle = me => { const t = clock(), list = (dailyRecent.get(me.id) || []).filter(x => t - x < BURST_WIN);
  if (list.length >= BURST) fail(429, "too_fast"); list.push(t); dailyRecent.set(me.id, list); };
const dayParam = (v, dflt) => { if (v == null || v === "") return dflt; if (dayOf(v) == null) fail(400, "bad_day"); return v; };
const dailyRow = (r, due) => r && ({ day: r.day, body: r.body, created_at: r.created_at, updated_at: r.updated_at, late: due != null && r.updated_at > due });
on("GET", "/api/daily-reports/mine", ({ me, q }) => {
  const today = dayKey(clock()), day = dayParam(q.get("day"), today);
  return { day, today, editable: day === today, exempt: me.role === "ceo", report: dailyRow(dailyOf(me.id, day), dueOfDay(day)) || null };
});
on("PUT", "/api/daily-reports/mine", ({ me, body: b }) => {
  const text = str(b.body, MAX_BODY, "bad_body"), t = clock(), today = dayKey(t);
  if (b.day !== undefined && b.day !== today) fail(409, "day_closed", { today });
  dailyThrottle(me);
  const r = dailyOf(me.id, today);
  if (r) Object.assign(r, { body: text, updated_at: t }); else db.daily.push({ id: next("daily"), user_id: me.id, day: today, body: text, created_at: t, updated_at: t });
  dirty([me.id]);
  return { report: dailyRow(dailyOf(me.id, today), dueOfDay(today)) };
});
on("GET", "/api/daily-reports", ({ me, q }) => {
  const day = dayParam(q.get("day"), dayKey(clock())), tq = q.get("team"), teamId = tq == null || tq === "" ? null : int(tq, "bad_team");
  let who = db.users.filter(u => u.active);
  const teamThen = u => { const s = db.snaps.find(x => x.day === day && x.user_id === u.id); return s ? s.team_id ?? null : u.team_id ?? null; };   // the team that day
  if (me.role === "ceo") { if (teamId != null) who = who.filter(u => teamThen(u) === teamId); }
  else if (me.role === "manager" && me.team_id != null) who = teamId != null && teamId !== me.team_id ? [] : who.filter(u => teamThen(u) === me.team_id);
  else who = who.filter(u => u.id === me.id);
  const due = dueOfDay(day);
  const people = who.map(u => ({ u, team_name: teamName(u.team_id) }))
    .sort((a, b) => nullsLast(a.team_name, b.team_name) || (a.u.role !== "manager") - (b.u.role !== "manager") || cmp(a.u.name, b.u.name))
    .map(({ u, team_name }) => { const r = dailyOf(u.id, day);
      return { user_id: u.id, name: u.name, role: u.role, team_id: u.team_id ?? null, team_name, exempt: u.role === "ceo", report: r ? dailyRow(r, due) : null }; });
  return { day, work_day: due != null, snapshot_at: due, people, written: people.filter(x => x.report).length, missing: people.filter(x => !x.report && !x.exempt).map(x => x.user_id) };
});
on("GET", "/api/admin/holidays", ({ me }) => { admin(me); return { holidays: [...db.holidays].sort((a, b) => cmp(a.day, b.day)).map(({ day, title }) => ({ day, title })) }; });
on("POST", "/api/admin/holidays", ({ me, body: b }) => { admin(me);
  if (typeof b.day !== "string" || dayOf(b.day) == null) fail(400, "bad_day");
  const title = str(b.title, 100, "bad_title"), h = db.holidays.find(x => x.day === b.day);
  if (h) h.title = title; else db.holidays.push({ day: b.day, title });
  return [201, { holiday: { day: b.day, title } }];
});
on("DELETE", "/api/admin/holidays/:day", ({ me, p }) => { admin(me);
  if (dayOf(p.day) == null) fail(400, "bad_day");
  const n = db.holidays.length; db.holidays = db.holidays.filter(x => x.day !== p.day); if (db.holidays.length === n) fail(404, "no_holiday");
  return { ok: true };
});

// the 17:00 record (Thursday 13:00) of today, if due and not yet claimed (claim once per day; a missed day is never invented).
// No background clock in the demo (ADR-017): it runs on every request and when the page is opened or comes back into focus.
// force: the demo's «ساخت گزارش ۱۷ همین حالا» — today, now, even before 17:00 or on a rest day (still once per day).
function maybeSnapshot(now, force = false) {
  const key = dayKey(now), d0 = dayOf(key), s = settings(env);
  if (!force && !workDay(key)) return null;
  const due = force ? Math.min(now, snapshotDue(d0, s)) : snapshotDue(d0, s);
  if (!force && now < due) return null;
  if (db.jobRuns.some(r => r.name === "snapshot" && r.day === key)) return null;
  db.jobRuns.push({ name: "snapshot", day: key, started_at: now, finished_at: now, ok: 1, error: null });
  takeSnapshot(db, key, due, now);
  const to = db.users.filter(u => u.active && (u.role === "ceo" || (u.role === "manager" && u.team_id != null))).map(u => u.id);
  for (const u of to) db.notes.push({ id: next("notes"), user_id: u, task_id: null, letter_id: null, report_day: key, kind: "report", text: SNAPSHOT_TEXT, at: now, read_at: null });
  emit(to, "note", { kind: "report", report_day: key }); emit(to, "report", { kind: "snapshot", day: key });
  return key;
}
const tick = () => { ensureReportTables(db); remind(); return maybeSnapshot(clock()); };
// the demo-only button: take today's record now; returns the day or null (already taken today)
export function snapshotNow() { load(); const day = maybeSnapshot(clock(), true); save(); flush(); return day; }
if (typeof window !== "undefined" && typeof addEventListener === "function") {
  const run = () => { if (typeof document !== "undefined" && document.hidden) return; try { load(); if (tick()) save(); flush(); } catch { db = null; pending = []; } };
  addEventListener("focus", run); addEventListener("visibilitychange", run); addEventListener("pageshow", run);
}

// ---- 3a: labels, categories, task templates (server/taskmeta.mjs) ----
const lead = me => me.role === "ceo" || me.role === "manager" || !!me.is_admin;
const mayLead = me => { if (!lead(me)) fail(403, "not_allowed"); };
const mayLabel = (me, l) => { if (l.created_by !== me.id && me.role !== "ceo" && !me.is_admin) fail(403, "not_allowed"); };
const colorOf = v => { if (!COLORS.includes(v)) fail(400, "bad_color"); return v; };
const labelOf = id => db.labels.find(l => l.id === id) || fail(404, "no_label");
const catOf = id => db.categories.find(c => c.id === id) || fail(404, "no_category");
const tplOf = id => db.templates.find(t => t.id === id && !t.deleted_at) || fail(404, "no_template");
const tplOut = t => ({ id: t.id, name: t.name, title: t.title, description: t.description, fields: t.fields });
const alive = id => !db.tasks.find(t => t.id === id)?.deleted_at;
const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id);
const seen = (me, id) => { const t = db.tasks.find(x => x.id === id); return visible(me, t) && !hidden(me, t); };
on("GET", "/api/labels", ({ me }) => ({ labels: [...db.labels].sort(byName).map(l => ({ id: l.id, name: l.name, color: l.color, created_by: l.created_by,
  count: db.taskLabels.filter(x => x.label_id === l.id && seen(me, x.task_id)).length })) }));
on("POST", "/api/labels", ({ me, body: b }) => { const name = str(b.name, 40, "bad_label"), color = colorOf(b.color ?? "gray");
  if (db.labels.length >= 200) fail(400, "too_many"); if (!lead(me) && db.labels.filter(l => l.created_by === me.id).length >= 30) fail(400, "too_many"); if (db.labels.some(l => l.name === name)) fail(409, "label_exists");
  const l = { id: next("labels"), name, color, created_by: me.id, created_at: Date.now() }; db.labels.push(l); told("labels");
  return [201, { label: { id: l.id, name, color, created_by: me.id, count: 0 } }]; });
on("PATCH", "/api/labels/:id", ({ me, body: b, p }) => { const l = labelOf(int(p.id)); mayLabel(me, l);
  const name = b.name !== undefined ? str(b.name, 40, "bad_label") : l.name, color = b.color !== undefined ? colorOf(b.color) : l.color;
  if (name !== l.name && db.labels.some(x => x.name === name && x.id !== l.id)) fail(409, "label_exists");
  Object.assign(l, { name, color }); told("labels"); return { label: { id: l.id, name, color, created_by: l.created_by } }; });
on("DELETE", "/api/labels/:id", ({ me, p }) => { const l = labelOf(int(p.id)); mayLabel(me, l);
  db.taskLabels = db.taskLabels.filter(x => x.label_id !== l.id); db.labels = db.labels.filter(x => x.id !== l.id); told("labels"); return { ok: true }; });
on("GET", "/api/categories", ({ me }) => ({ categories: [...db.categories].sort((a, b) => a.pos - b.pos || byName(a, b))
  .map(c => ({ id: c.id, name: c.name, pos: c.pos, count: db.tasks.filter(t => t.category_id === c.id && seen(me, t.id)).length })) }));
on("POST", "/api/categories", ({ me, body: b }) => { mayLead(me); const name = str(b.name, 60, "bad_category"), pos = Number.isInteger(b.pos) ? b.pos : 0;
  if (db.categories.length >= 100) fail(400, "too_many"); if (db.categories.some(c => c.name === name)) fail(409, "category_exists");
  const c = { id: next("categories"), name, pos }; db.categories.push(c); told("categories"); return [201, { category: { ...c, count: 0 } }]; });
on("PATCH", "/api/categories/:id", ({ me, body: b, p }) => { mayLead(me); const c = catOf(int(p.id));
  const name = b.name !== undefined ? str(b.name, 60, "bad_category") : c.name, pos = b.pos !== undefined ? (Number.isInteger(b.pos) ? b.pos : fail(400, "bad_category")) : c.pos;
  if (name !== c.name && db.categories.some(x => x.name === name && x.id !== c.id)) fail(409, "category_exists");
  Object.assign(c, { name, pos }); told("categories"); return { category: { id: c.id, name, pos } }; });
on("DELETE", "/api/categories/:id", ({ me, p }) => { mayLead(me); const c = catOf(int(p.id));
  for (const t of db.tasks) if (t.category_id === c.id) t.category_id = null; db.categories = db.categories.filter(x => x.id !== c.id); told("categories"); return { ok: true }; });
const tplText = (v, max) => typeof v === "string" ? v.trim().slice(0, max) : fail(400, "bad_template");
on("GET", "/api/task-templates", () => ({ templates: db.templates.filter(t => !t.deleted_at).sort(byName).map(tplOut) }));
on("POST", "/api/task-templates", ({ me, body: b }) => { mayLead(me); const name = str(b.name, 80, "bad_template");
  const title = typeof b.title === "string" ? b.title.trim().slice(0, 200) : "", description = typeof b.description === "string" ? b.description.trim().slice(0, 20000) : "";
  const fields = checkFields(b.fields ?? [], fail), now = Date.now();
  if (db.templates.filter(t => !t.deleted_at).length >= 100) fail(400, "too_many");
  const t = { id: next("templates"), name, title, description, fields, created_by: me.id, created_at: now, updated_at: now, deleted_at: null };
  db.templates.push(t); told("templates"); return [201, { template: tplOut(t) }]; });
on("PATCH", "/api/task-templates/:id", ({ me, body: b, p }) => { mayLead(me); const t = tplOf(int(p.id)), set = {};
  if (b.name !== undefined) set.name = str(b.name, 80, "bad_template");
  if (b.title !== undefined) set.title = tplText(b.title, 200);
  if (b.description !== undefined) set.description = tplText(b.description, 20000);
  if (b.fields !== undefined) set.fields = checkFields(b.fields, fail);
  if (Object.keys(set).length) Object.assign(t, set, { updated_at: Date.now() }); told("templates"); return { template: tplOut(t) }; });
on("DELETE", "/api/task-templates/:id", ({ me, p }) => { mayLead(me); const t = tplOf(int(p.id)); t.deleted_at = Date.now(); told("templates"); return { ok: true }; });

on("GET", "/api/dashboard", ({ me }) => {
  const now = Date.now(), d0 = dayStart(now), d1 = d0 + 864e5;
  const brief = t => ({ id: t.id, title: hidden(me, t) ? PRIVATE_TITLE : t.title, status: t.status, priority: t.priority, due_at: t.due_at, created_by_name: nameOf(t.created_by), assignees: assignees(t).map(id => ({ id, name: nameOf(id) })) });
  const mine = db.tasks.filter(t => visible(me, t) && t.status !== "done" && assignees(t).includes(me.id));
  const today = mine.filter(t => t.due_at != null && t.due_at >= now && t.due_at < d1).sort((a, b) => a.due_at - b.due_at);
  const overdue = mine.filter(t => t.due_at != null && t.due_at < now).sort((a, b) => a.due_at - b.due_at);
  const fol = db.tasks.filter(t => visible(me, t) && t.status !== "done" && follow(me, t)).sort((a, b) => (a.due_at == null) - (b.due_at == null) || a.due_at - b.due_at).slice(0, 100);
  const doneToday = db.tasks.filter(t => visible(me, t) && t.done_at >= d0 && assignees(t).includes(me.id)).length;
  let people = [];
  if (me.role === "ceo") people = db.users.filter(u => u.active);
  else if (me.role === "manager" && me.team_id) people = db.users.filter(u => u.active && u.team_id === me.team_id);
  const since = d0 - 29 * 864e5;
  // per-person numbers of the day come from personDay (public/js/buckets.js), like the server: doing = in progress and not overdue
  const team = people.sort((a, b) => a.name.localeCompare(b.name, "fa")).map(u => { const ts = db.tasks.filter(t => !t.deleted_at && assignees(t).includes(u.id)), c = personDay(db, u.id, now).counts;
    return { id: u.id, name: u.name, role: u.role, team_id: u.team_id, last_seen: u.last_seen,
      open: c.overdue + c.doing + c.todo, overdue: c.overdue, doing: c.doing, done_today: c.done_on_time + c.done_late,
      done30: ts.filter(t => t.status === "done" && t.done_at >= since).length,
      late30: ts.filter(t => t.status === "done" && t.done_at >= since && t.due_at != null && t.done_at > t.due_at).length }; });
  const teams = me.role === "ceo" ? db.teams.map(tm => { const rows = team.filter(u => u.team_id === tm.id);
    return { id: tm.id, name: tm.name, people: rows.length, open: rows.reduce((s, u) => s + u.open, 0), overdue: rows.reduce((s, u) => s + u.overdue, 0), done_today: rows.reduce((s, u) => s + u.done_today, 0) }; })
    .sort((a, b) => a.name.localeCompare(b.name, "fa")) : [];
  return { now, day_start: d0,
    counts: { today: today.length, overdue: overdue.length, follow: fol.length, follow_overdue: fol.filter(t => t.due_at != null && t.due_at < now).length, done_today: doneToday, open: mine.length },
    today: today.map(brief), overdue: overdue.map(brief), follow: fol.slice(0, 20).map(brief),
    letters: letterCounts(me), team, teams, scope: me.role === "ceo" ? "all" : me.role === "manager" && me.team_id ? "team" : "none" };
});

// one call, like fetch: { status, data }
export async function handle(path, { method = "GET", body, raw, headers = {} } = {}) {
  load();
  const url = new URL(path, "http://demo"); let hit = null, pathOk = false;
  for (const r of R) { const m = r.re.exec(url.pathname); if (!m) continue; pathOk = true; if (r.method === method) { hit = { r, p: m.groups || {} }; break; } }
  if (!hit) return pathOk ? { status: 405, data: { error: "method" } } : { status: 404, data: { error: "not_found" } };
  const me = meNow();
  if (!me && !hit.r.open) return { status: 401, data: { error: "login" } };
  try {
    tick();
    const out = await hit.r.fn({ me, body: body ?? {}, raw, headers, p: hit.p, q: url.searchParams });
    if (me) me.last_seen = Date.now();
    save(); flush();
    const [status, data] = Array.isArray(out) ? out : [200, out];
    return { status, data };
  } catch (e) {
    db = null; pending = [];   // drop half-done changes (and their events): reload the last saved state, like a rolled-back transaction
    if (e instanceof Fail) return { status: e.status, data: e.data };
    console.error(e); return { status: 500, data: { error: "server" } };
  }
}
