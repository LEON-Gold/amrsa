// Polls in chat (3c, T3c-10; contract: engineering/API-3c.md «Routes: polls»).
//   pollCard(message, conv)        → escaped HTML of the poll inside a bubble
//   wirePolls(root, { find, conv }) → vote / change / withdraw / voters / close by delegation; find(message id) → message,
//                                    conv() → the room (for «بستن»). The card is redrawn in place from the server's answer.
//   refreshPollCard(root, message, conv) → redraw one card (the live `poll` event)
//   pollDialog(conv, { question?, reply_to? }) → Promise of the new message (or null): the create dialog, templates included.
import { api } from "../api.js";
import { esc, $, $$, toast, dialog, confirmBox } from "../ui.js";
import { fa, fmtDate, fmtTime } from "../jalali.js";
import { dueHtml, dueField } from "../datefield.js";
import { state } from "../app.js";

// 3c error words (api.js has the older ones); x.code → a Persian sentence
const WORDS = {
  bad_poll: "پرسش را بنویس (تا ۳۰۰ حرف)", bad_option: "۲ تا ۱۰ گزینه‌ی پر و تکراری‌نشده لازم است (هر کدام تا ۱۰۰ حرف)", bad_close: "زمان بستن باید در آینده باشد",
  bad_vote: "در این نظرسنجی فقط یک گزینه را می‌شود انتخاب کرد", poll_closed: "این نظرسنجی بسته شده", no_poll: "این نظرسنجی پیدا نشد",
  anonymous: "نظرسنجی بی‌نام است؛ رأی‌دهندگان دیده نمی‌شوند", bad_kind: "در این گفتگو نظرسنجی نمی‌شود ساخت", help_room: "راهنما فقط‌خواندنی است",
  too_many: "الگوها پر شده (حداکثر ۱۰۰)", not_allowed: "اجازه‌ی این کار را نداری",
};
export const pollError = x => WORDS[x?.code] || x?.message || "کار انجام نشد";

const pct = (n, all) => all ? Math.round(n * 100 / all) : 0;
const when = ms => `${fmtDate(ms)} ساعت ${fmtTime(ms)}`;
const canClose = (p, conv) => !p.closed && (p.created_by === state.me.id || !!conv?.can?.admin);

export function pollCard(m, conv) {
  const p = m.poll; if (!p) return "";
  const my = new Set(p.my || []), voted = my.size > 0, show = voted || p.closed;   // results after my vote, or once closed
  const total = p.options.reduce((s, o) => s + o.votes, 0);
  const meta = [p.multi ? "چندگزینه‌ای" : "یک‌گزینه‌ای", p.anonymous ? "بی‌نام" : "",
    p.closed ? "بسته شد" : p.closes_at ? `تا ${when(p.closes_at)}` : ""].filter(Boolean).join(" · ");
  const name = `pl-${p.id}`, type = p.multi ? "checkbox" : "radio";
  const opts = p.options.map(o => {
    const on = my.has(o.id), w = pct(o.votes, total);
    return `<label class="ch-po${on ? " on" : ""}${p.closed ? " off" : ""}">
      <input type="${type}" name="${name}" value="${o.id}"${on ? " checked" : ""}${p.closed ? " disabled" : ""} data-pv="${m.id}">
      <span class="ch-po-t">${esc(o.text)}</span>${show ? `<span class="ch-po-n">${fa(o.votes)}</span>` : ""}
      ${show ? `<span class="ch-po-bar" data-w="${w}" aria-hidden="true"></span>` : ""}</label>`;
  }).join("");
  const btns = [
    p.multi && !p.closed ? `<button type="button" class="btn small primary" data-pa="vote">${voted ? "تغییر رأی" : "ثبت رأی"}</button>` : "",
    voted && !p.closed ? `<button type="button" class="btn small ghost" data-pa="undo">پس گرفتن رأی</button>` : "",
    !p.anonymous && p.voters ? `<button type="button" class="btn small ghost" data-pa="who">رأی‌دهندگان</button>` : "",
    canClose(p, conv) ? `<button type="button" class="btn small ghost" data-pa="close">بستن</button>` : "",
  ].join("");
  return `<div class="ch-poll" data-pcard="${m.id}" role="group" aria-label="نظرسنجی">
    <div class="ch-poll-h"><b>${esc(p.question)}</b><span class="dim">${esc(meta)}</span></div>
    <div class="ch-pos">${opts}</div>
    <div class="ch-poll-f"><span class="dim">${fa(p.voters)} نفر از ${fa(p.members)} نفر رأی داده‌اند</span>${btns}</div></div>`;
}

export function refreshPollCard(root, m, conv) {
  const el = $(`[data-pcard="${m.id}"]`, root); if (!el) return;
  el.outerHTML = pollCard(m, conv); applyWidths(root);
}
// bar widths: the CSP forbids style="" in HTML (style-src 'self'), so data-w is set through the CSSOM after drawing
export const applyWidths = root => $$("[data-w]", root).forEach(el => el.style.setProperty("--w", Math.max(0, Math.min(100, +el.dataset.w || 0)) + "%"));

export function wirePolls(root, { find, conv = () => null }) {
  const getConv = typeof conv === "function" ? conv : () => conv;
  const vote = async (m, options) => {
    try { m.poll = (await api(`/api/chat/polls/${m.poll.id}/vote`, { method: "PUT", body: { options } })).poll; }
    catch (x) { toast(pollError(x)); }
    refreshPollCard(root, m, getConv());
  };
  root.addEventListener("change", e => {
    const i = e.target.closest("[data-pv]"); if (!i) return;
    const m = find(+i.dataset.pv); if (!m?.poll || m.poll.multi) return;   // multi waits for «ثبت رأی»
    vote(m, [+i.value]);
  });
  root.addEventListener("click", async e => {
    const b = e.target.closest("[data-pa]"); if (!b) return;
    const card = b.closest("[data-pcard]"), m = find(+card.dataset.pcard); if (!m?.poll) return;
    const p = m.poll, a = b.dataset.pa;
    if (a === "vote") {
      const ids = $$("input:checked", card).map(x => +x.value);
      if (!ids.length) return toast("دست‌کم یک گزینه را انتخاب کن (یا «پس گرفتن رأی»)");
      return vote(m, ids);
    }
    if (a === "undo") return vote(m, []);
    if (a === "who") return voters(p);
    if (a === "close" && await confirmBox("بستن نظرسنجی", "پس از بستن کسی نمی‌تواند رأی بدهد یا رأیش را عوض کند.", "بستن")) {
      try { m.poll = (await api(`/api/chat/polls/${p.id}/close`, { method: "POST" })).poll; refreshPollCard(root, m, getConv()); }
      catch (x) { toast(pollError(x)); }
    }
  });
}

async function voters(p) {
  let r; try { r = await api(`/api/chat/polls/${p.id}/voters`); } catch (x) { return toast(pollError(x)); }
  dialog({ title: "رأی‌دهندگان", ok: "بستن", cancel: "انصراف", onOk: () => {},
    body: `<p class="ch-poll-q">${esc(p.question)}</p>${r.options.map(o => `<div class="ch-vo"><b>${esc(o.text)} <span class="dim">(${fa(o.voters.length)})</span></b>
      <div class="ch-vo-p">${o.voters.map(v => `<span class="chip">${esc(v.name)}</span>`).join("") || '<span class="dim">کسی نیست</span>'}</div></div>`).join("")}` });
}

// ---------- create ----------
const optRow = (v = "") => `<div class="ch-opt"><input class="in grow" name="opt" maxlength="100" value="${esc(v)}" placeholder="گزینه" aria-label="گزینه">
  <button type="button" class="btn ghost small" data-rmopt aria-label="برداشتن گزینه">✕</button></div>`;

export async function pollDialog(conv, { question = "", reply_to = null } = {}) {
  const { templates = [] } = await api("/api/poll-templates").catch(() => ({ templates: [] }));
  let getClose, tplId = null;
  return new Promise(resolve => {
    let made = null;
    const { el } = dialog({ title: "نظرسنجی تازه", ok: "ساختن نظرسنجی",
      body: `${templates.length ? `<label class="f" for="pl-tpl">از الگو</label><select class="in" id="pl-tpl"><option value="">بدون الگو</option>${templates.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select>` : ""}
        <label class="f" for="pl-q">پرسش</label><textarea class="in" id="pl-q" name="question" rows="2" maxlength="300" required placeholder="مثلاً: جلسه‌ی هفتگی کدام روز باشد؟">${esc(String(question).slice(0, 300))}</textarea>
        <label class="f">گزینه‌ها (۲ تا ۱۰)</label><div class="ch-opts" id="pl-opts">${optRow()}${optRow()}</div>
        <button type="button" class="btn ghost small" id="pl-add">+ گزینه‌ی دیگر</button>
        <label class="check"><input type="checkbox" name="multi"> چند گزینه را بشود انتخاب کرد</label>
        <label class="check"><input type="checkbox" name="anonymous"> بی‌نام (کسی نبیند چه کسی به چه رأی داد)</label>
        <label class="f">بسته شدن خودکار</label>${dueHtml("pclose", null)}
        <hr><label class="check"><input type="checkbox" name="save"> این نظرسنجی را الگو هم کن</label>
        <input class="in" name="tname" maxlength="60" placeholder="نام الگو" aria-label="نام الگو" hidden>`,
      onOpen: d => {
        getClose = dueField(d, "pclose", null);
        const none = $('[data-k="none"]', d); if (none) none.textContent = "بدون زمان";   // the shared date field says «بدون مهلت»
        const box = $("#pl-opts", d), add = $("#pl-add", d);
        const sync = () => { const n = $$(".ch-opt", box).length; add.hidden = n >= 10; $$("[data-rmopt]", box).forEach(b => { b.disabled = n <= 2; }); };
        add.addEventListener("click", () => { box.insertAdjacentHTML("beforeend", optRow()); sync(); $$('[name="opt"]', box).at(-1).focus(); });
        box.addEventListener("click", e => { if (e.target.closest("[data-rmopt]") && $$(".ch-opt", box).length > 2) { e.target.closest(".ch-opt").remove(); sync(); } });
        d.querySelector('[name="save"]').addEventListener("change", e => { const n = d.querySelector('[name="tname"]'); n.hidden = !e.target.checked; if (!n.hidden) n.focus(); });
        $("#pl-tpl", d)?.addEventListener("change", e => {
          const t = templates.find(x => x.id === +e.target.value); tplId = t ? t.id : null; if (!t) return;
          const q = $("#pl-q", d); if (!q.value.trim()) q.value = t.question || "";
          box.innerHTML = (t.options || []).slice(0, 10).map(optRow).join("") || optRow() + optRow();
          while ($$(".ch-opt", box).length < 2) box.insertAdjacentHTML("beforeend", optRow());
          d.querySelector('[name="multi"]').checked = !!t.multi; d.querySelector('[name="anonymous"]').checked = !!t.anonymous; sync();
        });
        sync();
        (question ? $('[name="opt"]', d) : $("#pl-q", d)).focus();
      },
      onOk: async f => {
        const q = f.question.value.trim(), options = $$('[name="opt"]', f).map(i => i.value.trim()).filter(Boolean);
        if (!q) return "پرسش را بنویس";
        if (options.length < 2) return "دست‌کم دو گزینه بنویس";
        if (new Set(options).size !== options.length) return "گزینه‌ها تکراری‌اند";
        const closes_at = getClose();
        if (closes_at != null && closes_at <= Date.now()) return WORDS.bad_close;
        if (f.save.checked && !f.tname.value.trim()) return "نام الگو را بنویس";
        const body = { question: q, options, multi: f.multi.checked, anonymous: f.anonymous.checked, closes_at };
        if (reply_to) body.reply_to = reply_to;
        if (tplId) body.template_id = tplId;
        try { made = (await api(`/api/chat/conversations/${conv.id}/polls`, { method: "POST", body })).message; }
        catch (x) { return pollError(x); }
        if (f.save.checked) await api("/api/poll-templates", { method: "POST", body: { name: f.tname.value.trim(), question: q, options, multi: body.multi, anonymous: body.anonymous } })
          .then(() => toast("الگو هم ذخیره شد")).catch(x => toast("نظرسنجی ساخته شد، ولی الگو نه: " + pollError(x)));
      } });
    el.addEventListener("close", () => resolve(made));
  });
}
