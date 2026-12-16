// Internal letters (phase 1c): boxes + search, one letter with its history (paraph / referral / close), writing a letter,
// and a print page. Everything from the server is text: escaped, the body shown with white-space: pre-wrap.
import { api, fileHref } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "../ui.js";
import { fmtTime, fmtLong, fmtDate, ago, fa } from "../jalali.js";
import { state, setTitle, ROLE_NAMES, refreshLetters } from "../app.js";
import { dueHtml, dueField } from "../datefield.js";

const PRI = { normal: "عادی", urgent: "فوری", very_urgent: "خیلی فوری" };
const KIND = { to: "گیرنده", cc: "رونوشت", referral: "ارجاع" };
const when = ms => `${fmtLong(ms)}، ساعت ${fmtTime(ms)}`;
const priPill = p => p === "normal" ? "" : `<span class="pill ${p === "very_urgent" ? "late" : "soon"}">${PRI[p]}</span>`;
// a search snippet: the hit is between \u0002 and \u0003; each piece is escaped, only <mark> is ours
const snippet = s => String(s).split("\u0002").map((part, i) => { if (!i) return esc(part); const [hit, rest = ""] = part.split("\u0003"); return `<mark>${esc(hit)}</mark>${esc(rest)}`; }).join("");

// ---------- the boxes ----------
export async function lettersView(page, q) {
  const box = q.get("box") || "inbox";
  const oversee = ["ceo", "manager", "secretary"].includes(state.me.role);
  setTitle("نامه‌ها", `<a class="btn primary" href="#/letters/new">${icon("plus")}<span class="hide-phone">نامه‌ی تازه</span></a>`);
  const tabs = [["inbox", "رسیده"], ["sent", "فرستاده"], ["drafts", "پیش‌نویس‌ها"], ["archive", "بایگانی"], ...(oversee ? [["all", state.me.role === "ceo" ? "همه‌ی نامه‌ها" : state.me.role === "manager" ? "نامه‌های تیم" : "نامه‌های قابل دید"]] : [])];
  const people = state.people.filter(p => p.id !== state.me.id);
  page.innerHTML = `<nav class="tabs">${tabs.map(([k, t]) => `<a href="#/letters?box=${k}" class="${k === box ? "on" : ""}">${t}</a>`).join("")}</nav>
    <div class="row lt-filters">
      <input class="in grow" id="lq" type="search" placeholder="جستجو در موضوع، متن، پاراف‌ها و نام‌ها…" aria-label="جستجو" value="${esc(q.get("q") || "")}">
      <select class="in" id="lfrom" aria-label="فرستنده"><option value="">همه‌ی فرستنده‌ها</option>${people.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select>
      <select class="in" id="lstate" aria-label="وضعیت"><option value="">باز و مختومه</option><option value="open">باز</option><option value="closed">مختومه</option></select>
      <select class="in" id="ldays" aria-label="زمان"><option value="">همه‌ی زمان‌ها</option><option value="7">۷ روز اخیر</option><option value="30">۳۰ روز اخیر</option><option value="90">۳ ماه اخیر</option></select>
    </div>
    <div id="llist"><div class="empty">…</div></div>`;
  const load = async () => {
    const p = new URLSearchParams({ box });
    const text = $("#lq").value.trim(); if (text) p.set("q", text);
    if ($("#lfrom").value) p.set("from", $("#lfrom").value);
    if ($("#lstate").value) p.set("state", $("#lstate").value);
    if ($("#ldays").value) p.set("since", String(Date.now() - +$("#ldays").value * 864e5));
    const r = await api("/api/letters?" + p);
    if (!$("#llist")) return;
    $("#llist").innerHTML = r.letters.length ? `<ul class="lt-list">${r.letters.map(l => row(l, box)).join("")}</ul>`
      : `<div class="empty">${icon("mail")}<p>${text ? "چیزی پیدا نشد" : box === "inbox" ? "نامه‌ای نرسیده" : box === "drafts" ? "پیش‌نویسی نداری" : box === "sent" ? "هنوز نامه‌ای نفرستاده‌ای" : "نامه‌ای نیست"}</p></div>`;
    $$("[data-letter]", page).forEach(li => li.addEventListener("click", () => location.hash = (box === "drafts" ? "#/letters/edit/" : "#/letters/") + li.dataset.letter));
  };
  let tm; $("#lq").addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(load, 300); });
  for (const id of ["#lfrom", "#lstate", "#ldays"]) $(id).addEventListener("change", load);
  await load();
}
function row(l, box) {
  const out = !l.system && (box === "sent" || box === "drafts");   // 3c: the welcome letter always reads «از اَمرسا»
  const who = out ? (l.to.length ? "به " + l.to.map(esc).join("، ") + (l.people > l.to.length ? ` و ${fa(l.people - l.to.length)} نفر دیگر` : "") : "بی‌گیرنده")
    : "از " + esc(l.sender.name);
  return `<li class="lt-row${l.unread ? " unread" : ""}" data-letter="${l.id}" tabindex="0" role="link">
    ${avatar(out ? (l.to[0] || "?") : l.sender.name)}
    <div class="lt-main"><div class="t">${esc(l.subject)}</div>
      <div class="meta"><span>${who}</span>${l.system ? '<span class="pill">پیام سامانه</span>' : ""}${priPill(l.priority)}${l.waiting ? '<span class="pill doing">منتظر پاراف تو</span>' : ""}${l.state === "closed" ? '<span class="pill done">مختومه</span>' : ""}${l.files ? `<span>${icon("clip")}${fa(l.files)}</span>` : ""}</div>
      ${l.snippet ? `<div class="lt-snip">${snippet(l.snippet)}</div>` : ""}</div>
    <div class="lt-when dim">${l.sent_at ? ago(l.sent_at) : "ویرایش " + ago(l.updated_at)}</div></li>`;
}

// ---------- one letter ----------
export async function letterView(page, id) {
  const { letter: l } = await api("/api/letters/" + id);
  if (!l.sent_at) { location.replace("#/letters/edit/" + id); return; }
  refreshLetters();
  const sys = !!l.system;   // 3c: the system welcome letter (ADR-026): from «اَمرسا», no paraph / referral / reply / close
  const c = sys ? { archive: l.can.archive, archived: l.can.archived } : l.can, isSender = !sys && l.sender.id === state.me.id;
  setTitle("نامه", `<a class="btn ghost" href="#/letters/${l.id}/print">${icon("print")}<span class="hide-phone">چاپ</span></a>`);
  const group = k => l.recipients.filter(r => r.kind === k);
  const reads = isSender || c.paraph;   // read times only for the sender and people who act (the server sends none to others)
  const person = r => `<span class="lt-person"${reads ? ` title="${r.read_at ? "خوانده: " + esc(when(r.read_at)) : "هنوز نخوانده"}"` : ""}>${esc(r.name)}${reads ? (r.read_at ? ' <span class="tick seen">✓✓</span>' : ' <span class="tick">✓</span>') : ""}</span>`;
  page.innerHTML = `<article class="card lt-card">
    <header class="lt-head"><h2>${esc(l.subject)}</h2>
      <div class="meta"><span class="dim">شماره‌ی نامه ${fa(l.id)}</span>${sys ? '<span class="pill">پیام سامانه</span>' : ""}${priPill(l.priority)}${l.state === "closed" ? '<span class="pill done">مختومه</span>' : ""}</div></header>
    <dl class="lt-meta">
      <dt>از</dt><dd>${esc(l.sender.name)}</dd>
      <dt>به</dt><dd>${group("to").map(person).join("، ")}</dd>
      ${group("cc").length ? `<dt>رونوشت</dt><dd>${group("cc").map(person).join("، ")}</dd>` : ""}
      ${group("referral").length ? `<dt>ارجاع شده به</dt><dd>${group("referral").map(person).join("، ")}</dd>` : ""}
      <dt>تاریخ</dt><dd>${esc(when(l.sent_at))}</dd>
      ${l.reply_to ? `<dt>در پاسخ به</dt><dd><a href="#/letters/${l.reply_to.id}">${esc(l.reply_to.subject)}</a></dd>` : ""}
    </dl>
    <div class="lt-body" id="lbody"></div>
    ${l.files.length ? `<ul class="files lt-files">${l.files.map(f => `<li>${icon("clip")}<a href="${esc(fileHref(f))}" target="_blank" rel="noopener">${esc(f.name)}</a></li>`).join("")}</ul>` : ""}
    <div class="lt-actions">
      ${c.paraph ? `<button class="btn primary" data-a="paraph">${icon("check")}<span>پاراف</span></button>` : ""}
      ${c.refer ? `<button class="btn" data-a="refer">${icon("follow")}<span>ارجاع</span></button>` : ""}
      ${sys ? "" : `<a class="btn ghost" href="#/letters/new?reply=${l.id}">پاسخ</a>`}
      ${c.close ? '<button class="btn ghost" data-a="close">مختومه کن</button>' : ""}${c.reopen ? '<button class="btn ghost" data-a="reopen">باز کردن دوباره</button>' : ""}
      ${c.archive ? `<button class="btn ghost" data-a="archive">${c.archived ? "بیرون از بایگانی" : "بایگانی"}</button>` : ""}
    </div></article>
    <section class="card lt-hist"><div class="card-h"><h2>گردش نامه</h2></div><ol class="lt-tl">${timeline(l)}</ol></section>`;
  $("#lbody").textContent = l.body || "—";
  $$("[data-a]", page).forEach(b => b.addEventListener("click", () => act(b.dataset.a, l, () => letterView(page, id))));
}
function timeline(l) {
  const items = [`<li><span class="dot"></span><div><b>${esc(l.sender.name)}</b> نامه را فرستاد<div class="dim">${esc(when(l.sent_at))}</div></div></li>`];
  for (const a of l.actions) {
    const who = `<b>${esc(a.user.name)}</b>${a.user.office ? ' <span class="pill">دفتر مدیرعامل</span>' : ""}`;
    let what = "";
    if (a.kind === "paraph") what = `${who} <span class="pill ${a.decision === "approve" ? "done" : "late"}">${a.decision === "approve" ? "تأیید" : "عدم تأیید"}</span>`;
    else if (a.kind === "referral") what = `${who} ارجاع داد به ${a.targets.map(t => esc(t.name)).join("، ")}${a.due_at ? ` <span class="pill soon">${icon("clock")} مهلت ${esc(fmtDate(a.due_at, true))}</span>` : ""}${a.task_id ? ` <a href="#/task/${a.task_id}">وظیفه‌ی مرتبط</a>` : ""}`;
    else what = `${who} ${a.kind === "close" ? "نامه را مختومه کرد" : "نامه را دوباره باز کرد"}`;
    items.push(`<li class="${a.kind}${a.decision ? " " + a.decision : ""}"><span class="dot"></span><div>${what}${a.text ? `<p class="lt-note">${esc(a.text)}</p>` : ""}<div class="dim">${esc(when(a.at))}</div></div></li>`);
  }
  return items.join("");
}
function peopleChips(name, selected = [], label = "") {
  return `<div class="people" role="group" aria-label="${esc(label)}" data-group="${name}">${state.people.filter(p => p.id !== state.me.id).map(p =>
    `<button type="button" class="chip ${selected.includes(p.id) ? "on" : ""}" data-person="${p.id}" title="${ROLE_NAMES[p.role]}">${esc(p.name)}</button>`).join("")}</div>`;
}
const wireChips = (root, name) => { const g = $(`[data-group="${name}"]`, root); $$("[data-person]", g).forEach(c => c.addEventListener("click", () => c.classList.toggle("on"))); return () => $$("[data-person].on", g).map(c => +c.dataset.person); };

async function act(a, l, again) {
  const done = async (p, msg) => { await p; toast(msg); refreshLetters(); again(); };
  if (a === "paraph") {
    let pick = "";
    dialog({ title: "پاراف نامه", ok: "ثبت پاراف",
      body: `<div class="seg" role="radiogroup" aria-label="تصمیم"><button type="button" class="chip" data-d="approve">تأیید</button><button type="button" class="chip" data-d="disapprove">عدم تأیید</button></div>
        <label class="f" for="pt">یادداشت (اختیاری)</label><textarea class="in" id="pt" name="text" maxlength="4000" rows="3" placeholder="مثلاً: با تاریخ دیگری موافقم"></textarea>
        <p class="dim">پاراف بعد از ثبت عوض یا پاک نمی‌شود.</p>`,
      onOpen: d => $$("[data-d]", d).forEach(b => b.addEventListener("click", () => { pick = b.dataset.d; $$("[data-d]", d).forEach(x => x.classList.toggle("on", x === b)); })),
      onOk: async f => { if (!pick) return "تأیید یا عدم تأیید را انتخاب کن"; await done(api(`/api/letters/${l.id}/paraph`, { method: "POST", body: { decision: pick, text: f.text.value } }), "پاراف ثبت شد"); } });
  } else if (a === "refer") {
    let getPeople, getDue;
    dialog({ title: "ارجاع نامه", ok: "ارجاع",
      body: `<label class="f">به چه کسی</label>${peopleChips("ref", [], "ارجاع به")}
        <label class="f" for="rt">دستور یا توضیح</label><textarea class="in" id="rt" name="text" maxlength="4000" rows="3" placeholder="مثلاً: لطفاً بررسی و نتیجه را گزارش کنید"></textarea>
        <label class="f">مهلت (اختیاری؛ با مهلت، برایشان وظیفه هم ساخته می‌شود)</label>${dueHtml("rdue", null)}`,
      onOpen: d => { getPeople = wireChips(d, "ref"); getDue = dueField(d, "rdue", null); },
      onOk: async f => { const to = getPeople(); if (!to.length) return "دست‌کم یک نفر را انتخاب کن";
        await done(api(`/api/letters/${l.id}/refer`, { method: "POST", body: { to, text: f.text.value, due_at: getDue() } }), "ارجاع شد"); } });
  } else if (a === "close" || a === "reopen") {
    if (a === "close" && !await confirmBox("مختومه کردن نامه", "بعد از مختومه شدن، پاراف و ارجاع تازه ممکن نیست (تا دوباره باز شود).", "مختومه کن")) return;
    await done(api(`/api/letters/${l.id}/${a}`, { method: "POST" }), a === "close" ? "مختومه شد" : "دوباره باز شد").catch(x => toast(x.message));
  } else if (a === "archive") {
    await done(api(`/api/letters/${l.id}/archive`, { method: "POST", body: { archived: !l.can.archived } }), l.can.archived ? "از بایگانی بیرون آمد" : "بایگانی شد").catch(x => toast(x.message));
  }
}

// ---------- writing (a new letter, or a draft) ----------
const DEL = '<button class="btn ghost danger-text" type="button" id="ldel">حذف پیش‌نویس</button>';
export async function letterEdit(page, id, q) {
  let l = null;
  if (id) { l = (await api("/api/letters/" + id)).letter; if (l.sent_at) { location.replace("#/letters/" + id); return; } }
  let reply = null;
  if (!l && q.get("reply")) reply = (await api("/api/letters/" + +q.get("reply")).catch(() => null))?.letter;
  setTitle(l ? "پیش‌نویس نامه" : "نامه‌ی تازه");
  const to = l ? l.recipients.filter(r => r.kind === "to").map(r => r.id) : reply ? [reply.sender.id].filter(x => x !== state.me.id) : [];
  const cc = l ? l.recipients.filter(r => r.kind === "cc").map(r => r.id) : [];
  page.innerHTML = `<form class="card card-b lt-form" id="lf" novalidate>
    <label class="f" for="ls">موضوع</label><input class="in" id="ls" name="subject" maxlength="200" required value="${esc(l?.subject ?? (reply ? "پاسخ: " + reply.subject : ""))}">
    <label class="f">گیرنده</label>${peopleChips("to", to, "گیرنده")}
    <details${cc.length ? " open" : ""}><summary class="f">رونوشت</summary>${peopleChips("cc", cc, "رونوشت")}</details>
    <label class="f" for="lp">اولویت</label><select class="in" id="lp" name="priority">${Object.entries(PRI).map(([k, t]) => `<option value="${k}"${(l?.priority ?? "normal") === k ? " selected" : ""}>${t}</option>`).join("")}</select>
    <label class="f" for="lb">متن نامه</label><textarea class="in lt-text" id="lb" name="body" maxlength="20000" rows="12" placeholder="با سلام…"></textarea>
    <label class="f">پیوست‌ها</label><ul class="files" id="lfiles">${(l?.files || []).map(fileLi).join("")}</ul>
    <label class="btn ghost small attach">${icon("clip")}<span>افزودن پیوست</span><input type="file" id="lfile" hidden></label>
    <div class="err" role="alert"></div>
    <div class="lt-actions"><button class="btn primary" type="submit" value="send">ارسال نامه</button><button class="btn" type="button" id="lsave">ذخیره‌ی پیش‌نویس</button>
      ${l ? DEL : ""}<a class="btn ghost" id="lback" href="#/letters?box=drafts">بازگشت</a></div>
  </form>`;
  const f = $("#lf"), err = $(".err", f);
  f.body.value = l?.body ?? "";
  const getTo = wireChips(f, "to"), getCc = wireChips(f, "cc");
  const body = () => ({ subject: f.subject.value, body: f.body.value, priority: f.priority.value, to: getTo(), cc: getCc().filter(x => !getTo().includes(x)) });
  // save = create the draft the first time, then update it; the address bar follows so a reload keeps the draft
  const save = async () => {
    if (!f.subject.value.trim()) throw new Error("موضوع نامه را بنویس");
    if (l) l = (await api("/api/letters/" + l.id, { method: "PATCH", body: body() })).letter;
    else {
      l = (await api("/api/letters", { method: "POST", body: { ...body(), reply_to: reply?.id } })).letter; history.replaceState(null, "", "#/letters/edit/" + l.id);
      if (!$("#ldel")) { $("#lback").insertAdjacentHTML("beforebegin", DEL.replace("<button", "<button disabled")); wireDel(); }   // it is a draft now: it can be deleted
    }
    return l;
  };
  // one thing at a time: buttons AND the file picker wait, so a file picked during the first save can't make a second draft
  const busy = async fn => { const els = $$("button, input[type=file]", f); err.textContent = ""; els.forEach(b => b.disabled = true);
    try { await fn(); } catch (x) { err.textContent = x.message; } finally { $$("button, input[type=file]", f).forEach(b => b.disabled = false); } };   // re-read: save() may add «حذف»
  $("#lsave").onclick = () => busy(async () => { await save(); toast("پیش‌نویس ذخیره شد"); });
  f.addEventListener("submit", e => { e.preventDefault(); busy(async () => {
    if (!getTo().length) throw new Error("دست‌کم یک گیرنده انتخاب کن");
    await save(); await api(`/api/letters/${l.id}/send`, { method: "POST" }); toast("نامه فرستاده شد"); refreshLetters(); location.hash = "#/letters/" + l.id; }); });
  const wireDel = () => $("#ldel")?.addEventListener("click", async () => { if (!await confirmBox("حذف پیش‌نویس", "این پیش‌نویس پاک می‌شود.", "حذف")) return;
    busy(async () => { await api("/api/letters/" + l.id, { method: "DELETE" }); toast("پیش‌نویس حذف شد"); location.hash = "#/letters?box=drafts"; }); });
  wireDel();
  $("#lfile").addEventListener("change", e => { const file = e.target.files[0]; e.target.value = ""; if (!file) return; busy(async () => {
    await save(); toast("در حال فرستادن…");
    const r = await api(`/api/letters/${l.id}/files`, { method: "POST", raw: file, headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) } });
    $("#lfiles").insertAdjacentHTML("beforeend", fileLi(r.file)); wireFiles(); toast("پیوست شد"); }); });
  const wireFiles = () => $$("[data-rmfile]", f).forEach(b => b.onclick = () => busy(async () => { await api("/api/files/" + b.dataset.rmfile, { method: "DELETE" }); b.closest("li").remove(); }));
  wireFiles();
  f.subject.focus();
}
const fileLi = fl => `<li>${icon("clip")}<span>${esc(fl.name)}</span><button type="button" class="btn ghost small" data-rmfile="${fl.id}" aria-label="برداشتن ${esc(fl.name)}">${icon("x")}</button></li>`;

// ---------- print (A4, RTL, Jalali dates, the whole history; the app's own frame is hidden by @media print) ----------
export async function letterPrint(page, id) {
  const { letter: l } = await api("/api/letters/" + id);
  setTitle("چاپ نامه", `<button class="btn primary" id="doprint">${icon("print")}<span>چاپ</span></button><a class="btn ghost" href="#/letters/${l.id}">بازگشت</a>`);
  const names = k => l.recipients.filter(r => r.kind === k).map(r => esc(r.name)).join("، ");
  page.innerHTML = `<div class="print-sheet">
    <header class="ps-head"><div><b>سام آرای افق</b><div>نامه‌ی داخلی</div></div><div class="ps-no">شماره: ${fa(l.id)}<br>تاریخ: ${esc(fmtDate(l.sent_at || l.updated_at, true))}${l.priority !== "normal" ? "<br>" + PRI[l.priority] : ""}</div></header>
    <table class="ps-meta"><tr><th>از</th><td>${esc(l.sender.name)}</td></tr><tr><th>به</th><td>${names("to")}</td></tr>
      ${names("cc") ? `<tr><th>رونوشت</th><td>${names("cc")}</td></tr>` : ""}<tr><th>موضوع</th><td><b>${esc(l.subject)}</b></td></tr></table>
    <div class="ps-body" id="psbody"></div>
    ${l.files.length ? `<p class="ps-files">پیوست‌ها: ${l.files.map(f => esc(f.name)).join("، ")}</p>` : ""}
    ${l.actions.length ? `<h3>گردش نامه</h3><table class="ps-tl"><thead><tr><th>تاریخ</th><th>نام</th><th>اقدام</th><th>یادداشت</th></tr></thead><tbody>${l.actions.map(a => `<tr>
      <td>${esc(fmtDate(a.at, true))} ${esc(fmtTime(a.at))}</td><td>${esc(a.user.name)}${a.user.office ? " (دفتر مدیرعامل)" : ""}</td>
      <td>${a.kind === "paraph" ? (a.decision === "approve" ? "تأیید" : "عدم تأیید") : a.kind === "referral" ? "ارجاع به " + a.targets.map(t => esc(t.name)).join("، ") + (a.due_at ? "، مهلت " + esc(fmtDate(a.due_at, true)) : "") : a.kind === "close" ? "مختومه" : "باز شد"}</td>
      <td>${esc(a.text)}</td></tr>`).join("")}</tbody></table>` : ""}
    <footer class="ps-foot">چاپ: ${esc(fmtLong(Date.now()))}${l.state === "closed" ? " · این نامه مختومه است" : ""}</footer></div>`;
  $("#psbody").textContent = l.body;
  $("#doprint").onclick = () => print();
}
