import type { ComponentPropsWithRef, ReactNode } from "react";

type UtilityProps = Omit<ComponentPropsWithRef<"button">, "type" | "children"> & {
  label: string;
  compact: string;
  icon: ReactNode;
  open: boolean;
};

/** Full text on desktop, a short label or icon on narrow rails, and one accessible name throughout. */
export function RailUtilityButton({ label, compact, icon, open, title, className, ...props }: UtilityProps) {
  return <button {...props} type="button" className={["rail-utility", className, open && "active"].filter(Boolean).join(" ")}
    aria-label={label} title={title ?? label} aria-expanded={open}>
    {icon}
    <span className="rail-utility-label-full">{label}</span>
    <span className="rail-utility-label-compact" aria-hidden="true">{compact}</span>
  </button>;
}
