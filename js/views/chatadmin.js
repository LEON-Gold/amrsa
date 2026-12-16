// Chat room management (phase 3c, T3c-11, API-3c «Routes: rooms»): the new-chat dialog (direct chat, group, channel),
// the room info dialog (people, admins, title, about, open, leave) and the open-channels browser.
// chat.js (amrsa-builder-2) opens these; the rights come from the server's `can` and derived `kind` (ADR-026), never guessed.
// Everything from the server is text: escaped.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "../ui.js";
import { fa } from "../jalali.js";
import { state, ROLE_NAMES } from "../app.js";

const others = () => state.people.filter(p => p.id !== state.me.id);
const maker = () => state.me.role === "ceo" || state.me.role === "manager";   // groups and channels: CEO and managers (BRIEF decision 4)
const KIND_NAME = { group: "گروه", channel: "کانال", team: "گروه تیم", announce: "اطلاعیه‌ها", direct: "گفتگوی دونفره", help: "راهنما" };
const go = id => { location.hash = "#/chat/" + id; };
const closeDlg = d => d.querySelector("[data-x]").click();
const soloClose = d => { const c = d.querySelector(".dlg-f [data-x]"); if (c) c.hidden = true; };   // only «بستن»: no second «انصراف»

// a name filter over a list (people or rooms): hides the rows that don't match, Persian ی/ک folded
const fold = s => String(s || "").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/‌/g, " ").trim().toLowerCase();
function wireFilter(input, rows) {
  input?.addEventListener("input", () => { const q = fold(input.value); rows().forEach(el => { el.hidden = !!q && !fold(el.dataset.name).includes(q); }); });
}
const peopleChecks = (list, name = "m", checked = new Set()) => `<div class="checks ca-checks">${list.map(p => `<label class="check" data-name="${esc(p.name)}"><input type="checkbox" name="${name}" value="${p.id}"${checked.has(p.id) ? " checked" : ""}> ${esc(p.name)} <span class="dim">${ROLE_NAMES[p.role] || ""}</span></label>`).join("")}</div>`;

// ---------- new chat: direct, group, channel ----------
export function newChatDialog() {
  const can = maker();
  let tab = "direct";
  const body = `${can ? `<div class="ca-tabs" role="tablist">
      <button type="button" class="chip on" role="tab" aria-selected="true" data-tab="direct">دونفره</button>
      <button type="button" class="chip" role="tab" aria-selected="false" data-tab="group">گروه</button>
      <button type="button" class="chip" role="tab" aria-selected="false" data-tab="channel">کانال</button></div>` : ""}
    <div data-pane="direct">
      <input class="in ca-find" type="search" placeholder="جستجوی نام…" aria-label="جستجوی نام" data-find="direct">
      <ul class="people-list ca-people">${others().map(p => `<li data-name="${esc(p.name)}"><button type="button" class="ca-person" data-direct="${p.id}">${avatar(p.name, "s")}<span>${esc(p.name)}</span><span class="dim">${ROLE_NAMES[p.role] || ""}</span></button></li>`).join("") || '<li class="dim">همکار دیگری نیست</li>'}</ul>
    </div>
    ${can ? `<div data-pane="group" hidden>
      <label class="f" for="ca-gt">نام گروه</label><input class="in" id="ca-gt" name="gtitle" maxlength="80" placeholder="مثلاً: نمایشگاه بهار">
      <label class="f">اعضا</label><input class="in ca-find" type="search" placeholder="جستجوی نام…" aria-label="جستجوی نام" data-find="group">${peopleChecks(others(), "gm")}
      <p class="dim">سازنده‌ی گروه، مدیر آن است و می‌تواند مدیر دیگری هم بگذارد.</p>
    </div>
    <div data-pane="channel" hidden>
      <label class="f" for="ca-ct">نام کانال</label><input class="in" id="ca-ct" name="ctitle" maxlength="80" placeholder="مثلاً: خبرهای فروش">
      <label class="f" for="ca-ca">درباره‌ی کانال</label><textarea class="in ca-about" id="ca-ca" name="cabout" maxlength="500" placeholder="این کانال برای چیست؟"></textarea>
      <label class="check"><input type="checkbox" name="copen" checked> کانال باز: همه می‌بینند و خودشان عضو می‌شوند</label>
      <label class="f">اعضای اول</label><input class="in ca-find" type="search" placeholder="جستجوی نام…" aria-label="جستجوی نام" data-find="channel">${peopleChecks(others(), "cm")}
      <p class="dim">در کانال فقط مدیران پیام می‌گذارند؛ اعضا می‌خوانند و در نظرسنجی رأی می‌دهند.</p>
    </div>` : ""}
    <hr><button type="button" class="btn ghost small" data-channels>${icon("list")}<span>کانال‌های باز</span></button>`;
  const { el } = dialog({ title: "گفتگوی تازه", ok: "ساختن", cancel: "بستن", body,
    onOpen: d => {
      const ok = d.querySelector('[value="ok"]');
      const show = t => {
        tab = t;
        $$("[data-tab]", d).forEach(b => { const on = b.dataset.tab === t; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
        $$("[data-pane]", d).forEach(p => { p.hidden = p.dataset.pane !== t; });
        ok.hidden = t === "direct"; ok.textContent = t === "group" ? "ساختن گروه" : "ساختن کانال";
      };
      if (can) show("direct"); else ok.hidden = true;
      $$("[data-tab]", d).forEach(b => b.addEventListener("click", () => show(b.dataset.tab)));
      $$("[data-find]", d).forEach(inp => wireFilter(inp, () => $$(`[data-pane="${inp.dataset.find}"] [data-name]`, d)));
      $$("[data-direct]", d).forEach(b => b.addEventListener("click", async () => {
        b.disabled = true;
        try { const c = (await api("/api/chat/direct", { method: "POST", body: { user_id: +b.dataset.direct } })).conversation; closeDlg(d); go(c.id); }
        catch (x) { toast(x.message); b.disabled = false; }
      }));
      d.querySelector("[data-channels]").addEventListener("click", () => { closeDlg(d); channelsDialog(); });
    },
    onOk: async f => {
      if (tab === "direct") return;
      const g = tab === "group", title = (g ? f.gtitle : f.ctitle).value.trim();
      if (!title) return g ? "نام گروه را بنویس" : "نام کانال را بنویس";
      const members = $$(`input[name="${g ? "gm" : "cm"}"]:checked`, f).map(x => +x.value);
      const c = g ? (await api("/api/chat/groups", { method: "POST", body: { title, members } })).conversation
        : (await api("/api/chat/channels", { method: "POST", body: { title, about: f.cabout.value.trim(), open: f.copen.checked, members } })).conversation;
      go(c.id);
    } });
  return el;
}

// ---------- the open channels: browse and join ----------
export async function channelsDialog() {
  let r;
  try { r = await api("/api/chat/channels"); } catch (x) { toast(x.message); return; }
  const list = r.channels || [];
  dialog({ title: "کانال‌ها", ok: "بستن",
    body: list.length ? `<input class="in ca-find" type="search" placeholder="جستجوی کانال…" aria-label="جستجوی کانال" data-find>
      <ul class="ca-chans">${list.map(c => `<li data-name="${esc(c.title)}"><span class="avatar grp s">${icon("bell")}</span>
        <div class="grow"><b>${esc(c.title)}</b>${c.about ? `<div class="dim ca-about-l">${esc(c.about)}</div>` : ""}<div class="dim">${fa(c.members)} عضو</div></div>
        ${c.joined ? `<button type="button" class="btn small" data-open="${c.id}">باز کردن</button>` : `<button type="button" class="btn primary small" data-join="${c.id}">پیوستن</button>`}</li>`).join("")}</ul>`
      : `<div class="empty">${icon("bell")}<p>هنوز کانال بازی نیست</p></div>`,
    onOk: () => {},
    onOpen: d => {
      soloClose(d);
      wireFilter(d.querySelector("[data-find]"), () => $$(".ca-chans [data-name]", d));
      $$("[data-open]", d).forEach(b => b.addEventListener("click", () => { closeDlg(d); go(+b.dataset.open); }));
      $$("[data-join]", d).forEach(b => b.addEventListener("click", async () => {
        b.disabled = true;
        try { const c = (await api(`/api/chat/conversations/${b.dataset.join}/join`, { method: "POST" })).conversation; toast("به کانال پیوستی"); closeDlg(d); go(c.id); }
        catch (x) { toast(x.message); b.disabled = false; }
      }));
    } });
}

// ---------- room info: people, admins, title, about, open, leave ----------
// conv = the conversation summary (API-3c); onChange() is called after every change that stays in the room.
export async function convInfoDialog(conv, { onChange } = {}) {
  let r;
  try { r = await api(`/api/chat/conversations/${conv.id}/messages?limit=1`); } catch (x) { toast(x.message); return; }
  const c = r.conversation || conv, people = (r.reads || []).slice();
  const roomy = c.kind === "group" || c.kind === "channel", proj = !!c.project_id;
  const manage = !!(c.can?.manage ?? c.can?.admin) && roomy && !proj;   // rename, people, admins (a project group follows its project: 400 project_group)
  const isAdmin = p => p.role === "admin";
  people.sort((a, b) => (isAdmin(b) - isAdmin(a)) || (a.user_id === state.me.id ? -1 : b.user_id === state.me.id ? 1 : 0) || String(a.name).localeCompare(String(b.name), "fa"));
  const admins = people.filter(isAdmin).length, inIds = new Set(people.map(p => p.user_id)), addable = others().filter(p => !inIds.has(p.id));
  const role = p => isAdmin(p) ? '<span class="pill ca-admin">مدیر</span>' : "";
  const tools = p => !manage ? "" : `<span class="ca-tools">
    ${isAdmin(p) ? (admins > 1 ? `<button type="button" class="btn ghost small" data-role="member" data-uid="${p.user_id}">برداشتن مدیری</button>` : "")
      : `<button type="button" class="btn ghost small" data-role="admin" data-uid="${p.user_id}">مدیر کن</button>`}
    ${p.user_id !== state.me.id ? `<button type="button" class="btn ghost small danger" data-rm="${p.user_id}" aria-label="برداشتن ${esc(p.name)}">${icon("x")}</button>` : ""}</span>`;
  const sub = proj ? "این گروه همراه پروژه است؛ اعضا و مدیرانش از خود پروژه می‌آیند."
    : c.kind === "team" ? "اعضای این گروه همان اعضای تیم‌اند؛ مدیر تیم و مدیرعامل آن را اداره می‌کنند."
    : c.kind === "announce" ? "همه می‌خوانند؛ فقط مدیرعامل پیام می‌گذارد."
    : c.kind === "channel" ? `${c.open ? "کانال باز: همه می‌بینند و خودشان عضو می‌شوند." : "کانال بسته: فقط با افزودن مدیر."} فقط مدیران پیام می‌گذارند.`
    : c.kind === "help" ? "راهنمای خودت؛ فقط خواندنی." : "";
  const leaveText = c.kind === "channel" ? "بیرون رفتن از کانال" : "بیرون رفتن از گروه";
  const { el } = dialog({ title: c.title, ok: c.can?.leave ? leaveText : "بستن", danger: !!c.can?.leave,
    body: `<div class="ca-head"><span class="pill">${KIND_NAME[c.kind] || ""}</span><span class="dim">${fa(people.length || c.members || 0)} عضو</span></div>
      ${sub ? `<p class="dim ca-sub">${sub}</p>` : ""}
      ${manage ? `<label class="f" for="ca-t">نام</label><div class="row"><input class="in grow" id="ca-t" name="title" maxlength="80" value="${esc(c.title)}"></div>
        ${c.kind === "channel" ? `<label class="f" for="ca-a">درباره‌ی کانال</label><textarea class="in ca-about" id="ca-a" name="about" maxlength="500">${esc(c.about || "")}</textarea>
          <label class="check"><input type="checkbox" name="open"${c.open ? " checked" : ""}> کانال باز: همه می‌بینند و خودشان عضو می‌شوند</label>` : ""}
        <div class="row ca-save"><button type="button" class="btn small" data-save>ذخیره‌ی تغییرات</button></div>`
      : c.about ? `<p class="ca-about-v">${esc(c.about)}</p>` : ""}
      ${c.kind === "direct" || c.kind === "help" ? "" : `<label class="f">اعضا (${fa(people.length)})</label>
        ${people.length > 8 ? '<input class="in ca-find" type="search" placeholder="جستجوی عضو…" aria-label="جستجوی عضو" data-find>' : ""}
        <ul class="people-list ca-members">${people.map(p => `<li data-name="${esc(p.name)}">${avatar(p.name, "s")}<span>${esc(p.name)}${p.user_id === state.me.id ? ' <span class="dim">(خودت)</span>' : ""} ${role(p)}</span>${tools(p)}</li>`).join("")}</ul>
        ${manage && addable.length ? `<label class="f" for="ca-add">افزودن عضو</label><div class="row"><select class="in grow" id="ca-add" name="add">${addable.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select><button type="button" class="btn" data-add>افزودن</button></div>` : ""}`}`,
    onOpen: d => {
      if (!c.can?.leave) soloClose(d);
      const redo = () => { closeDlg(d); onChange?.(); convInfoDialog(c, { onChange }); };
      const run = async (fn, done) => { try { await fn(); if (done) toast(done); redo(); } catch (x) { toast(x.message); } };
      wireFilter(d.querySelector("[data-find]"), () => $$(".ca-members [data-name]", d));
      d.querySelector("[data-save]")?.addEventListener("click", () => {
        const title = d.querySelector('[name="title"]').value.trim();
        if (!title) { toast("نام خالی است"); return; }
        const body = { title };
        if (c.kind === "channel") { body.about = d.querySelector('[name="about"]').value.trim(); body.open = d.querySelector('[name="open"]').checked; }
        run(() => api(`/api/chat/conversations/${c.id}`, { method: "PATCH", body }), "ذخیره شد");
      });
      d.querySelector("[data-add]")?.addEventListener("click", () => run(() => api(`/api/chat/conversations/${c.id}/members`, { method: "POST", body: { add: [+d.querySelector('[name="add"]').value] } }), "افزوده شد"));
      $$("[data-role]", d).forEach(b => b.addEventListener("click", () => run(() => api(`/api/chat/conversations/${c.id}/members/${b.dataset.uid}`, { method: "PATCH", body: { role: b.dataset.role } }),
        b.dataset.role === "admin" ? "مدیر شد" : "مدیری برداشته شد")));
      $$("[data-rm]", d).forEach(b => b.addEventListener("click", async () => {
        const p = people.find(x => x.user_id === +b.dataset.rm);
        if (!await confirmBox("برداشتن عضو", `«${p?.name || ""}» از «${c.title}» برداشته شود؟`, "برداشتن")) return;
        run(() => api(`/api/chat/conversations/${c.id}/members`, { method: "POST", body: { remove: [+b.dataset.rm] } }), "برداشته شد");
      }));
    },
    onOk: async () => {
      if (!c.can?.leave) return;
      if (!(await confirmBox("بیرون رفتن", `از «${c.title}» بیرون می‌روی و دیگر پیام‌هایش را نمی‌بینی.`, "بیرون رفتن"))) return "";
      await api(`/api/chat/conversations/${c.id}/leave`, { method: "POST" });
      location.hash = "#/chat";
    } });
  return el;
}
