// Demo mock: sign-in, the own account, people, and the admin's users and teams (server/auth.mjs, server/admin).
import { handOver, syncChat } from "./chat.js";
import { welcome } from "./welcome.js";
import { OWNER_ROLES, ROLES, SKEY, admin, db, fail, int, latin, next, on, pub, str, user, userKey } from "./core.js";

export function routes() {
  on("POST", "/api/login", ({ body }) => {
    const u = db.users.find(x => x.username === userKey(body.username));
    if (!u || !u.active || String(body.password ?? "") !== u.password) fail(401, "bad_login");
    localStorage.setItem(SKEY, String(u.id)); u.last_seen = Date.now();
    return { user: pub(u) };
  }, true);
  on("POST", "/api/logout", () => { localStorage.removeItem(SKEY); return { ok: true }; });
  on("GET", "/api/me", ({ me }) => ({ user: pub(me), team: db.teams.find(t => t.id === me.team_id) ? { id: me.team_id, name: db.teams.find(t => t.id === me.team_id).name } : null }));
  on("POST", "/api/me/password", ({ me, body }) => {
    if (String(body.old ?? "") !== me.password) fail(403, "bad_old");
    if (typeof body.new !== "string" || latin(body.new).length < 8 || body.new.length > 200) fail(400, "weak_password");
    me.password = body.new; return { ok: true };
  });
  on("GET", "/api/people", () => ({ people: db.users.filter(u => u.active).map(({ id, name, role, team_id, last_seen }) => ({ id, name, role, team_id, last_seen })).sort((a, b) => a.name.localeCompare(b.name, "fa")),
    teams: db.teams.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fa")) }));

  on("GET", "/api/admin/users", ({ me }) => { admin(me);
    return { users: [...db.users].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name, "fa")).map(pub), teams: [...db.teams].sort((a, b) => a.name.localeCompare(b.name, "fa")) }; });
  on("POST", "/api/admin/users", ({ me, body: b }) => { admin(me);
    if (!me.is_owner && (b.is_admin || OWNER_ROLES.includes(b.role))) fail(403, "owner_only");
    const username = userKey(b.username), role = b.role || "member";
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) fail(400, "bad_username");
    const name = str(b.name, 80, "bad_name");
    if (typeof b.password !== "string" || latin(b.password).length < 8) fail(400, "weak_password");
    if (!ROLES.includes(role)) fail(400, "bad_role");
    const team_id = b.team_id == null || b.team_id === "" ? null : int(b.team_id, "bad_team");
    if (team_id != null && !db.teams.some(t => t.id === team_id)) fail(400, "bad_team");
    if (db.users.some(u => u.username === username)) fail(409, "username_taken");
    const u = { id: next("users"), username, name, password: b.password, role, team_id, is_admin: b.is_admin ? 1 : 0, is_owner: 0, active: 1, last_seen: null, created_at: Date.now() };
    db.users.push(u); syncChat(); welcome(db, u.id); return [201, { user: pub(u) }];
  });
  on("PATCH", "/api/admin/users/:id", ({ me, body: b, p }) => { admin(me);
    const u = user(int(p.id)) || fail(404, "no_user");
    if (!me.is_owner && u.id !== me.id && (u.is_owner || u.is_admin || OWNER_ROLES.includes(u.role))) fail(403, "owner_only");
    if (((b.role !== undefined && b.role !== u.role) || (b.is_admin !== undefined && !!b.is_admin !== !!u.is_admin)) && !me.is_owner) fail(403, "owner_only");
    const set = {};
    if (b.name !== undefined) set.name = str(b.name, 80, "bad_name");
    if (b.role !== undefined) { if (!ROLES.includes(b.role)) fail(400, "bad_role"); set.role = b.role; }
    if (b.team_id !== undefined) { if (b.team_id === null || b.team_id === "") set.team_id = null;
      else { const t = int(b.team_id, "bad_team"); if (!db.teams.some(x => x.id === t)) fail(400, "bad_team"); set.team_id = t; } }
    if (b.is_admin !== undefined) { if (u.id === me.id && !b.is_admin) fail(400, "keep_own_admin"); set.is_admin = b.is_admin ? 1 : 0; }
    if (b.active !== undefined) { if (u.id === me.id && !b.active) fail(400, "keep_own_account"); set.active = b.active ? 1 : 0; }
    if (typeof b.password === "string" && b.password) { if (latin(b.password).length < 8) fail(400, "weak_password"); set.password = b.password; }
    const was = u.role; Object.assign(u, set); if ("team_id" in set || "active" in set) syncChat();
    if ("role" in set && ["ceo", "manager"].includes(was) && !["ceo", "manager"].includes(set.role)) handOver(u.id);
    return { user: pub(u) };
  });
  on("POST", "/api/admin/teams", ({ me, body }) => { admin(me);
    const name = str(body.name, 60, "bad_name"); if (db.teams.some(t => t.name === name)) fail(409, "team_exists");
    const t = { id: next("teams"), name, created_at: Date.now() }; db.teams.push(t); syncChat(); return [201, { team: { id: t.id, name } }];
  });
  on("PATCH", "/api/admin/teams/:id", ({ me, body, p }) => { admin(me);
    const t = db.teams.find(x => x.id === int(p.id)) || fail(404, "no_team"), name = str(body.name, 60, "bad_name");
    if (db.teams.some(x => x.name === name && x.id !== t.id)) fail(409, "team_exists");
    t.name = name; syncChat(); return { team: { id: t.id, name } };
  });
}
