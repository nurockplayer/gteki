// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { Group, Mesh, MeshStandardMaterial, MeshToonMaterial } from "three";
import { CatCameoController, type StationCatCameo } from "../../../../stations/shared/cat-cameo-runtime.ts";
import type { Lang } from "../i18n.ts";
import type { AvatarRig } from "../explorer/avatar.ts";
import { loadGlbAvatar } from "../explorer/avatarGlb.ts";
import { CAT_AVATAR_GLB_URL, CAT_AVATAR_HEIGHT_M } from "../explorer/avatarSelection.ts";
import { playCatMeow } from "../explorer/catSound.ts";
import type { Explorer } from "../explorer/explorer.ts";
import { shouldHandleGuideKey } from "./railKeyGuard.ts";

export function mountCatCameoHud(
  root: HTMLElement,
  explorer: Explorer,
  params: URLSearchParams,
  readState: () => { station: string; lang: Lang; blocked: boolean },
): () => void {
  const controller = new CatCameoController();
  const models = new Group();
  models.name = "station-cat-cameos";
  models.visible = false;
  explorer.scene.add(models);
  const rigs = new Map<string, AvatarRig>();
  const loading = new Set<string>();
  let disposed = false;

  const hud = document.createElement("div");
  hud.className = "cat-cameo-hud";
  hud.hidden = true;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cat-cameo-greet";
  button.setAttribute("aria-keyshortcuts", "M");
  const toast = document.createElement("div");
  toast.className = "cat-cameo-reply";
  toast.setAttribute("role", "status");
  hud.append(toast, button);
  root.append(hud);

  let station = "";
  let frame = 0;
  let lastFrame = performance.now();
  let replyUntil = 0;
  let audio: AudioContext | undefined;
  let replySound = 0;

  function showRig(cameo: StationCatCameo, rig: AvatarRig): void {
    const { x, y, z } = cameo.anchor;
    rig.root.position.set(x, y, z);
    models.add(rig.root);
  }

  function loadRig(cameo: StationCatCameo): void {
    const { cat } = cameo;
    const rig = rigs.get(cat.id);
    if (rig) { showRig(cameo, rig); return; }
    if (loading.has(cat.id)) return;
    loading.add(cat.id);
    const fallback = cat.assets.fallbackGlbPath === "/avatars/cat.glb" ? CAT_AVATAR_GLB_URL : cat.assets.fallbackGlbPath;
    void loadGlbAvatar(cat.assets.modelGlbPath ?? fallback, {
      quality: explorer.qualityLevel, cat: true, heightM: CAT_AVATAR_HEIGHT_M, previewNext: true,
    }).then((loaded) => {
      if (disposed) { loaded.dispose(); return; }
      loaded.root.name = cat.id;
      loaded.root.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        for (const material of [object.material].flat()) {
          if (material instanceof MeshStandardMaterial || material instanceof MeshToonMaterial) {
            material.color.set(object.name.toLowerCase().includes("collar") ? cat.palette.collar : cat.palette.coat);
          }
        }
      });
      rigs.set(cat.id, loaded);
      const current = controller.cameos.find(({ catId }) => catId === cat.id);
      if (current) showRig(current, loaded);
    }).catch((error: unknown) => console.error(`Cannot load station cameo ${cat.id}`, error));
  }

  function nearby() {
    const state = readState();
    if (state.station !== station) {
      station = state.station;
      controller.setStation(station, params);
      models.clear();
      replyUntil = 0;
    }
    const pose = explorer.getPose();
    const playable = !state.blocked && !root.classList.contains("cold-opening") &&
      (pose?.mode === "walk" || pose?.mode === "guide");
    const pos = playable ? { x: pose.east, y: pose.up, z: -pose.north } : null;
    return { lang: state.lang, pos, cameo: pos ? controller.nearestCameo(pos) : null };
  }

  function update(now: number): void {
    const { lang, pos, cameo } = nearby();
    models.visible = pos !== null;
    if (pos) {
      for (const spot of controller.cameos) loadRig(spot);
      for (const rig of rigs.values()) {
        if (rig.root.parent === models) rig.update(Math.min(0.05, (now - lastFrame) / 1000), 0);
      }
    }
    lastFrame = now;
    if (cameo) {
      const name = cameo.cat.displayName[lang];
      const greeting = lang === "ja" ? `${name} がいるよ · [M] あいさつ` : `${name} is nearby · [M] Say meow`;
      const label = `🐱 ${greeting}`;
      if (button.textContent !== label) {
        button.textContent = label;
        button.title = cameo.label[lang];
      }
    }
    hud.hidden = !cameo && !(pos && now < replyUntil);
    button.hidden = !cameo;
    if (!pos || now >= replyUntil) toast.textContent = "";
    frame = requestAnimationFrame(update);
  }

  function greet(fromButton: boolean): void {
    const { cameo, lang, pos } = nearby();
    if (!cameo || !pos) return;
    const now = performance.now();
    const reply = controller.greetCameo(cameo.catId, now);
    if (!reply) return;
    const rig = rigs.get(cameo.catId);
    if (rig) {
      rig.root.rotation.y = Math.atan2(cameo.anchor.x - pos.x, cameo.anchor.z - pos.z);
      rig.meow?.();
    }
    toast.textContent = `${reply.name[lang]} · ${reply.text[lang]}`;
    replyUntil = now + 1800;
    if (!explorer.audioMuted) {
      audio ??= new AudioContext();
      void audio.resume();
      if (fromButton || station !== "shinjuku") playCatMeow(audio, audio.destination);
      clearTimeout(replySound);
      replySound = window.setTimeout(() => {
        if (!explorer.audioMuted) playCatMeow(audio!, audio!.destination);
      }, 420);
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (event.code === "KeyM" && !event.repeat && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey &&
        shouldHandleGuideKey("next", event.target as HTMLElement | null, !!document.querySelector("dialog[open]"), false)) greet(false);
  }

  button.onclick = () => greet(true);
  window.addEventListener("keydown", onKey);
  frame = requestAnimationFrame(update);
  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    clearTimeout(replySound);
    void audio?.close();
    window.removeEventListener("keydown", onKey);
    models.removeFromParent();
    for (const rig of rigs.values()) rig.dispose();
    hud.remove();
  };
}
