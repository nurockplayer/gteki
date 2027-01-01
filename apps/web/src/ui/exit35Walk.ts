import type { PolylinePoint, RouteResult } from "@gteki/navigation";
import { centralStart, jrWalkGates, seibuAnnex, sunshineAquarium, sunshineBridge, sunshineEntry, sunshineFountain, sunshineWest, type CentralStop } from "./centralWalk.ts";
import { exit35GuideLabel } from "./labels.ts";
import { platformRide } from "./railTravel.ts";
import { CentralTrail } from "./centralTrail.ts";
import { centralRetrace } from "./centralRetrace.ts";
import { centralFootprints } from "../explorer/centralFootprints.ts";
import { centralTurns, turnAhead, turnText, type CentralTurn } from "./centralTurns.ts";
import type { TenantHit } from "./storeAtlasPanel.ts";
import type { Explorer } from "../explorer/explorer.ts";
import { guidePaceSpans } from "../explorer/guidePace.ts";
import { jrGateText } from "../explorer/gateNotice.ts";
import { strings, type Lang } from "../i18n.ts";

type Point = PolylinePoint;
type Position = Pick<Point, "x" | "y" | "z">;
/** `preview`: the leg uses links with no public source, so its card always says so. */
type Leg = { points: Point[]; route: RouteResult; preview?: boolean; ride?: { id: string; beyond: Point[] } };
const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function remaining(points: Point[]) {
  const meters = new Array<number>(points.length).fill(0);
  for (let i = points.length - 2; i >= 0; i--)
    meters[i] = meters[i + 1]! + distance(points[i]!, points[i + 1]!);
  return meters;
}

function nearest(points: Point[], here: Position) {
  let gap = Infinity, index = 0, fraction = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((here.x-a.x)*dx + (here.y-a.y)*dy + (here.z-a.z)*dz) / (dx*dx + dy*dy + dz*dz || 1)));
    const x = a.x + dx*t, y = a.y + dy*t, z = a.z + dz*t;
    const d = (here.x-x)**2 + (here.y-y)**2 + (here.z-z)**2;
    if (d < gap) { gap = d; index = i; fraction = t; }
  }
  const a = points[index - 1]!, b = points[index]!;
  const point = { ...b, x: a.x + fraction * (b.x-a.x), y: a.y + fraction * (b.y-a.y), z: a.z + fraction * (b.z-a.z) };
  return { gap: Math.sqrt(gap), index, point };
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, name: string) {
  const e = document.createElement(tag);
  e.className = name;
  return e;
}

const exit35: CentralStop = { poiId: "exit-35", exit: "top", label: exit35GuideLabel };

function passageCue(ja: boolean, back: boolean, step?: RouteResult["steps"][number]) {
  if (step?.mode === "escalator") return back
    ? (ja ? "エスカレーターで地上へ" : "Ride up to street level")
    : (ja ? "エスカレーターで地下1階へ" : "Ride down to B1");
  if (back) {
    if (step?.toNodeId === "sunpass-lower" || step?.toNodeId === "sunpass-bend")
      return ja ? "右に曲がって上りエスカレーターへ" : "Turn right for the escalator up";
    if (step?.toFloorId === "street") return ja ? "地上へ出て高架下の駅側へ" : "Return to the station side of the overpass";
    return ja ? "地下通路を池袋駅方面へ" : "Follow the passage toward Ikebukuro Station";
  }
  if (step?.toFloorId === "street") return ja ? "ビジョン横の地下道入口へ · 道路は渡りません" : "Use the entrance beside Sunshine Vision · Stay on this side";
  if (step?.toNodeId !== "sunpass-west") return ja ? "降りて左へ · 地下通路へ" : "Turn left at the bottom for the passage";
  return ja ? "動く歩道の横を直進して西入口へ" : "Follow the passage beside the moving walks to the West Entrance";
}

/** Keep the two endpoints of this leg, including any floor-guide selection. */
export class Exit35Walk {
  private card = element("section", "exit35");
  private label = element("div", "exit35-label");
  private cue = element("strong", "exit35-cue");
  private meter = element("progress", "exit35-meter");
  private action = element("button", "exit35-action");
  private manual = element("button", "exit35-manual");
  private close = element("button", "exit35-close");
  private selected = false;
  private back = false;
  private resumeAfterRide = false;
  private trail: Point[] = [];
  private hallTrail?: CentralTrail;
  private recovering = false;
  private recovery = centralRetrace();
  private prints?: ReturnType<typeof centralFootprints>;
  private arrived = false;
  private error: "route" | "path" | null = null;
  private failedAt?: Position;
  private annexVisit?: { close(): void };
  private more = element("button", "exit35-more");
  private onward = element("button", "exit35-onward");
  private last = "";
  private leg: Leg;
  private meters: number[];
  private turns: CentralTurn[];
  /** Metres left when the walker last made headway, to notice someone walking back along the line. */
  private mark = Infinity;
  private backwards = false;
  private note = element("small", "exit35-note");

  constructor(private root: HTMLElement, private explorer: Explorer, leg: Leg,
    private lang: () => Lang, private plan: (back: boolean) => Leg | null,
    private draw: (leg: Leg) => void, private leave: () => void, private stop: CentralStop | undefined,
    pick: (button: HTMLButtonElement) => void, directory: (store: string, hit?: TenantHit) => void,
    private origin: CentralStop = centralStart, proceed?: (stop: CentralStop) => void,
    private west?: { stops: CentralStop[]; open: (button: HTMLButtonElement) => void }, private seibuPreview = false,
    private annexBundle?: import("@gteki/schema").StationBundle, private rideTrain?: () => void) {
    this.leg = leg;
    this.resetTrail();
    this.meters = remaining(leg.points);
    this.turns = centralTurns(leg.points, leg.route.steps, this.meters);
    this.cue.setAttribute("role", "status");
    this.close.textContent = "×";
    this.card.append(this.label, this.close, this.cue, this.recovery.el, this.meter, this.note, this.action, this.manual, this.more, this.onward);
    this.onward.onclick = () => {
      if (this.canBoardTrain()) {
        this.rideTrain?.();
      } else if (this.location === seibuAnnex && this.seibuPreview && this.annexBundle) {
        void this.visitAnnex(this.annexBundle);
      } else if (this.atWestStop()) {
        this.west?.open(this.onward);
      } else if (this.location?.poiId === "south-passage" && this.seibuPreview) {
        proceed?.(this.stop === seibuAnnex ? centralStart : seibuAnnex);
      } else if (this.location === sunshineFountain) {
        proceed?.(this.stop === sunshineAquarium ? sunshineWest : sunshineAquarium);
      } else if (this.location === sunshineWest) {
        proceed?.(this.stop === sunshineFountain || this.origin === sunshineFountain ? sunshineBridge : sunshineFountain);
      } else if (this.location === sunshineBridge) {
        proceed?.(this.stop === sunshineWest || this.origin === sunshineWest ? sunshineEntry : sunshineWest);
      } else if (this.location === sunshineEntry) {
        proceed?.(this.stop === sunshineBridge || this.origin === sunshineBridge ? exit35 : sunshineBridge);
      } else if (this.location?.poiId === "exit-35" && !this.location.store) {
        proceed?.(this.stop === sunshineEntry || this.origin === sunshineEntry ? centralStart : sunshineEntry);
      } else pick(this.onward);
    };
    this.more.onclick = () => {
      const stop = this.location;
      if (stop?.store) directory(stop.store.id, stop.store.hit);
      else if (stop) pick(this.more);
    };
    this.action.onclick = () => {
      if (!this.selected && !this.arrived) {
        this.selected = true;
        this.draw(this.leg);
      }
      if (this.boarding) {
        // The car temporarily switches a guide into walk mode. A free walker
        // keeps control at the landing, including when boarding with E.
        const guided = this.explorer.currentMode === "guide";
        if (this.explorer.rideExpress(this.leg.ride!.id)) this.resumeAfterRide = guided;
        else { this.failedAt = this.explorer.avatarEnu; this.error = "route"; }
      } else if (this.arrived) {
        const reverse = this.plan(!this.back);
        if (!reverse) { this.failedAt = this.explorer.avatarEnu; this.error = "route"; this.update(); return; }
        const path = this.rejoin(reverse, []);
        if (!path) { this.update(); return; }
        this.selected = true;
        this.leg = reverse;
        this.meters = remaining(reverse.points);
        this.turns = centralTurns(reverse.points, reverse.route.steps, this.meters);
        this.mark = Infinity;
        this.back = !this.back;
        this.arrived = false;
        this.resetTrail();
        this.draw(reverse);
        this.start(path);
      } else if (this.explorer.currentMode === "walk") this.follow();
      else this.explorer.setGuidePaused(!this.explorer.guidePaused);
      this.update();
    };
    this.manual.onclick = () => { this.explorer.stopGuide(); this.update(); };
    this.close.onclick = leave;
  }

  private canBoardTrain() {
    return !!this.rideTrain && !!platformRide(this.location?.poiId ?? "") && this.leg.route.profile.fare === "ticketed";
  }

  private get destination() { return this.back ? this.origin : this.stop ?? exit35; }
  private get boarding() { return this.arrived && !!this.leg.ride; }
  get location() { return this.arrived && !this.boarding ? this.destination : undefined; }

  /** On a line through a gate the card gives the ticket message itself, also to someone walking it by hand. */
  get coversGate() {
    return this.leg.route.crossesFareBoundary && nearest(this.leg.points, this.explorer.avatarEnu).gap <= 1.5;
  }

  private atWestStop() {
    const here = this.location;
    return here && !here.store && here.poiId !== centralStart.poiId && this.west?.stops.some(s => s.poiId === here.poiId);
  }

  open(auto: boolean) {
    this.root.classList.add("on-exit35");
    this.root.append(this.card);
    // A first step or “Walk freely” leaves Exit 35 as an offer. A picked
    // destination stays selected on manual takeover and after the floor guide.
    this.selected ||= auto || !!this.stop;
    if (this.selected) this.draw(this.leg);
    if (auto) this.follow();
    this.update();
  }

  private clearPrints() {
    this.prints?.dispose();
    this.prints = undefined;
  }

  private resetTrail() {
    this.clearPrints();
    this.trail = [];
    this.recovering = false;
    const { route, points } = this.leg;
    // Only public B1 hall walks. An entrance, ticket barrier or platform can
    // be very close to a different route when viewed from above.
    this.hallTrail = (this.stop?.hall || this.origin.hall) && route.profile.fare === "unpaid_only"
      && !route.crossesFareBoundary && route.steps.every(s => s.mode === "walk")
      && points.every(p => p.floorId === "b1" && !p.sceneGap && !p.suspectPolyline)
      ? new CentralTrail() : undefined;
  }

  private async visitAnnex(bundle: import("@gteki/schema").StationBundle) {
    const button = this.onward;
    if (button.disabled || this.annexVisit) return;
    button.disabled = true;
    try {
      const [{ openAnnexVisit }, { loadStoreAtlas }] = await Promise.all([
        import("./annexVisit.ts"), import("../explorer/storeAtlas.ts"),
      ]);
      const store = (await loadStoreAtlas("ikebukuro", bundle, true)).find(s => s.id === "seibu-ikebukuro");
      if (!button.isConnected || this.location !== seibuAnnex) return;
      if (!store) throw new Error("Missing Annex guide");
      this.annexVisit = openAnnexVisit(this.root, store, "B1", this.lang(), () => {
        this.annexVisit = undefined;
        button.focus({ preventScroll: true });
      });
    } catch (error) {
      console.warn("Annex preview unavailable", error);
      if (this.location === seibuAnnex) this.note.textContent = this.lang() === "ja" ? "再度お試しください" : "Could not load floors · Try again";
    } finally { button.disabled = false; }
  }

  dispose() {
    this.annexVisit?.close();
    this.clearPrints();
    this.card.remove();
    this.root.classList.remove("on-exit35");
    this.explorer.clearRoute();
  }

  private follow() {
    const path = this.rejoin(this.leg, this.hallTrail?.reverse() ?? this.trail.slice().reverse());
    if (path) this.start(path);
  }

  private rejoin({ points }: Leg, trace: Point[]) {
    // Rejoin at the current feet. A detour around a corner must unwind along
    // walked ground, never jump to a nearby graph node through a partition.
    const here = this.explorer.avatarEnu;
    const join = nearest(points, trace.at(-1) ?? here);
    const first = { ...join.point, ...here, stepIndex: -1 };
    const lead = [...trace, join.point].filter((p, i, a) => distance(p, a[i-1] ?? first) > .001);
    this.error = join.gap > 1.5 || !this.explorer.previewWalkLeg(first, lead) ? "path" : null;
    if (this.error) { this.failedAt = here; return null; }
    const next = distance(join.point, points[join.index]!) < .001 ? join.index + 1 : join.index;
    return [first, ...lead, ...points.slice(next)];
  }

  private start(path: Point[]) {
    const { route } = this.leg;
    // Keep the trail until we reach the line, even if the user takes over midway.
    const view = !this.leg.ride && (this.destination === sunshineFountain || this.destination === sunshineAquarium)
      ? this.destination.poiId : null;
    this.explorer.startGuide(path, 0, [], guidePaceSpans(path, route.steps, []), route.nodeIds, view);
  }

  update(done = false) {
    if (this.explorer.expressRiding) return;
    const beyond = this.leg.ride?.beyond;
    if (beyond && distance(this.explorer.avatarEnu,beyond[0]!) < .05) {
      this.leg = {route:this.leg.route,points:beyond,preview:this.leg.preview};
      this.meters = remaining(beyond);
      this.turns = centralTurns(beyond,this.leg.route.steps,this.meters);
      this.resetTrail();
      this.arrived = this.backwards = false;
      this.mark = Infinity;
      this.last = "";
      this.draw(this.leg);
      if (this.resumeAfterRide) this.follow();
      this.resumeAfterRide = false;
    }
    const { points, route } = this.leg;
    const here = this.explorer.avatarEnu, walking = this.explorer.currentMode === "walk";
    const { gap, point, index } = nearest(points, here);
    const end = points.at(-1)!;
    this.arrived = (done || walking || this.arrived) && distance(here, end) < .4;
    if (this.error && this.failedAt && distance(here, this.failedAt) > .2) this.error = null;
    const track = this.hallTrail;
    if (track) track.update(here, point, gap, walking);
    else if (gap < .35) this.trail.length = 0;
    else if (walking && (!this.trail.length || distance(here, this.trail.at(-1)!) > .18)) {
      this.trail.push({ ...point, ...here });
    } else if (!walking && this.trail.length && distance(here, this.trail.at(-1)!) < .15) {
      this.trail.pop();
    }
    const ja = this.lang() === "ja", paused = this.explorer.guidePaused;
    // Keep the walked trail above so a later request can start at these feet.
    if (!this.selected && !this.arrived) {
      const key = "free-" + this.lang();
      if (key === this.last) return;
      this.last = key;
      const { coldOpen } = strings(this.lang());
      this.label.textContent = ja ? "自由に歩く" : "Walk freely";
      this.action.textContent = ja ? "35番出口へ案内 →" : "Guide to Exit 35 →";
      this.close.setAttribute("aria-label", ja ? "閉じる" : "Close");
      this.note.textContent = matchMedia("(pointer: coarse)").matches ? coldOpen.hintTouch : coldOpen.hintKeys;
      this.cue.hidden = this.meter.hidden = this.manual.hidden = this.more.hidden = this.onward.hidden = true;
      return;
    }
    const step = route.steps[point.stepIndex];
    // Do not drop the prompt on manual takeover in the last 1.5 m.
    // A new detour still needs to cross the normal threshold to trigger it.
    this.recovering = !!track?.active && (this.recovering || gap > 1.5 || !walking);
    const off = gap > 1.5 || this.recovering;
    const left = distance(point, points[index]!) + this.meters[index]!, meters = Math.ceil(left);
    // Left and right only hold in the direction of the leg. Off it, the nearest point can jump either way.
    if (off) { this.mark = Infinity; this.backwards = false; }
    else if (left < this.mark - .5) { this.mark = left; this.backwards = false; }
    else if (left > this.mark + 1.5) { this.mark = left; this.backwards = true; }
    const corner = off || this.backwards ? undefined : turnAhead(this.turns, left);
    const turn = corner && turnText(corner, left, ja);
    // The graph includes the approach hall in the Exit 35 stair edge.
    // Keep the cue on the actual flight and its immediate approach.
    const exitFlight = step?.toNodeId === "x35" || step?.fromNodeId === "x35";
    const stairs = step?.mode === "stairs" && (!exitFlight || point.z > 26.9 || (step.toNodeId === "x35" && meters <= 16));
    const rejoining = !walking && ((track?.length ?? this.trail.length) > 0 || off || this.backwards);
    // The default Exit 35 walk can start away from the line. Once it is
    // leading the visitor back, they no longer need to retrace it by hand.
    const guidingBack = !this.stop && !walking && off;
    const retracing = track && this.recovering && !this.arrived && !this.error;
    const mode = track && this.error === "path" && !this.arrived ? "blocked" : retracing ? (walking ? "off" : paused ? "paused" : "return")
      : track && walking && !this.arrived && !this.error && this.backwards ? "away" : null;
    this.recovery.update(mode, retracing ? track.meters(here) : 0, this.lang());
    if (retracing && this.explorer.scene) {
      this.prints ??= centralFootprints(this.explorer.scene);
      this.prints.update(track);
    } else if (this.prints) this.clearPrints();
    const key = [ja, walking, paused, mode, this.arrived, this.back, this.backwards, rejoining, this.error, off, stairs, meters, point.stepIndex, turn].join();
    if (this.last === key) return;
    this.last = key;
    this.cue.hidden = this.meter.hidden = false;
    const target = this.destination, dest = target.label[this.lang()];
    const ticket = route.profile.fare === "ticketed";
    const gate = jrWalkGates.get(route.steps.find(s => s.mode === "gate")?.edgeId ?? "");
    const shop = target.store;
    const sign = target.transfer === "M25" ? "丸ノ内線 中央通路西改札"
      : target.transfer === "TJ01" ? "東武東上線 中央2改札口" : null;
    const seibu = this.stop === seibuAnnex;
    const south = target.poiId === "south-passage" && this.seibuPreview;
    const aquarium = this.stop === sunshineAquarium;
    const mall = this.stop === sunshineFountain || (this.origin === sunshineFountain && !aquarium);
    const passage = this.stop === sunshineWest || (this.origin === sunshineWest && !mall);
    const shops = !passage && (this.stop === sunshineBridge || this.origin === sunshineBridge);
    const street = aquarium || mall || passage || this.stop === sunshineEntry || this.origin === sunshineEntry;
    const atEntry = target === sunshineEntry;
    const atBridge = target === sunshineBridge;
    const atWest = target === sunshineWest;
    const arrival = this.boarding ? (this.back ? (ja ? "屋上 · 水族館エレベーター" : "Rooftop · Aquarium lift")
      : (ja ? "1F · 水族館行きエレベーター" : "1F · Aquarium lift 水族館行き"))
      : target === seibuAnnex ? (ja ? "西武別館 · 書店内に到着" : "Inside the Annex bookshop")
      : target === sunshineAquarium ? (ja ? "屋上 10F · 入場口手前で案内終了" : "RF · 10F · Stop before admission")
      : target === sunshineFountain ? (ja ? "噴水広場に到着 · ステージ手前" : "Fountain Plaza · Facing the stage")
      : atWest ? (ja ? "B1 西入口案内所前" : "B1 · West Entrance information desk")
      : atBridge ? (ja ? "高架下の駅側 · 道路は渡りません" : "Station side of the overpass · Do not cross")
      : atEntry && shops ? (ja ? "入口に到着 · 左手2階にミルキーウェイ" : "At the entrance · Milky Way upstairs on the left")
      : atEntry ? (ja ? "入口に到着 · 右手2階にミルキーウェイ" : "At the entrance · Milky Way upstairs on the right")
      : target.poiId.startsWith("jr-platform-") ? (ja ? "ホームに到着 · 参考配置" : "Platform · Illustrative layout")
      : shop ? (ja ? "駅構内の案内はここまで · " : "Station guidance ends here · ") + shop.name[this.lang()]
      : target.hope ? (ja ? "西口地下 · 東武ホープセンターの表示を確認" : "B1 · Look for 東武ホープセンター")
      : target.isp ? (ja ? "B1 · 階段下。池袋ショッピングパークの天井看板を確認" : "B1 stair foot · Look for the overhead 池袋ショッピングパーク sign")
      : target.exit === "foot" ? (ja ? "B1 · 階段下までの案内です" : "B1 · At the foot of the stairs")
      : target.exit === "top" ? (ja ? "階段上 · 現地の案内をご確認ください" : "Top of the stairs · Check local signs")
      : sign ? target.transfer + " · " + sign
      : target.hall ? (ja ? "B1 · 改札外に到着" : "Arrived on B1 · " + target.label.ja)
      : (ja ? "B1 · 改札の外に到着" : "B1 · Outside the ticket gates");
    // The samples on a single stair tread are level. Compare the entire flight
    // so the instruction stays stable at every footfall and on the return.
    let low = index, high = index;
    if (stairs) {
      while (low > 0 && points[low]!.stepIndex === point.stepIndex) low--;
      while (high + 1 < points.length && points[high + 1]!.stepIndex === point.stepIndex) high++;
    }
    const up = points[high]!.z > points[low]!.z;
    const east = [ "c_g2", "c_c", "c_e1", "c_n", "c_e2" ].includes(step?.fromNodeId ?? "");
    this.label.textContent = this.arrived ? dest : dest + (off || retracing ? "" : "   ·   " + meters + " m");
    this.cue.textContent = !this.selected && this.error === "route" ? (ja ? "経路がありません · 「戻る」を再度押す" : "No route found · Press Return again")
      : !this.selected && this.error === "path" ? (ja ? "通行未確認 · 「戻る」を再度押す" : "Path unconfirmed · Press Return again")
      : this.error === "route" ? (ja ? "現在の条件では経路がありません" : "No route with the current settings")
      : this.error === "path" ? (ja ? "通行未確認 · 線まで戻ってください" : "Path unclear · walk back to the line")
      : this.arrived ? arrival
      : mode === "paused" || (guidingBack && paused) ? (ja ? "ルートへの復帰を一時停止中" : "Return paused")
      : mode === "return" || guidingBack || (street && rejoining) ? (ja ? "案内線に戻っています" : "Returning to the route")
      : off ? (ja ? "ルートを外れました" : "Off route · retrace your steps")
      : street && walking && this.backwards ? (ja ? "目的地から離れています" : "Moving away from your destination")
      : stairs ? up ? (ja ? "階段を上る ↑" : "Take the stairs up ↑") : (ja ? "階段を下りる ↓" : "Take the stairs down ↓")
      : step?.mode === "gate" ? jrGateText[this.lang()]
      : aquarium && step?.mode === "escalator" ? (this.back ? (ja ? "B1へ下る" : "Ride down to B1") : (ja ? "1Fへ上る" : "Ride up to 1F"))
      : (seibu || aquarium) && turn ? turn
      : seibu && here.y < -207 ? (this.back ? (ja ? "連絡通路へ" : "Back to the passage") : (ja ? "別館 · 書店の奥へ" : "Annex · Continue into the bookshop"))
      : seibu && here.y < -167 ? (this.back ? (ja ? "本館への連絡通路" : "Passage to Main Building") : (ja ? "別館への連絡通路" : "Passage to Annex"))
      : seibu ? (this.back ? (ja ? "本館 B1 · 南通路へ" : "Main B1 · Follow the line to South Passage")
        : (ja ? "本館 B1 · 食品売場を通って別館へ" : "Main B1 · Through the food hall to the Annex"))
      : aquarium && here.z > 79 ? (this.back ? (ja ? "屋上 · 水族館エレベーターへ" : "RF · Return to the Aquarium lift")
        : (ja ? "水族館入口へ · 右手にチケットカウンター" : "Entrance ahead · Tickets on your right"))
      : aquarium && here.z > 31.55 ? (this.back ? (ja ? "1F · 下りエスカレーターへ" : "1F · Find the down escalator")
        : (ja ? "1F · 水族館行きエレベーターへ" : "1F · Follow 水族館 to the Aquarium lift"))
      : aquarium ? (this.back ? (ja ? "B1 · アルパ噴水広場へ" : "B1 · Return to Fountain Plaza")
        : (ja ? "B1 · 案内所側の上りエスカレーターへ" : "B1 · Follow 水族館 to the escalator by Information"))
      : mall && step?.fromNodeId === "alpa-west" && distance(here,points[0]!) < 3
        ? (ja ? "西入口案内所の手前で左へ" : "Turn left before the information desk")
      : mall && turn ? turn
      : mall && atWest ? (ja ? "西入口案内所へ · 池袋駅方面" : "Follow 西入口 toward Ikebukuro Station")
      : mall && meters < 20 ? (ja ? "噴水広場へ · ステージの手前まで" : "Approach the fountain · Stop before the stage")
      : mall ? (ja ? "アルパ B1 · 噴水広場の案内に沿って進む" : "Stay on ALPA B1 · Follow 噴水広場")
      : passage ? passageCue(ja, atBridge, step)
      : shops && atEntry ? (ja ? "60通りを東口五差路の方へ" : "Follow Sunshine 60 St toward the five-way crossing")
      : shops && meters <= 27 ? (ja ? "高架下の手前側まで · 道路は渡りません" : "Stop on this side · Do not cross the road")
      : shops && meters <= 95 ? (ja ? "右手のサンシャインビジョンが目印" : "Look for Sunshine Vision on the right")
      : shops ? (ja ? "サンシャイン60通りを高架の方へ" : "Follow Sunshine 60 St toward the overpass")
      : turn ? (street ? "東口五差路 · " + turn : turn)
      : atEntry && step?.toNodeId === "sunshine-green-street-turn"
        ? (ja ? "東口五差路 · 左斜め前が60通り" : "At 東口五差路 · Sunshine 60 St is diagonally left")
      : atEntry && (step?.fromNodeId === "sunshine-green-street-turn" || step?.fromNodeId === "sunshine-60-street")
        ? (ja ? "そのまま直進 · 左手にゼッテリア" : "Straight ahead · ZETTERIA on the left")
      : atEntry ? (ja ? "グリーン大通りを最初の信号へ" : "Follow Green-dori to the first lights")
      : street ? (ja ? "35番出口の黄色い看板へ" : "Look for the yellow Exit 35 sign")
      : sign && !ticket ? (ja ? "B1 · 中央通路の西側へ" : "B1 · Follow the line to west Central Passage")
      : step?.edgeId === "w_13j__x13f" ? (step.toNodeId === "x13f"
        ? (ja ? "13番出口の階段下まで · 地上には出ません" : "Exit 13 · Stay on B1 at the stairs")
        : (ja ? "階段から離れ、西口地下へ" : "Leave the stairs for the West Exit hall"))
      : step?.edgeId === "c_w__w_c" ? (step.toNodeId === "w_c"
        ? (ja ? "改札外のまま西口方面へ" : "Stay outside the gates · Follow 西口 West Exit")
        : (ja ? "中央通路へ · 改札外を進む" : "Central Passage 中央通路 · Stay outside the gates"))
      : target.hall && !ticket && !route.steps.some(s => s.mode === "stairs") ? (ja ? "地下1階の案内線に沿って進む" : "B1 · " + target.label.ja)
      : this.stop ? (ja ? "案内線に沿って進む" : "Follow the highlighted path")
      : this.back ? (ja ? "B1 · 中央通路へ" : "B1 · Follow the line to Central Passage")
      : east ? (ja ? "B1 · 東口方面へ" : "B1 · Follow the line to East Exit 東口")
      : (ja ? "B1 · 35番出口方面へ" : "B1 · Look for yellow Exit 35 signs");
    const { coldOpen: tips, routePreview: mark } = strings(this.lang());
    const note = seibu ? (ja ? "2026年12月の参考再現 · 出入口と時間は現地で確認" : "Dec 2026 model · Check doors and hours on site")
      : aquarium ? (ja ? "参考再現 · 運転状況と入場条件は現地で確認" : "Simulation · Check service and admission on site")
      : mall ? (ja ? "館内は参考再現 · 現地の案内と規制を確認" : "Illustrative layout · Check local signs and restrictions")
      : passage || (atBridge && this.arrived)
      ? (ja ? "参考再現 · 通常 7:00–23:30 JST · 工事中の運転状況は現地で確認"
        : "Simulation · Usually 07:00–23:30 JST · Check service on site during works")
      : street ? (ja ? "街並みは参考再現 · 現地の信号を確認" : "Street preview · Check signals on site")
      : ticket && this.arrived && !target.poiId.startsWith("jr-platform-")
      ? (ja ? "JRへの再入場は要乗車券 · 通行時間未確認" : "Ticket required to re-enter JR · Hours unverified")
      : ticket ? (gate ? gate[this.lang()] + " · " : "") +
      (ja ? "要乗車券 · 参考配置 · 通行時間未確認" : "Ticket required · Illustrative · Hours unverified")
      : sign && this.arrived ? (ja ? "案内表示を確認 · 改札位置は未確認" : "B1 outside gates · Gate location unverified")
      : walking && !this.arrived
      ? (matchMedia("(pointer: coarse)").matches ? tips.hintTouch : tips.hintKeys)
      : mark;
    this.note.textContent = this.leg.preview && note !== mark ? `${mark} · ${note}` : note;
    const back35 = ja ? "35番出口に戻る" : "Back to Exit 35";
    const toEntry = ja ? "60通り入口に戻る" : "Back to Sunshine 60 St entrance";
    const toOverpass = ja ? "高架下に戻る" : "Back to the overpass";
    this.action.textContent = this.arrived ? (this.boarding ? (this.back ? (ja ? "1Fへ降りる" : "Ride down to 1F") : (ja ? "屋上（10F）へ上る" : "Ride to RF · 10F"))
      : target === seibuAnnex ? (ja ? "南通路に戻る" : "Back to South Passage")
      : target === sunshineAquarium ? (ja ? "噴水広場に戻る" : "Back to Fountain Plaza")
      : aquarium ? (ja ? "もう一度水族館へ" : "Visit the Aquarium again")
      : target === sunshineFountain ? (ja ? "西入口に戻る" : "Back to West Entrance")
      : mall && atWest ? (ja ? "もう一度噴水広場へ" : "Visit Fountain Plaza again")
      : atWest ? toOverpass
      : atBridge && this.origin === sunshineWest ? (ja ? "西入口に戻る" : "Back to West Entrance")
      : atBridge && !passage ? toEntry
      : shops && atEntry && !this.back ? (ja ? "高架下へ戻る" : "Return to the overpass")
      : this.origin === sunshineEntry && !this.back ? toEntry
      : atEntry && !shops ? back35
      : this.back ? this.stop ? (ja ? "もう一度" : "Go again") : (ja ? "再び35番出口へ" : "Go to Exit 35")
      : this.origin.poiId === centralStart.poiId ? (ja ? "中央2改札に戻る" : "Return to Central 2")
      : (ja ? "前の地点に戻る" : "Back to previous stop"))
      : walking ? (off ? (ja ? "ルートに戻る" : "Guide me back") : (ja ? "案内開始" : "Guide me"))
      : paused ? (ja ? "再開" : "Resume") : (ja ? "一時停止" : "Pause");
    this.more.hidden = !this.arrived || target === seibuAnnex || atEntry || atBridge || passage || mall || aquarium;
    const at35 = target.poiId === "exit-35" && !shop && this.explorer.previewNext;
    const west = this.atWestStop();
    const annex = target === seibuAnnex && this.seibuPreview && !!this.annexBundle;
    const train = this.canBoardTrain();
    this.onward.hidden = !this.arrived || this.boarding || !(train || annex || south || west || shop || at35 || atEntry || atBridge || atWest || target === sunshineFountain);
    // At the plaza and west passage stops, the way onward leads. Only this button moves, and only as it
    // appears or hides, so focus stays put. The styles follow the DOM order.
    const lead = train || annex || !!west || this.location === sunshineFountain;
    if (lead !== (this.onward.nextElementSibling === this.action))
      this.card.insertBefore(this.onward, lead ? this.action : null);
    const next = ja ? "次の目的地" : "Next destination";
    this.onward.textContent = train ? (ja ? "新宿まで乗車体験" : "Ride to Shinjuku · Preview")
      : annex ? (ja ? "別館の各階・エスカレーター体験" : "Explore floors · Ride escalators")
      : south ? (seibu ? (ja ? "中央2改札に戻る" : "Return to Central 2")
      : (ja ? "西武本館から別館へ · 参考再現 →" : "Preview Seibu Main → Annex"))
      : west ? (sign ? (ja ? "改札名を確認・西口地下を歩く" : "Gate signs · Explore B1 west")
      : (ja ? "西口地下の案内・JRへ" : "Explore B1 west · JR Central 2"))
      : target === sunshineFountain ? (aquarium ? (ja ? "西入口に戻る" : "Back to West Entrance")
      : (ja ? "サンシャイン水族館入口へ →" : "Continue to Sunshine Aquarium →"))
      : atWest ? (mall ? toOverpass : (ja ? "噴水広場へ →" : "Continue to Fountain Plaza →"))
      : atBridge ? (passage ? toEntry : (ja ? "サンシャインシティ地下道を体験 →" : "Preview Sunshine City passage →"))
      : atEntry ? (shops ? back35 : (ja ? "首都高の高架下へ →" : "Continue to the overpass →"))
      : !at35 ? next : street ? (ja ? "中央2改札に戻る" : "Return to Central 2")
      : (ja ? "サンシャイン60通り入口へ →" : "Continue to Sunshine 60 St →");
    this.more.textContent = shop ? (ja ? "フロアガイド" : "Floor guide")
      : target.poiId === centralStart.poiId ? (ja ? "電車・お店・出口" : "Trains · Shops · Exits") : next;
    this.manual.hidden = walking || this.arrived;
    this.manual.textContent = ja ? "自由に歩く" : "Walk freely";
    this.close.setAttribute("aria-label", ja ? "コースを終了" : "Leave route");
    this.meter.max = Math.ceil(this.meters[0]!);
    this.meter.value = this.arrived ? this.meter.max : Math.max(0, this.meter.max - meters);
    this.meter.setAttribute("aria-label", dest);
  }
}
