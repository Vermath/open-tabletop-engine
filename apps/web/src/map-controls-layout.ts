/** Measure the actual grid row reserved for the board. The turn controls,
 * pinned actions and initiative are all optional and can
 * change height without the browser window resizing. */
export function observeMapFrame(area: HTMLElement | null) {
  const surface = area?.querySelector<HTMLElement>(":scope > .map-play-surface");
  if (!area || !surface || typeof ResizeObserver === "undefined") return;
  const shell = area.closest<HTMLElement>(".shell");
  const banner = area.closest(".workspace")?.querySelector<HTMLElement>(":scope > .topbar");
  let toolbar: HTMLElement | null = null;
  let layers: HTMLElement | null = null;
  let boardActions: HTMLElement | null = null;
  const coarse = window.matchMedia("(any-pointer: coarse)");
  let viewport: HTMLElement | null = null;

  function measure() {
    if (!area || !viewport?.clientHeight || !viewport.clientWidth) return;
    const frame = area.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    const px = (name: string, value: number, style = area.style) => {
      const next = Math.max(0, Math.round(value)) + "px";
      if (style.getPropertyValue(name) !== next) style.setProperty(name, next);
    };
    px("--map-bottom", frame.bottom - view.bottom);
    px("--map-top", view.top - frame.top);
    px("--map-height", view.height);
    px("--view-tools-width", layers?.offsetWidth ?? 0);
    px("--tool-width", toolbar?.offsetWidth ?? 0);
    // The minimized banner floats above the board. Its actual width depends
    // on the seat, outstanding requests, zoom and inspector split.
    const floating = banner?.hasAttribute("data-minimized") ? banner : undefined;
    const dock = layers?.hasAttribute("data-collapsed") ? layers : null;
    const dockBox = dock?.getBoundingClientRect();
    const upperDock = dockBox && dockBox.top < view.top + 55 ? dockBox : undefined;
    const right = floating && upperDock && dock ? dock.offsetWidth + 16 : 0;
    // If a second row would consume much of the scene, scroll the extra
    // banner commands and reserve space for three 44px turn controls.
    const turnOrder = surface?.querySelector(":scope > .initiative-strip");
    // Short boards allow just 20px below initiative and Layers. Center
    // the shell's passive receipt in that gap, lower on taller boards.
    if (turnOrder && shell) {
      const below = Math.max(view.top + 46, upperDock?.bottom ?? 0) + 10;
      px("--map-receipt-y", Math.max(below, view.top + view.height * 0.18), shell.style);
    }
    const low = view.height < 300 && !!turnOrder;
    const orderWidth = low ? 148 : 184;
    const available = floating ? Math.max(0, Math.floor(view.right - floating.getBoundingClientRect().left - right)) : 0;
    const shared = available - orderWidth - 6;
    const room = floating ? (low && shared >= 148 ? shared : available) + "px" : "";
    if (banner && banner.style.getPropertyValue("--banner-room") !== room) banner.style.setProperty("--banner-room", room);
    let occupied = 0;
    let height = 0;
    if (floating) for (const group of floating.querySelectorAll<HTMLElement>(":scope > .workspace-view-actions, :scope > .live-table-actions")) {
      const box = group.getBoundingClientRect();
      if (box.width && box.bottom > view.top) {
        occupied = Math.max(occupied, box.right - view.left + 6);
        height = Math.max(height, box.bottom - view.top + 6);
      }
    }
    // Leave at least the round, current portrait and Next button. Keep
    // the rest of the order scrollable without clipping the active name.
    const beside = occupied && view.width - right - occupied >= orderWidth;
    // Prep also reserves a gutter for the tool strip. Use the same
    // bounds as the layout, including its cap on short boards.
    const layout = turnOrder ? getComputedStyle(viewport) : undefined;
    const limit = parseFloat(layout?.getPropertyValue("--order-limit") || "") || Infinity;
    const gutter = parseFloat(layout?.getPropertyValue("--order-gap") || "") || 0;
    const orderRoom = Math.min(limit, view.width - gutter - (layers?.offsetWidth ?? 0) - (beside ? occupied : 0));
    area.toggleAttribute("data-compact-order", orderRoom < 380);
    // The translated round label (including double digits) plus the
    // portrait, advance button, gaps and focus padding need up to 248px.
    area.toggleAttribute("data-icon-round", orderRoom < 248);
    px("--map-banner-start", beside ? occupied : 0);
    px("--map-banner-top", beside ? 0 : height);
    if (!toolbar) return;
    // Use the full set, even when some tools are currently in More. Measuring
    // the folded bar's height would make it unfold and fold on alternate frames.
    const count = toolbar.querySelectorAll(".toolbar-group > .tool, .tool-more").length;
    const groups = toolbar.querySelectorAll(".toolbar-group").length;
    const target = coarse.matches ? 46 : 36;
    const vertical = count * target + groups * 8 + 44;
    const short = view.height < vertical + (height ? 58 : 12) + 56;
    area.toggleAttribute("data-short-map", short);

    // Project the empty middle between the controls, independently of zoom
    // or the rendered board size. Measuring the board here could make it
    // alternate between fitting beside the buttons and fitting above them.
    // At most 34px of centre shift from the vertical toolbar's padding,
    // plus 12px from the edge of the frame and a 10px gap to the artwork.
    const corner = short ? (dock?.offsetWidth ?? 0) + 16
      : Math.max(dock?.offsetWidth ?? 0, boardActions?.offsetWidth ?? 0) + 56;
    px("--map-clear-width", viewport.clientWidth - 2 * Math.max(corner, occupied));
    px("--map-upper-controls", Math.max(height, short && dock ? dock.offsetHeight + 12 : 0));
  }
  // A group selection can wrap the dock and resize the viewport in one
  // render. Apply measurements together after resize delivery has ended.
  let pending = 0;
  const sizes = new ResizeObserver(() => {
    if (!pending) pending = requestAnimationFrame(() => { pending = 0; measure(); });
  });
  const tools = new MutationObserver(measure);
  function observe(previous: HTMLElement | null, next: HTMLElement | null) {
    if (previous === next) return previous;
    if (previous) sizes.unobserve(previous);
    if (next) sizes.observe(next);
    return next;
  }
  let live: HTMLElement | null = null;
  let actions: HTMLElement | null = null;
  const connect = () => {
    if (banner) {
      live = observe(live, banner.querySelector(":scope > .live-table-actions"));
      actions = observe(actions, banner.querySelector(":scope > .workspace-view-actions"));
    }
    viewport = observe(viewport, surface.querySelector(":scope > .scene-viewport"));
    layers = observe(layers, area.querySelector(":scope > .map-layer-dock"));
    boardActions = observe(boardActions, surface.querySelector(":scope > .scene-canvas-tools.board-actions"));
    // The toolbar is keyed by tab and is replaced when the inspector changes.
    const next = area.querySelector<HTMLElement>(":scope > .toolbar");
    if (next !== toolbar) {
      toolbar = observe(toolbar, next);
      tools.disconnect();
      if (toolbar) tools.observe(toolbar, { childList: true, subtree: true });
    }
    measure();
  };
  sizes.observe(area);
  sizes.observe(surface);
  const children = new MutationObserver(records => {
    // Saving adds and removes an absolutely positioned live region. It
    // doesn't change the frame. Keep alert controls and mixed batches live.
    if (records.every(record => record.type === "childList" && record.target === surface &&
      [...record.addedNodes, ...record.removedNodes].every(node =>
        node instanceof Element && node.matches('.scene-action-failure[role="status"]')))) return;
    connect();
  });
  if (banner) children.observe(banner, { childList: true, attributes: true, attributeFilter: ["data-minimized"] });
  children.observe(area, { childList: true });
  children.observe(surface, { childList: true });
  coarse.addEventListener("change", measure);
  connect();
  return () => {
    cancelAnimationFrame(pending);
    sizes.disconnect();
    tools.disconnect();
    children.disconnect();
    coarse.removeEventListener("change", measure);
    shell?.style.removeProperty("--map-receipt-y");
    banner?.style.removeProperty("--banner-room");
    area.removeAttribute("data-short-map");
    area.removeAttribute("data-compact-order");
    area.removeAttribute("data-icon-round");
    for (const name of ["--map-bottom", "--map-top", "--map-height", "--map-clear-width", "--map-upper-controls", "--view-tools-width", "--tool-width", "--map-banner-start", "--map-banner-top"]) {
      area.style.removeProperty(name);
    }
  };
}
