// Project board (T3b-8): one column per project list (by pos), cards = the project's tasks (by pos). Drag a card with the
// pointer (mouse: after 6 px; touch: hold 300 ms, so a plain swipe still scrolls the columns) → PATCH {list_id, pos},
// pos = the midpoint of the new neighbours. On touch screens each card also has a grip (⠿, touch-action: none) that drags at
// once: the sure way on phones, since a browser that already started panning cancels the pointer. Quick add under each column. Managers (project.can.edit): add, rename,
// set status, move and delete columns. Card tap → #/task/:id. Contract: engineering/API-3b.md.
import { api } from "../api.js";
import { esc, $, $$, icon, avatar, toast, dialog, confirmBox } from "../ui.js";
import { fmtDue, fa } from "../jalali.js";
import { labelChips } from "../labels.js";
import * as T from "./tasks.js";   // newTaskDialog({ project_id, list_id, after }) is tab 1's

const LIST_STATUS = [["", "بدون وضعیت"], ["todo", "انجام نشده"], ["doing", "در حال انجام"], ["done", "انجام شده"]];
const byPos = (a, b) => (a.pos ?? 0) - (b.pos ?? 0) || a.id - b.id;
// the pos for a card/list dropped between a and b (either may be missing)
export const between = (a, b) => a == null && b == null ? 1 : a == null ? b - 1 : b == null ? a + 1 : (a + b) / 2;

function card(t, now) {
  const late = t.status !== "done" && t.due_at != null && t.due_at < now;
  return `<li class="bd-c${t.status === "done" ? " done" : ""}" data-task="${t.id}" tabindex="0" aria-label="${esc(t.title)}">
    <span class="bd-grip" aria-hidden="true">⠿</span>
    <div class="bd-t">${t.hidden_title ? '<span class="pill">خصوصی</span> ' : ""}${t.priority === "high" ? '<span class="pill high">مهم</span> ' : ""}${esc(t.title)}</div>
    ${t.labels?.length ? labelChips(t.labels) : ""}
    <div class="bd-m">${t.due_at != null ? `<span class="pill ${late ? "late" : t.status === "done" ? "done" : ""}">${icon("clock")} ${fmtDue(t.due_at)}</span>` : ""}
      ${t.checklist?.total ? `<span class="dim">${icon("list")} ${fa(t.checklist.done)}/${fa(t.checklist.total)}</span>` : ""}
      <span class="stack">${(t.assignees || []).slice(0, 3).map(a => avatar(a.name, "s")).join("")}</span></div></li>`;
}

export async function projectBoard(el, project, { reload } = {}) {
  const pid = project.id, canEdit = !!project.can?.edit, canAdd = project.can?.add_task !== false;
  const lists = [...(project.lists || [])].sort(byPos);
  const redraw = async () => { if (reload) return reload(); const r = await api(`/api/projects/${pid}`); return projectBoard(el, r.project, { reload }); };
  const r = await api(`/api/tasks?project=${pid}&view=all&status=any`);
  const tasks = new Map((r.tasks || []).map(t => [t.id, t]));
  const first = lists[0]?.id, col = new Map(lists.map(l => [l.id, []]));
  for (const t of tasks.values()) (col.get(t.list_id) || col.get(first))?.push(t);
  col.forEach(l => l.sort(byPos));
  const now = Date.now();

  el.innerHTML = `<div class="bd-root"><div class="bd" role="list">${lists.map((l, i) => `<section class="bd-col" data-list="${l.id}" role="listitem" aria-label="${esc(l.name)}">
      <header class="bd-h"><h3>${esc(l.name)}</h3><span class="bd-n">${fa(col.get(l.id).length)}</span>
        ${l.status ? `<span class="pill ${l.status}">${LIST_STATUS.find(s => s[0] === l.status)[1]}</span>` : ""}
        ${canEdit ? `<span class="bd-tools">${i > 0 ? `<button class="btn ghost small" data-lmove="${l.id}" data-dir="-1" aria-label="ستون به راست" title="به راست">→</button>` : ""}${i < lists.length - 1 ? `<button class="btn ghost small" data-lmove="${l.id}" data-dir="1" aria-label="ستون به چپ" title="به چپ">←</button>` : ""}<button class="btn ghost small" data-ledit="${l.id}" aria-label="ویرایش ستون ${esc(l.name)}" title="ویرایش ستون">⋯</button></span>` : ""}</header>
      <ul class="bd-cs" data-cards="${l.id}">${col.get(l.id).map(t => card(t, now)).join("")}</ul>
      ${canAdd ? `<button class="btn ghost small bd-add" data-add="${l.id}">${icon("plus")}<span>کار تازه</span></button>` : ""}
    </section>`).join("")}
    ${canEdit ? `<section class="bd-col bd-new"><button class="btn ghost" data-lnew>${icon("plus")}<span>ستون تازه</span></button></section>` : ""}</div>
    <p class="dim bd-hint">${matchMedia("(pointer: coarse)").matches ? "برای جابه‌جایی، دستگیره‌ی ⠿ کارت را بکش (یا کارت را نگه دار و بکش)." : "کارت‌ها را با موس بکش و در ستون دیگر رها کن."}</p></div>`;
  const root = $(".bd-root", el), board = $(".bd", root);

  // ---- list management (managers) ----
  const listForm = (l = {}) => `<label class="f" for="bd-ln">نام ستون</label><input class="in" id="bd-ln" name="name" maxlength="40" value="${esc(l.name || "")}" required>
    <label class="f" for="bd-ls">وضعیت کارهای این ستون</label><select class="in" id="bd-ls" name="status">${LIST_STATUS.map(([v, t]) => `<option value="${v}"${(l.status || "") === v ? " selected" : ""}>${t}</option>`).join("")}</select>
    <p class="dim">با وضعیت، کارتی که به این ستون بیاید همان وضعیت را می‌گیرد.</p>`;
  const read = f => ({ name: f.name.value.trim(), status: f.status.value || null });
  root.addEventListener("click", async e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.add) return T.newTaskDialog ? T.newTaskDialog({ project_id: pid, list_id: +b.dataset.add, after: redraw }) : T.newTask(redraw);
    if (b.hasAttribute("data-lnew")) return dialog({ title: "ستون تازه", body: listForm(), onOk: async f => { const v = read(f); if (!v.name) return "نام ستون را بنویس"; await api(`/api/projects/${pid}/lists`, { method: "POST", body: v }); redraw(); } });
    if (b.dataset.ledit) {
      const l = lists.find(x => x.id === +b.dataset.ledit);
      const d = dialog({ title: "ویرایش ستون", body: listForm(l) + `<button type="button" class="btn danger small" data-ldel>حذف این ستون</button>`,
        onOk: async f => { const v = read(f); if (!v.name) return "نام ستون را بنویس"; await api(`/api/project-lists/${l.id}`, { method: "PATCH", body: v }); redraw(); } });
      $("[data-ldel]", d.el).addEventListener("click", async () => {
        d.close();
        if (!await confirmBox("حذف ستون", `ستون «${l.name}» حذف شود؟ کارت‌هایش به ستون دیگری می‌روند.`, "حذف")) return;
        try { await api(`/api/project-lists/${l.id}`, { method: "DELETE" }); redraw(); } catch (x) { toast(x.code === "last_list" ? "پروژه دست‌کم یک ستون لازم دارد" : x.message); }
      });
      return;
    }
    if (b.dataset.lmove) {
      const i = lists.findIndex(x => x.id === +b.dataset.lmove), j = i + +b.dataset.dir;
      if (j < 0 || j >= lists.length) return;
      // list positions are whole numbers on the server: renumber 0…n-1 in the new order and send only what changed
      const order = [...lists]; [order[i], order[j]] = [order[j], order[i]];
      try { for (const [k, l] of order.entries()) if (l.pos !== k) await api(`/api/project-lists/${l.id}`, { method: "PATCH", body: { pos: k } }); }
      catch (x) { toast(x.message); }
      redraw();
    }
  });

  // ---- cards: open, keyboard ----
  root.addEventListener("keydown", e => { const c = e.target.closest?.(".bd-c"); if (c && e.key === "Enter") location.hash = "#/task/" + c.dataset.task; });

  // ---- drag & drop (pointer events) ----
  let drag = null;
  // touch: non-passive listeners on the board make the browser wait for us, so a held card can stop the scroll
  // (with only passive ones Chrome sends uncancelable touchmoves and fires pointercancel as soon as it pans)
  root.addEventListener("touchstart", () => {}, { passive: false });
  root.addEventListener("touchmove", e => { if (drag?.on && e.cancelable) e.preventDefault(); }, { passive: false });

  const place = (x, y) => {   // where the card would land: column + the card it goes before
    drag.x = x; drag.y = y;
    drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px)`;
    const under = document.elementFromPoint(x, y)?.closest(".bd-col[data-list]");
    if (!under) return;
    const ul = $(".bd-cs", under), cs = $$(".bd-c:not(.bd-ph):not(.bd-drag)", ul);
    const before = cs.find(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (before) { if (drag.ph.nextSibling !== before || drag.ph.parentNode !== ul) ul.insertBefore(drag.ph, before); }
    else if (ul.lastElementChild !== drag.ph) ul.append(drag.ph);
  };
  // while a card is held near an edge, keep scrolling: the board sideways (phone), the page up/down; then re-place
  const edge = () => {
    if (!drag?.on) return;
    const br = board.getBoundingClientRect(), { x, y } = drag;
    let sx = x < br.left + 40 ? -14 : x > br.right - 40 ? 14 : 0, sy = y < 60 ? -14 : y > innerHeight - 60 ? 14 : 0;
    if (sx) board.scrollLeft += sx; if (sy) scrollBy(0, sy);
    if (sx || sy) place(x, y);
    drag.raf = requestAnimationFrame(edge);
  };
  const start = () => {
    const c = drag.card, r = c.getBoundingClientRect();
    drag.on = true; drag.dx = drag.x0 - r.left; drag.dy = drag.y0 - r.top;
    drag.ghost = c.cloneNode(true); drag.ghost.classList.add("bd-ghost"); drag.ghost.style.width = r.width + "px";
    drag.ghost.style.left = "0px"; drag.ghost.style.top = "0px"; document.body.append(drag.ghost);
    drag.ph = document.createElement("li"); drag.ph.className = "bd-c bd-ph"; drag.ph.style.height = r.height + "px";
    c.after(drag.ph); c.classList.add("bd-drag"); root.classList.add("dragging");
    navigator.vibrate?.(15);
    place(drag.x0, drag.y0); drag.raf = requestAnimationFrame(edge);
  };
  const end = async ok => {
    const d = drag; drag = null; if (!d) return;
    clearTimeout(d.timer); cancelAnimationFrame(d.raf); d.card.releasePointerCapture?.(d.id);
    if (!d.on) return;
    root.classList.remove("dragging"); d.ghost.remove(); d.card.classList.remove("bd-drag");
    const ul = d.ph.parentNode, lid = +ul.dataset.cards;
    if (!ok) { d.ph.remove(); return; }
    ul.insertBefore(d.card, d.ph); d.ph.remove();
    const sibs = $$(".bd-c", ul), i = sibs.indexOf(d.card), t = tasks.get(+d.card.dataset.task);
    const pos = between(tasks.get(+sibs[i - 1]?.dataset.task)?.pos, tasks.get(+sibs[i + 1]?.dataset.task)?.pos);
    if (t.list_id === lid && (sibs[i - 1]?.dataset.task ?? "") === (d.prev ?? "") && (sibs[i + 1]?.dataset.task ?? "") === (d.next ?? "")) return;   // dropped where it was
    $$(".bd-col[data-list]", root).forEach(c => { $(".bd-n", c).textContent = fa($$(".bd-c", c).length); });
    try { await api(`/api/tasks/${t.id}`, { method: "PATCH", body: { list_id: lid, pos } }); t.list_id = lid; t.pos = pos; projectBoard(el, project, { reload }); }
    catch (x) { toast(x.message); projectBoard(el, project, { reload }); }
  };
  root.addEventListener("pointerdown", e => {
    const c = e.target.closest(".bd-c"); if (!c || e.button > 0 || drag) return;
    const sibs = $$(".bd-c", c.parentNode), i = sibs.indexOf(c);
    const grip = !!e.target.closest(".bd-grip");
    drag = { card: c, id: e.pointerId, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== "mouse" && !grip, on: false, prev: sibs[i - 1]?.dataset.task, next: sibs[i + 1]?.dataset.task };
    if (drag.touch) drag.timer = setTimeout(() => { if (drag && !drag.on) { c.setPointerCapture?.(e.pointerId); start(); } }, 300);
  });
  root.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.on) {
      if (drag.touch) { if (moved > 8) { clearTimeout(drag.timer); drag = null; } return; }   // a swipe: let it scroll
      if (moved < 6) return;
      drag.card.setPointerCapture?.(e.pointerId); start();
    }
    e.preventDefault(); place(e.clientX, e.clientY);
  });
  root.addEventListener("pointerup", e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) { const c = drag.card; end(false); if (!e.target.closest("button")) location.hash = "#/task/" + c.dataset.task; return; }
    end(true);
  });
  root.addEventListener("pointercancel", () => end(false));
  root.addEventListener("contextmenu", e => { if (e.target.closest(".bd-c")) e.preventDefault(); });   // long-press menu on phones
  addEventListener("keydown", function esc_(e) { if (!root.isConnected) return removeEventListener("keydown", esc_); if (e.key === "Escape" && drag?.on) end(false); });
}
