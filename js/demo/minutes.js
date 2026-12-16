// ---- minutes «صورتجلسه»: the same rules as server/minutes.mjs (API-3d.md) ----
import { MAX_FILE, db, emit, fail, int, nameOf, next, on, optStr, readFile, str, user } from "./core.js";
import { canPost, kindOf, mineConv, pushMessage, sys } from "./chat.js";
import { fileHooks, log, notify, visible } from "./tasks.js";
import { dirty } from "./reporting.js";

export const ATTENDANCE = ["present", "absent", "late", "excused"];
const MAX_PEOPLE = 60, MAX_DECISIONS = 50, MAX_FILES = 20;
const signer = p => p.user_id != null && (p.attendance === "present" || p.attendance === "late");
const time = (v, code) => { if (v === null || v === undefined || v === "") return null; const n = Number(v);
  if (!Number.isSafeInteger(n) || n < Date.UTC(2000, 0, 1) || n > Date.UTC(2100, 0, 1)) fail(400, code); return n; };
const activeUser = id => { const u = user(id); return !!u && !!u.active; };

const peopleOf = mid => db.mpeople.filter(p => p.minute_id === mid).sort((a, b) => a.pos - b.pos || a.id - b.id);
const sees = (me, m) => me.role === "ceo" || m.created_by === me.id || db.mpeople.some(p => p.minute_id === m.id && p.user_id === me.id);
const get = (me, id) => { const m = db.minutes.find(x => x.id === id && !x.deleted_at); if (!m || !sees(me, m)) fail(404, "no_minute"); return m; };
const audience = m => [...new Set([m.created_by, ...peopleOf(m.id).map(p => p.user_id).filter(Boolean)])];
const event = (m, me, kind, data = {}) => db.mevents.push({ id: next("mevents"), minute_id: m.id, user_id: me.id, kind, data, at: Date.now() });
const tell = (m, kind, extra = []) => emit([...new Set([...audience(m), ...extra])], "minute", { id: m.id, kind });
const filesOf = mid => db.files.filter(f => f.minute_id === mid).sort((a, b) => a.id - b.id);

function row(m, me) {
  const ps = peopleOf(m.id), mine = ps.find(p => p.user_id === me.id);
  return { id: m.id, title: m.title, place: m.place, held_at: m.held_at, status: m.status, simple: !!m.simple, created_by: m.created_by, created_by_name: nameOf(m.created_by) ?? null,
    conversation_id: m.conversation_id, people_n: ps.length, present_n: ps.filter(signer).length,
    signed_n: ps.filter(p => p.signed_at != null).length, decisions_n: db.mdecisions.filter(d => d.minute_id === m.id).length, files_n: filesOf(m.id).length,
    my_sign: m.status === "final" && mine && signer(mine) ? (mine.signed_at ? "done" : "need") : null, updated_at: m.updated_at };
}
function full(m, me) {
  const mine = peopleOf(m.id).find(p => p.user_id === me.id), writer = m.created_by === me.id;
  return { ...row(m, me), agenda: m.agenda, body: m.body, created_at: m.created_at, finalized_at: m.finalized_at,
    conversation_title: m.conversation_id ? db.convs.find(c => c.id === m.conversation_id)?.title ?? null : null,
    people: peopleOf(m.id).map(p => ({ id: p.id, user_id: p.user_id, name: p.user_id != null ? nameOf(p.user_id) ?? null : p.name, attendance: p.attendance, signed_at: p.signed_at })),
    decisions: db.mdecisions.filter(d => d.minute_id === m.id).sort((a, b) => a.pos - b.pos || a.id - b.id).map(d => ({ id: d.id, text: d.text, assignee_id: d.assignee_id,
      assignee_name: d.assignee_id != null ? nameOf(d.assignee_id) ?? null : null, due_at: d.due_at, task_id: d.task_id, pos: d.pos })),
    files: filesOf(m.id).map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, uploaded_by: f.uploaded_by, created_at: f.created_at, url: f.url })),
    history: db.mevents.filter(e => e.minute_id === m.id).sort((a, b) => b.at - a.at || b.id - a.id).map(e => ({ kind: e.kind, by: e.user_id, by_name: nameOf(e.user_id) ?? null, data: e.data, at: e.at })),
    can: { edit: writer && m.status === "draft", final: writer && m.status === "draft", sign: m.status === "final" && !!mine && signer(mine) && mine.signed_at == null,
      delete: writer || me.role === "ceo" } };
}

const people = v => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > MAX_PEOPLE) fail(400, "bad_people");
  const seen = new Set();
  return v.map(p => {
    if (!p || typeof p !== "object") fail(400, "bad_people");
    const attendance = p.attendance ?? "present"; if (!ATTENDANCE.includes(attendance)) fail(400, "bad_attendance");
    if (p.user_id != null) { const uid = int(p.user_id, "bad_people"); if (seen.has(uid) || !activeUser(uid)) fail(400, "bad_people"); seen.add(uid); return { user_id: uid, name: "", attendance }; }
    return { user_id: null, name: str(p.name, 100, "bad_people"), attendance };
  });
};
const decisions = (v, me) => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > MAX_DECISIONS) fail(400, "bad_decision");
  return v.map(d => {
    if (!d || typeof d !== "object") fail(400, "bad_decision");
    const assignee_id = d.assignee_id != null ? int(d.assignee_id, "bad_decision") : null;
    if (assignee_id != null && !activeUser(assignee_id)) fail(400, "bad_decision");
    let task_id = null;   // a task already made from it: kept on save, only a task I can see
    if (d.task_id != null) { task_id = int(d.task_id, "bad_decision"); if (!visible(me, db.tasks.find(t => t.id === task_id))) fail(400, "bad_decision"); }
    return { text: str(d.text, 500, "bad_decision"), assignee_id, due_at: time(d.due_at, "bad_decision"), task_id };
  });
};
const fields = (b, base = {}) => ({
  title: b.title !== undefined ? str(b.title, 200, "bad_title") : base.title,
  place: b.place !== undefined ? optStr(b.place, 200, "bad_place") : base.place ?? "",
  held_at: b.held_at !== undefined ? time(b.held_at, "bad_time") : base.held_at ?? null,
  agenda: b.agenda !== undefined ? optStr(b.agenda, 5000, "bad_agenda") : base.agenda ?? "",
  body: b.body !== undefined ? optStr(b.body, 20000, "bad_body") : base.body ?? "",
  simple: b.simple !== undefined ? (typeof b.simple === "boolean" ? (b.simple ? 1 : 0) : fail(400, "bad_body")) : base.simple ?? 0,
});
export const putPeople = (mid, ps) => { db.mpeople = db.mpeople.filter(p => p.minute_id !== mid);
  ps.forEach((p, i) => db.mpeople.push({ id: next("mpeople"), minute_id: mid, user_id: p.user_id, name: p.name, attendance: p.attendance, signed_at: p.signed_at ?? null, pos: i })); };
export const putDecisions = (mid, ds) => { db.mdecisions = db.mdecisions.filter(d => d.minute_id !== mid);
  ds.forEach((d, i) => db.mdecisions.push({ id: next("mdecisions"), minute_id: mid, text: d.text, assignee_id: d.assignee_id, due_at: d.due_at, task_id: d.task_id ?? null, pos: i })); };

// final: one task per decision with an assignee (also used by the busy seed)
export function finalize(m, me, now = Date.now()) {
  const made = [];
  for (const d of db.mdecisions.filter(x => x.minute_id === m.id && x.assignee_id != null && x.task_id == null).sort((a, b) => a.pos - b.pos || a.id - b.id)) {
    const title = d.text.slice(0, 200), t = { id: next("tasks"), title, description: `از صورتجلسه «${m.title}»`, status: "todo", priority: "normal", progress: 0, due_at: d.due_at, remind_at: null, reminded: 0,
      created_by: m.created_by, created_at: now, updated_at: now, done_at: null, deleted_at: null, category_id: null, weight: 1, private: 0, repeat: null, repeat_of: null,
      remind_every: null, remind_lead: null, template_id: null, fields: {}, project_id: null, list_id: null, pos: null, start_at: null, from_message_id: null, minute_id: m.id };
    db.tasks.push(t); db.assignees.push({ task_id: t.id, user_id: d.assignee_id, seen_at: null }); d.task_id = t.id;
    log(t, me, "created", { title, assignees: [d.assignee_id], minute: m.id }); notify([d.assignee_id], t, "assigned", `${me.name}: ${title}`, me.id); dirty([d.assignee_id]);
    made.push(t.id);
  }
  Object.assign(m, { status: "final", finalized_at: now, updated_at: now });
  event(m, me, "final", { tasks: made.length });
  const to = [...new Set(peopleOf(m.id).filter(p => signer(p) && p.user_id !== me.id).map(p => p.user_id))];
  for (const u of to) db.notes.push({ id: next("notes"), user_id: u, task_id: null, minute_id: m.id, kind: "minute", text: `${me.name}: لطفاً صورتجلسه «${m.title}» را امضا کنید`, at: now, read_at: null });
  emit(to, "note", { minute_id: m.id, kind: "minute" });
  return made;
}

async function upload(me, raw, headers) {
  const type = String(headers["Content-Type"] || raw?.type || "").split(";")[0].trim().toLowerCase();
  if (!/^(image\/(jpeg|png|gif|webp)|application\/pdf|text\/plain)$/.test(type)) fail(415, "bad_type");
  let name; try { name = decodeURIComponent(String(headers["X-File-Name"] || "")); } catch { fail(400, "bad_name"); }
  name = name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 150); if (!name) fail(400, "bad_name");
  if (!raw?.size) fail(400, "empty"); if (raw.size > MAX_FILE) fail(413, "too_large");
  return { name, type, size: raw.size, url: await readFile(raw) };
}
export { upload };

export function routes() {
  const prev = fileHooks.del;
  fileHooks.del = (me, f) => {
    if (f.minute_id == null) return prev(me, f);
    const m = db.minutes.find(x => x.id === f.minute_id && !x.deleted_at); if (!m || !sees(me, m)) fail(404, "no_file");
    if (m.created_by !== me.id) fail(403, "not_allowed"); if (m.status !== "draft") fail(409, "final");
    db.files = db.files.filter(x => x !== f); event(m, me, "file_remove", { name: f.name }); m.updated_at = Date.now(); tell(m, "file"); return { ok: true };
  };

  on("GET", "/api/minutes", ({ me, q: Q }) => {
    const view = Q.get("view") || "all", q = (Q.get("q") || "").trim().slice(0, 100);
    if (!["all", "mine", "sign"].includes(view)) fail(400, "bad_view");
    let list = db.minutes.filter(m => !m.deleted_at && sees(me, m)).sort((a, b) => (b.held_at ?? b.created_at) - (a.held_at ?? a.created_at) || b.id - a.id).map(m => row(m, me));
    if (view === "mine") list = list.filter(m => m.created_by === me.id);
    if (view === "sign") list = list.filter(m => m.my_sign === "need");
    if (q) list = list.filter(m => m.title.includes(q) || m.place.includes(q));
    return { minutes: list };
  });

  on("POST", "/api/minutes", ({ me, body: b }) => {
    const f = fields(b); if (f.title === undefined) fail(400, "bad_title");
    let room = null;
    if (b.conversation_id != null) { room = mineConv(me, int(b.conversation_id, "bad_room")); if (kindOf(room) === "help" || !canPost(me, room)) fail(400, "bad_room"); }
    const ps = people(b.people) ?? (room ? db.members.filter(x => x.conversation_id === room.id).map(x => user(x.user_id)).filter(u => u?.active).map(u => ({ user_id: u.id, name: "", attendance: "present" })) : []);
    const ds = decisions(b.decisions, me) ?? [];
    const now = Date.now(), m = { id: next("minutes"), ...f, conversation_id: room?.id ?? null, status: "draft", created_by: me.id, created_at: now, updated_at: now, finalized_at: null, deleted_at: null };
    db.minutes.push(m); putPeople(m.id, ps); putDecisions(m.id, ds); event(m, me, "created", { title: f.title });
    if (room) pushMessage(room.id, "message", sys(room, `صورتجلسه «${f.title}» ساخته شد`));
    tell(m, "created");
    return [201, { minute: full(m, me) }];
  });

  on("GET", "/api/minutes/:id", ({ me, p }) => ({ minute: full(get(me, int(p.id, "no_minute")), me) }));

  on("PATCH", "/api/minutes/:id", ({ me, body: b, p }) => {
    const m = get(me, int(p.id, "no_minute"));
    if (m.created_by !== me.id) fail(403, "not_allowed");
    if (m.status !== "draft") fail(409, "final");
    const f = fields(b, m), ps = people(b.people), ds = decisions(b.decisions, me), before = audience(m);
    Object.assign(m, f, { updated_at: Date.now() });
    if (ps) putPeople(m.id, ps); if (ds) putDecisions(m.id, ds);
    event(m, me, "edited", { fields: Object.keys(b).filter(k => ["title", "place", "held_at", "agenda", "body", "simple", "people", "decisions"].includes(k)) });
    tell(m, "edited", before);
    return { minute: full(m, me) };
  });

  on("POST", "/api/minutes/:id/final", ({ me, p }) => {
    const m = get(me, int(p.id, "no_minute"));
    if (m.created_by !== me.id) fail(403, "not_allowed");
    if (m.status !== "draft") fail(409, "final");
    if (!peopleOf(m.id).some(x => x.user_id != null)) fail(400, "no_people");
    const made = finalize(m, me);
    tell(m, "final");
    return { minute: full(m, me), tasks: made };
  });

  on("POST", "/api/minutes/:id/sign", ({ me, p }) => {
    const m = get(me, int(p.id, "no_minute"));
    if (m.status !== "final") fail(409, "not_final");
    const x = peopleOf(m.id).find(y => y.user_id === me.id); if (!x || !signer(x)) fail(403, "not_attendee");
    if (x.signed_at != null) fail(409, "already_signed");
    x.signed_at = Date.now(); event(m, me, "signed"); m.updated_at = Date.now();
    tell(m, "signed");
    return { minute: full(m, me) };
  });

  on("POST", "/api/minutes/:id/files", async ({ me, raw, headers, p }) => {
    const m = get(me, int(p.id, "no_minute"));
    if (m.created_by !== me.id) fail(403, "not_allowed"); if (m.status !== "draft") fail(409, "final");
    if (filesOf(m.id).length >= MAX_FILES) fail(400, "too_many");
    const up = await upload(me, raw, headers);
    db.files.push({ id: next("files"), task_id: null, minute_id: m.id, ...up, uploaded_by: me.id, created_at: Date.now() });
    event(m, me, "file", { name: up.name }); m.updated_at = Date.now();
    tell(m, "file");
    return [201, { minute: full(m, me) }];
  });

  on("DELETE", "/api/minutes/:id", ({ me, p }) => {
    const m = get(me, int(p.id, "no_minute"));
    if (m.created_by !== me.id && me.role !== "ceo") fail(403, "not_allowed");
    const to = audience(m); m.deleted_at = Date.now();
    emit(to, "minute", { id: m.id, kind: "deleted" });
    return { ok: true };
  });
}
