import { isSceneDaylight, type SceneDaylight } from "@open-tabletop/core";
import { Image, Moon, Sun, Sunset } from "lucide-react";
import "./scene-daylight.css";

const presets = {
  original: { label: "Original", icon: Image },
  day: { label: "Day", icon: Sun },
  dusk: { label: "Dusk", icon: Sunset },
  night: { label: "Night", icon: Moon },
};

/** Presentation only. Live seats get all sight, including daylight, from
 * the server's vision snapshot. A preview never opens the real map. */
export function DaylightTint({ daylight }: { daylight?: SceneDaylight }) {
  if (!isSceneDaylight(daylight)) return null;
  return <div className="scene-daylight" data-daylight={daylight} aria-hidden="true" />;
}

export function DaylightControls({ current, dynamic, pending, onChange }: {
  current?: SceneDaylight; dynamic: boolean; pending: boolean; onChange(value?: SceneDaylight): void;
}) {
  const lit = current === "day" || current === "dusk";
  return <div className="weather-daylight">
    <div role="group" aria-label="Outdoor lighting" className="weather-presets">
      {(Object.keys(presets) as Array<keyof typeof presets>).map((key) => {
        const { icon: Icon, label } = presets[key];
        const value = key === "original" ? undefined : key;
        return <button type="button" key={key} className="ghost-button" aria-pressed={value === current}
          disabled={pending} onClick={() => onChange(value)}>
          <Icon size={16} aria-hidden="true" />{label}
        </button>;
      })}
    </div>
    <p aria-live="polite">{!dynamic
      ? "This map uses manual fog. The lighting changes its appearance only."
      : lit
        ? "Day and dusk light the whole scene, including interiors. Each token still needs line of sight. Walls, fog and darkness apply."
        : "With dynamic vision, ordinary eyes need a nearby light. Special senses still work."}</p>
  </div>;
}
