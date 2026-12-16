// Demo mock: the dashboard (server/dashboard.mjs).
import { PRIVATE_TITLE } from "../taskrules.js";
import { personDay } from "./reports.js";
import { dayStart, db, nameOf, on } from "./core.js";
import { letterCounts } from "./letters.js";
import { assignees, follow, hidden, visible } from "./tasks.js";

export function routes() {
  on("GET", "/api/dashboard", ({ me }) => {
    const now = Date.now(), d0 = dayStart(now), d1 = d0 + 864e5;
    const brief = t => ({ id: t.id, title: hidden(me, t) ? PRIVATE_TITLE : t.title, status: t.status, priority: t.priority, due_at: t.due_at, created_by_name: nameOf(t.created_by), assignees: assignees(t).map(id => ({ id, name: nameOf(id) })) });
    const mine = db.tasks.filter(t => visible(me, t) && t.status !== "done" && assignees(t).includes(me.id));
    const today = mine.filter(t => t.due_at != null && t.due_at >= now && t.due_at < d1).sort((a, b) => a.due_at - b.due_at);
    const overdue = mine.filter(t => t.due_at != null && t.due_at < now).sort((a, b) => a.due_at - b.due_at);
    const fol = db.tasks.filter(t => visible(me, t) && t.status !== "done" && follow(me, t)).sort((a, b) => (a.due_at == null) - (b.due_at == null) || a.due_at - b.due_at).slice(0, 100);
    const doneToday = db.tasks.filter(t => visible(me, t) && t.done_at >= d0 && assignees(t).includes(me.id)).length;
    let people = [];
    if (me.role === "ceo") people = db.users.filter(u => u.active);
    else if (me.role === "manager" && me.team_id) people = db.users.filter(u => u.active && u.team_id === me.team_id);
    const since = d0 - 29 * 864e5;
    // per-person numbers of the day come from personDay (public/js/buckets.js), like the server: doing = in progress and not overdue
    const team = people.sort((a, b) => a.name.localeCompare(b.name, "fa")).map(u => { const ts = db.tasks.filter(t => !t.deleted_at && assignees(t).includes(u.id)), c = personDay(db, u.id, now).counts;
      return { id: u.id, name: u.name, role: u.role, team_id: u.team_id, last_seen: u.last_seen,
        open: c.overdue + c.doing + c.todo, overdue: c.overdue, doing: c.doing, done_today: c.done_on_time + c.done_late,
        done30: ts.filter(t => t.status === "done" && t.done_at >= since).length,
        late30: ts.filter(t => t.status === "done" && t.done_at >= since && t.due_at != null && t.done_at > t.due_at).length }; });
    const teams = me.role === "ceo" ? db.teams.map(tm => { const rows = team.filter(u => u.team_id === tm.id);
      return { id: tm.id, name: tm.name, people: rows.length, open: rows.reduce((s, u) => s + u.open, 0), overdue: rows.reduce((s, u) => s + u.overdue, 0), done_today: rows.reduce((s, u) => s + u.done_today, 0) }; })
      .sort((a, b) => a.name.localeCompare(b.name, "fa")) : [];
    return { now, day_start: d0,
      counts: { today: today.length, overdue: overdue.length, follow: fol.length, follow_overdue: fol.filter(t => t.due_at != null && t.due_at < now).length, done_today: doneToday, open: mine.length },
      today: today.map(brief), overdue: overdue.map(brief), follow: fol.slice(0, 20).map(brief),
      letters: letterCounts(me), team, teams, scope: me.role === "ceo" ? "all" : me.role === "manager" && me.team_id ? "team" : "none" };
  });
}
