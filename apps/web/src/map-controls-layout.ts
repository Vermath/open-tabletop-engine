/** Measure the actual grid row reserved for the board. The turn controls,
 * pinned actions and initiative are all optional and can
 * change height without the browser window resizing. */
export function observeMapFrame(area: HTMLElement | null) {
  const surface = area?.querySelector<HTMLElement>(":scope > .map-play-surface");
  if (!area || !surface || typeof ResizeObserver === "undefined") return;
  const banner = area.closest(".workspace")?.querySelector<HTMLElement>(":scope > .topbar");
  let toolbar: HTMLElement | null = null;
  let layers: HTMLElement | null = null;
  const coarse = window.matchMedia("(any-pointer: coarse)");
  let viewport: HTMLElement | null = null;

  function measure() {
    if (!area || !viewport?.clientHeight || !viewport.clientWidth) return;
    const frame = area.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    const px = (name: string, value: number) => {
      const next = Math.max(0, Math.round(value)) + "px";
      if (area.style.getPropertyValue(name) !== next) area.style.setProperty(name, next);
    };
    px("--map-bottom", frame.bottom - view.bottom);
    px("--map-top", view.top - frame.top);
    px("--map-height", view.height);
    px("--view-tools-width", layers?.offsetWidth ?? 0);
    px("--tool-width", toolbar?.offsetWidth ?? 0);
    // The minimized banner floats above the board. Its actual width depends
    // on the seat, outstanding requests, zoom and inspector split.
    const floating = banner?.hasAttribute("data-minimized") ? banner : undefined;
    const right = floating && layers?.hasAttribute("data-collapsed") &&
      layers.getBoundingClientRect().top < view.top + 55 ? layers.offsetWidth + 16 : 0;
    const room = floating ? Math.max(0, Math.floor(view.right - floating.getBoundingClientRect().left - right)) + "px" : "";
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
    const beside = occupied && view.width - right - occupied >= 184;
    area.toggleAttribute("data-compact-order", view.width - (layers?.offsetWidth ?? 0) - (beside ? occupied : 0) < 380);
    px("--map-banner-start", beside ? occupied : 0);
    px("--map-banner-top", beside ? 0 : height);
    if (!toolbar) return;
    // Use the full set, even when some tools are currently in More. Measuring
    // the folded bar's height would make it unfold and fold on alternate frames.
    const count = toolbar.querySelectorAll(".toolbar-group > .tool, .tool-more").length;
    const groups = toolbar.querySelectorAll(".toolbar-group").length;
    const target = coarse.matches ? 46 : 36;
    const vertical = count * target + groups * 8 + 44;
    const top = floating ? 58 : 12;
    area.toggleAttribute("data-short-map", view.height < vertical + top + 56);
  }
  const sizes = new ResizeObserver(measure);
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
  const children = new MutationObserver(connect);
  if (banner) children.observe(banner, { childList: true, attributes: true, attributeFilter: ["data-minimized"] });
  children.observe(area, { childList: true });
  children.observe(surface, { childList: true });
  coarse.addEventListener("change", measure);
  connect();
  return () => {
    sizes.disconnect();
    tools.disconnect();
    children.disconnect();
    coarse.removeEventListener("change", measure);
    banner?.style.removeProperty("--banner-room");
    area.removeAttribute("data-short-map");
    area.removeAttribute("data-compact-order");
    for (const name of ["--map-bottom", "--map-top", "--map-height", "--view-tools-width", "--tool-width", "--map-banner-start", "--map-banner-top"]) {
      area.style.removeProperty(name);
    }
  };
}
