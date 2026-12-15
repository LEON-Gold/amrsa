// Task buckets for reports (DESIGN-1b-1d §4, ADR-015). Pure: used by the server (reports, dashboard, 17:00 record) and the demo
// mock, so every screen counts the same way. Tehran is fixed UTC+3:30 (ADR-007; Iran has no daylight saving since 2022).
export const TEHRAN = 3.5 * 3600e3, DAY = 864e5;
export const dayStart = (t = Date.now()) => Math.floor((t + TEHRAN) / DAY) * DAY - TEHRAN;
export const BUCKETS = ["overdue", "done_late", "doing", "todo", "done_on_time"];   // report order

// a task (assigned to the person, not deleted) at time `at` on the Tehran day that starts at d0 →
// { bucket, late_ms, overdue_days } or null when it is not part of that day (done on an earlier day, or after `at`)
export function bucket(t, at, d0 = dayStart(at)) {
  if (t.status === "done") {
    if (t.done_at == null || t.done_at < d0 || t.done_at >= at) return null;
    if (t.due_at != null && t.done_at > t.due_at) return { bucket: "done_late", late_ms: t.done_at - t.due_at, overdue_days: null };
    return { bucket: "done_on_time", late_ms: null, overdue_days: null };
  }
  if (t.due_at != null && t.due_at < at) {   // whole Tehran days from the due day to today; at least 1 («امروز گذشته»)
    const days = Math.round((d0 - dayStart(t.due_at)) / DAY);
    return { bucket: "overdue", late_ms: null, overdue_days: Math.max(1, days) };
  }
  return { bucket: t.status === "doing" ? "doing" : "todo", late_ms: null, overdue_days: null };
}

// counts per bucket for a list of { bucket } rows
export const countBuckets = rows => Object.fromEntries(BUCKETS.map(b => [b, rows.filter(r => r.bucket === b).length]));
