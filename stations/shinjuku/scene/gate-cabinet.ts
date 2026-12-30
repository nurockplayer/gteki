import type * as THREE from "three";
import type { GateLine, XY } from "./layout.ts";
import type { GateCabinetPart } from "../../shared/gate-cabinet.ts";
export { GATE_CABINET_ENVELOPE, GATE_CABINET_PARTS, GATE_READER_OFFSET, gateCabinetTemplate, type GateCabinetPart } from "../../shared/gate-cabinet.ts";

/** Local Z sign of the aisle side for machine centre `c` of gate line `g` (gateMachines straddle the aisle). */
export function gateAisleSide(g: Pick<GateLine, "center" | "dir">, c: XY): 1 | -1 {
  return (g.center.x - c.x) * g.dir.y - (g.center.y - c.y) * g.dir.x >= 0 ? 1 : -1;
}

/** A placed copy of `template` at machine centre `c`, turned to the gate's actual flow direction. */
export function placeGateCabinet(template: Record<GateCabinetPart, THREE.BufferGeometry>, g: Pick<GateLine, "center" | "dir">, c: XY): Record<GateCabinetPart, THREE.BufferGeometry> {
  const yaw = Math.atan2(g.dir.y, g.dir.x);
  const place = (geometry: THREE.BufferGeometry) => geometry.clone().rotateY(yaw).translate(c.x, g.center.z, -c.y);
  return { body: place(template.body), top: place(template.top), ic: place(template.ic), ok: place(template.ok) };
}
