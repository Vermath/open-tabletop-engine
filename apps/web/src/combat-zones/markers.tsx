import { isProjectedGrid, moonbeamArea, type CombatZone, type Scene, type VisionPoint } from "@open-tabletop/core";
import { ProjectedArea } from "../projected-grid.js";

export function BeamMark({ scene, point, shared }: { scene: Scene; point: VisionPoint; shared: boolean }) {
  const { radius } = moonbeamArea(scene, point);
  return <g fill="var(--turn-next)" stroke="var(--turn-next)" fillOpacity=".22" strokeWidth={2}
    strokeDasharray={shared ? undefined : "7 4"}>
    {isProjectedGrid(scene.gridType)
      ? <ProjectedArea scene={scene} start={point} radius={radius} />
      : <circle cx={point.x} cy={point.y} r={radius} />}
    <circle cx={point.x} cy={point.y} r={Math.max(2, radius * .1)} fillOpacity=".8" stroke="var(--color-black)" />
  </g>;
}

/** Public positions come from this seat's snapshot only. Private reviews
 * never cross into a player preview, a paired display or the vision mask. */
export function ZoneMarks({ scene, zones }: { scene: Scene; zones?: CombatZone[] }) {
  const marks = zones?.filter(zone => zone.sceneId === scene.id && zone.point);
  if (!marks?.length) return null;
  return <svg aria-hidden="true" className="beam-marks" preserveAspectRatio="none" viewBox={"0 0 " + scene.width + " " + scene.height}>
    {marks.map(({ id, point, review }) => <g data-beam={id} key={id}>
      <BeamMark scene={scene} point={point!} shared={!review || (review.source.kind === "moonbeam" && review.source.shared)} />
    </g>)}
  </svg>;
}
