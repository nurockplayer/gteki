// Optional scale references for the detached survey lens. The caller has already
// checked the complete floor spans, including a clear margin around their ends.
import * as THREE from "three";
import { buildCrowd } from "../../../../stations/ikebukuro/scene/crowd.ts";
import { contactShadow } from "../explorer/contactShadow.ts";

type Span = { a: THREE.Vector3; b: THREE.Vector3 };

export function surveyFigures(spans: readonly Span[], low: boolean, seat?: (point: THREE.Vector3) => boolean, addLights = true) {
  const group = new THREE.Group();
  group.name = "survey-figures";
  if (!spans.length) return { group, update(_dt: number, _eye: THREE.Vector3) {}, dispose() { group.removeFromParent(); } };

  const eye = new THREE.Vector3();
  const farSq = (low ? 24 : 36) ** 2;
  const hips = new Float32Array(spans.length);
  let elapsed = 0, disposed = false;
  group.visible = false;
  const people = spans.map(({ a, b }, i) => {
    const mid = a.clone().lerp(b, .5), axis = b.clone().sub(a);
    const length = axis.length();
    axis.normalize();
    const facing = Math.atan2(axis.x, axis.z);
    const seed = (i * .618034 + .215) % 1;
    const speed = i % 4 === 2 ? 0 : .82 + .30 * ((i * .41421 + .78) % 1);
    const spin = i % 2 ? -1 : 1;
    const ease = .36, pause = .33 + .55 * seed, turn = 1.04 + .26 * seed;
    let step = 0, count = 0, walk = 0, leg = 0;

    // One continuous distance clock drives the root and buildCrowd's planted soles.
    // Each straight has an odd number of steps. One more step turns back over the
    // same supporting ankle, so the opposite leg comes to rest ready to depart.
    function pose(t: number, p?: THREE.Vector3, dir?: THREE.Vector3) {
      const clock = t + 2 * leg * (1 + seed);
      const lap = Math.floor(clock / leg), local = clock - lap * leg;
      const sign = lap % 2 ? -1 : 1;
      const phase = lap * (count + 1) + (spin > 0 ? 1 : 0);
      const end = step * count * .5;
      if (local < walk) {
        // Integrated velocity: ease in, cruise, ease out.
        const distance = local < ease ? speed * local ** 2 / (2 * ease)
          : local > walk - ease ? 2 * end - speed * (walk - local) ** 2 / (2 * ease)
          : speed * (local - ease * .5);
        if (p && dir) {
          dir.copy(axis).multiplyScalar(sign);
          p.copy(mid).addScaledVector(dir, distance - end);
        }
        return phase + distance / step;
      }
      const u = THREE.MathUtils.clamp((local - walk - pause) / turn, 0, 1);
      const pivot = u * u * (3 - 2 * u);
      if (p && dir) {
        const angle = facing + spin * Math.PI * pivot;
        dir.set(sign * Math.sin(angle), 0, sign * Math.cos(angle));
        p.copy(mid).addScaledVector(axis, sign * (end + step * .5))
          .addScaledVector(dir, step * (pivot - .5));
      }
      return phase + count + pivot;
    }

    return {
      speed, contactY: a.y,
      sample(t: number, p: THREE.Vector3, dir: THREE.Vector3) {
        if (step) {
          pose(t, p, dir);
          p.x += spin * hips[i]! * dir.z;
          p.z -= spin * hips[i]! * dir.x;
        } else {
          // Stationary references keep their footing. The shared rig still moves
          // shoulders, gaze and hands. Also seeds the rig's initial sizing pass.
          const angle = facing + spin * (.34 + seed * .7);
          p.copy(mid);
          dir.set(Math.sin(angle), 0, Math.cos(angle));
        }
        if (seat && !seat(p)) return false;
        this.contactY = p.y;
        return !group.visible || p.distanceToSquared(eye) < farSq;
      },
      steps(t: number, stepM: number) {
        if (!speed) return 0;
        if (!step) {
          step = stepM;
          count = Math.floor((length - .46) / step);
          if (count % 2 === 0) count--;
          walk = count * step / speed + ease;
          leg = walk + pause + turn + .32 + .36 * (1 - seed);
        }
        return pose(t);
      },
    };
  });

  // Zero ambient walkers means no graph, and a single GPU-animated body batch
  // on both tiers. Its first dry pose provides each figure's actual body scale.
  let contact: ReturnType<typeof contactShadow> | undefined;
  try { contact = contactShadow(.34, .42); } catch { /* A missing 2D context must not close the survey lens. */ }
  const crowd = buildCrowd(THREE, [], (x, y, z) => new THREE.Vector3(x, y, z), 0, null,
    {}, undefined, [], contact, people);
  const bodies = crowd.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
  delete bodies.userData.instanceDataId; // No route edge to look up, including in QA mode.
  const m = new THREE.Matrix4(), scale = new THREE.Vector3();
  for (let i = 0; i < people.length; i++) {
    bodies.getMatrixAt(i, m);
    hips[i] = scale.setFromMatrixColumn(m, 0).length() * crowd.commuterParts.THIGH_X;
  }
  // Inspection shaders use their own lighting. Only the physical clothing/skin
  // material in this detached scene responds to these two non-shadow-casting lights.
  const fill = new THREE.HemisphereLight(0xfff8ef, 0xbcc8da, 2.25);
  const key = new THREE.DirectionalLight(0xfff5e5, 1.75);
  key.position.set(3, 6, 2);
  group.add(crowd.group);
  if (addLights) group.add(fill, key);
  return {
    group,
    update(dt: number, camera: THREE.Vector3) {
      if (disposed) return;
      group.visible = true;
      eye.copy(camera);
      const delta = Number.isFinite(dt) ? Math.max(0, dt) : 0;
      elapsed += delta;
      crowd.update(delta, elapsed, eye);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      group.clear();
      crowd.dispose();
      key.dispose();
      fill.dispose();
    },
  };
}
