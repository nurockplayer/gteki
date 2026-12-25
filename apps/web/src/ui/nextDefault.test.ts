import fs from "node:fs";
import path from "node:path";
import { createRouter } from "@gteki/navigation";
import { createSearchIndex } from "@gteki/search";
import { expect, it } from "vitest";
import { loadShinjukuBundle } from "../../../../stations/shinjuku/data/bundle.ts";
import { previewBundle } from "../../../../stations/shinjuku/gteki/scene.ts";
import { resolveStationLook } from "../explorer/station-look.ts";
import { nextRequested } from "../next.ts";

const html = fs.readFileSync(path.join(import.meta.dirname, "../../index.html"), "utf8");
const boot = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;

/** What an address opens: the walk the app loads, its Shinjuku look, and the loading card the shell paints first. */
function opens(search: string) {
  const card: Record<string, string> = {};
  const documentElement = { dataset: {}, lang: "", style: { setProperty(key: string, value: string) { card[key] = value; } } };
  new Function("location", "document", boot)({ search }, { documentElement });
  const params = new URLSearchParams(search);
  return { next: nextRequested(params), look: resolveStationLook(params), card };
}

it.each(["shinjuku", "ikebukuro"])("%s opens the next walk by default and the old one on next=0", (station) => {
  const query = `?station=${station}&qaTimeBand=midday`;
  const next = opens(`${query}&next=1`), old = opens(`${query}&next=0`);
  expect(next.next).toBe(true);
  expect(next.card["--boot-desktop"]).toContain("-next");
  expect(opens(query)).toEqual(next);
  expect(old.next).toBe(false);
  expect(old.card["--boot-desktop"]).not.toContain("-next");
});

it("routes and offers nothing unverified on the default Shinjuku bundle", async () => {
  const bundle = await previewBundle(loadShinjukuBundle().bundle);
  const router = createRouter(bundle);
  const poi = (id: string) => bundle.pois.find((p) => p.id === id)!;
  const drawn = (from: string, to: string) => bundle.edges.some((e) => e.from.startsWith(from) && e.to.startsWith(to));
  // The preview geometry is in the bundle, so a refusal below is the router's, not missing data.
  expect(drawn("rail:jr-yamanote:", "rail:jr-yamanote:")).toBe(true);
  expect(drawn("depato-keio-shinjuku-approach-", "depato-keio-shinjuku-approach-")).toBe(true);

  const jrNodes = (kind: string) => bundle.nodes.filter((n) => n.id.startsWith("rail:jr-yamanote:") && n.kind === kind).map((n) => n.id);
  expect(router.route(jrNodes("ticket_gate"), jrNodes("platform"))).toMatchObject({ ok: false });
  const keio = bundle.nodes.filter((n) => n.id.startsWith("depato-keio-shinjuku-")).map((n) => n.id);
  expect(router.route(poi("poi:exit:1").connectorNodeIds, keio)).toMatchObject({ ok: false });

  const hits = createSearchIndex(bundle).search("JR西口");
  expect(hits.find((h) => h.poi.id === "poi:jreast-gate:10")).toMatchObject({ routable: false });
  expect(hits.filter((h) => h.poi.connectorNodeIds.some((id) => id.startsWith("rail:")))).toEqual([]);
});
