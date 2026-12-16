// Small UI helpers: safe HTML (everything from the server is escaped), icons, toast, dialog.
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const P = {
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12 5 13.5 7.5 11M3.5 18 5 19.5 7.5 17"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  chat: '<path d="M5 18.5 3.5 21V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2z"/>', clip: '<path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', out: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 8l-4 4 4 4M5 12h10"/>',
  follow: '<path d="M4 12h12M12 6l6 6-6 6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6 8.5-6"/>',
  report: '<path d="M8 4h8v3H8z"/><path d="M16 5.5h2a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1h2"/><path d="M8.5 12.5l2 2 4-4M8.5 17.5h7"/>',
  project: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M14 4v10M8 9h6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  minutes: '<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M9 12h7M9 16h4"/><path d="m14 17 1.5 1.5L19 15"/>',   // 3d
  note: '<path d="M5 4h14a1 1 0 0 1 1 1v10l-5 5H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M20 15h-4a1 1 0 0 0-1 1v4M8 9h8M8 13h5"/>',   // 3d
  print: '<path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v6H7z"/>',
};
export const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || ""}</svg>`;
export const initials = name => { const w = String(name || "?").trim().split(/\s+/); return esc((w[0] || "?")[0] + (w[1] ? w[1][0] : "")); };
export const avatar = (name, s = "") => `<span class="avatar ${s}" title="${esc(name)}">${initials(name)}</span>`;

let tt;
export function toast(text) {
  let el = $(".toast"); if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.append(el); }
  el.textContent = text; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => { el.hidden = true; }, 2600);
}

// a modal: html for the body, buttons; onOk(form) may return a string (an error to show) or a promise of one
export function dialog({ title, body, ok = "ثبت", cancel = "انصراف", danger = false, onOk, onOpen }) {
  const d = document.createElement("dialog");
  d.innerHTML = `<form method="dialog" novalidate><div class="dlg-h"><h2>${esc(title)}</h2><button type="button" class="btn ghost small" data-x aria-label="بستن">${icon("x")}</button></div>
    <div class="dlg-b">${body}<div class="err" role="alert"></div></div>
    <div class="dlg-f"><button class="btn ${danger ? "danger" : "primary"}" value="ok">${esc(ok)}</button><button type="button" class="btn ghost" data-x>${esc(cancel)}</button></div></form>`;
  document.body.append(d);
  const form = d.querySelector("form"), err = d.querySelector(".err"), okBtn = d.querySelector('[value="ok"]');
  const close = () => { d.close(); d.remove(); };
  d.querySelectorAll("[data-x]").forEach(b => b.addEventListener("click", close));
  d.addEventListener("cancel", e => { e.preventDefault(); close(); });
  form.addEventListener("submit", async e => {
    e.preventDefault(); err.textContent = ""; okBtn.disabled = true;
    try { const m = await onOk?.(form, d); if (m) err.textContent = m; else close(); }
    catch (x) { err.textContent = x.message || "کار انجام نشد"; }
    finally { okBtn.disabled = false; }
  });
  d.showModal(); onOpen?.(d);
  return { el: d, close };
}
export const confirmBox = (title, text, ok = "بله") => new Promise(res => {
  let yes = false;
  const { el } = dialog({ title, body: `<p>${esc(text)}</p>`, ok, danger: true, onOk: () => { yes = true; } });
  el.addEventListener("close", () => res(yes));
});
