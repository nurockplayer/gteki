// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { buildMetroIsland } from "../explorer/ikebukuroMetro.ts";
import { buildTerminal } from "../explorer/ikebukuroTerminals.ts";
import { platformPassengers } from "./platformPassengers.ts";

afterEach(() => { vi.unstubAllGlobals(); });

it.each(["M25", "Y09", "F09", "TJ01", "SI01"] as const)("%s passengers stay on open decks without crossing a pillar or barrier", code => {
  const gradient = () => ({ addColorStop() {} });
  const ctx = new Proxy({ createRadialGradient: gradient, createLinearGradient: gradient },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}) });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  const terminal = code === "TJ01" || code === "SI01";
  const model = terminal ? buildTerminal(code) : buildMetroIsland(code);
  const eye = new THREE.Vector3(model.spawn.x, 1.58, model.spawn.z);
  const people = platformPassengers(code, false);
  try {
    const body = people.group.getObjectByName("crowd_low") as THREE.InstancedMesh;
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    const last = new Map<number, THREE.Vector3>();
    let closest = Infinity, maxDrift = 0, moved = 0, peak = 0;
    people.group.traverse(o => { expect(o).not.toBeInstanceOf(THREE.Light); });
    const far = terminal ? 197 : code === "M25" ? 57 : 102;
    const seen = new Set<number>();
    for (let i = 0; i < 720; i++) {
      if (i >= 240) eye.z = terminal ? -(i - 240) / 479 * far : ((i - 240) / 479 * 2 - 1) * far;
      people.update(.1, eye);
      const frame: THREE.Vector3[] = [];
      for (let j = 0; j < body.count; j++) {
        body.getMatrixAt(j, m);
        if (!m.elements[5]) { last.delete(j); continue; }
        seen.add(j);
        p.setFromMatrixPosition(m);
        const prev = last.get(j) ?? p;
        const hit = model.move(prev.x, prev.z, p.x - prev.x, p.z - prev.z);
        moved += p.distanceTo(prev);
        maxDrift = Math.max(maxDrift, Math.hypot(hit.x - p.x, hit.z - p.z, p.y));
        for (const other of frame) closest = Math.min(closest, other.distanceTo(p));
        last.set(j, p.clone());
        frame.push(p.clone());
      }
      peak = Math.max(peak, frame.length);
      if (i === 719 || (!terminal && i === 240)) expect(frame.length).toBeGreaterThan(1);
    }
    expect(seen.size).toBe(body.count);
    expect(maxDrift).toBeLessThan(.001);
    expect(closest).toBeGreaterThan(.72);
    expect(moved).toBeGreaterThan(90);
    expect(peak).toBeGreaterThan(5);
    const release = vi.spyOn(body.geometry, "dispose");
    people.dispose();
    people.dispose();
    expect(release).toHaveBeenCalledTimes(1);
  } finally {
    people.dispose();
    model.dispose();
  }
});
