import { searchCopy as faNorm, searchWords as faWords, snippet } from "../fa.js";
import { MAX_FILE, db, emit, fail, int, nameOf, next, on, optStr, readFile, str, time, user } from "./core.js";
import { SYSTEM_SENDER } from "../welcome.js";

// ---- letters: the same rules as server/letters.mjs (LETTER_VISIBLE, drafts, frozen after send, paraph, referral, search) ----
const L_PRI = ["normal", "urgent", "very_urgent"];
const referralTitle = id => "ارجاع نامه‌ی شماره " + String(id).replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[d]);
const lrecs = id => db.lrec.filter(r => r.letter_id === id).sort((a, b) => ({ to: 0, cc: 1, referral: 2 }[a.kind] - { to: 0, cc: 1, referral: 2 }[b.kind]) || a.added_at - b.added_at || a.user_id - b.user_id);
const lrow = (me, id) => db.lrec.find(r => r.letter_id === id && r.user_id === me.id);
export function letterVisible(me, l) {
  if (!l || l.deleted_at) return false;
  if (l.created_by === me.id) return true;
  if (l.system) return false;   // 3c: the welcome letter is its owner's only
  if (!l.sent_at) return false;
  const who = [l.created_by, ...lrecs(l.id).map(r => r.user_id)];
  if (lrow(me, l.id) || me.role === "ceo") return true;
  if (me.role === "manager" && me.team_id != null && who.some(id => user(id)?.team_id === me.team_id)) return true;
  if (me.role === "secretary" && who.some(id => user(id)?.role === "ceo")) return true;
  return false;
}
const letterOf = (me, id) => { const l = db.letters.find(x => x.id === id); return letterVisible(me, l) ? l : fail(404, "no_letter"); };
const draftOf = (me, id) => { const l = letterOf(me, id); if (l.created_by !== me.id) fail(404, "no_letter"); if (l.system) fail(400, "system_letter"); if (l.sent_at) fail(409, "already_sent"); return l; };
const notSystem = l => { if (l.system) fail(400, "system_letter"); return l; };
const senderOf = l => ({ id: l.created_by, name: l.system ? SYSTEM_SENDER : nameOf(l.created_by) });
const lpeople = (ids, code) => { if (!Array.isArray(ids) || ids.length > 50) fail(400, code);
  const out = [...new Set(ids.map(x => int(x, code)))]; for (const id of out) if (!user(id)?.active) fail(400, code); return out; };
const involvesCeo = l => [l.created_by, ...lrecs(l.id).map(r => r.user_id)].some(id => user(id)?.role === "ceo");
function lcan(me, l) {
  const r = lrow(me, l.id), open = l.state === "open", sent = !!l.sent_at, mineDraft = !sent && l.created_by === me.id;
  const actor = !!(sent && open && !l.system && (me.role === "ceo" || (r && r.kind !== "cc")));
  return { edit: mineDraft, send: mineDraft, delete: mineDraft, paraph: actor,
    refer: actor || (sent && open && !l.system && me.role === "secretary" && involvesCeo(l)),
    close: sent && open && !l.system && (l.created_by === me.id || me.role === "ceo"), reopen: sent && !open && !l.system && (l.created_by === me.id || me.role === "ceo"),
    archive: sent && !!r, archived: !!r?.archived_at };
}
function lfull(me, l) {
  const c = lcan(me, l), seeReads = l.created_by === me.id || c.paraph;
  const reply = l.reply_to ? db.letters.find(x => x.id === l.reply_to) : null;
  return { id: l.id, subject: l.subject, body: l.body, priority: l.priority, state: l.state, created_at: l.created_at, updated_at: l.updated_at,
    sent_at: l.sent_at, closed_at: l.closed_at, reply_to: reply && letterVisible(me, reply) ? { id: reply.id, subject: reply.subject } : null,
    sender: senderOf(l), system: !!l.system,
    recipients: lrecs(l.id).map(r => ({ id: r.user_id, name: nameOf(r.user_id), kind: r.kind, added_at: r.added_at, read_at: seeReads ? r.read_at : null })),
    actions: db.lact.filter(a => a.letter_id === l.id).sort((a, b) => a.id - b.id).map(a => ({ id: a.id, kind: a.kind, decision: a.decision, text: a.text, due_at: a.due_at, at: a.at, task_id: a.task_id,
      user: { id: a.user_id, name: nameOf(a.user_id), office: user(a.user_id)?.role === "secretary" }, targets: a.targets.map(id => ({ id, name: nameOf(id) })) })),
    files: db.files.filter(f => f.letter_id === l.id).map(f => ({ id: f.id, name: f.name, type: f.type, size: f.size, uploaded_by: f.uploaded_by, created_at: f.created_at, url: f.url })),
    can: c };
}
function lrowOut(me, l, snip) {
  const rs = lrecs(l.id), r = rs.find(x => x.user_id === me.id);
  const waiting = !!(l.sent_at && l.state === "open" && !l.system && r && r.kind !== "cc" && !db.lact.some(a => a.letter_id === l.id && a.user_id === me.id && a.kind === "paraph" && a.at >= r.added_at));
  return { id: l.id, subject: l.subject, priority: l.priority, state: l.state, sent_at: l.sent_at, updated_at: l.updated_at,
    sender: senderOf(l), system: !!l.system, to: rs.filter(x => x.kind === "to").map(x => nameOf(x.user_id)).slice(0, 3), people: rs.length,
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
  if (!l && b.reply_to != null) out.reply_to = notSystem(letterOf(me, int(b.reply_to, "bad_reply"))).id;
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

export const letterCounts = me => { let unread = 0, waiting = 0, attention = 0;
  for (const l of db.letters) { const r = lrow(me, l.id); if (!r || r.archived_at || !l.sent_at || !letterVisible(me, l)) continue; const x = lrowOut(me, l); if (x.unread) unread++; if (x.waiting) waiting++; if (x.unread || x.waiting) attention++; }
  return { unread, waiting, attention }; };

export function routes() {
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
    const l = notSystem(letterOf(me, int(p.id))); if (!lcan(me, l).paraph) fail(403, "not_allowed");
    if (db.lact.filter(x => x.letter_id === l.id && x.kind === "paraph").length >= 200) fail(400, "too_many_paraphs");
    if (!["approve", "disapprove"].includes(body.decision)) fail(400, "bad_decision");
    const text = optStr(body.text, 4000, "bad_text");
    db.lact.push({ id: next("lact"), letter_id: l.id, user_id: me.id, kind: "paraph", decision: body.decision, text, targets: [], due_at: null, task_id: null, at: Date.now() });
    l.updated_at = Date.now();
    lnotify(lparties(l), l, "paraph", `${me.name} ${body.decision === "approve" ? "تأیید کرد" : "تأیید نکرد"}: ${l.subject}`, me.id); ltell(l, "paraph");
    return [201, { letter: lfull(me, l) }];
  });
  on("POST", "/api/letters/:id/refer", ({ me, body, p }) => {
    const l = notSystem(letterOf(me, int(p.id))); if (!lcan(me, l).refer) fail(403, "not_allowed");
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
    const l = notSystem(letterOf(me, int(p.id))); if (!lcan(me, l)[kind]) fail(403, "not_allowed");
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
}
