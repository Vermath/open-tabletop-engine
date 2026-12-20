import { memo } from "react";

// An admin report can show hundreds of these. Redraw only metrics whose text changed.
export const MetricTile = memo(function MetricTile(props: { label: string; value: string }) {
  return (
    <div className="metric-tile">
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
});
