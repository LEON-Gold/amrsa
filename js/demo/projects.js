import { DEFAULT_LISTS, LIST_STATUS, PROJECT_STATUS, checkActions, checkWhen, readImport, statsOf, statusSet } from "../projectrules.js";
import { COLORS, PRIVATE_TITLE } from "../taskrules.js";
import { convOf, live, memberOf, sys } from "./chat.js";
import { PRIORITIES, db, emit, fail, int, nameOf, next, on, optStr, str, time, user } from "./core.js";
import { dirty } from "./reporting.js";
import { assignees, firstList, full, inProject, insider, isWorker, log, nextPos, notify, plistsOf, projRole, setLabels, setStatus, task } from "./tasks.js";

// ---- 3b: projects (server/projects.mjs) ----
// a deleted label or list: rules on it go, actions using it leave rules and buttons (an empty one goes) — server/projects.mjs dropRefs
export function dropRefs(kind, id) {
  const key = kind === "label" ? "label_id" : "list_id", act = kind === "label" ? "label" : "move", keep = l => l.filter(a => !(a.do === act && a[key] === id));
  const rulesBefore = db.prules.map(r => ({ pid: r.project_id, j: JSON.stringify(r) })), buttonsBefore = (db.pbuttons || []).map(b => ({ pid: b.project_id, j: JSON.stringify(b) }));   // → the projects it changed (B-80)
  db.prules = db.prules.filter(r => !(r.when.on === kind && r.when[key] === id)).map(r => ({ ...r, then: keep(r.then) })).filter(r => r.then.length);
  db.pbuttons = (db.pbuttons || []).map(b => ({ ...b, actions: keep(b.actions) })).filter(b => b.actions.length);
  db.pruns = db.pruns.filter(x => db.prules.some(r => r.id === x.rule_id));
  return [...new Set([...rulesBefore, ...buttonsBefore].filter(x => !db.prules.some(r => JSON.stringify(r) === x.j) && !db.pbuttons.some(b => JSON.stringify(b) === x.j)).map(x => x.pid))];
}
const pOf = id => db.projects.find(p => p.id === id);
const pSee = (me, id) => { const p = pOf(id); if (!p || (me.role !== "ceo" && !projRole(me, id))) fail(404, "no_project"); return p; };
const pCanEdit = (me, p) => me.role === "ceo" || projRole(me, p.id) === "manager";
const pEdit = (me, id) => { const p = pSee(me, id); if (!pCanEdit(me, p)) fail(403, "not_allowed"); return p; };
const pMembers = pid => db.pmembers.filter(m => m.project_id === pid).map(m => ({ id: m.user_id, name: nameOf(m.user_id), role: m.role }))
  .sort((a, b) => (a.role === "member") - (b.role === "member") || (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id));
const pLists = pid => plistsOf(pid).map(({ id, name, pos, status }) => ({ id, name, pos, status }));
export const pTold = pid => emit([...new Set([...db.pmembers.filter(m => m.project_id === pid).map(m => m.user_id), ...db.users.filter(u => u.role === "ceo" && u.active).map(u => u.id)])], "project", { id: pid });
const ruleOut = r => ({ id: r.id, name: r.name, when: r.when, then: r.then, active: !!r.active });
const buttonOut = b => ({ id: b.id, name: b.name, color: b.color, actions: b.actions });
const pColor = v => { if (v == null) return "blue"; if (!COLORS.includes(v)) fail(400, "bad_color"); return v; };
const pStatus = v => { if (v == null) return "active"; if (!PROJECT_STATUS.includes(v)) fail(400, "bad_status"); return v; };
const pCtx = pid => ({ list: id => db.plists.some(l => l.id === id && l.project_id === pid), label: id => db.labels.some(l => l.id === id),
  member: id => db.pmembers.some(m => m.project_id === pid && m.user_id === id) && !!user(id)?.active });
const pMemberList = v => { if (!Array.isArray(v) || v.length > 100) fail(400, "bad_members"); const out = new Map();
  for (const m of v) { const id = int(m?.user_id, "bad_members"), role = m?.role ?? "member"; if (!["manager", "member"].includes(role) || !user(id)?.active) fail(400, "bad_members"); out.set(id, role); }
  return out; };
const pTime = (v, code) => time(v, code);
function pSyncGroup(p, by) {
  let c = p.conversation_id ? convOf(p.conversation_id) : null;
  if (!c) { c = { id: next("convs"), kind: "group", title: p.name, team_id: null, direct_key: null, created_by: by, created_at: Date.now(), last_message_id: 0, last_message_at: null, project_id: p.id };
    db.convs.push(c); p.conversation_id = c.id; } else c.title = p.name;
  const want = new Map(db.pmembers.filter(m => m.project_id === p.id).map(m => [m.user_id, m.role === "manager" ? "admin" : "member"]));
  const gone = db.members.filter(m => m.conversation_id === c.id && !want.has(m.user_id)).map(m => m.user_id);
  db.members = db.members.filter(m => !(m.conversation_id === c.id && !want.has(m.user_id)));
  for (const [u, r] of want) { const m = memberOf(u, c.id); if (!m) db.members.push({ conversation_id: c.id, user_id: u, role: r, source: "manual", joined_at: Date.now(), last_read_id: 0, last_read_at: null, muted: 0 }); else m.role = r; }
  return { c, gone };
}
function pRow(me, p) {
  const ts = db.tasks.filter(t => t.project_id === p.id && !t.deleted_at), now = Date.now();
  const last = ts.filter(t => t.status === "done").sort((a, b) => b.done_at - a.done_at || b.id - a.id)[0];
  return { id: p.id, name: p.name, color: p.color, status: p.status, archived_at: p.archived_at, start_at: p.start_at, end_at: p.end_at, my_role: projRole(me, p.id),
    members: db.pmembers.filter(m => m.project_id === p.id).length, conversation_id: p.conversation_id,
    counts: { total: ts.length, done: ts.filter(t => t.status === "done").length, overdue: ts.filter(t => t.status !== "done" && t.due_at != null && t.due_at < now).length,
      mine_open: ts.filter(t => t.status !== "done" && assignees(t).includes(me.id)).length },
    last_done: last ? { task_id: last.id, title: last.private && !insider(me, last) ? PRIVATE_TITLE : last.title, at: last.done_at } : null, updated_at: p.updated_at };
}
const pFull = (me, p) => { const e = pCanEdit(me, p);
  return { id: p.id, name: p.name, description: p.description, color: p.color, status: p.status, start_at: p.start_at, end_at: p.end_at, archived_at: p.archived_at,
    created_by: p.created_by, created_at: p.created_at, conversation_id: p.conversation_id, my_role: projRole(me, p.id), members: pMembers(p.id), lists: pLists(p.id),
    buttons: db.pbuttons.filter(b => b.project_id === p.id).sort((a, b) => a.pos - b.pos || a.id - b.id).map(buttonOut),
    rules: e ? db.prules.filter(r => r.project_id === p.id).sort((a, b) => a.id - b.id).map(ruleOut) : [], can: { edit: e, add_task: inProject(me, p.id) } }; };
function pRun(t, actions, byId, src) {
  const now = Date.now(), done = [], nexts = [], actor = src.actor ?? byId;
  for (const a of actions) {
    const cur = db.tasks.find(x => x.id === t.id); if (!cur || cur.deleted_at) break;
    const upd = set => { if (Object.keys(set).length) Object.assign(cur, set, { updated_at: now }); };
    if (a.do === "move") { const l = db.plists.find(x => x.id === a.list_id && x.project_id === cur.project_id); if (!l || l.id === cur.list_id) continue;
      const r = setStatus(cur, l.status, { id: byId }, { list_id: l.id, pos: nextPos(l.id) }); if (r.next) nexts.push(r.next); }
    else if (a.do === "status") { if (cur.status === a.status) continue; const r = setStatus(cur, a.status, { id: byId }); if (r.next) nexts.push(r.next); }
    else if (a.do === "priority") { if (cur.priority === a.priority) continue; upd({ priority: a.priority }); }
    else if (a.do === "label") { if (!db.labels.some(l => l.id === a.label_id) || db.taskLabels.some(x => x.task_id === cur.id && x.label_id === a.label_id)) continue; db.taskLabels.push({ task_id: cur.id, label_id: a.label_id }); }
    else if (a.do === "assign") { if (!pCtx(cur.project_id).member(a.user_id) || assignees(cur).includes(a.user_id)) continue;
      if (cur.private && !insider({ id: actor }, cur)) continue;   // B-70
      db.assignees.push({ task_id: cur.id, user_id: a.user_id }); notify([a.user_id], cur, "assigned", `${src.name}: ${cur.title}`); }
    else if (a.do === "message") { const p = pOf(cur.project_id), c = p?.conversation_id && convOf(p.conversation_id); if (!c) continue;
      sys(c, `${a.text} — ${cur.private ? PRIVATE_TITLE : cur.title}`); live(c.id, { type: "conversation" }); }
    done.push(a.do);
  }
  if (done.length) { log(t, { id: byId }, src.kind, { [src.kind]: src.name, actions: done }); dirty(assignees(t)); }
  for (const n of nexts) dirty(assignees({ id: n }));
  return done;
}
export function fireRules(taskId, trig, me) {
  const t = db.tasks.find(x => x.id === taskId); if (!t?.project_id || t.deleted_at) return;
  for (const r of db.prules.filter(r => r.project_id === t.project_id && r.active).sort((a, b) => a.id - b.id)) {
    if (r.when.on !== trig.on || (r.when.on === "list" && r.when.list_id !== trig.list_id) || (r.when.on === "label" && r.when.label_id !== trig.label_id)) continue;
    pRun(t, r.then, me.id, { kind: "rule", name: r.name, actor: r.created_by });
  }
}
// B-73: only tasks due after the rule was armed, never in a paused or archived project; B-81: one failing rule doesn't stop the rest
export function overdueRules(now) {
  for (const r of db.prules.filter(r => r.active && r.when.on === "overdue" && (p => p && p.status !== "paused" && p.archived_at == null)(pOf(r.project_id))).sort((a, b) => a.id - b.id))
    for (const t of db.tasks.filter(t => t.project_id === r.project_id && !t.deleted_at && t.status !== "done" && t.due_at != null && t.due_at > (r.armed_at ?? r.created_at ?? 0) && t.due_at < now).sort((a, b) => a.id - b.id)) {
      if (db.pruns.some(x => x.rule_id === r.id && x.task_id === t.id)) continue;
      db.pruns.push({ rule_id: r.id, task_id: t.id, at: now });
      try { pRun(t, r.then, r.created_by, { kind: "rule", name: r.name }); } catch (e) { console.error(`project rule ${r.id} on task ${t.id}:`, e?.message || e); }
    }
}

export function routes() {
  on("GET", "/api/projects", ({ me, q }) => {
    const st = q.get("status") || "all", s = (q.get("q") || "").trim().slice(0, 100), arch = q.get("archived") === "1";
    if (st !== "all" && !PROJECT_STATUS.includes(st)) fail(400, "bad_status");
    return { projects: db.projects.filter(p => (arch ? p.archived_at != null : p.archived_at == null) && (me.role === "ceo" || projRole(me, p.id))
      && (st === "all" || p.status === st) && (!s || p.name.includes(s) || p.description.includes(s)))
      .sort((a, b) => b.updated_at - a.updated_at || b.id - a.id).slice(0, 500).map(p => pRow(me, p)) };
  });
  on("POST", "/api/projects", ({ me, body: b }) => {
    if (!(me.role === "ceo" || me.role === "manager" || me.is_admin)) fail(403, "not_allowed");
    const name = str(b.name, 80, "bad_name"), description = optStr(b.description, 5000, "bad_description"), color = pColor(b.color), status = pStatus(b.status);
    const start_at = pTime(b.start_at, "bad_start"), end_at = pTime(b.end_at, "bad_end"); if (start_at != null && end_at != null && end_at < start_at) fail(400, "bad_end");
    const m = pMemberList(b.members ?? []); m.set(me.id, "manager");
    const now = Date.now(), p = { id: next("projects"), name, description, color, status, start_at, end_at, archived_at: null, conversation_id: null, created_by: me.id, created_at: now, updated_at: now };
    db.projects.push(p);
    for (const [u, r] of m) db.pmembers.push({ project_id: p.id, user_id: u, role: r, added_at: now });
    DEFAULT_LISTS.forEach(([n, s], i) => db.plists.push({ id: next("plists"), project_id: p.id, name: n, pos: i, status: s }));
    const g = pSyncGroup(p, me.id); sys(g.c, `${me.name} پروژه‌ی «${name}» را ساخت`);
    pTold(p.id); live(g.c.id, { type: "conversation" });
    return [201, { project: pFull(me, p) }];
  });
  on("GET", "/api/projects/:id", ({ me, p }) => ({ project: pFull(me, pSee(me, int(p.id))) }));
  on("PATCH", "/api/projects/:id", ({ me, body: b, p: prm }) => {
    const p = pEdit(me, int(prm.id)), set = {};
    if (b.name !== undefined) set.name = str(b.name, 80, "bad_name");
    if (b.description !== undefined) set.description = optStr(b.description, 5000, "bad_description");
    if (b.color !== undefined) set.color = pColor(b.color);
    if (b.status !== undefined) set.status = pStatus(b.status);
    if (b.start_at !== undefined) set.start_at = pTime(b.start_at, "bad_start");
    if (b.end_at !== undefined) set.end_at = pTime(b.end_at, "bad_end");
    if (b.archived !== undefined) set.archived_at = b.archived ? (p.archived_at ?? Date.now()) : null;
    const s0 = set.start_at !== undefined ? set.start_at : p.start_at, e0 = set.end_at !== undefined ? set.end_at : p.end_at; if (s0 != null && e0 != null && e0 < s0) fail(400, "bad_end");
    const renamed = set.name && set.name !== p.name;
    Object.assign(p, set, { updated_at: Date.now() });
    if (renamed) { const g = pSyncGroup(p, me.id); sys(g.c, `${me.name} نام پروژه را «${set.name}» کرد`); live(g.c.id, { type: "conversation" }); }
    pTold(p.id); return { project: pFull(me, p) };
  });
  on("PUT", "/api/projects/:id/members", ({ me, body, p: prm }) => {
    const p = pEdit(me, int(prm.id)), m = pMemberList(body);
    if (![...m.values()].includes("manager")) fail(400, "need_manager");
    const before = db.pmembers.filter(x => x.project_id === p.id).map(x => x.user_id);
    db.pmembers = db.pmembers.filter(x => x.project_id !== p.id);
    for (const [u, r] of m) db.pmembers.push({ project_id: p.id, user_id: u, role: r, added_at: Date.now() });
    p.updated_at = Date.now(); const g = pSyncGroup(p, me.id);
    emit([...new Set([...before, ...m.keys(), ...db.users.filter(u => u.role === "ceo" && u.active).map(u => u.id)])], "project", { id: p.id });
    live(g.c.id, { type: "conversation" }, g.gone); if (g.gone.length) emit(g.gone, "chat", { conversation_id: g.c.id, type: "removed" });
    return { project: pFull(me, p) };
  });
  on("GET", "/api/projects/:id/stats", ({ me, p: prm }) => {
    const p = pSee(me, int(prm.id)), s = statsOf(db.tasks.filter(t => t.project_id === p.id && !t.deleted_at), me, id => assignees({ id }), Date.now());
    return { ...s, by_person: s.by_person.map(x => ({ ...x, name: nameOf(x.user_id) })) };
  });
  on("POST", "/api/projects/:id/lists", ({ me, body: b, p: prm }) => {
    const p = pEdit(me, int(prm.id)), name = str(b.name, 40, "bad_list"), st = b.status == null ? null : LIST_STATUS.includes(b.status) ? b.status : fail(400, "bad_list");
    if (plistsOf(p.id).length >= 20) fail(400, "too_many");
    const l = { id: next("plists"), project_id: p.id, name, pos: Math.max(-1, ...plistsOf(p.id).map(x => x.pos)) + 1, status: st };
    db.plists.push(l); pTold(p.id); return [201, { list: { id: l.id, name, pos: l.pos, status: st } }];
  });
  on("PATCH", "/api/project-lists/:lid", ({ me, body: b, p: prm }) => {
    const l = db.plists.find(x => x.id === int(prm.lid)) || fail(404, "no_list"); pEdit(me, l.project_id);
    const name = b.name !== undefined ? str(b.name, 40, "bad_list") : l.name, pos = b.pos !== undefined ? (Number.isInteger(b.pos) ? b.pos : fail(400, "bad_list")) : l.pos;
    const st = b.status !== undefined ? (b.status == null ? null : LIST_STATUS.includes(b.status) ? b.status : fail(400, "bad_list")) : l.status;
    Object.assign(l, { name, pos, status: st }); pTold(l.project_id); return { list: { id: l.id, name, pos, status: st } };
  });
  on("DELETE", "/api/project-lists/:lid", ({ me, p: prm }) => {
    const l = db.plists.find(x => x.id === int(prm.lid)) || fail(404, "no_list"); pEdit(me, l.project_id);
    const to = plistsOf(l.project_id).find(x => x.id !== l.id) || fail(400, "last_list");
    let pos = nextPos(to.id);   // the cards take the target list's status, with its follow-ups (B-75)
    for (const t of db.tasks.filter(t => t.list_id === l.id).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || a.id - b.id)) {
      const r = setStatus(t, t.deleted_at ? null : to.status, me, { list_id: to.id, pos: pos++ }); if (r.changed) dirty(assignees(t)); if (r.next) dirty(assignees({ id: r.next })); }
    db.plists = db.plists.filter(x => x.id !== l.id); dropRefs("list", l.id); pTold(l.project_id); return { ok: true, moved_to: to.id };
  });
  on("POST", "/api/projects/:id/rules", ({ me, body: b, p: prm }) => {
    const p = pEdit(me, int(prm.id)), name = str(b.name, 80, "bad_rule"), w = checkWhen(b.when, pCtx(p.id), fail), then = checkActions(b.then, pCtx(p.id), fail);
    if (db.prules.filter(r => r.project_id === p.id).length >= 20) fail(400, "too_many");
    const now = Date.now(), r = { id: next("prules"), project_id: p.id, name, when: w, then, active: b.active === false ? 0 : 1, created_by: me.id, created_at: now, armed_at: now };
    db.prules.push(r); pTold(p.id); return [201, { rule: ruleOut(r) }];
  });
  on("PATCH", "/api/project-rules/:rid", ({ me, body: b, p: prm }) => {
    const r = db.prules.find(x => x.id === int(prm.rid)) || fail(404, "no_rule"); pEdit(me, r.project_id);
    const c = pCtx(r.project_id), name = b.name !== undefined ? str(b.name, 80, "bad_rule") : r.name;
    const w = b.when !== undefined ? checkWhen(b.when, c, fail) : r.when, then = b.then !== undefined ? checkActions(b.then, c, fail) : r.then;
    const active = b.active !== undefined ? (b.active ? 1 : 0) : r.active, newWhen = JSON.stringify(w) !== JSON.stringify(r.when);
    if (newWhen) db.pruns = db.pruns.filter(x => x.rule_id !== r.id);
    if (newWhen || (active && !r.active)) r.armed_at = Date.now();   // B-73
    Object.assign(r, { name, when: w, then, active, created_by: me.id }); pTold(r.project_id); return { rule: ruleOut(r) };   // B-82
  });
  on("DELETE", "/api/project-rules/:rid", ({ me, p: prm }) => {
    const r = db.prules.find(x => x.id === int(prm.rid)) || fail(404, "no_rule"); pEdit(me, r.project_id);
    db.prules = db.prules.filter(x => x !== r); db.pruns = db.pruns.filter(x => x.rule_id !== r.id); pTold(r.project_id); return { ok: true };
  });
  on("POST", "/api/projects/:id/buttons", ({ me, body: b, p: prm }) => {
    const p = pEdit(me, int(prm.id)), name = str(b.name, 30, "bad_button"), color = pColor(b.color), actions = checkActions(b.actions, pCtx(p.id), fail);
    if (db.pbuttons.filter(x => x.project_id === p.id).length >= 10) fail(400, "too_many");
    const x = { id: next("pbuttons"), project_id: p.id, name, color, actions, pos: Math.max(-1, ...db.pbuttons.filter(y => y.project_id === p.id).map(y => y.pos)) + 1 };
    db.pbuttons.push(x); pTold(p.id); return [201, { button: buttonOut(x) }];
  });
  on("PATCH", "/api/project-buttons/:bid", ({ me, body: b, p: prm }) => {
    const x = db.pbuttons.find(y => y.id === int(prm.bid)) || fail(404, "no_button"); pEdit(me, x.project_id);
    const name = b.name !== undefined ? str(b.name, 30, "bad_button") : x.name, color = b.color !== undefined ? pColor(b.color) : x.color;
    const actions = b.actions !== undefined ? checkActions(b.actions, pCtx(x.project_id), fail) : x.actions, pos = b.pos !== undefined ? (Number.isInteger(b.pos) ? b.pos : fail(400, "bad_button")) : x.pos;
    Object.assign(x, { name, color, actions, pos }); pTold(x.project_id); return { button: buttonOut(x) };
  });
  on("DELETE", "/api/project-buttons/:bid", ({ me, p: prm }) => {
    const x = db.pbuttons.find(y => y.id === int(prm.bid)) || fail(404, "no_button"); pEdit(me, x.project_id);
    db.pbuttons = db.pbuttons.filter(y => y !== x); pTold(x.project_id); return { ok: true };
  });
  on("POST", "/api/tasks/:id/buttons/:bid", ({ me, p: prm }) => {
    const t = task(me, int(prm.id)), x = db.pbuttons.find(y => y.id === int(prm.bid) && y.project_id === (t.project_id ?? -1)) || fail(404, "no_button");
    if (!isWorker(me, t)) fail(403, "not_allowed");
    if (!insider(me, t) && t.private && x.actions.some(a => a.do === "assign")) fail(403, "not_allowed");   // B-70
    pRun(t, x.actions, me.id, { kind: "button", name: x.name }); return { task: full(me, task(me, t.id)) };
  });
  on("POST", "/api/projects/:id/import", ({ me, body: b, p: prm }) => {
    const p = pEdit(me, int(prm.id)), mem = db.pmembers.filter(m => m.project_id === p.id).map(m => user(m.user_id)).filter(u => u?.active), ls = pLists(p.id);
    const { ok, errors } = readImport(b.rows, { person: s => (mem.find(u => u.username === s.toLowerCase()) || mem.find(u => u.name === s))?.id ?? null,
      list: s => ls.find(l => l.name === s)?.id ?? null, label: s => db.labels.find(l => l.name === s)?.id ?? null, firstList: ls[0]?.id ?? null }, fail);
    if (b.dry) return { created: ok.length, errors, dry: true };
    const now = Date.now();
    for (const { task: x } of ok) {
      const l = ls.find(v => v.id === x.list_id), st = l?.status ? statusSet({ status: "todo" }, l.status, now) : {}, who = [x.assignee ?? me.id];
      const t = { id: next("tasks"), title: x.title, description: x.description, status: "todo", priority: PRIORITIES.includes(x.priority) ? x.priority : "normal", progress: 0,
        due_at: x.due_at, remind_at: null, reminded: 0, created_by: me.id, created_at: now, updated_at: now, done_at: null, deleted_at: null,
        category_id: null, weight: 1, private: 0, repeat: null, repeat_of: null, remind_every: null, remind_lead: null, template_id: null, fields: {},
        project_id: p.id, list_id: x.list_id, pos: x.list_id ? nextPos(x.list_id) : null, start_at: x.start_at, ...st };
      db.tasks.push(t); for (const u of who) db.assignees.push({ task_id: t.id, user_id: u }); setLabels(t.id, x.labels);
      log(t, me, "created", { title: x.title, assignees: who, import: true }); notify(who, t, "assigned", `${me.name}: ${x.title}`, me.id);
    }
    p.updated_at = now; pTold(p.id); return { created: ok.length, errors };
  });
}
