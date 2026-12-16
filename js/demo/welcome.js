// ---- welcome and help: the same as server/welcome.mjs (API-3c "Welcome and help") ----
// Works on the raw state object, so the seeds, load() and the routes all use it. One help room and one welcome letter per active user.
import { HELP_TITLE, HELP_MESSAGES, WELCOME_LETTER } from "../welcome.js";

const nextOf = (db, k) => (db.seq[k] = (db.seq[k] || 0) + 1);
export function helpRoom(db, uid, now = Date.now()) {
  const have = db.convs.filter(c => c.kind === "group" && c.system === "help" && db.members.some(m => m.conversation_id === c.id && m.user_id === uid)).sort((a, b) => a.id - b.id)[0];
  if (have) return have;
  const c = { id: nextOf(db, "convs"), kind: "group", title: HELP_TITLE, team_id: null, direct_key: null, created_by: null, created_at: now, last_message_id: 0, last_message_at: null, channel: 0, open: 0, about: "", system: "help" };
  db.convs.push(c);
  db.members.push({ conversation_id: c.id, user_id: uid, role: "member", source: "manual", joined_at: now, last_read_id: 0, last_read_at: null, muted: 0 });
  for (const body of HELP_MESSAGES) { const m = { id: nextOf(db, "messages"), conversation_id: c.id, user_id: null, kind: "system", body, reply_to: null, created_at: now, edited_at: null, deleted_at: null,
    poll_id: null, task_id: null, forward_of: null, forward_name: null, pinned_at: null, pinned_by: null }; db.messages.push(m); c.last_message_id = m.id; c.last_message_at = now; }
  return c;
}
export function welcomeLetter(db, uid, now = Date.now()) {
  if (db.letters.some(l => l.system && l.created_by === uid)) return;
  const id = nextOf(db, "letters");
  db.letters.push({ id, subject: WELCOME_LETTER.subject, body: WELCOME_LETTER.body, priority: "normal", reply_to: null, created_by: uid, created_at: now, updated_at: now, sent_at: now, state: "open", closed_at: null, deleted_at: null, system: 1 });
  db.lrec.push({ letter_id: id, user_id: uid, kind: "to", via_action: null, added_at: now, read_at: null, archived_at: null });
}
export function welcome(db, uid, now = Date.now()) {
  const u = db.users.find(x => x.id === uid); if (!u?.active) return;
  if (db.convs) helpRoom(db, uid, now);
  if (db.letters) welcomeLetter(db, uid, now);
}
export const welcomeAll = (db, now = Date.now()) => { for (const u of db.users.filter(x => x.active).sort((a, b) => a.id - b.id)) welcome(db, u.id, now); };
