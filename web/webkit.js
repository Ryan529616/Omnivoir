// What WebKit (the browser part of a Mac) does differently and this page counts on. Loaded everywhere, does nothing in other browsers.
if (navigator.vendor.startsWith('Apple')) {
  // Enter and Esc for an input method come after the end of the composition there, with their own names and isComposing false; only the number 229 is left to tell them by.
  addEventListener('keydown', e => { if (e.keyCode === 229 && /^(Enter|Escape)$/.test(e.key)) e.stopImmediatePropagation(); }, true);
  // A click does not give a button the focus there, and takes it from whatever had it. Menus then hear neither Esc nor the arrow keys.
  let later = null; const soft = b => b.type === 'range' || b.closest('[draggable=true]'); // these need what WebKit itself does with the mouse
  addEventListener('mousedown', e => {
    later = null; if (e.button || e.defaultPrevented) return; let b = e.target.closest?.('button,summary,input,label'); if (b?.tagName === 'LABEL') b = b.control;
    if (!b || b.disabled || (!/^(BUTTON|SUMMARY)$/.test(b.tagName) && !/^(radio|checkbox|range)$/.test(b.type))) return;
    if (soft(b)) later = b; else { b.focus({ preventScroll: true, focusVisible: false }); e.preventDefault(); }
  });
  addEventListener('click', () => { if (later?.isConnected) later.focus({ preventScroll: true, focusVisible: false }); later = null; }, true);
}
