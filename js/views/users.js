// Users and teams (the owner only): make accounts, set team and role, reset a password, turn an account off.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog } from "../ui.js";
import { ago, fa } from "../jalali.js";
import { state, setTitle, loadPeople, ROLE_NAMES } from "../app.js";

// only the owner gives roles that see others' work, or changes a role at all (ADR-021); other admins make members
const roleSel = (cur, locked) => `<select class="in" name="role"${locked ? " disabled" : ""}>${Object.entries(ROLE_NAMES).filter(([k]) => k === cur || !locked && (state.me.is_owner || k === "member")).map(([k, v]) => `<option value="${k}"${k === cur ? " selected" : ""}>${v}</option>`).join("")}</select>`;
const teamSel = (teams, cur) => `<select class="in" name="team_id"><option value="">بدون تیم</option>${teams.map(t => `<option value="${t.id}"${t.id === cur ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select>`;

export async function usersView(page) {
  setTitle("کاربران", `<button class="btn" id="nteam">تیم تازه</button><button class="btn primary" id="nuser">${icon("plus")}<span class="hide-phone">کاربر تازه</span></button>`);
  const { users, teams } = await api("/api/admin/users");
  const tname = id => (teams.find(t => t.id === id) || {}).name || "—";
  page.innerHTML = `<section class="card"><div class="card-b table-wrap"><table class="users"><thead><tr><th>نام</th><th>نام کاربری</th><th>نقش</th><th>تیم</th><th class="hide-phone">آخرین حضور</th><th></th></tr></thead><tbody>
    ${users.map(u => `<tr class="${u.active ? "" : "off"}"><td><div class="who">${avatar(u.name, "s")}${esc(u.name)}${u.is_admin ? ' <span class="pill">مدیر سامانه</span>' : ""}${u.active ? "" : ' <span class="pill">غیرفعال</span>'}</div></td>
      <td dir="ltr">${esc(u.username)}</td><td>${ROLE_NAMES[u.role]}</td><td>${esc(tname(u.team_id))}</td><td class="hide-phone dim">${u.last_seen ? ago(u.last_seen) : "هنوز وارد نشده"}</td>
      <td>${!state.me.is_owner && u.id !== state.me.id && (u.is_owner || u.is_admin || u.role !== "member") ? `<span class="pill">${u.is_owner ? "مالک" : "فقط مالک"}</span>` : `<button class="btn small" data-edit="${u.id}">ویرایش</button>`}</td></tr>`).join("")}</tbody></table></div></section>
    <section class="card team-list"><div class="card-h"><h2>تیم‌ها</h2></div><div class="card-b chips">${teams.map(t => `<button class="chip" data-team="${t.id}">${esc(t.name)} · ${fa(users.filter(u => u.team_id === t.id && u.active).length)}</button>`).join("") || '<span class="dim">هنوز تیمی نیست</span>'}</div></section>`;
  const again = async () => { await loadPeople(); usersView(page); };

  $("#nuser").onclick = () => dialog({ title: "کاربر تازه", ok: "ساختن حساب",
    body: `<label class="f">نام و نام خانوادگی</label><input class="in" name="name" maxlength="80" required>
      <label class="f">نام کاربری (انگلیسی، برای ورود)</label><input class="in" name="username" dir="ltr" autocapitalize="off" maxlength="32" required>
      <label class="f">رمز اولیه (دست‌کم ۸ حرف؛ به خودش بده تا عوضش کند)</label><input class="in" name="password" dir="ltr" autocomplete="new-password" required>
      <div class="row"><div class="grow"><label class="f">نقش</label>${roleSel("member", false)}</div><div class="grow"><label class="f">تیم</label>${teamSel(teams, null)}</div></div>`,
    onOk: async f => { await api("/api/admin/users", { method: "POST", body: { name: f.name.value, username: f.username.value, password: f.password.value, role: f.role.value, team_id: f.team_id.value || null } }); toast("حساب ساخته شد"); again(); } });

  $("#nteam").onclick = () => dialog({ title: "تیم تازه", ok: "ساختن", body: `<label class="f">نام تیم</label><input class="in" name="name" maxlength="60" placeholder="مثلاً: فروش">`,
    onOk: async f => { await api("/api/admin/teams", { method: "POST", body: { name: f.name.value } }); toast("تیم ساخته شد"); again(); } });

  $$("[data-team]", page).forEach(b => b.addEventListener("click", () => { const t = teams.find(x => x.id === +b.dataset.team);
    dialog({ title: "نام تیم", ok: "ذخیره", body: `<input class="in" name="name" maxlength="60" value="${esc(t.name)}">`,
      onOk: async f => { await api(`/api/admin/teams/${t.id}`, { method: "PATCH", body: { name: f.name.value } }); again(); } }); }));

  $$("[data-edit]", page).forEach(b => b.addEventListener("click", () => {
    const u = users.find(x => x.id === +b.dataset.edit), self = u.id === state.me.id;
    dialog({ title: "ویرایش " + u.name, ok: "ذخیره",
      body: `<label class="f">نام</label><input class="in" name="name" maxlength="80" value="${esc(u.name)}">
        <div class="row"><div class="grow"><label class="f">نقش</label>${roleSel(u.role, !state.me.is_owner)}</div><div class="grow"><label class="f">تیم</label>${teamSel(teams, u.team_id)}</div></div>
        <label class="f">رمز تازه (خالی = بدون تغییر؛ همه‌ی دستگاه‌هایش بیرون می‌روند)</label><input class="in" name="password" dir="ltr" autocomplete="new-password">
        ${self ? "" : `<label class="check"><input type="checkbox" name="active" ${u.active ? "checked" : ""}> حساب فعال است</label>
        <label class="check"><input type="checkbox" name="is_admin" ${u.is_admin ? "checked" : ""}${state.me.is_owner ? "" : " disabled"}> مدیر سامانه (ساختن و ویرایش کاربران)</label>`}`,
      onOk: async f => {
        const body = { name: f.name.value, role: f.role.value, team_id: f.team_id.value || null };
        if (f.password.value) body.password = f.password.value;
        if (!self) { body.active = f.active.checked; body.is_admin = f.is_admin.checked; }
        await api(`/api/admin/users/${u.id}`, { method: "PATCH", body }); toast("ذخیره شد"); again();
      } });
  }));
}
