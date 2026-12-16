import { MAX_FILE, db, emit, fail, flush, int, load, nameOf, next, on, optStr, readFile, save, str, user } from "./core.js";
import { searchCopy, searchWords } from "../fa.js";
import { PRIVATE_TITLE } from "../taskrules.js";
import { visible as taskVisible, assignees as taskPeople, log as taskLog, task as taskOf } from "./tasks.js";
import { pollView, routes as pollRoutes } from "./polls.js";
import { helpRoom } from "./welcome.js";

// ---- chat: the same rules as server/chat.mjs (members only, groups by CEO/manager, team groups, «اطلاعیه‌ها» CEO only) ----
// 3c (API-3c.md): channels, the help room, admins, reply previews, pins, forward, mentions, search, polls (./polls.js), task cards per viewer
const MAX_GROUP = 50, EDIT_WINDOW = 24 * 3600e3, MAX_PINS = 10, MAX_MENTIONS = 20, MAX_TARGETS = 10, PAGE = 30;
export const kindOf = c => c.kind === "group" && c.system === "help" ? "help" : c.kind === "group" && c.channel ? "channel" : c.kind;
// at most 20 chat writes in 10 s per person (in memory, like the server)
const recent = new Map();
export const throttle = me => { const now = Date.now(), list = (recent.get(me.id) || []).filter(t => now - t < 10e3);
  if (list.length >= 20) fail(429, "too_fast"); list.push(now); recent.set(me.id, list); };
// B-36: a demoted manager / CEO hands the groups they made to the CEO (as on the server)
export function handOver(uid) {
  const ceo = db.users.filter(u => u.role === "ceo" && u.active && u.id !== uid).sort((a, b) => a.is_owner - b.is_owner || a.id - b.id)[0]?.id;   // the real CEO before an owner who is also a CEO
  for (const c of db.convs.filter(c => c.kind === "group" && !c.system && c.created_by === uid)) {
    const mm = memberOf(uid, c.id); if (mm?.role !== "admin") continue; mm.role = "member";
    if (ceo) { const cm = memberOf(ceo, c.id); if (cm) cm.role = "admin"; else db.members.push({ conversation_id: c.id, user_id: ceo, role: "admin", source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 }); }
    else { const rest = db.members.filter(x => x.conversation_id === c.id && x.user_id !== uid); if (rest.length && !rest.some(x => x.role === "admin")) rest.sort((a, b) => a.joined_at - b.joined_at || a.user_id - b.user_id)[0].role = "admin"; }
    live(c.id, { type: "conversation" });
  }
}
// team groups and «اطلاعیه‌ها» follow teams and accounts (like syncChat on the server)
export function syncChat() {
  const now = Date.now();
  for (const t of db.teams) { const c = db.convs.find(x => x.kind === "team" && x.team_id === t.id);
    if (c) c.title = t.name; else db.convs.push({ id: next("convs"), kind: "team", title: t.name, team_id: t.id, direct_key: null, created_by: null, created_at: now, last_message_id: 0, last_message_at: null }); }
  const want = new Set();
  for (const u of db.users.filter(u => u.active)) for (const c of db.convs) if ((c.kind === "team" && c.team_id === u.team_id) || c.kind === "announce") want.add(c.id + ":" + u.id);
  const synced = c => c && (c.kind === "team" || c.kind === "announce");
  db.members = db.members.filter(m => m.source !== "team" || !synced(convOf(m.conversation_id)) || want.has(m.conversation_id + ":" + m.user_id));
  for (const k of want) { const [cid, uid] = k.split(":").map(Number); if (!memberOf(uid, cid)) { db.members.push({ conversation_id: cid, user_id: uid, role: "member", source: "team", joined_at: now, last_read_id: 0, last_read_at: null, muted: 0 });
    const c = convOf(cid); if (c.kind === "team") sys(c, `${nameOf(uid)} به گروه پیوست`); } }   // 3c
}
export const convOf = id => db.convs.find(c => c.id === id);
export const memberOf = (uid, cid) => db.members.find(m => m.conversation_id === cid && m.user_id === uid);
export const mineConv = (me, cid) => { const c = convOf(cid); if (!c || !memberOf(me.id, cid)) fail(404, "no_conversation"); return c; };
const memberIdsOf = cid => db.members.filter(m => m.conversation_id === cid).map(m => m.user_id);
export const chatAdmin = (me, c) => { const k = kindOf(c);
  return k === "group" || k === "channel" ? memberOf(me.id, c.id)?.role === "admin"
    : k === "team" ? me.role === "ceo" || (me.role === "manager" && me.team_id === c.team_id) : k === "announce" ? me.role === "ceo" : false; };
export const canPost = (me, c) => { const k = kindOf(c); return k === "help" ? false : k === "announce" ? me.role === "ceo" : k === "channel" ? chatAdmin(me, c) : true; };
const postOrFail = (me, c) => { const k = kindOf(c); if (k === "help") fail(400, "help_room"); if (!canPost(me, c)) fail(403, k === "announce" ? "announce_ceo_only" : "not_allowed"); };
const canPin = (me, c) => { const k = kindOf(c); return k === "help" ? false : k === "direct" ? true : chatAdmin(me, c); };
export const canPoll = (me, c) => !["direct", "help"].includes(kindOf(c)) && canPost(me, c);
const roomWord = c => kindOf(c) === "channel" ? "کانال" : "گروه";

export const live = (cid, data, extra = []) => emit([...memberIdsOf(cid), ...extra], "chat", { conversation_id: cid, ...data });
const fileOf = mid => db.files.find(f => f.message_id === mid);
const msgOf = id => db.messages.find(x => x.id === id);
// a task card per viewer (ADR-026 §4)
function taskCard(tid, me) {
  const t = me && db.tasks.find(x => x.id === tid);
  if (!t || !taskVisible(me, t)) return { id: tid, gone: true };
  const who = taskPeople(t).slice().sort((a, b) => a - b).map(id => ({ id, name: nameOf(id) }));
  const h = !!t.private && t.created_by !== me.id && !who.some(a => a.id === me.id);
  return { id: t.id, title: h ? PRIVATE_TITLE : t.title, status: t.status, due_at: t.due_at, progress: t.progress, assignees: who, hidden_title: h };
}
export const messageRow = (m, me = null) => { const f = fileOf(m.id), dead = !!m.deleted_at, r = m.reply_to ? msgOf(m.reply_to) : null;
  return { id: m.id, conversation_id: m.conversation_id, user_id: m.user_id, user_name: m.user_id ? nameOf(m.user_id) : null, kind: m.kind,
    body: dead ? "" : m.body, reply_to: m.reply_to, created_at: m.created_at, edited_at: m.edited_at, deleted: dead,
    file: f && !dead ? { id: f.id, name: f.name, type: f.type, size: f.size, url: f.url } : null,
    reply: r ? { id: r.id, user_name: r.user_id ? nameOf(r.user_id) : null, body: r.deleted_at ? "" : r.body.slice(0, 120), kind: r.kind, deleted: !!r.deleted_at } : null,
    forward: m.forward_name != null ? { from_name: m.forward_name } : null,
    pinned_at: m.pinned_at ?? null, pinned_by_name: m.pinned_by ? nameOf(m.pinned_by) ?? null : null,
    mentions: db.mentions.filter(x => x.message_id === m.id).map(x => x.user_id).sort((a, b) => a - b).map(id => ({ id, name: nameOf(id) })),
    poll: m.poll_id && !dead ? pollView(m.poll_id, me) : null,
    task: m.task_id && !dead ? taskCard(m.task_id, me) : null }; };
export function addMessage(c, uid, kind, body, replyTo = null, extra = {}) {
  const now = Date.now(), m = { id: next("messages"), conversation_id: c.id, user_id: uid, kind, body, reply_to: replyTo, created_at: now, edited_at: null, deleted_at: null,
    poll_id: null, task_id: null, forward_of: null, forward_name: null, pinned_at: null, pinned_by: null, ...extra };
  db.messages.push(m); c.last_message_id = m.id; c.last_message_at = now;
  const mm = uid && memberOf(uid, c.id); if (mm) { mm.last_read_id = m.id; mm.last_read_at = now; }
  return m;
}
export const sys = (c, text) => addMessage(c, null, "system", text);
// a message event: one row for all, or (a poll or a task card) one per member
export function pushMessage(cid, type, m, extra = []) {
  if (!m.poll_id && !m.task_id) return live(cid, { type, message: messageRow(m) }, extra);
  for (const uid of memberIdsOf(cid)) emit([uid], "chat", { conversation_id: cid, type, message: messageRow(m, user(uid)) });
}
const pinsOf = cid => db.messages.filter(x => x.conversation_id === cid && x.pinned_at && !x.deleted_at);
function summary(me, c) {
  const m = memberOf(me.id, c.id), k = kindOf(c), others = db.members.filter(x => x.conversation_id === c.id && x.user_id !== me.id).map(x => user(x.user_id)).filter(Boolean)
    .map(u => ({ id: u.id, name: u.name, last_seen: u.last_seen }));
  const last = c.last_message_id ? msgOf(c.last_message_id) : null;
  const unread = db.messages.filter(x => x.conversation_id === c.id && x.id > m.last_read_id && x.kind !== "system" && !x.deleted_at && x.user_id !== me.id && x.user_id != null).length;
  const admin = chatAdmin(me, c);
  return { id: c.id, kind: k, team_id: c.team_id, title: c.kind === "direct" ? (others[0]?.name ?? "—") : c.title, with: c.kind === "direct" ? others[0] ?? null : null,
    members: others.length + 1, last: last ? messageRow(last, me) : null, last_message_at: c.last_message_at, unread, muted: !!m.muted,
    project_id: c.project_id ?? null, open: !!c.open, about: c.about ?? "", pins: pinsOf(c.id).length,
    can: { post: canPost(me, c), admin: admin && !c.project_id, leave: (k === "group" || k === "channel") && !c.project_id,
      pin: canPin(me, c), poll: canPoll(me, c), manage: admin && (k === "group" || k === "channel") && !c.project_id } };
}
const chatUsers = ids => { if (!Array.isArray(ids) || ids.length > MAX_GROUP) fail(400, "bad_members");
  const out = [...new Set(ids.map(x => int(x, "bad_members")))]; for (const id of out) if (!user(id)?.active) fail(400, "bad_members"); return out; };
const targets = (me, to) => { if (!Array.isArray(to) || !to.length || to.length > MAX_TARGETS) fail(400, "bad_to");
  const cs = [...new Set(to.map(x => int(x, "bad_to")))].map(id => mineConv(me, id)); for (const c of cs) if (!canPost(me, c)) fail(403, "not_allowed"); return cs; };
const roomRef = (me, c) => ({ id: c.id, title: c.kind === "direct" ? (nameOf(memberIdsOf(c.id).find(u => u !== me.id)) ?? "—") : c.title, kind: kindOf(c) });
const join = (c, uid, role = "member", source = "manual") => db.members.push({ conversation_id: c.id, user_id: uid, role, source, joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 });
function makeRoom(me, { title, channel = 0, open = 0, about = "", people }) {
  const c = { id: next("convs"), kind: "group", title, team_id: null, direct_key: null, created_by: me.id, created_at: Date.now(), last_message_id: 0, last_message_at: null, channel, open, about, system: null };
  db.convs.push(c); join(c, me.id, "admin"); for (const u of people) join(c, u);
  sys(c, channel ? `${me.name} کانال «${title}» را ساخت` : `${me.name} گروه «${title}» را ساخت`); return c;
}
const setAdminIfNone = cid => { const rest = db.members.filter(x => x.conversation_id === cid);
  if (rest.length && !rest.some(x => x.role === "admin")) rest.sort((a, b) => a.joined_at - b.joined_at || a.user_id - b.user_id)[0].role = "admin"; };
const mentionIds = (c, v) => { if (v == null) return [];
  if (!Array.isArray(v) || v.length > MAX_MENTIONS) fail(400, "bad_mention");
  const ids = [...new Set(v.map(x => int(x, "bad_mention")))]; for (const u of ids) if (!memberOf(u, c.id)) fail(400, "bad_mention"); return ids; };
function mention(me, c, mid, ids) {
  for (const u of ids) if (!db.mentions.some(x => x.message_id === mid && x.user_id === u)) db.mentions.push({ message_id: mid, user_id: u });
  const to = ids.filter(u => u !== me.id), where = c.kind === "direct" ? me.name : c.title;
  for (const u of to) db.notes.push({ id: next("notes"), user_id: u, task_id: null, letter_id: null, report_day: null, kind: "mention", text: `«${me.name}» شما را در «${where}» نام برد`, at: Date.now(), read_at: null, conversation_id: c.id, message_id: mid });
  if (to.length) emit(to, "note", { kind: "mention", conversation_id: c.id, message_id: mid });
}

// 3c tasks ↔ chat, used by ./tasks.js
export const fromMessage = {
  check: (me, v) => { const m = msgOf(int(v, "bad_message")); if (!m || m.kind === "system" || m.deleted_at || !memberOf(me.id, m.conversation_id)) fail(400, "bad_message"); return m.id; },
  card: (me, mid, taskId) => { const m = msgOf(mid), c = convOf(m.conversation_id); if (!memberOf(me.id, c.id) || !canPost(me, c)) return;
    pushMessage(c.id, "message", addMessage(c, me.id, "text", "", m.id, { task_id: taskId })); },
  link: (me, mid) => { const m = mid ? msgOf(mid) : null; return m && memberOf(me.id, m.conversation_id) ? { conversation_id: m.conversation_id, message_id: m.id } : null; },
};

// the demo's scripted colleague: in a direct chat the other person reads your message, then answers (browser only)
const REPLIES = ["دریافت شد، رسیدگی می‌کنم.", "باشه، تا آخر وقت خبر می‌دهم.", "ممنون، دیدم."];
function colleague(me, c) {
  if (c.kind !== "direct" || typeof window === "undefined") return;
  const other = memberIdsOf(c.id).find(u => u !== me.id); if (!other) return;
  const act = (ms, fn) => setTimeout(() => { load(); const cc = convOf(c.id); if (!cc) return; fn(cc); save(); flush(); }, ms);
  act(1500, cc => { const m = memberOf(other, cc.id); if (!m) return; m.last_read_id = cc.last_message_id; m.last_read_at = Date.now(); live(cc.id, { type: "read", user_id: other, up_to: cc.last_message_id }); });
  act(3500, cc => { const m = messageRow(addMessage(cc, other, "text", REPLIES[cc.last_message_id % REPLIES.length])); live(cc.id, { type: "message", message: m }); });
}

export function routes() {
  on("GET", "/api/chat/conversations", ({ me }) => {
    const list = db.convs.filter(c => memberOf(me.id, c.id)).sort((a, b) => (b.last_message_at ?? b.created_at) - (a.last_message_at ?? a.created_at) || b.id - a.id).map(c => summary(me, c));
    return { conversations: list, unread: list.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) };
  });
  on("POST", "/api/chat/help", ({ me }) => ({ conversation: summary(me, helpRoom(db, me.id)) }));
  on("POST", "/api/chat/direct", ({ me, body }) => {
    const other = int(body.user_id, "bad_user"); if (other === me.id || !user(other)?.active) fail(400, "bad_user");
    const key = [me.id, other].sort((a, b) => a - b).join(":");
    let c = db.convs.find(x => x.direct_key === key);
    if (c) return { conversation: summary(me, c) };
    c = { id: next("convs"), kind: "direct", title: null, team_id: null, direct_key: key, created_by: me.id, created_at: Date.now(), last_message_id: 0, last_message_at: null, channel: 0, open: 0, about: "", system: null };
    db.convs.push(c);
    for (const u of [me.id, other]) join(c, u);
    return [201, { conversation: summary(me, c) }];
  });
  on("POST", "/api/chat/groups", ({ me, body }) => {
    throttle(me);
    if (me.role !== "ceo" && me.role !== "manager") fail(403, "not_allowed");
    const title = str(body.title, 80, "bad_title"), people = chatUsers(body.members ?? []).filter(u => u !== me.id);
    if (people.length + 1 > MAX_GROUP) fail(400, "bad_members");
    const c = makeRoom(me, { title, people }); live(c.id, { type: "conversation" });
    return [201, { conversation: summary(me, c) }];
  });
  on("POST", "/api/chat/channels", ({ me, body }) => {
    throttle(me);
    if (me.role !== "ceo" && me.role !== "manager") fail(403, "not_allowed");
    const title = str(body.title, 80, "bad_title"), about = optStr(body.about, 500, "bad_about");
    if (body.open !== undefined && typeof body.open !== "boolean") fail(400, "bad_open");
    const people = chatUsers(body.members ?? []).filter(u => u !== me.id);
    if (people.length + 1 > MAX_GROUP) fail(400, "bad_members");
    const c = makeRoom(me, { title, channel: 1, open: body.open === false ? 0 : 1, about, people }); live(c.id, { type: "conversation" });
    return [201, { conversation: summary(me, c) }];
  });
  on("GET", "/api/chat/channels", ({ me }) => ({ channels: db.convs.filter(c => c.kind === "group" && c.channel && (c.open || memberOf(me.id, c.id)))
    .sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id - b.id))
    .map(c => ({ id: c.id, title: c.title, about: c.about ?? "", members: memberIdsOf(c.id).length, joined: !!memberOf(me.id, c.id) })) }));
  on("POST", "/api/chat/conversations/:id/join", ({ me, p }) => {
    const c = convOf(int(p.id)); if (!c || kindOf(c) !== "channel" || !c.open) fail(404, "no_conversation");
    throttle(me);
    if (!memberOf(me.id, c.id)) { join(c, me.id); setAdminIfNone(c.id); sys(c, `${me.name} به کانال پیوست`); live(c.id, { type: "conversation" }); }
    return { conversation: summary(me, c) };
  });
  on("PATCH", "/api/chat/conversations/:id", ({ me, body, p }) => {
    throttle(me); const c = mineConv(me, int(p.id)), k = kindOf(c), set = {};
    if (body.title !== undefined || (body.about === undefined && body.open === undefined)) set.title = str(body.title, 80, "bad_title");
    if (body.about !== undefined) set.about = optStr(body.about, 500, "bad_about");
    if (body.open !== undefined) { if (typeof body.open !== "boolean") fail(400, "bad_open"); set.open = body.open ? 1 : 0; }
    if (c.project_id) fail(400, "project_group");
    if (k === "help") fail(400, "help_room");
    if (("about" in set || "open" in set) && k !== "channel") fail(400, "bad_kind");
    if ((k !== "group" && k !== "channel") || !chatAdmin(me, c)) fail(403, "not_allowed");
    const old = { ...c }; Object.assign(c, set);
    if (set.title !== undefined && set.title !== old.title) sys(c, `${me.name} نام ${roomWord(c)} را «${set.title}» کرد`);
    if (set.about !== undefined && set.about !== (old.about ?? "")) sys(c, `${me.name} توضیح کانال را تغییر داد`);
    if (set.open !== undefined && set.open !== (old.open ?? 0)) sys(c, set.open ? `${me.name} کانال را باز کرد (همه می‌توانند بپیوندند)` : `${me.name} کانال را بست (فقط با افزودن)`);
    live(c.id, { type: "conversation" });
    return { conversation: summary(me, c) };
  });
  on("POST", "/api/chat/conversations/:id/members", ({ me, body, p }) => {
    throttle(me); const c = mineConv(me, int(p.id));
    if (kindOf(c) === "help") fail(400, "help_room");
    if (!["group", "team"].includes(c.kind)) fail(400, "bad_kind");
    if (c.project_id) fail(400, "project_group");
    if (!chatAdmin(me, c)) fail(403, "not_allowed");
    const add = chatUsers(body.add ?? []), remove = (Array.isArray(body.remove) ? body.remove : []).map(x => int(x, "bad_members")), removed = [];
    for (const u of add) if (!memberOf(u, c.id)) { join(c, u); sys(c, `${me.name}، ${nameOf(u)} را به گفتگو افزود`); }
    if (db.members.filter(m => m.conversation_id === c.id && m.source === "manual").length > MAX_GROUP) fail(400, "bad_members");   // team members don't count
    for (const u of remove) { const m = memberOf(u, c.id); if (!m) continue;
      if (c.kind === "team" && m.source === "team") fail(400, "team_member"); if (u === me.id) fail(400, "use_leave");
      db.members = db.members.filter(x => x !== m); sys(c, `${me.name}، ${nameOf(u)} را از گفتگو برداشت`); removed.push(u); }
    if (c.kind === "group") setAdminIfNone(c.id);
    live(c.id, { type: "conversation" }); if (removed.length) emit(removed, "chat", { conversation_id: c.id, type: "removed" });
    return { conversation: summary(me, c) };
  });
  on("PATCH", "/api/chat/conversations/:id/members/:uid", ({ me, body, p }) => {
    throttle(me); const uid = int(p.uid, "no_member"), c = mineConv(me, int(p.id)), k = kindOf(c);
    if (k !== "group" && k !== "channel") fail(400, "bad_kind");
    if (c.project_id) fail(400, "project_group");
    if (!chatAdmin(me, c)) fail(403, "not_allowed");
    if (!["admin", "member"].includes(body.role)) fail(400, "bad_role");
    const m = memberOf(uid, c.id) || fail(404, "no_member");
    if (m.role !== body.role) {
      if (body.role === "member" && db.members.filter(x => x.conversation_id === c.id && x.role === "admin").length <= 1) fail(400, "need_admin");
      m.role = body.role;
      sys(c, body.role === "admin" ? `${me.name}، ${nameOf(uid)} را مدیر ${roomWord(c)} کرد` : `${me.name}، ${nameOf(uid)} را از مدیری ${roomWord(c)} برداشت`);
      live(c.id, { type: "conversation" });
    }
    return { conversation: summary(me, c) };
  });
  on("GET", "/api/chat/conversations/:id/members", ({ me, p }) => {
    const c = mineConv(me, int(p.id)), k = kindOf(c);
    const rows = db.members.filter(m => m.conversation_id === c.id).map(m => ({ m, u: user(m.user_id) })).filter(x => x.u);
    const adminOf = x => k === "group" || k === "channel" ? x.m.role === "admin" : chatAdmin(x.u, c);
    rows.sort((a, b) => (b.m.role === "admin") - (a.m.role === "admin") || (a.u.name < b.u.name ? -1 : a.u.name > b.u.name ? 1 : a.u.id - b.u.id));
    return { members: rows.map(x => ({ id: x.u.id, name: x.u.name, admin: adminOf(x), team: x.m.source === "team" })) };
  });
  on("POST", "/api/chat/conversations/:id/leave", ({ me, p }) => {
    const c = mineConv(me, int(p.id)); if (kindOf(c) === "help") fail(400, "help_room"); if (c.kind !== "group") fail(400, "bad_kind");
    if (c.project_id) fail(400, "project_group");
    db.members = db.members.filter(x => !(x.conversation_id === c.id && x.user_id === me.id));
    setAdminIfNone(c.id);
    sys(c, `${me.name} از گفتگو بیرون رفت`);
    live(c.id, { type: "conversation" }); emit([me.id], "chat", { conversation_id: c.id, type: "removed" });
    return { ok: true };
  });
  on("GET", "/api/chat/conversations/:id/messages", ({ me, p, q }) => {
    const c = mineConv(me, int(p.id)), limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 50));
    const all = db.messages.filter(m => m.conversation_id === c.id).sort((a, b) => a.id - b.id);
    let rows, more;
    if (q.get("around")) { const a = int(q.get("around"), "no_message"), i = all.findIndex(m => m.id === a); if (i < 0) fail(404, "no_message");
      const older = all.slice(Math.max(0, i - 25), i); rows = [...older, all[i], ...all.slice(i + 1, i + 25)]; more = older.length === 25; }
    else { if (q.get("after")) { const a = int(q.get("after")); rows = all.filter(m => m.id > a).slice(0, limit); }
      else { const b = q.get("before") ? int(q.get("before")) : Infinity; rows = all.filter(m => m.id < b).slice(-limit); }
      more = rows.length === limit; }
    const reads = db.members.filter(m => m.conversation_id === c.id).map(m => ({ user_id: m.user_id, name: nameOf(m.user_id), last_read_id: m.last_read_id, last_read_at: m.last_read_at, role: m.role }));
    const pins = pinsOf(c.id).sort((a, b) => b.pinned_at - a.pinned_at || b.id - a.id).slice(0, MAX_PINS);
    return { conversation: summary(me, c), messages: rows.map(m => messageRow(m, me)), reads, more, pins: pins.map(m => messageRow(m, me)) };
  });
  on("POST", "/api/chat/conversations/:id/messages", ({ me, body, p }) => {
    const c = mineConv(me, int(p.id)); postOrFail(me, c);
    const text = str(body.body, 5000, "bad_message");
    let replyTo = null; if (body.reply_to != null) { replyTo = int(body.reply_to, "bad_reply"); if (!db.messages.some(m => m.id === replyTo && m.conversation_id === c.id)) fail(400, "bad_reply"); }
    const ment = mentionIds(c, body.mentions); throttle(me);
    const m = addMessage(c, me.id, "text", text, replyTo); mention(me, c, m.id, ment);
    pushMessage(c.id, "message", m); colleague(me, c);
    return [201, { message: messageRow(m, me) }];
  });
  on("POST", "/api/chat/conversations/:id/files", async ({ me, raw, headers, p }) => {
    const c = mineConv(me, int(p.id)); postOrFail(me, c);
    const type = String(headers["Content-Type"] || raw?.type || "").split(";")[0].trim().toLowerCase();
    if (!/^(image\/(jpeg|png|gif|webp)|application\/pdf|text\/plain)$/.test(type)) fail(415, "bad_type");
    let name; try { name = decodeURIComponent(String(headers["X-File-Name"] || "")); } catch { fail(400, "bad_name"); }
    name = name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, 150); if (!name) fail(400, "bad_name");
    if (!raw?.size) fail(400, "empty"); if (raw.size > MAX_FILE) fail(413, "too_large");
    throttle(me);
    const url = await readFile(raw);
    const msg = addMessage(c, me.id, "file", name);
    db.files.push({ id: next("files"), task_id: null, message_id: msg.id, name, type, size: raw.size, url, uploaded_by: me.id, created_at: Date.now() });
    pushMessage(c.id, "message", msg);
    return [201, { message: messageRow(msg, me) }];
  });
  on("PATCH", "/api/chat/messages/:id", ({ me, body, p }) => {
    throttle(me); const m = msgOf(int(p.id)) || fail(404, "no_message"); mineConv(me, m.conversation_id);
    if (m.user_id !== me.id || m.kind !== "text" || m.deleted_at || m.poll_id || m.forward_of != null || m.forward_name != null) fail(403, "not_allowed");   // a forwarded copy keeps its quote as sent
    if (Date.now() - m.created_at > EDIT_WINDOW) fail(403, "edit_too_late");
    m.body = str(body.body, 5000, "bad_message"); m.edited_at = Date.now();
    pushMessage(m.conversation_id, "edit", m); return { message: messageRow(m, me) };
  });
  on("DELETE", "/api/chat/messages/:id", ({ me, p }) => {
    const m = msgOf(int(p.id)) || fail(404, "no_message"), c = mineConv(me, m.conversation_id);
    if (m.kind === "system" || m.deleted_at) fail(400, "not_allowed");
    if (m.user_id !== me.id && !chatAdmin(me, c)) fail(403, "not_allowed");
    m.deleted_at = Date.now(); m.body = ""; m.pinned_at = null; m.pinned_by = null; db.files = db.files.filter(f => f.message_id !== m.id);
    if (m.poll_id) { const pl = db.polls.find(x => x.id === m.poll_id); if (pl && pl.closed_at == null) { pl.closed_at = Date.now(); pl.closed_by = me.id; } }
    live(m.conversation_id, { type: "delete", message: messageRow(m) }); return { message: messageRow(m, me) };
  });
  on("POST", "/api/chat/messages/:id/pin", ({ me, p }) => {
    const m = msgOf(int(p.id)) || fail(404, "no_message"), c = mineConv(me, m.conversation_id);
    if (kindOf(c) === "help") fail(400, "help_room");
    if (!canPin(me, c)) fail(403, "not_allowed");
    if (m.kind === "system" || m.deleted_at) fail(400, "not_allowed");
    throttle(me);
    if (!m.pinned_at) { if (pinsOf(c.id).length >= MAX_PINS) fail(400, "too_many_pins");
      m.pinned_at = Date.now(); m.pinned_by = me.id; const s = sys(c, `${me.name} پیامی را سنجاق کرد`);
      pushMessage(c.id, "pin", m); pushMessage(c.id, "message", s); }
    return { message: messageRow(m, me) };
  });
  on("DELETE", "/api/chat/messages/:id/pin", ({ me, p }) => {
    const m = msgOf(int(p.id)) || fail(404, "no_message"), c = mineConv(me, m.conversation_id);
    if (kindOf(c) === "help") fail(400, "help_room");
    if (!canPin(me, c)) fail(403, "not_allowed");
    throttle(me);
    if (m.pinned_at) { m.pinned_at = null; m.pinned_by = null; pushMessage(c.id, "pin", m); }
    return { message: messageRow(m, me) };
  });
  on("POST", "/api/chat/messages/:id/forward", ({ me, body, p }) => {
    const m = msgOf(int(p.id)) || fail(404, "no_message"); mineConv(me, m.conversation_id);
    if (m.kind === "system" || m.deleted_at || m.poll_id) fail(400, "not_forwardable");
    const cs = targets(me, body.to), f = m.kind === "file" ? fileOf(m.id) : null;
    throttle(me);
    const from = m.forward_name ?? nameOf(m.user_id) ?? "";
    const out = cs.map(c => { const n = addMessage(c, me.id, m.kind, m.body, null, { task_id: m.task_id ?? null, forward_of: m.id, forward_name: from });
      if (f) db.files.push({ ...f, id: next("files"), task_id: null, message_id: n.id, uploaded_by: me.id, created_at: Date.now() });
      return n; });
    cs.forEach((c, i) => pushMessage(c.id, "message", out[i]));
    return [201, { messages: out.map(n => messageRow(n, me)) }];
  });
  on("GET", "/api/chat/search", ({ me, q }) => {
    const raw = (q.get("q") || "").trim(); if (raw.length > 100) fail(400, "bad_search");
    const words = searchWords(raw); if (raw && words.join("").length < 2) fail(400, "bad_search");
    const ms = k => { const v = q.get(k); if (v == null || v === "") return null; const n = Number(v); if (!Number.isSafeInteger(n) || n < 0) fail(400, "bad_search"); return n; };
    const type = q.get("type") || "", from = ms("from"), to = ms("to"), before = q.get("before") ? int(q.get("before"), "bad_search") : null;
    const cid = q.get("conversation") ? int(q.get("conversation"), "bad_search") : null, uid = q.get("user") ? int(q.get("user"), "bad_search") : null;
    if (type && !["text", "file", "image", "link", "poll", "task"].includes(type)) fail(400, "bad_search");
    if (!words.length && !type && from == null && to == null && cid == null && uid == null) fail(400, "bad_search");
    if (cid != null) mineConv(me, cid);
    const isType = m => !type || (type === "text" ? m.kind === "text" && !m.poll_id && !m.task_id : type === "file" ? m.kind === "file"
      : type === "image" ? m.kind === "file" && /^image\//.test(fileOf(m.id)?.type || "") : type === "link" ? m.kind === "text" && /https?:\/\//i.test(m.body)
      : type === "poll" ? !!m.poll_id : !!m.task_id);
    const rows = db.messages.filter(m => m.kind !== "system" && !m.deleted_at && memberOf(me.id, m.conversation_id)
      && (cid == null || m.conversation_id === cid) && (uid == null || m.user_id === uid) && (from == null || m.created_at >= from) && (to == null || m.created_at < to)
      && (before == null || m.id < before) && isType(m) && (!words.length || (n => words.every(w => n.includes(w)))(searchCopy(m.body))))
      .sort((a, b) => b.id - a.id);
    return { results: rows.slice(0, PAGE).map(m => ({ message: messageRow(m, me), conversation: roomRef(me, convOf(m.conversation_id)) })), more: rows.length > PAGE };
  });
  on("POST", "/api/tasks/:id/share", ({ me, body, p }) => {
    const t = taskOf(me, int(p.id));
    if (t.private && t.created_by !== me.id && !taskPeople(t).includes(me.id)) fail(403, "not_allowed");
    const note = optStr(body.note, 1000, "bad_note"), cs = targets(me, body.to);
    throttle(me);
    const out = cs.map(c => addMessage(c, me.id, "text", note, null, { task_id: t.id }));
    taskLog(t, me, "shared", { count: cs.length });
    cs.forEach((c, i) => pushMessage(c.id, "message", out[i]));
    return [201, { messages: out.map(m => messageRow(m, me)) }];
  });
  on("POST", "/api/chat/conversations/:id/read", ({ me, body, p }) => {
    const c = mineConv(me, int(p.id)), m = memberOf(me.id, c.id), upTo = int(body.up_to, "bad_id");
    const to = Math.max(m.last_read_id, Math.min(upTo, c.last_message_id));
    if (to !== m.last_read_id) { m.last_read_id = to; m.last_read_at = Date.now(); live(c.id, { type: "read", user_id: me.id, up_to: to }); }
    return { last_read_id: to };
  });
  on("GET", "/api/chat/messages/:id/seen", ({ me, p }) => {
    const m = msgOf(int(p.id)) || fail(404, "no_message"); mineConv(me, m.conversation_id);
    const seen = db.members.filter(x => x.conversation_id === m.conversation_id && x.last_read_id >= m.id && x.user_id !== m.user_id)
      .sort((a, b) => (a.last_read_at ?? 0) - (b.last_read_at ?? 0)).map(x => ({ user_id: x.user_id, name: nameOf(x.user_id), last_read_at: x.last_read_at }));
    return { seen, total: memberIdsOf(m.conversation_id).filter(u => u !== m.user_id).length };
  });
  pollRoutes();
}
