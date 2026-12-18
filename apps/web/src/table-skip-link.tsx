/** In-page shortcuts must not create a history entry or disturb camera pan. */
export function TableSkipLink({ targetId, children }: { targetId: string; children: string }) {
  return <a className="table-skip-link" href={"#" + targetId} onClick={(event) => {
    event.preventDefault();
    const target = event.currentTarget.ownerDocument.getElementById(targetId);
    if (!target || target.closest("[hidden], [inert]") || !target.getClientRects().length) return;
    target.focus({ preventScroll: true });
  }}>{children}</a>;
}
