// Made-up phase 1d data for the demo: the last 10 work days recorded at 17:00 (Thursday 13:00) with daily reports, one
// made-up holiday, one work day with no record (as if the server had been down: never invented), and a few more of today's
// tasks so every bucket shows. Past records are replayed from the tasks as they stood then, with demo/reports.js — the
// same count the live mock uses. Also adds reports to a demo saved before phase 1d.
import { dayStart, dayKey, dayOf, weekday, settings, snapshotDue, takeSnapshot, ensureReportTables, DAY } from "./reports.js";

const H = 3600e3, M = 60e3;
const TITLES = ["پیگیری سفارش‌های معوق", "به‌روز کردن موجودی انبار", "تماس با مشتری‌های تازه", "تهیه‌ی پیش‌فاکتور", "بررسی صورت‌حساب‌ها",
  "هماهنگی ارسال بار", "تنظیم صورت‌جلسه", "پیگیری چک‌های دریافتی", "گزارش هفتگی واحد", "بایگانی اسناد ماه", "پاسخ به نامه‌های رسیده", "بازبینی قراردادها"];
const BODIES = ["گزارش نمونه: پیگیری سفارش‌ها و دو تماس با مشتری.", "گزارش نمونه: کارهای عقب‌افتاده را جلو بردم.", "گزارش نمونه: جلسه‌ی واحد و تقسیم کارهای هفته.",
  "گزارش نمونه: پیش‌فاکتورها آماده و ارسال شد.", "گزارش نمونه: بررسی اسناد و بایگانی.", "گزارش نمونه: هماهنگی با انبار برای ارسال."];

export function seedReports(db, now, env = {}) {
  if (db.snaps) return db;
  ensureReportTables(db);
  const s = settings(env), d0 = dayStart(now), next = k => (db.seq[k] = (db.seq[k] || 0) + 1);
  const U = Object.fromEntries(db.users.map(u => [u.username, u.id])), ceo = U.ceo ?? db.users.find(u => u.role === "ceo")?.id;
  const workers = db.users.filter(u => u.active && u.role !== "ceo");
  const mgrOf = u => db.users.find(m => m.role === "manager" && m.team_id === u.team_id && m.id !== u.id)?.id ?? ceo;
  const task = (by, to, title, x) => {
    const id = next("tasks"), t = { id, title, description: "", status: "todo", priority: "normal", progress: 0, due_at: null, remind_at: null, reminded: 0,
      created_by: by, created_at: now, updated_at: now, done_at: null, deleted_at: null, ...x };
    if (t.done_at != null && t.done_at >= now) Object.assign(t, { status: "doing", done_at: null, progress: 60 });   // not finished yet: still open today
    t.progress = t.status === "done" ? 100 : t.progress; t.updated_at = t.done_at ?? t.created_at;
    db.tasks.push(t); for (const u of to) db.assignees.push({ task_id: id, user_id: u, seen_at: t.created_at });
    db.events.push({ id: next("events"), task_id: id, user_id: by, kind: "created", data: { title }, at: t.created_at });
    if (t.status === "done") db.events.push({ id: next("events"), task_id: id, user_id: to[0] ?? by, kind: "status", data: { from: "doing", to: "done" }, at: t.done_at });
    return t;
  };

  // the last 12 work days before today, newest first; [3] becomes a holiday, [6] has no record
  const days = []; for (let t = d0 - DAY; days.length < 12; t -= DAY) if (s.workDays.includes(weekday(t))) days.push(dayKey(t));
  db.holidays.push({ day: days[3], title: "تعطیلی نمونه" });
  const recorded = days.filter((_, i) => i !== 3 && i !== 6).slice(0, 10).reverse();   // oldest first
  const gap = days[6];

  // past work: per person per work day a made-up pattern (done on time, done late, finished a day late, in progress…)
  const doingFrom = new Map();
  let n = 0;
  for (const [di, key] of [...days].reverse().entries()) {
    if (key === days[3]) continue;                                 // nobody works on the holiday
    const k0 = dayOf(key);
    for (const u of workers) {
      const h = (di * 7 + u.id * 3) % 5, by = mgrOf(u), title = () => TITLES[n++ % TITLES.length];
      if (h === 0 || h === 4) task(by, [u.id], title(), { status: "done", created_at: k0 - 2 * DAY, due_at: k0 + 15 * H, done_at: k0 + 10 * H });
      if (h === 1 || h === 4) task(by, [u.id], title(), { status: "done", priority: "high", created_at: k0 - 4 * DAY, due_at: k0 - 2 * DAY + 12 * H, done_at: k0 + 11 * H });
      if (h === 2) task(by, [u.id], title(), { status: "done", created_at: k0 - DAY, due_at: k0 + 9 * H, done_at: k0 + DAY + 9 * H + 30 * M });
      if (h === 3) { const t = task(by, [u.id], title(), { status: "done", created_at: k0 - 3 * DAY, due_at: k0 + 2 * DAY + 16 * H, done_at: k0 + 2 * DAY + 10 * H });
        doingFrom.set(t.id, k0 + 9 * H); }
    }
  }

  // today: a few more, so every bucket shows on the live report
  const mid = d0 + Math.max(0, Math.floor((now - d0) / 2));
  if (U.sales2) task(U["sales.mgr"], [U.sales2], "ارسال پیش‌فاکتور به مشتری", { status: "done", created_at: d0 - DAY, due_at: d0 + 23 * H, done_at: now - d0 > H ? mid : now });
  if (U.fin1) task(U["fin.mgr"], [U.fin1], "تهیه‌ی فهرست پرداخت‌های هفته", { status: "doing", progress: 60, created_at: d0 - 2 * DAY, due_at: d0 + 2 * DAY + 12 * H });
  if (U["recv.mgr"]) task(ceo, [U["recv.mgr"]], "جلسه با واحد مالی درباره‌ی مطالبات", { status: "doing", progress: 30, created_at: d0 - 3 * DAY, due_at: d0 - DAY + 12 * H });
  if (U["fin.mgr"]) task(ceo, [U["fin.mgr"]], "بازبینی بودجه‌ی ماه", { status: "done", priority: "high", created_at: d0 - 4 * DAY, due_at: d0 - DAY + 10 * H, done_at: now - d0 > H ? mid - 20 * M : now });

  // a task's state at time `at` (replay): not yet made → left out; finished later → still open then
  const asOf = at => ({ ...db, tasks: db.tasks.filter(t => t.created_at <= at).map(t => t.done_at != null && t.done_at >= at
    ? { ...t, status: doingFrom.has(t.id) && doingFrom.get(t.id) <= at ? "doing" : "todo", progress: doingFrom.has(t.id) && doingFrom.get(t.id) <= at ? 50 : 0, done_at: null } : t) });

  const write = (uid, key, body, at) => { const r = db.daily.find(x => x.user_id === uid && x.day === key);
    if (r) Object.assign(r, { body, updated_at: at }); else db.daily.push({ id: next("daily"), user_id: uid, day: key, body, created_at: at, updated_at: at }); };
  const writers = db.users.filter(u => u.active);
  for (const [di, key] of recorded.entries()) {
    const due = snapshotDue(dayOf(key), s), taken = due + 20e3, late = [], edits = [];
    for (const u of writers) {
      const h = (di + u.id) % 9, body = BODIES[(di + u.id) % BODIES.length];
      if (u.role === "ceo" && h !== 1) continue;                   // the CEO is exempt; writes now and then
      if (h === 0) continue;                                       // «ننوشته»
      if (h === 5) { late.push([u.id, body]); continue; }          // written after the record («بعد از ۱۷»)
      write(u.id, key, body, due - (40 + u.id) * M);
      if (h === 7) edits.push([u.id, body + " (ویرایش بعد از ۱۷)"]);
    }
    takeSnapshot(asOf(due), key, due, taken);
    db.jobRuns.push({ name: "snapshot", day: key, started_at: taken, finished_at: taken, ok: 1, error: null });
    for (const [uid, body] of [...late, ...edits]) write(uid, key, body, due + 2 * H);
  }
  // the gap day still has its daily reports (people wrote; the record was missed)
  for (const u of workers.slice(0, 4)) write(u.id, gap, BODIES[u.id % BODIES.length], snapshotDue(dayOf(gap), s) - H);

  // the bell: the last record's note for the CEO(s) and the team managers
  const last = recorded.at(-1), lastAt = db.snaps.find(x => x.day === last)?.taken_at;
  for (const u of db.users.filter(u => u.active && (u.role === "ceo" || (u.role === "manager" && u.team_id != null))))
    db.notes.push({ id: next("notes"), user_id: u.id, task_id: null, letter_id: null, report_day: last, kind: "report", text: "گزارش کامل امروز آماده است", at: lastAt, read_at: lastAt + H });

  // today: two people have written already (if the work day has started)
  if (now - d0 > 9 * H) for (const k of ["sales1", "recv.mgr"]) if (U[k]) write(U[k], dayKey(now), BODIES[U[k] % BODIES.length], Math.min(now - 10 * M, d0 + 16 * H));
  return db;
}
