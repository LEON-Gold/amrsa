// Phase 1d core for the demo (ADR-017): Tehran days (a copy of server/time.mjs), personDay and the 17:00 record over the
// demo's localStorage data. The buckets themselves come from public/js/buckets.js, the same file the server uses.
// Used by demo/server.js (routes + tick) and demo/seed-reports.js (past days are recorded the same way).
import { bucket, countBuckets, BUCKETS, dayStart, TEHRAN, DAY } from "../buckets.js";
export { BUCKETS, dayStart, TEHRAN, DAY };

// ---- server/time.mjs ----
export const dayKey = t => new Date(dayStart(t) + TEHRAN).toISOString().slice(0, 10);
export const dayOf = key => {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const ms = Date.parse(key + "T00:00:00Z"); if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== key) return null;
  return ms - TEHRAN;
};
export const weekday = t => new Date(dayStart(t) + TEHRAN).getUTCDay();
const hm = (v, dflt) => { const m = /^(\d{1,2}):(\d{2})$/.exec(v || dflt); return (+m[1] * 60 + +m[2]) * 60e3; };
export const settings = (env = {}) => ({
  workDays: (env.WORK_DAYS || "6,0,1,2,3,4").split(",").map(Number),   // Sat–Thu
  snapshotAt: hm(env.SNAPSHOT_AT, "17:00"),
  snapshotAtThu: hm(env.SNAPSHOT_AT_THU, "13:00"),
});
export const snapshotDue = (d0, s = settings()) => d0 + (weekday(d0) === 4 ? s.snapshotAtThu : s.snapshotAt);

// the report tables, added to a demo saved before phase 1d
export const ensureReportTables = db => { for (const k of ["daily", "snaps", "snapTasks", "holidays", "jobRuns"]) db[k] ??= []; return db; };
export const holidayOf = (db, key) => db.holidays.find(h => h.day === key)?.title ?? null;
export const isWorkDay = (db, key, s) => s.workDays.includes(weekday(dayOf(key))) && holidayOf(db, key) == null;

// ---- server/reports.mjs personDay: one person's tasks on the Tehran day containing `at`, as of `at` ----
export function personDay(db, userId, at) {
  const d0 = dayStart(at), name = id => db.users.find(u => u.id === id)?.name ?? null;
  const mine = new Set(db.assignees.filter(a => a.user_id === userId).map(a => a.task_id));
  const tasks = [];
  for (const t of db.tasks) {
    if (!mine.has(t.id) || t.deleted_at || (t.status === "done" && !(t.done_at >= d0))) continue;
    const b = bucket(t, at, d0); if (!b) continue;
    tasks.push({ task_id: t.id, title: t.title, private: t.private ? 1 : 0, priority: t.priority, progress: t.progress, due_at: t.due_at, done_at: t.done_at,
      created_by_name: name(t.created_by), ...b });
  }
  tasks.sort((x, y) => BUCKETS.indexOf(x.bucket) - BUCKETS.indexOf(y.bucket) || (x.due_at ?? Infinity) - (y.due_at ?? Infinity) || x.task_id - y.task_id);
  return { tasks, counts: countBuckets(tasks) };
}

// ---- server/jobs.mjs snapshot(): every active person's day at `due`, with the daily report as it stands at `takenAt` ----
export function takeSnapshot(db, day, due, takenAt) {
  const team = id => db.teams.find(t => t.id === id)?.name ?? null;
  for (const p of db.users.filter(u => u.active).sort((a, b) => a.id - b.id)) {
    const { tasks, counts: c } = personDay(db, p.id, due);
    const r = db.daily.find(x => x.user_id === p.id && x.day === day);
    db.snaps.push({ day, user_id: p.id, name: p.name, team_id: p.team_id ?? null, team_name: team(p.team_id), role: p.role,
      n_done_on_time: c.done_on_time, n_done_late: c.done_late, n_doing: c.doing, n_overdue: c.overdue, n_todo: c.todo,
      report_body: r?.body ?? null, report_at: r?.updated_at ?? null, taken_at: takenAt });
    for (const t of tasks) db.snapTasks.push({ day, user_id: p.id, task_id: t.task_id, title: t.title, private: t.private ?? 0, bucket: t.bucket, priority: t.priority,
      progress: t.progress, due_at: t.due_at ?? null, done_at: t.done_at ?? null, late_ms: t.late_ms ?? null, overdue_days: t.overdue_days ?? null,
      created_by_name: t.created_by_name ?? null });
  }
}
