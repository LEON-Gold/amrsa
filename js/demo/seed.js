// Made-up sample data for the demo («plain»: seed() alone, as the contract test uses it; core.load adds seed-busy.js and drops the flag) (the same people and tasks as tools/seed-demo.mjs). Times are relative to the first visit.
const TEHRAN = 3.5 * 3600e3;
export function seed(now) {
  const H = 3600e3, D = 864e5, d0 = Math.floor((now + TEHRAN) / D) * D - TEHRAN, P = "demo-pass-1";
  const db = { plain: 1, seq: {}, users: [], teams: [], tasks: [], assignees: [], checklist: [], comments: [], files: [], events: [], notes: [] };
  const next = k => (db.seq[k] = (db.seq[k] || 0) + 1);
  const team = name => { const id = next("teams"); db.teams.push({ id, name, created_at: now }); return id; };
  const T = { sales: team("فروش"), recv: team("مطالبات"), fin: team("مالی"), mgmt: team("مدیریت") }, U = {};
  const u = (username, name, role, team_id, owner) => { U[username] = next("users");
    db.users.push({ id: U[username], username, name, password: P, role, team_id, is_admin: owner ? 1 : 0, is_owner: owner ? 1 : 0, active: 1, created_at: now,
      last_seen: ["sales1", "sales.mgr", "ceo"].includes(username) ? now - 60e3 : null }); };
  u("owner", "مدیر سامانه (نمونه)", "ceo", T.mgmt, true);
  u("ceo", "مدیرعامل نمونه", "ceo", T.mgmt); u("secretary", "منشی نمونه", "secretary", T.mgmt);
  u("sales.mgr", "مدیر فروش نمونه", "manager", T.sales); u("sales1", "کارمند فروش ۱", "member", T.sales); u("sales2", "کارمند فروش ۲", "member", T.sales);
  u("recv.mgr", "مدیر مطالبات نمونه", "manager", T.recv); u("recv1", "کارمند مطالبات ۱", "member", T.recv);
  u("fin.mgr", "مدیر مالی نمونه", "manager", T.fin); u("fin1", "کارمند مالی ۱", "member", T.fin);
  const task = (by, to, title, description, due_at, x = {}) => {
    const id = next("tasks"), done = x.status === "done";
    db.tasks.push({ id, title, description, status: x.status || "todo", priority: x.priority || "normal", progress: done ? 100 : x.progress || 0, due_at, remind_at: null, reminded: 0,
      created_by: U[by], created_at: now - 2 * D, updated_at: now - H, done_at: done ? (x.doneAt || now - 2 * H) : null, deleted_at: null });
    for (const k of to) db.assignees.push({ task_id: id, user_id: U[k], seen_at: x.unseen ? null : now - 2 * D });   // 3c: seen_at null = «جدید»
    db.events.push({ id: next("events"), task_id: id, user_id: U[by], kind: "created", data: { title }, at: now - 2 * D });
    (x.checklist || []).forEach((text, pos) => db.checklist.push({ id: next("checklist"), task_id: id, text, done: pos === 0 ? 1 : 0, pos }));
  };
  task("ceo", ["sales.mgr"], "گزارش فروش هفته به تفکیک برند", "فروش این هفته‌ی هر پنج برند را جدا کن و با هفته‌ی قبل مقایسه کن.\nنمودار لازم نیست؛ جدول کافی است.", d0 + 17 * H, { priority: "high", checklist: ["گرفتن عددها از انبار", "جدول مقایسه", "ارسال برای مدیرعامل"] });
  task("ceo", ["recv1", "recv.mgr"], "پیگیری چک‌های برگشتی آذر", "فهرست چک‌های برگشتی را با تاریخ و مبلغ دربیاور و با هر مشتری تماس بگیر.", d0 - D + 16 * H, { priority: "high" });
  task("ceo", ["fin.mgr"], "بستن حساب‌های پایان ماه", "طبق دستورالعمل جدید، حساب‌ها تا ۲۸ هر ماه بسته شود.", d0 + 3 * D + 14 * H);
  task("sales.mgr", ["sales1"], "تماس با پخش‌کننده‌های شمال", "از هر پخش‌کننده بپرس موجودی کدام کالاها کم است.", d0 + 12 * H, { status: "doing", progress: 40, unseen: true });
  task("sales.mgr", ["sales2"], "به‌روز کردن فهرست قیمت", "قیمت‌های جدید را در فهرست وارد کن و نسخه‌ی PDF بفرست.", d0 - 2 * D + 12 * H);
  task("sales1", ["sales1"], "آماده کردن نمونه‌ها برای نمایشگاه", "", d0 + D + 10 * H);
  task("ceo", ["secretary"], "هماهنگی جلسه‌ی هیئت‌مدیره", "اتاق، پذیرایی و دعوت‌نامه.", d0 + D + 23 * H + 59 * 60e3);
  task("fin.mgr", ["fin1"], "تطبیق صورت‌حساب بانک", "", null);
  task("ceo", ["sales1"], "ارسال کاتالوگ به مشتری تازه", "", d0 - D, { status: "done", doneAt: now - 3 * H });
  task("recv.mgr", ["recv1"], "گزارش مطالبات معوق", "", d0 + 15 * H, { status: "done", doneAt: now - H });
  return db;
}
