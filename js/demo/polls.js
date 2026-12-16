// ---- polls: the same rules as server/polls.mjs (API-3c "Routes: polls", ADR-026 §3) ----
import { db, emit, fail, int, next, on, optStr, str, time, user } from "./core.js";
import { addMessage, canPoll, chatAdmin, kindOf, memberOf, messageRow, mineConv, pushMessage, sys, throttle } from "./chat.js";

const MAX_TEMPLATES = 100;
const isClosed = (p, now = Date.now()) => p.closed_at != null || (p.closes_at != null && p.closes_at <= now);
const optionsOf = pid => db.pollOptions.filter(o => o.poll_id === pid).sort((a, b) => a.pos - b.pos || a.id - b.id);

// the poll as one person sees it (me = null: no `my`)
export function pollView(id, me) {
  const p = db.polls.find(x => x.id === id); if (!p) return null;
  const votes = db.pollVotes.filter(v => v.poll_id === p.id), opts = optionsOf(p.id);
  return { id: p.id, question: p.question, options: opts.map(o => ({ id: o.id, text: o.text, votes: votes.filter(v => v.option_id === o.id).length })),
    multi: !!p.multi, anonymous: !!p.anonymous, closed: isClosed(p), closes_at: p.closes_at, closed_at: p.closed_at,
    voters: new Set(votes.map(v => v.user_id)).size, members: db.members.filter(m => m.conversation_id === p.conversation_id).length,
    my: me ? opts.filter(o => votes.some(v => v.option_id === o.id && v.user_id === me.id)).map(o => o.id) : [], created_by: p.created_by };
}
const optionList = v => { if (!Array.isArray(v) || v.length < 2 || v.length > 10) fail(400, "bad_option");
  const out = v.map(x => str(x, 100, "bad_option")); if (new Set(out).size !== out.length) fail(400, "bad_option"); return out; };
const flag = (v, code) => { if (v === undefined) return undefined; if (typeof v !== "boolean") fail(400, code); return v; };
const minePoll = (me, id) => { const p = db.polls.find(x => x.id === id); if (!p || !memberOf(me.id, p.conversation_id)) fail(404, "no_poll"); return p; };
const tell = p => { for (const m of db.members.filter(x => x.conversation_id === p.conversation_id))
  emit([m.user_id], "chat", { conversation_id: p.conversation_id, type: "poll", message_id: p.message_id, poll: pollView(p.id, user(m.user_id)) }); };
const template = t => ({ id: t.id, name: t.name, question: t.question, options: t.options.slice(), multi: !!t.multi, anonymous: !!t.anonymous, created_by: t.created_by });
const everyone = () => db.users.filter(u => u.active).map(u => u.id);
const mayEdit = (me, t) => t.created_by === me.id || me.role === "ceo" || !!me.is_admin;

export function routes() {
  on("POST", "/api/chat/conversations/:id/polls", ({ me, body: b, p }) => {
    const c = mineConv(me, int(p.id)), k = kindOf(c);
    if (k === "direct" || k === "help") fail(400, "bad_kind");
    if (!canPoll(me, c)) fail(403, "not_allowed");
    const tpl = b.template_id != null ? db.pollTemplates.find(x => x.id === int(b.template_id, "bad_template")) || fail(400, "bad_template") : null;
    const question = str(b.question ?? tpl?.question, 300, "bad_poll"), options = optionList(b.options ?? tpl?.options);
    const multi = flag(b.multi, "bad_poll") ?? !!tpl?.multi, anonymous = flag(b.anonymous, "bad_poll") ?? !!tpl?.anonymous;
    const closes_at = time(b.closes_at, "bad_close"); if (closes_at != null && closes_at <= Date.now()) fail(400, "bad_close");
    let replyTo = null;
    if (b.reply_to != null) { replyTo = int(b.reply_to, "bad_reply"); if (!db.messages.some(m => m.id === replyTo && m.conversation_id === c.id)) fail(400, "bad_reply"); }
    throttle(me);
    const pl = { id: next("polls"), conversation_id: c.id, message_id: null, question, multi: multi ? 1 : 0, anonymous: anonymous ? 1 : 0, closes_at, closed_at: null, closed_by: null, created_by: me.id, created_at: Date.now() };
    db.polls.push(pl);
    options.forEach((text, pos) => db.pollOptions.push({ id: next("pollOptions"), poll_id: pl.id, text, pos }));
    const m = addMessage(c, me.id, "text", question, replyTo, { poll_id: pl.id }); pl.message_id = m.id;
    pushMessage(c.id, "message", m);
    return [201, { message: messageRow(m, me) }];
  });
  on("PUT", "/api/chat/polls/:id/vote", ({ me, body: b, p }) => {
    const pl = minePoll(me, int(p.id, "no_poll"));
    if (!Array.isArray(b.options) || b.options.length > 10) fail(400, "bad_vote");
    const picked = [...new Set(b.options.map(x => int(x, "bad_vote")))];
    for (const o of picked) if (!db.pollOptions.some(x => x.id === o && x.poll_id === pl.id)) fail(400, "bad_vote");
    if (!pl.multi && picked.length > 1) fail(400, "bad_vote");
    if (isClosed(pl)) fail(409, "poll_closed");
    throttle(me);
    db.pollVotes = db.pollVotes.filter(v => !(v.poll_id === pl.id && v.user_id === me.id));
    for (const o of picked) db.pollVotes.push({ poll_id: pl.id, option_id: o, user_id: me.id, at: Date.now() });
    tell(pl);
    return { poll: pollView(pl.id, me) };
  });
  on("POST", "/api/chat/polls/:id/close", ({ me, p }) => {
    const pl = minePoll(me, int(p.id, "no_poll")), c = mineConv(me, pl.conversation_id);
    if (pl.created_by !== me.id && !chatAdmin(me, c)) fail(403, "not_allowed");
    if (isClosed(pl)) fail(409, "poll_closed");
    throttle(me);
    pl.closed_at = Date.now(); pl.closed_by = me.id; const s = sys(c, "نظرسنجی بسته شد");
    tell(pl); pushMessage(c.id, "message", s);
    return { poll: pollView(pl.id, me) };
  });
  on("GET", "/api/chat/polls/:id/voters", ({ me, p }) => {
    const pl = minePoll(me, int(p.id, "no_poll")); if (pl.anonymous) fail(403, "anonymous");
    return { options: optionsOf(pl.id).map(o => ({ id: o.id, text: o.text, voters: db.pollVotes.filter(v => v.option_id === o.id)
      .sort((a, b) => a.at - b.at || a.user_id - b.user_id).map(v => ({ id: v.user_id, name: user(v.user_id)?.name })) })) };
  });

  on("GET", "/api/poll-templates", () => ({ templates: db.pollTemplates.slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id)).map(template) }));
  on("POST", "/api/poll-templates", ({ me, body: b }) => {
    const name = str(b.name, 60, "bad_name"), question = optStr(b.question, 300, "bad_poll"), options = b.options == null || (Array.isArray(b.options) && !b.options.length) ? [] : optionList(b.options);
    const multi = flag(b.multi, "bad_poll") ?? false, anonymous = flag(b.anonymous, "bad_poll") ?? false;
    if (db.pollTemplates.length >= MAX_TEMPLATES) fail(400, "too_many");
    const now = Date.now(), t = { id: next("pollTemplates"), name, question, options, multi: multi ? 1 : 0, anonymous: anonymous ? 1 : 0, created_by: me.id, created_at: now, updated_at: now };
    db.pollTemplates.push(t); emit(everyone(), "meta", { kind: "poll_templates" });
    return [201, { template: template(t) }];
  });
  on("PATCH", "/api/poll-templates/:id", ({ me, body: b, p }) => {
    const t = db.pollTemplates.find(x => x.id === int(p.id, "no_template")) || fail(404, "no_template");
    if (!mayEdit(me, t)) fail(403, "not_allowed");
    const set = {};
    if (b.name !== undefined) set.name = str(b.name, 60, "bad_name");
    if (b.question !== undefined) set.question = optStr(b.question, 300, "bad_poll");
    if (b.options !== undefined) set.options = b.options == null || (Array.isArray(b.options) && !b.options.length) ? [] : optionList(b.options);
    if (b.multi !== undefined) set.multi = flag(b.multi, "bad_poll") ? 1 : 0;
    if (b.anonymous !== undefined) set.anonymous = flag(b.anonymous, "bad_poll") ? 1 : 0;
    if (Object.keys(set).length) Object.assign(t, set, { updated_at: Date.now() });
    emit(everyone(), "meta", { kind: "poll_templates" });
    return { template: template(t) };
  });
  on("DELETE", "/api/poll-templates/:id", ({ me, p }) => {
    const t = db.pollTemplates.find(x => x.id === int(p.id, "no_template")) || fail(404, "no_template");
    if (!mayEdit(me, t)) fail(403, "not_allowed");
    db.pollTemplates = db.pollTemplates.filter(x => x !== t); emit(everyone(), "meta", { kind: "poll_templates" });
    return { ok: true };
  });
}
