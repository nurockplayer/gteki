import * as THREE from "three";
import { expect, it } from "vitest";
import { createRouter, describeRoute, routePolyline } from "@gteki/navigation";
import { ESCALATOR_MPS } from "@gteki/scene-api";
import { DEFAULT_GUIDE_TIER, guideOnEscalator, guidePaceSpans, openingLeadSpans, pacedDistance } from "../../../apps/web/src/explorer/guidePace.ts";
import { guideDetourJoin } from "../../../apps/web/src/explorer/guideStops.ts";
import { SceneQuery } from "../../../apps/web/src/explorer/sceneQuery.ts";
import { cumulativeLengths, samplePolyline } from "../../../apps/web/src/explorer/walker.ts";
import { buildCrowd } from "../../ikebukuro/scene/crowd.ts";
import { loadShinjukuBundle } from "../data/bundle.ts";
import plan from "../data/plan.json" with { type: "json" };
import { buildOpeningCommuter } from "../gteki/episode-commuter.ts";
import { crowdEdges } from "../gteki/explorer-crowd.ts";
import buildEpisode from "../gteki/shinjuku-episode.ts";
import navPaths from "../navmesh-paths.json" with { type: "json" };
import { buildLayout, stairShaftGroups, type Plan, type XYZ } from "../scene/layout.ts";

it("default walk cue cadence", () => {
  const { bundle } = loadShinjukuBundle();
  const platform = bundle.pois.find(poi => poi.id === "poi:platform:oedo")!;
  const route = createRouter(bundle).route(["n:e764ee9de7834a9aae179ce41bbf2e9a"], platform.connectorNodeIds,
    { fare: "ticketed", stepFree: false });
  if (!route.ok) throw new Error(route.message);
  const path = routePolyline(bundle, route, undefined, navPaths.edges, navPaths.joins);
  // The B1 cold open noses the navy mat, then bends around the stairwell before joining the baked route.
  const start = { ...path[0]!, x: -55.1, y: 208.8, z: -7.8, zKnown: false };
  const polyline = [start, { ...start, x: -55.42, y: 209.62, stepIndex: -1 }, { ...start, y: 192.8, stepIndex: 0 },
    { ...path[0]!, stepIndex: 0 }, ...path.slice(1)];
  const spans = [...guidePaceSpans(polyline, route.steps, describeRoute(bundle, route, "en", platform)), ...openingLeadSpans(polyline)];
  const points = polyline.map(({ x, y, z }) => new THREE.Vector3(x, z, -y));
  const lengths = cumulativeLengths(points);
  const { nodeZ, runs } = buildLayout(bundle, plan as unknown as Plan);
  const envMap = new THREE.Texture();
  const { edges, lanes } = crowdEdges(bundle, id => nodeZ.get(id)!);
  const crowd = buildCrowd(THREE, edges, (x, y, z) => new THREE.Vector3(x, z, -y), 1, envMap, lanes);
  const commuter = buildOpeningCommuter(THREE, crowd.commuterParts, envMap, new THREE.Vector3(-55.96, -7.8, -210.32), 0.95);
  const episode = buildEpisode(THREE, crowd.commuterParts, envMap, -8, commuter, runs, undefined, { bundle, nodeZ });
  const cues: { cue: string; time: number }[] = [];
  const hand = commuter.mat.parent;
  const record = (cue: string, time: number) => {
    if (!cues.some(beat => beat.cue === cue)) cues.push({ cue, time });
  };
  // B1→B4 flight: the cat watches the stitched corner when its eye has a clear line to it past the commuter and cloth.
  const stitches = commuter.mat.children.filter(child => child.name === "mat-stitch");
  const occluders: THREE.Object3D[] = [];
  commuter.root.traverse(child => { if ((child as THREE.Mesh).isMesh && !stitches.includes(child)) occluders.push(child); });
  const sight = new THREE.Raycaster();
  const eye = new THREE.Vector3(), stitch = new THREE.Vector3();
  const stitchesInSight = () => {
    commuter.root.updateMatrixWorld(true);
    return stitches.filter(thread => {
      const distance = eye.distanceTo(thread.getWorldPosition(stitch));
      sight.set(eye, stitch.sub(eye).normalize());
      sight.far = distance - 0.01;
      return sight.intersectObjects(occluders, false).length === 0;
    }).length >= 2;
  };
  const flight: { kind: "mat" | "rider"; time: number }[] = [];
  let board: number | undefined, land: number | undefined, sightFrom: number | undefined, swingUntil = -1;
  let passing = false, watching = false;
  try {
    const position = new THREE.Vector3();
    const dt = 1 / 60;
    let clothMoving = false;
    let flutter = 0;
    for (let s = 0, frame = 0; s < lengths.at(-1)!; frame++) {
      const { x, y, z, tx, tz } = samplePolyline(points, lengths, s);
      position.set(x, y, z);
      const time = frame * dt;
      // Opening: the commuter has tucked the mat and walks ahead inside the follow camera's view of the route.
      const toCommuter = commuter.root.position.clone().sub(position).setY(0);
      const heading = new THREE.Vector3(tx, 0, tz).normalize();
      if (y > -9 && commuter.mat.parent !== hand && toCommuter.length() > 1.5 && toCommuter.length() < 8
        && toCommuter.normalize().dot(heading) > Math.cos(0.6)) record(s < 22 ? "B1 opening" : "B1 lead past the stairwell", time);
      const riding = guideOnEscalator(s, spans);
      const look = episode.rideCue(position, riding);
      episode.approach(position);
      episode.update(dt);
      const swat = episode.swatTarget(position);
      if (swat) record("B1 tangerine", time);
      if (position.distanceTo(episode.gloveDetour!.entrance) < 0.75) record("B1 glove", time);
      const raised = commuter.rig.limbs[1]!.shoulder.rotation.z > 0.55;
      if (raised && !clothMoving) record(riding ? `Shaft cloth ${++flutter}` : "B1 boarding cloth", time);
      clothMoving = raised;
      if (Math.abs(look ?? 0) > 1) record(y > -24 ? "First rider" : "Second rider", time);
      if (riding && cues.every(beat => beat.cue !== "B4 pause")) {
        board ??= time;
        land = time;
        if (raised) swingUntil = time + 0.5;
        if (Math.abs(look ?? 0) > 1 && !passing) flight.push({ kind: "rider", time });
        passing = Math.abs(look ?? 0) > 1;
        eye.set(x, y + 0.28, z);
        // A glimpse during the bag swing is not a beat: the corner must stay in sight for 2 s.
        if (stitchesInSight() && time > swingUntil) {
          sightFrom ??= time;
          if (time - sightFrom >= 2 && !watching) {
            watching = true;
            flight.push({ kind: "mat", time: sightFrom });
            record(`Flight 1 mat ${flight.filter(beat => beat.kind === "mat").length}`, sightFrom);
          }
        } else {
          sightFrom = undefined;
          watching = false;
        }
      }
      if (commuter.root.position.x === -55.84 + 0.28 && commuter.root.position.y === -23.74) record("B4 pause", time);
      if (commuter.root.position.x === -20.23 + 0.502 && commuter.root.position.y === -42.87) record("B7 mat", time);
      s += pacedDistance(s, dt * (swat ? 0.012 : 1), DEFAULT_GUIDE_TIER, spans);
    }
    expect(cues.map(beat => beat.cue)).toContain("B7 mat");
    cues.sort((a, b) => a.time - b.time);
    const watched = [board!, ...flight.map(beat => beat.time).sort((a, b) => a - b), land!];
    const flightGaps = watched.slice(1).map((time, i) => time - watched[i]!);
    expect(Math.max(...flightGaps), `B1→B4 ${land! - board!}s ride ${JSON.stringify(flight)}`).toBeLessThanOrEqual(15);
    expect(flight.filter(beat => beat.kind === "mat").length, JSON.stringify(flight)).toBeGreaterThanOrEqual(2);
    expect(cues[0], "the commuter leads with the navy mat within the first 10 s").toMatchObject({ cue: "B1 opening" });
    expect(cues[0]!.time).toBeLessThanOrEqual(10);
    const gaps = cues.slice(1).map((beat, i) => beat.time - cues[i]!.time);
    expect(Math.max(...gaps), JSON.stringify(cues)).toBeLessThanOrEqual(15);
  } finally {
    episode.dispose();
    commuter.dispose();
    crowd.dispose();
    envMap.dispose();
  }
}, 15_000);

it("B1 glove retrieval", () => {
  const { bundle } = loadShinjukuBundle();
  const router = createRouter(bundle);
  const route = router.route(
    bundle.pois.find(poi => poi.id === "poi:exit:1")!.connectorNodeIds,
    bundle.pois.find(poi => poi.id === "poi:platform:oedo")!.connectorNodeIds,
    { fare: "ticketed", stepFree: false },
  );
  if (!route.ok) throw new Error(`Platform route failed: ${route.reason}`);
  const branch = bundle.edges.find(edge => edge.id === "e:b7887b29a2754c69b88938267d6a04c8")!;
  expect(branch).toMatchObject({ paid: false, mode: "walk", direction: "both", lengthM: 3.4 });
  expect(route.nodeIds).toContain(branch.from);
  expect(route.nodeIds).not.toContain(branch.to);
  const { nodeZ } = buildLayout(bundle, plan as unknown as Plan);
  const at = (id: string) => {
    const { position } = bundle.nodes.find(node => node.id === id)!;
    return new THREE.Vector3(position.x, nodeZ.get(id)!, -position.y);
  };
  const envMap = new THREE.Texture();
  const { edges, lanes } = crowdEdges(bundle, id => nodeZ.get(id)!);
  const crowd = buildCrowd(THREE, edges, (x, y, z) => new THREE.Vector3(x, z, -y), 1, envMap, lanes);
  const commuter = buildOpeningCommuter(THREE, crowd.commuterParts, envMap, new THREE.Vector3(-55.96, -8, -210.32), 0.95);
  const episode = buildEpisode(THREE, crowd.commuterParts, envMap, -8, commuter, undefined, undefined, { bundle, nodeZ });
  try {
    const detour = episode.gloveDetour;
    expect(detour?.root.getObjectByName("episode-glove"), "a glove is staged on the unpaid branch").toBeDefined();
    const glove = detour!.root.getObjectByName("episode-glove")!;
    const owner = detour!.root.getObjectByName("episode-glove-owner")!;
    const branchLine = new THREE.Line3(at(branch.from), at(branch.to));
    const target = glove.getWorldPosition(new THREE.Vector3());
    const cat = branchLine.closestPointToPoint(target, true, new THREE.Vector3());
    expect(cat.distanceTo(at(branch.to))).toBeLessThan(1);
    expect(cat.distanceTo(target)).toBeLessThan(0.6);
    expect(detour!.startSniff(at(branch.from))).toBeNull();
    episode.update(3);
    expect(owner.visible).toBe(false);
    expect(detour!.startSniff(cat)).toEqual(target);
    for (let frame = 0; frame < 120; frame++) episode.update(1 / 60);
    expect(owner.visible).toBe(true);
    expect(glove.parent!.name).toBe("hand");

    const points = routePolyline(bundle, route).map(({ x, y, z }) => new THREE.Vector3(x, z, -y));
    const lengths = cumulativeLengths(points);
    const join = guideDetourJoin(points, lengths, at(branch.from))!;
    expect(join.point.distanceTo(cat)).toBeGreaterThan(2);
    expect(join.point.distanceTo(branchLine.start)).toBeLessThan(0.3);
    const onward = samplePolyline(points, lengths, join.s + 1);
    const towardGate = at(route.nodeIds[route.nodeIds.indexOf(branch.from) + 1]!);
    expect(new THREE.Vector3(onward.x, onward.y, onward.z).distanceTo(towardGate))
      .toBeLessThan(join.point.distanceTo(towardGate));
  } finally {
    episode.dispose();
    commuter.dispose();
    crowd.dispose();
    envMap.dispose();
  }
});

it("shaft cues", () => {
  const { bundle } = loadShinjukuBundle();
  const route = createRouter(bundle).route(
    bundle.pois.find(poi => poi.id === "poi:exit:1")!.connectorNodeIds,
    bundle.pois.find(poi => poi.id === "poi:platform:oedo")!.connectorNodeIds,
    { fare: "ticketed", stepFree: false },
  );
  if (!route.ok) throw new Error(`Platform route failed: ${route.reason}`);
  const layout = buildLayout(bundle, plan as unknown as Plan);
  const shafts = stairShaftGroups(layout.runs);
  const toRenderer = ({ x, y, z }: XYZ) => new THREE.Vector3(x, z, -y);
  const runs = route.steps.filter(step => step.mode === "escalator")
    .map(step => layout.runs.find(run => run.edgeId === step.edgeId)!)
    .filter(run => run.a.z > run.b.z);
  expect(runs.map(run => run.edgeId)).toHaveLength(2);

  const envMap = new THREE.Texture();
  const { edges, lanes } = crowdEdges(bundle, id => layout.nodeZ.get(id)!);
  const crowd = buildCrowd(THREE, edges, (x, y, z) => new THREE.Vector3(x, z, -y), 1, envMap, lanes);
  const commuter = buildOpeningCommuter(THREE, crowd.commuterParts, envMap, new THREE.Vector3(-55.96, -8, -210.32), 0.95);
  const episode = buildEpisode(THREE, crowd.commuterParts, envMap, -8, commuter, layout.runs);
  try {
    for (const down of runs) {
      const up = shafts.find(shaft => shaft.includes(down))!
        .filter(run => run.travel === 1 && Math.abs(run.b.z - down.a.z) < 0.35 && Math.abs(run.a.z - down.b.z) < 0.35)
        .sort((a, b) => toRenderer(a.b).distanceTo(toRenderer(down.a)) - toRenderer(b.b).distanceTo(toRenderer(down.a)))[0]!;
      const top = toRenderer(down.a), bottom = toRenderer(down.b);
      const upFoot = toRenderer(up.a), upAxis = toRenderer(up.b).sub(upFoot);
      const rideSeconds = top.distanceTo(bottom) / ESCALATOR_MPS;
      const cat = top.clone();
      let appearances = 0, passes = 0, reacting = false;
      let visible = false, difference = -Infinity;
      for (let seconds = 0; seconds < rideSeconds; seconds += 0.1) {
        cat.lerpVectors(top, bottom, seconds / rideSeconds);
        const glance = episode.rideCue?.(cat, true);
        const rider = episode.rider;
        if (rider?.visible) {
          if (!visible) appearances++;
          const offset = rider.position.clone().sub(upFoot);
          const along = offset.dot(upAxis) / upAxis.lengthSq();
          expect(along).toBeGreaterThan(0);
          expect(along).toBeLessThan(1);
          expect(offset.addScaledVector(upAxis, -along).length()).toBeLessThan(0.18);
          const height = rider.position.y - cat.y;
          if (visible && difference < 0 && height >= 0) {
            passes++;
            reacting = Boolean(glance);
            expect(commuter.root.position.clone().sub(cat).dot(bottom.clone().sub(top).normalize())).toBeGreaterThan(3.4);
            expect(commuter.mat.parent).toBe(commuter.rig.limbs[1]!.hand);
          }
          difference = height;
        }
        visible = Boolean(rider?.visible);
        episode.update(0.1);
      }
      expect({ appearances, passes, reacting }, `${down.edgeId} alongside ${up.edgeId}`)
        .toEqual({ appearances: 1, passes: 1, reacting: true });
      episode.rideCue?.(bottom, false);
      if (down === runs[0]) {
        // Phone next journey at 117.75 m, after the first shaft and before the B4 pause.
        const approach = new THREE.Vector3(-49.691, -23.74, -164.232);
        episode.rideCue?.(approach, false);
        episode.approach(approach);
        episode.update(1 / 60);
        const scene = new THREE.Scene();
        scene.add(commuter.root);
        const camera = new THREE.PerspectiveCamera(77, 412 / 839, 0.1, 2000);
        camera.position.set(-48.760, -23.410, -164.929);
        camera.lookAt(-52.911, -23.341, -162.141);
        const query = new SceneQuery(scene, camera, new THREE.Group(), () => ({ left: 0, top: 0, width: 412, height: 839 }));
        expect(query.nearClip().ratio, "J5 nearClip at 117.75 m").toBeLessThanOrEqual(0.1);
      }
    }
  } finally {
    episode.dispose();
    commuter.dispose();
    crowd.dispose();
    envMap.dispose();
  }
}, 15_000);

it("B4 recognition", () => {
  const envMap = new THREE.Texture();
  const { bundle } = loadShinjukuBundle();
  const nodes = new Map(bundle.nodes.map(node => [node.id, node]));
  const nodeZ = (id: string) => nodes.get(id)!.position.z ?? nodes.get(id)!.renderZ!;
  const route = createRouter(bundle).route(
    bundle.pois.find(poi => poi.id === "poi:exit:1")!.connectorNodeIds,
    bundle.pois.find(poi => poi.id === "poi:platform:oedo")!.connectorNodeIds,
    { fare: "ticketed", stepFree: false },
  );
  if (!route.ok) throw new Error(`Platform route failed: ${route.reason}`);
  const turnId = "n:453ea111f1524cef8f3ac139bbf2e26b";
  const turnIndex = route.nodeIds.indexOf(turnId);
  expect(turnIndex).toBeGreaterThan(0);
  const position = (id: string) => new THREE.Vector3(nodes.get(id)!.position.x, nodeZ(id), -nodes.get(id)!.position.y);
  const turn = position(turnId);
  const { edges, lanes } = crowdEdges(bundle, nodeZ);
  const turnEdges = edges.filter(edge => edge.geometry.some(point =>
    Math.abs(point.z! - turn.y) < 0.7 && Math.hypot(point.x - turn.x, -point.y - turn.z) < 5));
  const crowd = buildCrowd(THREE, turnEdges, (x, y, z) => new THREE.Vector3(x, z, -y), 12, envMap, lanes);
  const opening = new THREE.Vector3(-55.96, -8, -210.32);
  const commuter = buildOpeningCommuter(THREE, crowd.commuterParts, envMap, opening, 0.95);
  const { mat, root } = commuter;
  const stitches = mat.children.filter(child => child.name === "mat-stitch");
  const episode = buildEpisode(THREE, crowd.commuterParts, envMap, -8, commuter, undefined, crowd.setStagedCommuter);
  try {
    episode.approach(position(route.nodeIds[turnIndex - 1]!));
    expect(root.position).toEqual(opening);

    episode.approach(turn);
    const pause = root.position.clone();
    episode.update(0.5);
    expect(root.position.distanceTo(turn)).toBeLessThan(0.8);
    expect(root.position).toEqual(pause);
    expect(root.getObjectByName("episode-navy-mat")).toBe(mat);
    expect(mat.children.filter(child => child.name === "mat-stitch")).toEqual(stitches);

    // The follow-camera sightline on the incoming leg must stay clear through both pats.
    const cameraFeet = new THREE.Vector3(-52.7, turn.y, -162.45);
    const sightline = new THREE.Line3(pause, cameraFeet);
    const crowdMesh = crowd.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    const feet = new THREE.Vector3(), nearest = new THREE.Vector3();
    let closest = Infinity;
    for (let seconds = 0.05; seconds <= 1.5; seconds += 0.05) {
      crowd.update(0.05, seconds);
      if (seconds > 0.5) episode.update(0.05);
      for (let i = 0; i < crowdMesh.count; i++) {
        crowdMesh.getMatrixAt(i, matrix);
        if (!matrix.elements[5]) continue;
        feet.setFromMatrixPosition(matrix);
        if (Math.abs(feet.y - turn.y) >= 0.7) continue;
        closest = Math.min(closest, sightline.closestPointToPoint(feet, true, nearest).distanceTo(feet));
      }
    }
    expect(closest).toBeGreaterThanOrEqual(0.70);
    expect(root.position).toEqual(pause);

    episode.update(1.5);
    expect(root.position.distanceTo(position(route.nodeIds[turnIndex + 1]!)))
      .toBeLessThan(pause.distanceTo(position(route.nodeIds[turnIndex + 1]!)));
  } finally {
    episode.dispose();
    commuter.dispose();
    crowd.dispose();
    envMap.dispose();
  }
});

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
    const stopOnMat = mat.worldToLocal(arrival.clone());
    const footprint = (mat.children[0] as THREE.Mesh).geometry.boundingBox!;
    expect(footprint.min.x).toBeLessThanOrEqual(stopOnMat.x);
    expect(footprint.max.x).toBeGreaterThanOrEqual(stopOnMat.x);
    expect(footprint.min.y).toBeLessThanOrEqual(stopOnMat.y);
    expect(footprint.max.y).toBeGreaterThanOrEqual(stopOnMat.y);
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
