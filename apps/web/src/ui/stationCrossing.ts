// A change of scene at the public side of an existing gate. Rally metres are
// local to the game. Never add them to the station graph or the fare model.
import type { StationBundle } from "@gteki/schema";

const gates = {
  ikebukuro: { jump: "central1", poi: "jr-central-gate-1", node: "g_jr_c1", floor: "b1" },
  shinjuku: { jump: "e27", poi: "poi:gate:1", node: "n:fe13251e6885410b870179837c3832cf", floor: "toei-nwd-m1" },
} as const;
export type Hub = keyof typeof gates;
type Point = { x: number; y: number; z: number };

export function crossingRequest(p: URLSearchParams) {
  const key = p.get("station");
  if (key !== "ikebukuro" && key !== "shinjuku") return false;
  return p.get("jump") === gates[key].jump && !["from", "to", "open"].some(k => p.has(k));
}

export function stationCrossing(key: string, bundle: StationBundle) {
  if (key !== "ikebukuro" && key !== "shinjuku") return null;
  const { poi, node, floor } = gates[key];
  const ids = bundle.pois.find(p => p.id === poi)?.connectorNodeIds;
  if (!ids?.includes(node)) return null;
  const gate = bundle.nodes.find(n => n.id === node && n.kind === "ticket_gate" && n.floorId === floor);
  if (!gate) return null;
  // Use only the first straight stretch of a public walk away from the gate.
  // No inference from a nearby JR preview platform, wall opening or paid edge.
  const walks = bundle.edges.filter(e => e.mode === "walk" && e.paid === false && e.crossesFareBoundary === false
    && !e.closed && (e.from === gate.id || e.to === gate.id));
  if (walks.length !== 1) return null;
  const edge = walks[0]!;
  if (!edge.geometry) return null;
  const points = edge.from === gate.id ? edge.geometry : [...edge.geometry].reverse();
  const [a, b] = points;
  const z = gate.position.z ?? gate.renderZ;
  if (!a || !b || z == null || a.x !== gate.position.x || a.y !== gate.position.y) return null;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length > 2)) return null;
  const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
  return {
    node,
    position: { x: a.x + 1.6 * dx, y: a.y + 1.6 * dy, z },
    heading: Math.atan2(dx, dy) * 180 / Math.PI,
    near(p: Point) {
      const x = p.x - a.x, y = p.y - a.y;
      const along = x * dx + y * dy;
      return Math.abs(p.z - z) < .45 && along >= 0 && along <= 3.5 && Math.abs(x * dy - y * dx) < 1.65;
    },
  };
}

export function crossingHref(key: Hub, lang: string, next = true) {
  return "./?" + new URLSearchParams({ station: key, ...(!next && { next: "0" }), jump: gates[key].jump,
    lang: lang === "zh" ? "ja" : lang, returnLang: lang });
}
