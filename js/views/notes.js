// «یادداشت‌های من» (phase 3d, #/notes): personal notes, only ever mine (engineering/API-3d.md «Routes: notes»).
// Masonry grid (a list on phones), quick add, text + checklist + image notes, pin, colour, labels + label filter, search,
// archive, trash with restore / delete forever, and an edit dialog. Also the dashboard's notes card (notesCard / wireNotesCard).
// Everything from the server is text: escaped. Colours are the shared --lb-* tokens (notes.css), so dark mode holds.
import { api, fileHref } from "../api.js";
import { esc, $, $$, icon, toast, dialog, confirmBox } from "../ui.js";
import { fa, ago } from "../jalali.js";
import { setTitle } from "../app.js";

const VIEWS = ["active", "archive", "trash"];
const MAX_ITEMS = 100, MAX_LABELS = 10, MAX_FILES = 6, IMG = /^image\/(jpeg|png|gif|webp)$/;
export const COLORS = [["default", "بی‌رنگ"], ["red", "قرمز"], ["orange", "نارنجی"], ["yellow", "زرد"], ["green", "سبز"],
  ["teal", "فیروزه‌ای"], ["blue", "آبی"], ["purple", "بنفش"], ["pink", "صورتی"], ["gray", "خاکستری"]];
const colorOf = c => COLORS.some(([k]) => k === c) ? c : "default";

// icons this page needs beyond ui.js (same stroke style)
const P = {
  pin: '<path d="M9 3.5h6l-1 6.5 3 3v2H7v-2l3-3z"/><path d="M12 15v5.5"/>',
  archive: '<rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4"/>',
  unarchive: '<rect x="3" y="4" width="18" height="4.5" rx="1"/><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M12 17.5v-5M9.5 15 12 12.5l2.5 2.5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  restore: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c.9 0 1.5-.7 1.5-1.5 0-.4-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.8.7-1.4 1.5-1.4H16a5 5 0 0 0 5-5C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  checklist: '<rect x="3.5" y="4" width="6" height="6" rx="1.2"/><path d="M13 7h7.5M13 17h7.5"/><path d="m4 16.5 2 2 3.5-3.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
  tag: '<path d="M3.5 12V5.5a2 2 0 0 1 2-2H12l8.5 8.5-8.5 8.5z"/><circle cx="8" cy="8" r="1.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  up: '<path d="m6 15 6-6 6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8.5 9h7M8.5 12.5h4"/>',
};
const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || ""}</svg>`;

// the notes API's own error codes in Persian (the shared table in api.js may not have them)
const MSG = {
  empty_note: "یادداشت خالی است؛ عنوان، متن یا دست‌کم یک مورد بنویس", no_note: "این یادداشت پیدا نشد",
  trashed: "این یادداشت در سطل زباله است؛ اول بازگردانی‌اش کن", not_in_trash: "فقط یادداشت داخل سطل زباله برای همیشه پاک می‌شود",
  bad_title: "عنوان خیلی بلند است (تا ۲۰۰ حرف)", bad_body: "متن خیلی بلند است", bad_items: "فهرست درست نیست (تا ۱۰۰ مورد، هر کدام تا ۳۰۰ حرف)",
  bad_color: "رنگ درست نیست", bad_label: "برچسب درست نیست (تا ۱۰ برچسب، هر کدام تا ۳۰ حرف)",
  too_many: "به سقف رسیدی (هر یادداشت تا ۶ عکس، روی هم تا ۵۰۰ یادداشت)", bad_type: "فقط عکس پذیرفته است (jpg، png، gif، webp)",
};
const why = x => MSG[x?.code] || x?.message || "کار انجام نشد";

const titleOf = n => n.title || (n.body || "").split("\n")[0] || n.items?.[0]?.text || "یادداشت بی‌عنوان";
const upload = (id, f) => api(`/api/notes/${id}/files`, { method: "POST", raw: f, headers: { "Content-Type": f.type, "X-File-Name": encodeURIComponent(f.name) } });
const swatches = (on, name = "color") => `<div class="nt-sws" role="radiogroup" aria-label="رنگ">${COLORS.map(([k, t]) =>
  `<button type="button" class="nt-sw nt-c-${k}${k === on ? " on" : ""}" data-${name}="${k}" role="radio" aria-checked="${k === on}" aria-label="${t}" title="${t}">${k === on ? icon("check") : ""}</button>`).join("")}</div>`;

// ---------- one card ----------
function cardHtml(n, view) {
  const trash = view === "trash", items = n.items || [], files = (n.files || []).filter(f => IMG.test(f.type || "image/png"));
  const done = items.filter(i => i.done).length, shown = items.slice(0, 8);
  const acts = trash
    ? `<button type="button" class="nt-a" data-act="restore" aria-label="بازگردانی" title="بازگردانی">${ic("restore")}</button>
       <button type="button" class="nt-a danger" data-act="forever" aria-label="پاک کردن برای همیشه" title="پاک کردن برای همیشه">${ic("trash")}</button>`
    : `<button type="button" class="nt-a" data-act="edit" aria-label="ویرایش" title="ویرایش">${ic("edit")}</button>
       <button type="button" class="nt-a" data-act="color" aria-label="رنگ" title="رنگ" aria-expanded="false">${ic("palette")}</button>
       <button type="button" class="nt-a" data-act="${n.archived ? "unarchive" : "archive"}" aria-label="${n.archived ? "بیرون آوردن از بایگانی" : "بایگانی"}" title="${n.archived ? "بیرون آوردن از بایگانی" : "بایگانی"}">${ic(n.archived ? "unarchive" : "archive")}</button>
       <button type="button" class="nt-a" data-act="trash" aria-label="انداختن در سطل زباله" title="انداختن در سطل زباله">${ic("trash")}</button>`;
  return `<article class="nt-card nt-c-${colorOf(n.color)}${n.pinned ? " pinned" : ""}${trash ? " in-trash" : ""}" data-id="${n.id}">
    ${files.length ? `<div class="nt-imgs n${Math.min(files.length, 4)}">${files.slice(0, 4).map((f, i) => `<img src="${esc(fileHref(f))}" alt="${esc(f.name || "عکس")}" loading="lazy">${i === 3 && files.length > 4 ? `<span class="nt-more">+${fa(files.length - 4)}</span>` : ""}`).join("")}</div>` : ""}
    <div class="nt-in">
      ${trash ? "" : `<button type="button" class="nt-pin${n.pinned ? " on" : ""}" data-act="pin" aria-pressed="${!!n.pinned}" aria-label="${n.pinned ? "برداشتن سنجاق" : "سنجاق به بالا"}" title="${n.pinned ? "برداشتن سنجاق" : "سنجاق به بالا"}">${ic("pin")}</button>`}
      ${n.title ? `<h3 class="nt-t">${esc(n.title)}</h3>` : ""}
      ${n.body ? `<p class="nt-b">${esc(n.body)}</p>` : ""}
      ${items.length ? `<ul class="nt-items">${shown.map((it, i) => `<li><label class="nt-it${it.done ? " done" : ""}"><input type="checkbox" data-tick="${i}"${it.done ? " checked" : ""}${trash ? " disabled" : ""}><span>${esc(it.text)}</span></label></li>`).join("")}</ul>
        <div class="nt-prog"><span class="nt-bar"><i class="w${Math.round(10 * done / items.length)}"></i></span><span>${fa(done)} از ${fa(items.length)}${items.length > shown.length ? ` · ${fa(items.length - shown.length)} مورد دیگر` : ""}</span></div>` : ""}
      ${n.labels?.length ? `<div class="nt-tags">${n.labels.map(l => `<span class="nt-tag">${esc(l)}</span>`).join("")}</div>` : ""}
      <div class="nt-when">${trash && n.trashed_at ? `در سطل از ${ago(n.trashed_at)}` : ago(n.updated_at)}</div>
    </div>
    <div class="nt-acts">${acts}</div>
  </article>`;
}

// ---------- the page ----------
let ro = null;
export async function notesView(page, q) {
  const st = { view: VIEWS.includes(q.get("view")) ? q.get("view") : "active", q: q.get("q") || "", label: q.get("label") || "", open: +q.get("open") || 0 };
  setTitle("یادداشت‌های من", `<button class="btn primary" id="nt-new">${icon("plus")}<span class="hide-phone">یادداشت تازه</span></button>`);
  const tab = (v, t, i) => `<a href="#/notes${v === "active" ? "" : "?view=" + v}" class="${st.view === v ? "on" : ""}"${st.view === v ? ' aria-current="page"' : ""}>${ic(i)}<span>${t}</span></a>`;
  page.innerHTML = `<div class="nt">
    <div class="nt-top">
      <nav class="tabs nt-tabs" aria-label="بخش‌ها">${tab("active", "یادداشت‌ها", "note")}${tab("archive", "بایگانی", "archive")}${tab("trash", "سطل زباله", "trash")}</nav>
      <label class="nt-search">${ic("search")}<input class="in" type="search" id="nt-q" placeholder="جستجو در یادداشت‌ها" aria-label="جستجو در یادداشت‌ها" value="${esc(st.q)}" autocomplete="off"></label>
    </div>
    <div class="nt-labels" id="nt-labels" hidden></div>
    ${st.view === "active" ? quickHtml() : ""}
    <div id="nt-body" aria-live="polite"></div></div>`;
  let all = [];
  const body = $("#nt-body"), keepUrl = () => {
    const p = new URLSearchParams(); if (st.view !== "active") p.set("view", st.view); if (st.q) p.set("q", st.q); if (st.label) p.set("label", st.label);
    history.replaceState(null, "", "#/notes" + (p.size ? "?" + p : ""));
  };
  const load = async () => {
    const p = new URLSearchParams({ view: st.view }); if (st.q) p.set("q", st.q); if (st.label) p.set("label", st.label);
    let r; try { r = await api("/api/notes?" + p); } catch (x) { if (body.isConnected) body.innerHTML = `<div class="empty">${esc(why(x))}</div>`; return; }
    if (!body.isConnected) return;   // the page was redrawn (live update, another route) while this list was on its way
    all = r.notes || [];
    drawLabels(r.labels || []); drawBody();
  };
  const drawLabels = labels => {
    const box = $("#nt-labels", page);
    if (st.label && !labels.includes(st.label)) labels = [...labels, st.label];
    box.hidden = !labels.length;
    box.innerHTML = `<span class="nt-lh">${ic("tag")}</span><div class="chips"><button type="button" class="chip${st.label ? "" : " on"}" data-label="" aria-pressed="${!st.label}">همه</button>${labels.map(l =>
      `<button type="button" class="chip${l === st.label ? " on" : ""}" data-label="${esc(l)}" aria-pressed="${l === st.label}">${esc(l)}</button>`).join("")}</div>`;
  };
  const drawBody = () => {
    ro?.disconnect(); ro = null;
    const filtered = st.q || st.label;
    if (!all.length) {
      const msg = filtered ? "یادداشتی با این جستجو یا برچسب پیدا نشد"
        : st.view === "trash" ? "سطل زباله خالی است"
        : st.view === "archive" ? "بایگانی خالی است. یادداشتی را که فعلاً لازم نداری بایگانی کن تا از جلوی چشم برود ولی بماند."
        : "هنوز یادداشتی نداری. ایده‌ها، فهرست خرید، شماره‌ها و هر چیزی را که نباید یادت برود اینجا بنویس؛ فقط خودت می‌بینی.";
      body.innerHTML = `<div class="empty nt-empty">${ic(st.view === "trash" ? "trash" : st.view === "archive" ? "archive" : "note")}<p>${msg}</p></div>`;
      return;
    }
    const pinned = st.view === "active" ? all.filter(n => n.pinned) : [], rest = st.view === "active" ? all.filter(n => !n.pinned) : all;
    const sec = (h, list) => list.length ? `${h ? `<h2 class="nt-sec">${h}</h2>` : ""}<div class="nt-grid">${list.map(n => cardHtml(n, st.view)).join("")}</div>` : "";
    body.innerHTML = (st.view === "trash" ? `<div class="nt-trashbar card"><p>یادداشت‌های سطل زباله پس از ۳۰ روز خودبه‌خود برای همیشه پاک می‌شوند.</p>
        <button type="button" class="btn danger small" id="nt-empty">${ic("trash")}<span>خالی کردن سطل</span></button></div>` : "")
      + (pinned.length ? sec("سنجاق‌شده", pinned) + sec("بقیه", rest) : sec("", rest));
    const grids = $$(".nt-grid", body);
    const lay = () => grids.forEach(g => masonry(g));
    lay(); ro = new ResizeObserver(lay); ro.observe(body);
    $("#nt-empty")?.addEventListener("click", async () => {
      if (!await confirmBox("خالی کردن سطل زباله", `${fa(all.length)} یادداشت برای همیشه پاک شود؟ این کار برنمی‌گردد.`, "پاک کن")) return;
      try { const r = await api("/api/notes/trash", { method: "DELETE" }); toast(`${fa(r.n ?? all.length)} یادداشت پاک شد`); load(); } catch (x) { toast(why(x)); }
    });
  };
  const byId = id => all.find(n => n.id === id);
  const patch = async (n, body, msg) => {
    try { await api(`/api/notes/${n.id}`, { method: "PATCH", body }); if (msg) toast(msg); } catch (x) { toast(why(x)); }
    load();
  };

  // card actions (one listener for the whole body)
  body.addEventListener("change", e => {
    const t = e.target.closest("[data-tick]"); if (!t) return;
    const n = byId(+t.closest(".nt-card").dataset.id); if (!n) return;
    const items = n.items.map((it, i) => i === +t.dataset.tick ? { ...it, done: t.checked } : it);
    t.closest(".nt-it").classList.toggle("done", t.checked);
    patch(n, { items });
  });
  body.addEventListener("click", async e => {
    const sw = e.target.closest("[data-pick]");
    if (sw) { const n = byId(+sw.closest(".nt-card").dataset.id); closePops(); if (n && sw.dataset.pick !== colorOf(n.color)) patch(n, { color: sw.dataset.pick }); return; }
    const a = e.target.closest("[data-act]"), card = e.target.closest(".nt-card");
    if (!card) return;
    const n = byId(+card.dataset.id); if (!n) return;
    if (!a) {   // a click on the card itself opens it (not on a checkbox, a link or the colour panel)
      if (e.target.closest("label, input, a, .nt-pop") || st.view === "trash") return;
      return openEditor(n, load);
    }
    const act = a.dataset.act;
    if (act === "edit") return openEditor(n, load);
    if (act === "color") return togglePop(card, a, n);
    if (act === "pin") return patch(n, { pinned: !n.pinned }, n.pinned ? "سنجاق برداشته شد" : "به بالا سنجاق شد");
    if (act === "archive") return patch(n, { archived: true, pinned: false }, "به بایگانی رفت");
    if (act === "unarchive") return patch(n, { archived: false }, "از بایگانی بیرون آمد");
    try {
      if (act === "trash") { await api(`/api/notes/${n.id}`, { method: "DELETE" }); toast("به سطل زباله رفت؛ تا ۳۰ روز بازمی‌گردد"); }
      else if (act === "restore") { await api(`/api/notes/${n.id}/restore`, { method: "POST" }); toast("بازگردانی شد"); }
      else if (act === "forever") {
        if (!await confirmBox("پاک کردن برای همیشه", `«${titleOf(n)}» برای همیشه پاک شود؟ این کار برنمی‌گردد.`, "پاک کن")) return;
        await api(`/api/notes/${n.id}?forever=1`, { method: "DELETE" }); toast("برای همیشه پاک شد");
      }
    } catch (x) { toast(why(x)); }
    load();
  });

  // label filter, search, tabs keep their state in the address
  $("#nt-labels").addEventListener("click", e => { const c = e.target.closest("[data-label]"); if (!c) return; st.label = c.dataset.label; keepUrl(); load(); });
  let qt; $("#nt-q").addEventListener("input", e => { clearTimeout(qt); qt = setTimeout(() => { st.q = e.target.value.trim(); keepUrl(); load(); }, 250); });
  $("#nt-new").addEventListener("click", () => openEditor(null, load));
  if (st.view === "active") wireQuick(page, load);

  await load();
  if (st.open) { const n = byId(st.open); keepUrl(); if (n) openEditor(n, load); }
}

// spread the cards over n columns in reading order (right to left, then down); 1 column = the phone list
function masonry(grid) {
  const n = Math.max(1, Math.min(5, Math.floor((grid.clientWidth + 14) / 254)));
  if (+grid.dataset.n === n) return;
  const cards = grid.ntCards ||= $$(".nt-card", grid);   // the order the server gave, kept across re-layouts
  const cols = Array.from({ length: n }, () => { const c = document.createElement("div"); c.className = "nt-col"; return c; });
  cards.forEach((c, i) => cols[i % n].append(c));
  grid.dataset.n = n; grid.replaceChildren(...cols);
}

// the colour panel of one card
const closePops = () => $$(".nt-pop").forEach(p => { p.previousElementSibling?.querySelector('[data-act="color"]')?.setAttribute("aria-expanded", "false"); p.remove(); });
function togglePop(card, btn, n) {
  const open = card.querySelector(".nt-pop"); closePops(); if (open) return;
  const pop = document.createElement("div"); pop.className = "nt-pop"; pop.innerHTML = swatches(colorOf(n.color), "pick");
  card.querySelector(".nt-acts").after(pop); btn.setAttribute("aria-expanded", "true");
  pop.querySelector(".on")?.focus();
  const off = e => { if (!pop.isConnected) return document.removeEventListener("click", off, true); if (!pop.contains(e.target) && !btn.contains(e.target)) { closePops(); document.removeEventListener("click", off, true); } };
  setTimeout(() => document.addEventListener("click", off, true));
  pop.addEventListener("keydown", e => { if (e.key === "Escape") { closePops(); btn.focus(); } });
}

// ---------- quick add (top of the active list) ----------
const quickHtml = () => `<form class="nt-quick card" id="nt-qf" novalidate>
  <input class="in nt-qt" name="title" maxlength="200" placeholder="عنوان" aria-label="عنوان" hidden>
  <textarea class="in nt-qb" name="body" rows="1" maxlength="20000" placeholder="یادداشتی بنویس…" aria-label="یادداشت تازه"></textarea>
  <ul class="nt-qitems" hidden></ul>
  <div class="nt-qtools">
    <button type="button" class="nt-a" data-q="list" aria-label="فهرست کارها" title="فهرست کارها" aria-pressed="false">${ic("checklist")}</button>
    <button type="button" class="nt-a" data-q="image" aria-label="یادداشت با عکس" title="یادداشت با عکس">${ic("image")}</button>
    <button type="button" class="nt-a nt-qpin" data-q="pin" aria-label="سنجاق به بالا" title="سنجاق به بالا" aria-pressed="false" hidden>${ic("pin")}</button>
  </div>
  <div class="nt-qmore" hidden>${swatches("default", "qc")}
    <div class="nt-qbtns"><button type="button" class="btn ghost" data-q="close">بستن</button><button class="btn primary" type="submit">افزودن</button></div></div>
</form>`;
const qRow = (v = "") => `<li class="nt-qr"><span class="nt-box" aria-hidden="true"></span><input class="in" name="qitem" maxlength="300" value="${esc(v)}" placeholder="مورد" aria-label="مورد"><button type="button" class="nt-a" data-q="rm" aria-label="حذف مورد">${icon("x")}</button></li>`;
function wireQuick(page, after) {
  const f = $("#nt-qf", page), list = $(".nt-qitems", f), T = f.elements.title, B = f.elements.body;   // f.title would be the form's own attribute
  let color = "default", pinned = false, mode = "text";
  const pinBtn = $(".nt-qpin", f), more = $(".nt-qmore", f);
  const expand = () => { f.classList.add("open"); T.hidden = false; more.hidden = false; pinBtn.hidden = false; };
  const setMode = m => {
    mode = m; $('[data-q="list"]', f).setAttribute("aria-pressed", m === "list");
    B.hidden = m === "list"; list.hidden = m !== "list";
    if (m === "list") { const lines = B.value.split("\n").map(s => s.trim()).filter(Boolean); list.innerHTML = (lines.length ? lines : [""]).map(qRow).join(""); $$("input", list).at(-1).focus(); }
    else { B.value = $$("input", list).map(i => i.value.trim()).filter(Boolean).join("\n"); list.innerHTML = ""; }
  };
  const reset = () => {
    if (mode === "list") setMode("text");
    f.reset(); color = "default"; pinned = false; f.className = "nt-quick card"; T.hidden = true; more.hidden = true; pinBtn.hidden = true;
    pinBtn.classList.remove("on"); pinBtn.setAttribute("aria-pressed", "false"); $(".nt-sws", f).outerHTML = swatches("default", "qc"); B.rows = 1;
  };
  B.addEventListener("focus", expand);
  B.addEventListener("input", () => { B.rows = Math.min(8, Math.max(2, B.value.split("\n").length)); });
  f.addEventListener("click", e => {
    const b = e.target.closest("[data-q], [data-qc]"); if (!b) return;
    if (b.dataset.qc) { color = b.dataset.qc; f.className = `nt-quick card open nt-c-${color}`; $$("[data-qc]", f).forEach(s => { const on = s === b; s.classList.toggle("on", on); s.setAttribute("aria-checked", on); s.innerHTML = on ? icon("check") : ""; }); return; }
    const q = b.dataset.q;
    if (q === "list") { expand(); setMode(mode === "list" ? "text" : "list"); if (mode === "text") B.focus(); }
    else if (q === "image") { const init = { title: T.value, body: mode === "text" ? B.value : $$("input", list).map(i => i.value).join("\n"), color, pinned, pickImage: true }; reset(); openEditor(null, after, init); }
    else if (q === "pin") { pinned = !pinned; b.classList.toggle("on", pinned); b.setAttribute("aria-pressed", pinned); }
    else if (q === "rm") { b.closest("li").remove(); if (!list.children.length) list.innerHTML = qRow(); }
    else if (q === "close") reset();
  });
  list.addEventListener("keydown", e => {
    if (e.key !== "Enter" || e.isComposing) return; e.preventDefault();
    if (list.children.length >= MAX_ITEMS) return;
    const li = e.target.closest("li"); li.insertAdjacentHTML("afterend", qRow()); li.nextElementSibling.querySelector("input").focus();
  });
  f.addEventListener("keydown", e => { if (e.key === "Escape") { reset(); document.activeElement?.blur(); } if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) f.requestSubmit(); });
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const title = T.value.trim(), body = mode === "text" ? B.value.trim() : "";
    const items = mode === "list" ? $$("input", list).map(i => i.value.trim()).filter(Boolean).map(text => ({ text, done: false })) : [];
    if (!title && !body && !items.length) { toast("چیزی ننوشته‌ای"); return; }
    const btn = $('[type="submit"]', f); btn.disabled = true;
    try { await api("/api/notes", { method: "POST", body: { title, body, items, color, pinned } }); toast("یادداشت اضافه شد"); reset(); after(); }
    catch (x) { toast(why(x)); } finally { btn.disabled = false; }
  });
}

// ---------- the edit dialog (also for a new note) ----------
const itemRow = (it = { text: "", done: false }) => `<li class="nt-er${it.done ? " done" : ""}">
  <label class="nt-ck"><input type="checkbox" name="done"${it.done ? " checked" : ""} aria-label="انجام شد"></label>
  <input class="in" name="item" maxlength="300" value="${esc(it.text)}" placeholder="مورد" aria-label="مورد">
  <button type="button" class="nt-a" data-mv="-1" aria-label="بالاتر">${ic("up")}</button><button type="button" class="nt-a" data-mv="1" aria-label="پایین‌تر">${ic("down")}</button>
  <button type="button" class="nt-a" data-rm aria-label="حذف مورد">${icon("x")}</button></li>`;
const lblChip = l => `<span class="nt-lbl" data-l="${esc(l)}">${esc(l)}<button type="button" data-unl aria-label="برداشتن برچسب ${esc(l)}">${icon("x")}</button></span>`;

export function openEditor(n, after, init = {}) {
  const v = n || { title: init.title || "", body: init.body || "", items: [], color: init.color || "default", pinned: !!init.pinned, labels: [], files: [] };
  let color = colorOf(v.color), labels = [...(v.labels || [])], files = [...(v.files || [])], changed = false;
  const pending = [];   // a new note's images: sent after the note is made
  let known = [];
  api("/api/notes?view=active").then(r => { known = r.labels || []; const dl = document.getElementById("nt-dl"); if (dl) dl.innerHTML = known.map(l => `<option value="${esc(l)}">`).join(""); }).catch(() => {});
  const { el } = dialog({ title: n ? "ویرایش یادداشت" : "یادداشت تازه", ok: "ذخیره",
    body: `<div class="nt-ed nt-c-${color}">
      <div class="nt-ed-imgs" hidden></div>
      <input class="in nt-ed-t" name="title" maxlength="200" placeholder="عنوان" aria-label="عنوان" value="${esc(v.title)}">
      <textarea class="in nt-ed-b" name="body" rows="5" maxlength="20000" placeholder="متن یادداشت" aria-label="متن یادداشت">${esc(v.body)}</textarea>
      <div class="nt-ed-sec"><div class="nt-ed-h">${ic("checklist")}<span>فهرست کارها</span><span class="dim" id="nt-ec"></span></div>
        <ul class="nt-ed-items">${(v.items || []).map(itemRow).join("")}</ul>
        <button type="button" class="btn ghost small" data-additem>${icon("plus")}<span>مورد تازه</span></button></div>
      <div class="nt-ed-sec"><div class="nt-ed-h">${ic("palette")}<span>رنگ</span></div>${swatches(color, "ec")}</div>
      <div class="nt-ed-sec"><div class="nt-ed-h">${ic("tag")}<span>برچسب‌ها</span></div>
        <div class="nt-lbls">${labels.map(lblChip).join("")}</div>
        <div class="row nt-addl"><input class="in grow" id="nt-nl" maxlength="30" list="nt-dl" placeholder="برچسب تازه یا موجود" aria-label="برچسب"><datalist id="nt-dl"></datalist>
          <button type="button" class="btn small" data-addl>${icon("plus")}<span>افزودن</span></button></div></div>
      <div class="nt-ed-sec nt-ed-row">
        <label class="check nt-ed-pin"><input type="checkbox" name="pinned"${v.pinned ? " checked" : ""}> <span>سنجاق به بالای فهرست</span></label>
        <label class="btn ghost small nt-file">${ic("image")}<span>افزودن عکس</span><input type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple hidden></label>
      </div>
      ${n ? `<div class="nt-ed-sec nt-ed-row nt-ed-acts"><span class="dim">آخرین تغییر ${ago(n.updated_at)}</span>
        <button type="button" class="btn ghost small" data-eact="${n.archived ? "unarchive" : "archive"}">${ic(n.archived ? "unarchive" : "archive")}<span>${n.archived ? "بیرون از بایگانی" : "بایگانی"}</span></button>
        <button type="button" class="btn ghost small danger" data-eact="trash">${ic("trash")}<span>سطل زباله</span></button></div>` : ""}
    </div>`,
    onOpen: d => {
      const ed = $(".nt-ed", d), list = $(".nt-ed-items", d), imgs = $(".nt-ed-imgs", d), fileIn = $('input[type="file"]', d), nl = $("#nt-nl", d);
      d.classList.add("nt-dlg");
      const count = () => { const all = $$('[name="done"]', list), k = all.filter(c => c.checked).length; $("#nt-ec", d).textContent = all.length ? `${fa(k)} از ${fa(all.length)}` : "";
        $$("li", list).forEach((li, i, a) => { li.querySelector('[data-mv="-1"]').disabled = i === 0; li.querySelector('[data-mv="1"]').disabled = i === a.length - 1; });
        $("[data-additem]", d).hidden = all.length >= MAX_ITEMS; };
      const drawImgs = () => {
        const all = [...files.map(f => ({ src: fileHref(f), name: f.name, id: f.id })), ...pending.map((p, i) => ({ src: p.url, name: p.file.name, p: i }))];
        imgs.hidden = !all.length;
        imgs.innerHTML = all.map(x => `<figure><img src="${esc(x.src)}" alt="${esc(x.name || "عکس")}"><button type="button" class="nt-a" ${x.id ? `data-rmf="${x.id}"` : `data-rmp="${x.p}"`} aria-label="حذف عکس">${icon("x")}</button></figure>`).join("");
        $(".nt-file", d).hidden = all.length >= MAX_FILES;
      };
      drawImgs(); count();
      d.addEventListener("close", () => { pending.forEach(p => URL.revokeObjectURL(p.url)); if (changed) after(); });
      d.addEventListener("click", async e => {
        const t = e.target;
        const sw = t.closest("[data-ec]");
        if (sw) { ed.classList.remove(`nt-c-${color}`); color = sw.dataset.ec; ed.classList.add(`nt-c-${color}`);
          $$("[data-ec]", d).forEach(s => { const on = s === sw; s.classList.toggle("on", on); s.setAttribute("aria-checked", on); s.innerHTML = on ? icon("check") : ""; }); return; }
        if (t.closest("[data-additem]")) { list.insertAdjacentHTML("beforeend", itemRow()); count(); $$('[name="item"]', list).at(-1).focus(); return; }
        const mv = t.closest("[data-mv]");
        if (mv) { const li = mv.closest("li"), to = +mv.dataset.mv === -1 ? li.previousElementSibling : li.nextElementSibling;
          if (to) { +mv.dataset.mv === -1 ? to.before(li) : to.after(li); count(); (li.querySelector(`[data-mv="${mv.dataset.mv}"]:not(:disabled)`) || li.querySelector('[name="item"]')).focus(); } return; }
        if (t.closest("[data-rm]")) { t.closest("li").remove(); count(); return; }
        if (t.closest("[data-unl]")) { const c = t.closest(".nt-lbl"); labels = labels.filter(l => l !== c.dataset.l); c.remove(); return; }
        if (t.closest("[data-addl]")) return addLabel();
        const rp = t.closest("[data-rmp]");
        if (rp) { const [p] = pending.splice(+rp.dataset.rmp, 1); URL.revokeObjectURL(p.url); drawImgs(); return; }
        const rf = t.closest("[data-rmf]");
        if (rf) { rf.disabled = true;
          try { await api(`/api/files/${rf.dataset.rmf}`, { method: "DELETE" }); files = files.filter(f => f.id !== +rf.dataset.rmf); changed = true; drawImgs(); toast("عکس حذف شد"); }
          catch (x) { rf.disabled = false; toast(why(x)); } return; }
        const ea = t.closest("[data-eact]");
        if (ea && n) {
          try {
            if (ea.dataset.eact === "trash") { await api(`/api/notes/${n.id}`, { method: "DELETE" }); toast("به سطل زباله رفت؛ تا ۳۰ روز بازمی‌گردد"); }
            else { const arch = ea.dataset.eact === "archive"; await api(`/api/notes/${n.id}`, { method: "PATCH", body: arch ? { archived: true, pinned: false } : { archived: false } }); toast(arch ? "به بایگانی رفت" : "از بایگانی بیرون آمد"); }
            changed = true; d.close(); d.remove();
          } catch (x) { toast(why(x)); }
        }
      });
      list.addEventListener("change", e => { if (e.target.name === "done") { e.target.closest("li").classList.toggle("done", e.target.checked); count(); } });
      list.addEventListener("keydown", e => {
        if (e.key !== "Enter" || e.isComposing || e.target.name !== "item") return; e.preventDefault();
        if ($$("li", list).length >= MAX_ITEMS) return;
        const li = e.target.closest("li"); li.insertAdjacentHTML("afterend", itemRow()); count(); li.nextElementSibling.querySelector('[name="item"]').focus();
      });
      const addLabel = () => {
        const l = nl.value.trim().replace(/\s+/g, " "); if (!l) return nl.focus();
        if (l.length > 30) return toast("برچسب تا ۳۰ حرف");
        if (labels.includes(l)) { nl.value = ""; return; }
        if (labels.length >= MAX_LABELS) return toast(`حداکثر ${fa(MAX_LABELS)} برچسب`);
        labels.push(l); $(".nt-lbls", d).insertAdjacentHTML("beforeend", lblChip(l)); nl.value = ""; nl.focus();
      };
      nl.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); addLabel(); } });
      fileIn.addEventListener("change", async () => {
        const picked = [...fileIn.files]; fileIn.value = "";
        for (const f of picked) {
          if (files.length + pending.length >= MAX_FILES) { toast(`هر یادداشت حداکثر ${fa(MAX_FILES)} عکس`); break; }
          if (!IMG.test(f.type)) { toast(MSG.bad_type); continue; }
          if (f.size > 10 * 1024 * 1024) { toast("عکس بزرگ‌تر از ۱۰ مگابایت است"); continue; }
          if (n) { try { const r = await upload(n.id, f); files = r.note?.files || [...files]; changed = true; } catch (x) { toast(why(x)); } }
          else pending.push({ file: f, url: URL.createObjectURL(f) });
          drawImgs();
        }
      });
      if (init.pickImage) fileIn.click();
      else if (!n) $(".nt-ed-t", d).focus();
    },
    onOk: async f => {
      if (n?.trashed_at) return MSG.trashed;
      if (f.querySelector("#nt-nl").value.trim()) $("[data-addl]", f).click();   // a typed label counts even without «افزودن»
      const title = f.elements.title.value.trim(), body = f.elements.body.value.trim();
      const items = $$(".nt-er", f).map(li => ({ text: li.querySelector('[name="item"]').value.trim(), done: li.querySelector('[name="done"]').checked })).filter(i => i.text);
      if (!title && !body && !items.length) return pending.length || files.length ? "برای یادداشت عکس‌دار یک عنوان یا متن بنویس" : MSG.empty_note;
      const data = { title, body, items, color, pinned: f.pinned.checked, labels };
      try {
        const r = await api(n ? `/api/notes/${n.id}` : "/api/notes", { method: n ? "PATCH" : "POST", body: data });
        changed = true;
        const id = n?.id ?? r.note?.id;
        let failed = 0;
        for (const p of pending.splice(0)) { try { await upload(id, p.file); } catch { failed++; } URL.revokeObjectURL(p.url); }
        toast(failed ? `ذخیره شد؛ ${fa(failed)} عکس بارگذاری نشد` : n ? "ذخیره شد" : "یادداشت اضافه شد");
      } catch (x) { return why(x); }
    } });
  return el;
}

// ---------- the dashboard card: pinned + recent notes and a quick add ----------
export function notesCard(r) {
  const list = r?.notes || [];
  return `<section class="card nt-dash" id="nt-dash"><div class="card-h"><h2>یادداشت‌های من</h2><a class="btn ghost small" href="#/minutes">صورتجلسه‌ها</a><a class="btn ghost small" href="#/notes">همه</a></div><div class="card-b">
    <form class="nt-dq" novalidate><input class="in grow" name="t" maxlength="20000" placeholder="یادداشت سریع…" aria-label="یادداشت سریع"><button class="btn primary" type="submit" aria-label="افزودن یادداشت">${icon("plus")}<span class="hide-phone">افزودن</span></button></form>
    ${list.length ? `<ul class="nt-dl">${list.map(n => {
      const items = n.items || [], done = items.filter(i => i.done).length;
      const sub = n.title && n.body ? n.body : items.length ? `${fa(done)} از ${fa(items.length)} مورد انجام شده` : n.labels?.length ? n.labels.join("، ") : "";
      return `<li><a class="nt-dn nt-c-${colorOf(n.color)}" href="#/notes?open=${n.id}">${n.pinned ? `<span class="nt-dpin" title="سنجاق‌شده">${ic("pin")}</span>` : ""}
        <b>${esc(titleOf(n))}</b>${sub ? `<span class="nt-dsub">${esc(sub)}</span>` : ""}<span class="nt-dwhen">${ago(n.updated_at)}</span></a></li>`; }).join("")}</ul>`
      : '<div class="empty">هنوز یادداشتی نداری؛ اولی را همین بالا بنویس.</div>'}
  </div></section>`;
}
export function wireNotesCard(page) {
  const card = $("#nt-dash", page); if (!card) return;
  const f = $(".nt-dq", card);
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const t = f.t.value.trim(); if (!t) { f.t.focus(); return; }
    const b = $("button", f); b.disabled = true;
    try {
      await api("/api/notes", { method: "POST", body: { body: t } }); toast("یادداشت اضافه شد");
      const r = await api("/api/notes?view=active&limit=4");
      card.outerHTML = notesCard(r); wireNotesCard(page); $("#nt-dash .nt-dq input", page)?.focus();
    } catch (x) { toast(why(x)); b.disabled = false; }
  });
}
