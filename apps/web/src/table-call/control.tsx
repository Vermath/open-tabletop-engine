import { Phone } from "lucide-react";
import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RailUtilityButton } from "../rail-utility-button.js";
import type { TableCallLink } from "./link.js";

const Panel = lazy(() => import("./panel.js"));

export function NativeCallControl({ link, campaign }: { link: TableCallLink; campaign: string }) {
  const { available, open, reveal } = useSyncExternalStore(link.subscribe, link.snapshot);
  useEffect(() => () => link.dismiss(), [link]);
  if (!available) return null;
  return <>
    <RailUtilityButton label="Table call" compact="Voice" icon={<Phone size={16} aria-hidden="true" />}
      title={open ? "Show table call" : "Voice, camera and screen sharing"} open={open} onClick={link.open} />
    {open && createPortal(<Suspense fallback={<span role="status">Opening table call…</span>}>
      <Panel campaign={campaign} link={link} available={available} reveal={reveal} />
    </Suspense>, document.body)}
  </>;
}
