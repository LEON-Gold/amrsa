// Made-up chat for the demo: a group per team and «اطلاعیه‌ها» (ids 1–5, the same order the real server makes them),
// one direct chat and a few messages. Also adds chat to a demo saved before chat existed.
import { helpRoom } from "./welcome.js";

export function seedChat(db, now) {
  if (db.convs) return db;
  Object.assign(db, { convs: [], members: [], messages: [] });
  db.seq.convs = 0; db.seq.messages = 0;
  const next = k => (db.seq[k] = (db.seq[k] || 0) + 1);
  const conv = (kind, title, extra = {}) => { const c = { id: next("convs"), kind, title, team_id: null, direct_key: null, created_by: null, created_at: now - 3 * 864e5, last_message_id: 0, last_message_at: null, ...extra }; db.convs.push(c); return c; };
  const join = (c, uid, x = {}) => db.members.push({ conversation_id: c.id, user_id: uid, role: "member", source: "team", joined_at: c.created_at, last_read_id: 0, last_read_at: null, muted: 0, ...x });
  const active = db.users.filter(u => u.active);
  for (const t of db.teams) { const c = conv("team", t.name, { team_id: t.id }); for (const u of active.filter(u => u.team_id === t.id)) join(c, u.id); }
  const ann = conv("announce", "اطلاعیه‌ها"); for (const u of active) join(ann, u.id);
  const U = Object.fromEntries(db.users.map(u => [u.username, u.id]));
  const ceo = U.ceo, sec = U.secretary;
  const dm = conv("direct", null, { direct_key: [ceo, sec].sort((a, b) => a - b).join(":"), created_by: ceo });
  join(dm, ceo, { source: "manual" }); join(dm, sec, { source: "manual" });
  const say = (c, uid, body, ago) => {
    const m = { id: next("messages"), conversation_id: c.id, user_id: uid, kind: "text", body, reply_to: null, created_at: now - ago, edited_at: null, deleted_at: null };
    db.messages.push(m); c.last_message_id = m.id; c.last_message_at = m.created_at;
    const me = db.members.find(x => x.conversation_id === c.id && x.user_id === uid); if (me) { me.last_read_id = m.id; me.last_read_at = m.created_at; }
    return m;
  };
  const sales = db.convs.find(c => c.kind === "team" && c.team_id === db.teams[0].id);
  say(sales, U["sales.mgr"], "صبح بخیر. گزارش فروش هفته را تا ساعت ۱۷ کامل کنیم.", 5 * 3600e3);
  say(sales, U.sales1, "موجودی پخش‌کننده‌های شمال را گرفتم، تا ظهر می‌فرستم.", 4 * 3600e3);
  say(ann, ceo, "جلسه‌ی ماهانه‌ی همه‌ی واحدها پنجشنبه ساعت ۱۰ در اتاق جلسات.", 26 * 3600e3);
  say(dm, ceo, "لطفاً جلسه‌ی هیئت‌مدیره را هماهنگ کن.", 3 * 3600e3);
  say(dm, sec, "چشم، دعوت‌نامه‌ها امروز فرستاده می‌شود.", 2.5 * 3600e3);
  // 3c: an open channel, a pinned message, a poll and a shared task card (all made up)
  Object.assign(db, { polls: db.polls ?? [], pollOptions: db.pollOptions ?? [], pollVotes: db.pollVotes ?? [], pollTemplates: db.pollTemplates ?? [], mentions: db.mentions ?? [] });
  const chn = conv("group", "تابلوی خبرهای داخلی", { channel: 1, open: 1, about: "کانال نمونه: فقط مدیران کانال می‌نویسند؛ بقیه می‌خوانند و رأی می‌دهند.", created_by: ceo });
  join(chn, ceo, { source: "manual", role: "admin" }); join(chn, U["sales.mgr"], { source: "manual" }); join(chn, U.sales1, { source: "manual" });
  say(chn, ceo, "به کانال نمونه خوش آمدید. هر کس بخواهد می‌تواند از فهرست کانال‌ها به آن بپیوندد.", 20 * 3600e3);
  const pin = db.messages.find(m => m.conversation_id === sales.id && m.user_id === U["sales.mgr"]);
  Object.assign(pin, { pinned_at: now - 3.9 * 3600e3, pinned_by: U["sales.mgr"] });
  say(sales, null, "مدیر فروش نمونه پیامی را سنجاق کرد", 3.9 * 3600e3).kind = "system";
  const poll = { id: next("polls"), conversation_id: sales.id, message_id: null, question: "جلسه‌ی هفتگی تیم کدام روز باشد؟", multi: 0, anonymous: 0, closes_at: null, closed_at: null, closed_by: null, created_by: U["sales.mgr"], created_at: now - 3 * 3600e3 };
  db.polls.push(poll);
  for (const [pos, text] of ["شنبه", "یکشنبه", "دوشنبه"].entries()) db.pollOptions.push({ id: next("pollOptions"), poll_id: poll.id, text, pos });
  const pm = say(sales, U["sales.mgr"], poll.question, 3 * 3600e3); pm.poll_id = poll.id; poll.message_id = pm.id;
  db.pollVotes.push({ poll_id: poll.id, option_id: db.pollOptions.find(o => o.poll_id === poll.id).id, user_id: U.sales1, at: now - 2.8 * 3600e3 });
  const shared = db.tasks.find(t => t.created_by === U["sales.mgr"]);   // a sales task the whole team may see
  if (shared) { say(sales, U["sales.mgr"], "این کار را همه دنبال کنیم.", 3600e3).task_id = shared.id;
    db.events.push({ id: next("events"), task_id: shared.id, user_id: U["sales.mgr"], kind: "shared", data: { to: [sales.title] }, at: now - 3600e3 }); }
  for (const u of active) helpRoom(db, u.id, now - 3 * 864e5);   // 3c: everyone's «راهنمای اَمرسا»
  return db;
}
