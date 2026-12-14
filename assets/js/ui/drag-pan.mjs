// Drag-to-pan horizontal scrollers (tables, charts): mouse
// drag scrolls sideways; touch keeps native scrolling. A drag
  // past a few px suppresses the click it would otherwise fire
  // (sortable headers stay safe).
  export function initDragPan() {
    document.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const scroller = event.target.closest(".table-wrap, .chart");
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
    const startX = event.clientX;
    const startScroll = scroller.scrollLeft;
    let dragged = false;
    const move = (e) => {
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 4) { dragged = true; scroller.classList.add("dragging"); }
      if (dragged) scroller.scrollLeft = startScroll - dx;
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      scroller.classList.remove("dragging");
      if (dragged) {
        const suppress = (e) => { e.stopPropagation(); e.preventDefault(); };
        document.addEventListener("click", suppress, { capture: true, once: true });
        // Disarm if no click follows, so it cannot swallow a
        // later unrelated click.
        setTimeout(() => document.removeEventListener("click", suppress, { capture: true }), 350);
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  });
}
