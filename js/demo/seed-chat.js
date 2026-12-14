// Made-up chat for the demo: a group per team and «اطلاعیه‌ها» (ids 1–5, the same order the real server makes them),
// one direct chat and a few messages. Also adds chat to a demo saved before chat existed.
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
  };
  const sales = db.convs.find(c => c.kind === "team" && c.team_id === db.teams[0].id);
  say(sales, U["sales.mgr"], "صبح بخیر. گزارش فروش هفته را تا ساعت ۱۷ کامل کنیم.", 5 * 3600e3);
  say(sales, U.sales1, "موجودی پخش‌کننده‌های شمال را گرفتم، تا ظهر می‌فرستم.", 4 * 3600e3);
  say(ann, ceo, "جلسه‌ی ماهانه‌ی همه‌ی واحدها پنجشنبه ساعت ۱۰ در اتاق جلسات.", 26 * 3600e3);
  say(dm, ceo, "لطفاً جلسه‌ی هیئت‌مدیره را هماهنگ کن.", 3 * 3600e3);
  say(dm, sec, "چشم، دعوت‌نامه‌ها امروز فرستاده می‌شود.", 2.5 * 3600e3);
  return db;
}
