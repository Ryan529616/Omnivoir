// B, H and S work the same way: hold the key for one use, tap it to leave the tool on or off.
/**
 * @param {Record<string,{on:()=>boolean, set:(on:boolean)=>void, hold:(on:boolean)=>void, down?:()=>boolean, tap?:()=>boolean}>} tools by KeyboardEvent.code.
 * `set` is for good, `hold` only while the key is down. `down` and `tap` may use what is selected already, when the key goes down or after a short press; they say whether they did.
 */
export function springKeys(tools) {
  let held = null, then = null;
  const free = () => { const fn = then; then = null; fn?.(); };
  function finish(h, short) {
    if (h.used) { if (!h.was) h.t.hold(false); return; }           // something was drawn or selected meanwhile
    if (h.did || (short && h.t.tap?.()) || (!short && !h.was)) { if (!h.was) h.t.hold(false); return; }
    if (short) h.t.set(!h.was);
  }
  return {
    down(e) {
      const t = tools[e.code]; if (!t) return false; if (e.repeat || held) return true;
      held = { code: e.code, t, was: t.on(), at: Date.now() }; if (!held.was) t.hold(true); held.did = !!t.down?.(); return true;
    },
    up(e) {
      if (!held || held.code !== e.code) return; if (held.busy) { held.late = true; return; }
      const h = held; held = null; finish(h, Date.now() - h.at < 450); free();
    },
    /** A drag began or ended while the key was down. */
    begin() { if (held) held.used = held.busy = true; },
    end() { if (!held?.busy) return; held.busy = false; if (held.late) { const h = held; held = null; finish(h); free(); } },
    /** Now, or when the key is let go: until then it would type into whatever gets the keyboard. */
    after(fn) { if (held) then = fn; else fn(); },
    /** The window lost the keyboard, so the key's release will not be seen. */
    lost() { if (held && !held.was) held.t.hold(false); held = null; then = null; },
  };
}
