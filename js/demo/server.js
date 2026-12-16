// The in-browser mock of the API for the GitHub Pages demo (ADR-017). Same paths, same response shapes and the same rules
// as app/server (visibility ADR-006, follow-up ADR-019, edit rights, owner-only roles ADR-021); the data lives in localStorage
// and is made up. test/contract.test.mjs keeps the shapes equal to the real server.
// This file is the router and the entry point (imported by api.js, app.js, views/reports.js and test/contract.test.mjs). The rules live in
// one module per feature, like app/server: core (state, checks, route table, live events), people, tasks, chat, letters, reporting
// (reports, daily reports, holidays, the 17:00 record), taskmeta, projects, dashboard. Each adds its routes below, in this order.
import { R, Fail, load, save, meNow, flush, drop } from "./core.js";
import { tick } from "./reporting.js";
import { routes as people } from "./people.js";
import { routes as tasks } from "./tasks.js";
import { routes as chat } from "./chat.js";
import { routes as letters } from "./letters.js";
import { routes as reporting } from "./reporting.js";
import { routes as taskmeta } from "./taskmeta.js";
import { routes as projects } from "./projects.js";
import { routes as dashboard } from "./dashboard.js";
import { routes as minutes } from "./minutes.js";
import { routes as notes } from "./notes.js";
export { configure, resetDemo } from "./core.js";
export { snapshotNow } from "./reporting.js";

for (const add of [people, tasks, chat, letters, reporting, taskmeta, projects, dashboard, minutes, notes]) add();   // 3d: minutes, notes

// one call, like fetch: { status, data }
export async function handle(path, { method = "GET", body, raw, headers = {} } = {}) {
  load();
  const url = new URL(path, "http://demo"); let hit = null, pathOk = false;
  for (const r of R) { const m = r.re.exec(url.pathname); if (!m) continue; pathOk = true; if (r.method === method) { hit = { r, p: m.groups || {} }; break; } }
  if (!hit) return pathOk ? { status: 405, data: { error: "method" } } : { status: 404, data: { error: "not_found" } };
  const me = meNow();
  if (!me && !hit.r.open) return { status: 401, data: { error: "login" } };
  try {
    tick();
    const out = await hit.r.fn({ me, body: body ?? {}, raw, headers, p: hit.p, q: url.searchParams });
    if (me) me.last_seen = Date.now();
    save(); flush();
    const [status, data] = Array.isArray(out) ? out : [200, out];
    return { status, data };
  } catch (e) {
    drop();   // drop half-done changes (and their events): reload the last saved state, like a rolled-back transaction
    if (e instanceof Fail) return { status: e.status, data: e.data };
    console.error(e); return { status: 500, data: { error: "server" } };
  }
}
