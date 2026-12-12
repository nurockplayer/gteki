import * as THREE from "three";
import { expect, it } from "vitest";
import { buildCrowd } from "../../ikebukuro/scene/crowd.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import { buildOpeningCommuter } from "../gteki/episode-commuter.ts";
import { crowdEdges } from "../gteki/explorer-crowd.ts";
import buildEpisode from "../gteki/shinjuku-episode.ts";

it("B7 arrival without verbs", () => {
  const envMap = new THREE.Texture();
  const { bundle } = loadShinjukuBundle();
  const nodes = new Map(bundle.nodes.map(node => [node.id, node]));
  const nodeZ = (id: string) => nodes.get(id)!.position.z ?? nodes.get(id)!.renderZ!;
  const { edges, lanes } = crowdEdges(bundle, nodeZ);
  const crowd = buildCrowd(THREE, edges, (x, y, z) => new THREE.Vector3(x, z, -y), 1, envMap, lanes);
  const opening = new THREE.Vector3(-55.96, -8, -210.32);
  const commuter = buildOpeningCommuter(THREE, crowd.commuterParts, envMap, opening, 0.95);
  const mat = commuter.root.getObjectByName("episode-navy-mat")!;
  const hand = mat.parent!;
  const episode = buildEpisode(THREE, crowd.commuterParts, envMap, -8, commuter);
  try {
    episode.approach(opening);
    episode.update(3);
    expect(mat.parent).toBe(hand);

    const platform = bundle.pois.find(poi => poi.id === "poi:platform:oedo")!;
    const node = nodes.get(platform.connectorNodeIds[0]!)!;
    const arrival = new THREE.Vector3(node.position.x, nodeZ(node.id), -node.position.y);
    episode.approach(arrival);
    for (let i = 0; i < 120; i++) episode.update(1 / 60);

    mat.updateWorldMatrix(true, true);
    const cloth = new THREE.Box3().setFromObject(mat);
    expect(cloth.min.y).toBeCloseTo(arrival.y, 1);
    expect(cloth.max.y - cloth.min.y).toBeLessThan(0.04);
    expect(cloth.getCenter(new THREE.Vector3()).distanceTo(arrival)).toBeLessThan(1.2);
    expect(commuter.root.getObjectByName("episode-navy-mat")).toBe(mat);
    expect(mat.children.filter(child => child.name === "mat-stitch")).toHaveLength(3);
    expect(hand.getWorldPosition(new THREE.Vector3()).y - cloth.max.y).toBeGreaterThan(0.15);
  } finally {
    episode.dispose();
    commuter.dispose();
    crowd.dispose();
    envMap.dispose();
  }
});
