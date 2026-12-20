import { useState, type ComponentProps } from "react";

type ActorEditInputProps = Pick<ComponentProps<"input">,
  "id" | "aria-label" | "aria-describedby" | "disabled" | "type" | "min" | "max" | "onBlur" | "onKeyDown"
> & { value: string | number };

/**
 * A healing response can change both HP and conditions while the player is
 * editing the next field. Keep the input mounted and follow server values
 * until the first keystroke, then show the player's text until blur.
 */
export function ActorEditInput({ value, onBlur, ...input }: ActorEditInputProps) {
  const [draft, setDraft] = useState<string>();
  return (
    <input
      {...input}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={(event) => {
        setDraft(undefined);
        if (!input.disabled && draft !== undefined && draft !== String(value)) onBlur?.(event);
      }}
    />
  );
}
