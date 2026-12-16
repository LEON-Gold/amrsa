import { PRIVATE_TITLE } from "../taskrules.js";
import { BUCKETS, DAY, dayKey, dayOf, ensureReportTables, holidayOf, personDay, settings, snapshotDue, takeSnapshot, weekday } from "./reports.js";
import { admin, clock, db, drop, emit, env, fail, flush, int, load, next, on, save, str, user } from "./core.js";
import { insider, remind } from "./tasks.js";

// ---- phase 1d: reports, daily reports, holidays, the 17:00 record (server/reports.mjs, daily.mjs, jobs.mjs) ----
const SNAPSHOT_TEXT = "گزارش کامل امروز آماده است", MAX_RANGE_DAYS = 93, MAX_BODY = 5000, BURST = 20, BURST_WIN = 60e3;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;                   // SQLite's text order (code points), not the Persian collation
const nullsLast = (a, b) => (a == null) - (b == null) || (a == null ? 0 : cmp(a, b));
const teamName = id => db.teams.find(t => t.id === id)?.name ?? null;
// REPORT_SCOPE: CEO everyone, manager own team (and self), member/secretary only themselves; is_admin gives nothing extra
const inScope = (me, id, team) => id === me.id || me.role === "ceo" || (me.role === "manager" && me.team_id != null && team === me.team_id);
// SSE "report" {kind:"dirty"} to the CEO(s) and the team managers of these people (the server debounces it by 5 s)
export function dirty(ids) {
  const to = new Set(db.users.filter(u => u.role === "ceo" && u.active).map(u => u.id));
  for (const id of new Set(ids)) { const p = user(id); if (p?.team_id != null) for (const m of db.users) if (m.role === "manager" && m.active && m.team_id === p.team_id) to.add(m.id); }
  emit([...to], "report", { kind: "dirty" });
}
const workDay = key => settings(env).workDays.includes(weekday(dayOf(key))) && holidayOf(db, key) == null;
const dayInfo = key => ({ day: key, work_day: workDay(key), holiday: holidayOf(db, key) });
const dueOfDay = key => { const d0 = dayOf(key); return d0 == null || !workDay(key) ? null : snapshotDue(d0, settings(env)); };
const dayArg = (v, code = "bad_day") => { const d0 = dayOf(v); if (d0 == null) fail(400, code); return d0; };
const dayKeys = (from0, to0) => { const out = []; for (let t = from0; t <= to0; t += DAY) out.push(dayKey(t)); return out; };
const dailyOf = (uid, key) => db.daily.find(r => r.user_id === uid && r.day === key) || null;
const takenAt = key => { const ts = db.snaps.filter(s => s.day === key).map(s => s.taken_at); return ts.length ? Math.min(...ts) : null; };
const cutoff = (key, d0) => takenAt(key) ?? (workDay(key) ? snapshotDue(d0, settings(env)) : null);
const liveReport = (uid, key, cut) => { const r = dailyOf(uid, key); return r && { body: r.body, updated_at: r.updated_at, late_edit: cut != null && r.updated_at > cut }; };
const countsOf = s => ({ overdue: s.n_overdue, done_late: s.n_done_late, doing: s.n_doing, todo: s.n_todo, done_on_time: s.n_done_on_time });
const sum = list => Object.fromEntries(BUCKETS.map(b => [b, list.reduce((n, x) => n + (x ? x[b] : 0), 0)]));
const byTeamName = (a, b) => nullsLast(a.team_name, b.team_name) || cmp(a.name, b.name) || (a.user_id ?? a.id) - (b.user_id ?? b.id);
const mask = (me, uid, list) => me.id === uid ? list : list.map(t => { const c = db.tasks.find(x => x.id === t.task_id);   // 3a: private then or now; its maker and people see it
  return (t.private || c?.private) && !(c && insider(me, c)) ? { ...t, title: PRIVATE_TITLE } : t; });
const snapTasksOf = (key, uid) => db.snapTasks.filter(t => t.day === key && t.user_id === uid)
  .sort((a, b) => BUCKETS.indexOf(a.bucket) - BUCKETS.indexOf(b.bucket) || (a.due_at == null) - (b.due_at == null) || (a.due_at ?? 0) - (b.due_at ?? 0) || a.task_id - b.task_id)
  .map(({ task_id, title, private: p0, priority, progress, due_at, done_at, created_by_name, bucket, late_ms, overdue_days }) => ({ task_id, title, private: p0 ?? 0, priority, progress, due_at, done_at, created_by_name, bucket, late_ms, overdue_days }));

// «امروز چه کردم»: one per person per Tehran day, written and edited only that day; the CEO is exempt
const dailyRecent = new Map();
const dailyThrottle = me => { const t = clock(), list = (dailyRecent.get(me.id) || []).filter(x => t - x < BURST_WIN);
  if (list.length >= BURST) fail(429, "too_fast"); list.push(t); dailyRecent.set(me.id, list); };
const dayParam = (v, dflt) => { if (v == null || v === "") return dflt; if (dayOf(v) == null) fail(400, "bad_day"); return v; };
const dailyRow = (r, due) => r && ({ day: r.day, body: r.body, created_at: r.created_at, updated_at: r.updated_at, late: due != null && r.updated_at > due });

// the 17:00 record (Thursday 13:00) of today, if due and not yet claimed (claim once per day; a missed day is never invented).
// No background clock in the demo (ADR-017): it runs on every request and when the page is opened or comes back into focus.
// force: the demo's «ساخت گزارش ۱۷ همین حالا» — today, now, even before 17:00 or on a rest day (still once per day).
function maybeSnapshot(now, force = false) {
  const key = dayKey(now), d0 = dayOf(key), s = settings(env);
  if (!force && !workDay(key)) return null;
  const due = force ? Math.min(now, snapshotDue(d0, s)) : snapshotDue(d0, s);
  if (!force && now < due) return null;
  if (db.jobRuns.some(r => r.name === "snapshot" && r.day === key)) return null;
  db.jobRuns.push({ name: "snapshot", day: key, started_at: now, finished_at: now, ok: 1, error: null });
  takeSnapshot(db, key, due, now);
  const to = db.users.filter(u => u.active && (u.role === "ceo" || (u.role === "manager" && u.team_id != null))).map(u => u.id);
  for (const u of to) db.notes.push({ id: next("notes"), user_id: u, task_id: null, letter_id: null, report_day: key, kind: "report", text: SNAPSHOT_TEXT, at: now, read_at: null });
  emit(to, "note", { kind: "report", report_day: key }); emit(to, "report", { kind: "snapshot", day: key });
  return key;
}
export const tick = () => { ensureReportTables(db); remind(); return maybeSnapshot(clock()); };
// the demo-only button: take today's record now; returns the day or null (already taken today)
export function snapshotNow() { load(); const day = maybeSnapshot(clock(), true); save(); flush(); return day; }
if (typeof window !== "undefined" && typeof addEventListener === "function") {
  const run = () => { if (typeof document !== "undefined" && document.hidden) return; try { load(); if (tick()) save(); flush(); } catch { drop(); } };
  addEventListener("focus", run); addEventListener("visibilitychange", run); addEventListener("pageshow", run);
}

export function routes() {
  on("GET", "/api/reports/live", ({ me, q }) => {
    const at = clock(), d0 = dayOf(dayKey(at)), key = dayKey(at), t = q.get("team");
    const team = t == null || t === "" ? null : int(t, "bad_team");
    const all = db.users.filter(u => u.active && inScope(me, u.id, u.team_id ?? null))
      .map(u => ({ id: u.id, name: u.name, role: u.role, team_id: u.team_id ?? null, team_name: teamName(u.team_id) })).sort(byTeamName);
    const teams = [...new Map(all.filter(u => u.team_id != null).map(u => [u.team_id, { id: u.team_id, name: u.team_name }])).values()];
    const cut = cutoff(key, d0);
    const people = all.filter(u => team == null || u.team_id === team).map(u => { const p = personDay(db, u.id, at);
      return { ...u, counts: p.counts, tasks: mask(me, u.id, p.tasks), report: liveReport(u.id, key, cut), report_exempt: u.role === "ceo" }; });
    return { now: at, day: key, day_start: d0, ...dayInfo(key), snapshot_at: takenAt(key), cutoff: cut,
      scope: me.role === "ceo" ? "all" : me.role === "manager" && me.team_id ? "team" : "self", team, teams, totals: sum(people.map(p => p.counts)), people };
  });
  on("GET", "/api/reports/days", ({ me, q }) => {
    const g = k => q.get(k) || null;
    const to0 = g("to") ? dayArg(g("to")) : dayOf(dayKey(clock())), from0 = g("from") ? dayArg(g("from")) : to0 - 29 * DAY;
    if (from0 > to0) fail(400, "bad_range");
    if (Math.round((to0 - from0) / DAY) + 1 > MAX_RANGE_DAYS) fail(400, "range_too_long", { max: MAX_RANGE_DAYS });
    const from = dayKey(from0), to = dayKey(to0);
    const rows = db.snaps.filter(s => s.day >= from && s.day <= to && inScope(me, s.user_id, s.team_id ?? null));
    const days = dayKeys(from0, to0).map(k => {
      const people = rows.filter(s => s.day === k).sort(byTeamName).map(s => ({ user_id: s.user_id, name: s.name, role: s.role, team_id: s.team_id, team_name: s.team_name,
        counts: countsOf(s), report: s.report_body != null, report_later: s.report_body == null && !!dailyOf(s.user_id, k) }));
      const t = takenAt(k);
      return { ...dayInfo(k), recorded: t != null, taken_at: t, totals: sum(people.map(p => p.counts)), people };
    });
    return { from, to, days };
  });
  on("GET", "/api/reports/days/:day", ({ me, p }) => {
    const key = p.day, due = snapshotDue(dayArg(key), settings(env)), t = takenAt(key);
    if (t == null) return { ...dayInfo(key), recorded: false };
    const people = db.snaps.filter(s => s.day === key && inScope(me, s.user_id, s.team_id ?? null)).sort(byTeamName).map(s => { const now = dailyOf(s.user_id, key);
      return { user_id: s.user_id, name: s.name, role: s.role, team_id: s.team_id, team_name: s.team_name, taken_at: s.taken_at, counts: countsOf(s),
        tasks: mask(me, s.user_id, snapTasksOf(key, s.user_id)),
        report: s.report_body == null ? null : { body: s.report_body, updated_at: s.report_at, late: s.report_at > due },
        late_edit: now && now.updated_at > s.taken_at ? { body: now.body, updated_at: now.updated_at } : null }; });
    return { ...dayInfo(key), recorded: true, due_at: due, taken_at: t, totals: sum(people.map(x => x.counts)), people };
  });
  on("GET", "/api/reports/person/:id", ({ me, p, q }) => {
    const id = int(p.id), n = q.get("days"), days = n == null || n === "" ? 30 : Number(n);
    if (!Number.isSafeInteger(days) || days < 1 || days > MAX_RANGE_DAYS) fail(400, "bad_days", { max: MAX_RANGE_DAYS });
    const u = user(id); if (!u || !inScope(me, u.id, u.team_id ?? null)) fail(404, "no_person");
    const person = { id: u.id, name: u.name, role: u.role, team_id: u.team_id ?? null, team_name: teamName(u.team_id), active: !!u.active };
    const at = clock(), key = dayKey(at), d0 = dayOf(key), from0 = d0 - (days - 1) * DAY, from = dayKey(from0);
    const rows = new Map(db.snaps.filter(s => s.user_id === id && s.day >= from && s.day <= key && inScope(me, s.user_id, s.team_id ?? null)).map(s => [s.day, s]));
    const list = dayKeys(from0, d0).reverse().map(k => { const s = rows.get(k), now = s ? dailyOf(id, k) : null;
      return { ...dayInfo(k), recorded: !!s, taken_at: s?.taken_at ?? null, counts: s ? countsOf(s) : null,
        report: s && s.report_body != null ? { body: s.report_body, updated_at: s.report_at, late: s.report_at > snapshotDue(dayOf(k), settings(env)) } : null,
        late_edit: now && now.updated_at > s.taken_at ? { body: now.body, updated_at: now.updated_at } : null }; });
    const pd = person.active ? personDay(db, id, at) : null;
    return { person, from, to: key, today: pd && { day: key, counts: pd.counts, tasks: mask(me, id, pd.tasks), report: liveReport(id, key, cutoff(key, d0)) },
      totals: sum(list.map(d => d.counts)), days: list };
  });

  on("GET", "/api/daily-reports/mine", ({ me, q }) => {
    const today = dayKey(clock()), day = dayParam(q.get("day"), today);
    return { day, today, editable: day === today, exempt: me.role === "ceo", report: dailyRow(dailyOf(me.id, day), dueOfDay(day)) || null };
  });
  on("PUT", "/api/daily-reports/mine", ({ me, body: b }) => {
    const text = str(b.body, MAX_BODY, "bad_body"), t = clock(), today = dayKey(t);
    if (b.day !== undefined && b.day !== today) fail(409, "day_closed", { today });
    dailyThrottle(me);
    const r = dailyOf(me.id, today);
    if (r) Object.assign(r, { body: text, updated_at: t }); else db.daily.push({ id: next("daily"), user_id: me.id, day: today, body: text, created_at: t, updated_at: t });
    dirty([me.id]);
    return { report: dailyRow(dailyOf(me.id, today), dueOfDay(today)) };
  });
  on("GET", "/api/daily-reports", ({ me, q }) => {
    const day = dayParam(q.get("day"), dayKey(clock())), tq = q.get("team"), teamId = tq == null || tq === "" ? null : int(tq, "bad_team");
    let who = db.users.filter(u => u.active);
    const teamThen = u => { const s = db.snaps.find(x => x.day === day && x.user_id === u.id); return s ? s.team_id ?? null : u.team_id ?? null; };   // the team that day
    if (me.role === "ceo") { if (teamId != null) who = who.filter(u => teamThen(u) === teamId); }
    else if (me.role === "manager" && me.team_id != null) who = teamId != null && teamId !== me.team_id ? [] : who.filter(u => teamThen(u) === me.team_id);
    else who = who.filter(u => u.id === me.id);
    const due = dueOfDay(day);
    const people = who.map(u => ({ u, team_name: teamName(u.team_id) }))
      .sort((a, b) => nullsLast(a.team_name, b.team_name) || (a.u.role !== "manager") - (b.u.role !== "manager") || cmp(a.u.name, b.u.name))
      .map(({ u, team_name }) => { const r = dailyOf(u.id, day);
        return { user_id: u.id, name: u.name, role: u.role, team_id: u.team_id ?? null, team_name, exempt: u.role === "ceo", report: r ? dailyRow(r, due) : null }; });
    return { day, work_day: due != null, snapshot_at: due, people, written: people.filter(x => x.report).length, missing: people.filter(x => !x.report && !x.exempt).map(x => x.user_id) };
  });
  on("GET", "/api/admin/holidays", ({ me }) => { admin(me); return { holidays: [...db.holidays].sort((a, b) => cmp(a.day, b.day)).map(({ day, title }) => ({ day, title })) }; });
  on("POST", "/api/admin/holidays", ({ me, body: b }) => { admin(me);
    if (typeof b.day !== "string" || dayOf(b.day) == null) fail(400, "bad_day");
    const title = str(b.title, 100, "bad_title"), h = db.holidays.find(x => x.day === b.day);
    if (h) h.title = title; else db.holidays.push({ day: b.day, title });
    return [201, { holiday: { day: b.day, title } }];
  });
  on("DELETE", "/api/admin/holidays/:day", ({ me, p }) => { admin(me);
    if (dayOf(p.day) == null) fail(400, "bad_day");
    const n = db.holidays.length; db.holidays = db.holidays.filter(x => x.day !== p.day); if (db.holidays.length === n) fail(404, "no_holiday");
    return { ok: true };
  });
}
