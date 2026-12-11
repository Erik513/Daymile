/** Every multi-line box is as high as what is written in it; nobody has to drag it bigger. */

export function fitTextareas(root = document) {
  for (const area of root.querySelectorAll('textarea')) {
    // Measuring needs the box at its natural height for a moment; what is scrolled stays where it is.
    const scroller = area.closest('.dialog-body, .settings-panels, #view-scroll');
    const top = scroller?.scrollTop;
    area.style.height = 'auto';
    // A box that is not shown (a folded section) has no height to measure yet.
    area.style.height = area.scrollHeight ? area.scrollHeight + 2 + 'px' : '';
    if (scroller) scroller.scrollTop = top;
  }
}

export function setupAutogrow() {
  document.addEventListener('input', (event) => { if (event.target.matches?.('textarea')) fitTextareas(event.target.parentElement); });
  document.addEventListener('toggle', (event) => { if (event.target.open) fitTextareas(event.target); }, true);
  window.addEventListener('resize', () => fitTextareas());
  // Windows that open and parts that are drawn anew.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fitTextareas(); });
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
}
