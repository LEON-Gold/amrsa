// The one place that hears about changes made elsewhere (ADR-008).
// Server mode: Server-Sent Events from /api/stream (the browser reconnects by itself; on reconnect we re-sync by REST).
// Demo mode: no server; a timer + tab focus for now (B-7: BroadcastChannel between tabs + a scripted colleague).
// Views subscribe with onChange(fn); fn gets { type, data } — type "task" / "note" / "sync" / "tick".
import { DEMO } from "./config.js";

const subs = new Set();
export const onChange = fn => (subs.add(fn), () => subs.delete(fn));
const fire = (type, data = {}) => { for (const fn of subs) fn({ type, data }); };
let es = null, timer = null;

export function startLive() {
  stopLive();
  if (!DEMO && "EventSource" in window) {
    es = new EventSource("/api/stream");
    let first = true;
    es.addEventListener("hello", () => { if (!first) fire("sync"); first = false; });   // back after a drop: catch up
    for (const type of ["task", "note"]) es.addEventListener(type, e => { try { fire(type, JSON.parse(e.data)); } catch {} });
    es.addEventListener("bye", () => stopLive());   // the session ended (logout elsewhere, new password)
  }
  timer = setInterval(() => { if (!document.hidden) fire("tick"); }, es ? 300e3 : 60e3);
  addEventListener("visibilitychange", onFocus);
}
const onFocus = () => { if (!document.hidden) fire("sync"); };
export function stopLive() {
  es?.close(); es = null; clearInterval(timer); timer = null;
  removeEventListener("visibilitychange", onFocus);
}
