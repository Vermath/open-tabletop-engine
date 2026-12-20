/** A discarded page can receive visibilitychange mid-render in Firefox.
 * Only a page entering the back/forward cache needs a matching pageshow. */
export function watchTableVisibility(report: (visible: boolean) => void) {
  let last: boolean | undefined;
  function update(visible: boolean) {
    if (visible === last) return;
    last = visible;
    report(visible);
  }
  const check = () => update(!document.hidden);
  function hide(event: PageTransitionEvent) {
    if (event.persisted) update(false);
    else stop();
  }
  function stop() {
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", check);
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", check);
  check();
  return stop;
}
