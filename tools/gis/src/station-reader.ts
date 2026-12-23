// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { createReadStream } from 'node:fs';
import { SaxesParser } from 'saxes';
import type { SaxesAttributeNS, SaxesTagNS } from 'saxes';
import { stationEnuProjector } from './station-enu.js';
import type { Category, Face, Point } from './station-types.js';

const GML = new Set(['http://www.opengis.net/gml', 'http://www.opengis.net/gml/3.2']);
const BLDG = /^http:\/\/www\.opengis\.net\/citygml\/building\/\d+\.\d+$/;
const URO = /^https?:\/\/www\.geospatial\.jp\/iur\/uro\/\d+\.\d+$/;
const GRP = /^http:\/\/www\.opengis\.net\/citygml\/cityobjectgroup\/\d+\.\d+$/;
const XLINK = 'http://www.w3.org/1999/xlink';
const EPSG6697 = /^(?:EPSG:|urn:ogc:def:crs:EPSG:[^:]*:|https?:\/\/www\.opengis\.net\/def\/crs\/EPSG\/[^/]+\/)6697$/i;

/**
 * CityGML building classes that become faces. Everything else is counted as `unclassified_<class>` and not emitted: notably
 * ClosureSurface (a virtual boundary, not a wall), RoofSurface and GroundSurface (outer shell), and polygons owned directly by
 * a Room or building solid.
 */
const CATEGORY = new Map<string, Category>([
  ['FloorSurface', 'floor'], ['OuterFloorSurface', 'floor'],
  ['CeilingSurface', 'ceiling'], ['OuterCeilingSurface', 'ceiling'],
  ['InteriorWallSurface', 'wall'], ['WallSurface', 'wall'],
  ['Door', 'door'], ['Window', 'window'],
  ['IntBuildingInstallation', 'fitment'], ['BuildingInstallation', 'fitment'], ['BuildingFurniture', 'fitment'],
]);
/** Surface primitives this reader does not convert. */
const UNSUPPORTED = new Set(['Triangle', 'Rectangle', 'PolygonPatch']);

type Feature = NonNullable<Face['feature']>;
interface Frame {
  gml: boolean; local: string;
  /** Nearest enclosing CityGML/ADE object (not a property or GML element) and its category. */
  owner: string; kind: Category | null;
  srs: string | null; dimension: string; negative: boolean;
  /** Set on the element of a building, group or ADE object only, with the number of geometry elements before it. */
  feature: Feature | null; before: number;
}
interface Polygon { id: string | null; kind: Category; feature: Feature; negative: boolean; outer: Point[] | null; holes: Point[][]; valid: boolean }

/** Parser strings can be slices that keep their whole input chunk alive; ids and names outlive the chunk, so copy them. */
const ownString = (value: string): string => Buffer.from(value).toString();

/**
 * Stream a local PLATEAU CityGML file (EPSG:6697: latitude, longitude, TP height) and hand every inline polygon owned by a
 * supported semantic class to `onFace` once, in station ENU metres (z = TP height). Faces are not retained; only polygon ids and
 * reference targets are, to report how the skipped xlink references resolve.
 *
 * A face names the object that owns it, and that object the ones around it. `onUnlocated` gets each named object that contains no
 * geometry, such as a storey: the source does not say where it is, so no face is assigned to it.
 *
 * Counts: `rooms`, `buildings`, `faces`, `faces_<category>`; `unclassified_polygons` and `unclassified_<class>`;
 * `unsupported_polygons` (no usable closed rings) and `unsupported_<primitive>`; `references_skipped`, split into
 * `references_to_emitted` (the target is an emitted polygon) and `references_not_emitted` (anything else).
 */
export async function readStation(path: string, origin: { lat: number; lon: number }, onFace: (face: Face) => void, onUnlocated?: (feature: Feature) => void): Promise<{ rooms: number; [key: string]: number }> {
  const project = stationEnuProjector({ lat: origin.lat, lon: origin.lon, hM: 0 });
  const counts: { rooms: number; [key: string]: number } = {
    rooms: 0, buildings: 0, faces: 0, unclassified_polygons: 0, unsupported_polygons: 0,
    references_skipped: 0, references_to_emitted: 0, references_not_emitted: 0,
  };
  const count = (key: string): void => { counts[key] = (counts[key] ?? 0) + 1; };
  const emittedIds = new Set<string>();
  const references = new Map<string, number>();
  const stack: Frame[] = [];
  let documentSrs: string | null = null;
  let crsSeen = false;
  let polygon: Polygon | null = null;
  let ring: Point[] | null = null;
  let text: string | null = null;
  let geometries = 0;

  const enclosing = (): Feature | null => stack.findLast((frame) => frame.feature)?.feature ?? null;
  const readPoints = (source: string, frame: Frame, target: Point[]): void => {
    if (frame.dimension !== '3') throw new Error(`EPSG:6697 geometry needs srsDimension 3, got ${frame.dimension}`);
    const values = source.trim().split(/\s+/).map(Number);
    if (values.length % 3 !== 0 || !values.every(Number.isFinite)) throw new Error(`Malformed CityGML coordinates: ${source.trim().slice(0, 80)}`);
    for (let i = 0; i < values.length; i += 3) {
      const lat = values[i]!, lon = values[i + 1]!;
      if (lat < 24 || lat > 46 || lon < 122 || lon > 154) throw new Error(`EPSG:6697 axis guard failed: expected latitude, longitude, height; got ${lat}, ${lon}`);
      target.push(project(lat, lon, values[i + 2]!));
    }
  };

  const parser = new SaxesParser({ xmlns: true, fragment: false });
  parser.on('doctype', () => { throw new Error('DOCTYPE declarations are forbidden in CityGML input'); });
  parser.on('opentag', (rawTag) => {
    const tag = rawTag as SaxesTagNS;
    const { uri, local } = tag;
    const parent = stack.at(-1);
    const gml = GML.has(uri), bldg = BLDG.test(uri);
    const frame: Frame = {
      gml, local, owner: parent?.owner ?? '', kind: parent?.kind ?? null,
      srs: parent?.srs ?? null, dimension: parent?.dimension ?? '3', negative: parent?.negative ?? false,
      feature: null, before: geometries,
    };
    let id: string | null = null;
    for (const attribute of Object.values(tag.attributes as Record<string, SaxesAttributeNS>)) {
      if (attribute.uri === XLINK && attribute.local === 'href' && (gml || bldg)) {
        count('references_skipped');
        const target = ownString(attribute.value);
        references.set(target, (references.get(target) ?? 0) + 1);
      } else if (GML.has(attribute.uri) && attribute.local === 'id') id = attribute.value;
      else if (gml && attribute.uri === '' && attribute.local === 'srsName') {
        if (!EPSG6697.test(attribute.value)) throw new Error(`Unsupported CityGML CRS ${attribute.value}; expected EPSG:6697`);
        frame.srs = attribute.value;
        crsSeen = true;
      } else if (gml && attribute.uri === '' && attribute.local === 'srsDimension') frame.dimension = attribute.value;
      else if (gml && local === 'OrientableSurface' && attribute.local === 'orientation' && attribute.value === '-') frame.negative = !frame.negative;
    }

    const object = /^[A-Z]/.test(local);
    if (gml && object) geometries++;
    if (!gml && object) {
      // CityGML objects are capitalised and properties are not, so this is the nearest semantic ancestor of what follows.
      frame.owner = local;
      frame.kind = bldg ? CATEGORY.get(local) ?? null : null;
      if (bldg || URO.test(uri) || GRP.test(uri)) {
        frame.feature = { type: ownString(local), id: id === null ? null : ownString(id), name: null, parent: enclosing() };
      }
      if (bldg && local === 'Room') counts.rooms++;
      if ((bldg && local === 'Building') || (URO.test(uri) && local === 'UndergroundBuilding')) count('buildings');
    } else if (gml && local === 'Envelope' && stack.length === 2 && parent?.local === 'boundedBy') {
      // CityModel/boundedBy/Envelope declares the default CRS of the whole document.
      documentSrs = frame.srs;
    } else if (gml && local === 'Polygon') {
      if (frame.kind === null) {
        count('unclassified_polygons');
        count(`unclassified_${frame.owner}`);
      } else {
        if ((frame.srs ?? documentSrs) === null) throw new Error('Missing srsName for CityGML geometry; expected EPSG:6697');
        polygon = { id, kind: frame.kind, feature: enclosing()!, negative: frame.negative, outer: null, holes: [], valid: true };
      }
    } else if (gml && local === 'LinearRing' && polygon) ring = [];
    else if (gml && ((local === 'posList' || local === 'pos') && ring || local === 'name' && parent?.feature)) text = '';
    else if (gml && UNSUPPORTED.has(local)) count(`unsupported_${local}`);
    stack.push(frame);
  });
  const append = (value: string): void => { if (text !== null) text += value; };
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    const frame = stack.pop()!, owner = stack.at(-1)?.feature;
    if (frame.gml && frame.local === 'name' && owner && text !== null) {
      owner.name ??= ownString(text.trim()) || null;
      text = null;
    }
    if (frame.feature?.name && frame.before === geometries) onUnlocated?.(frame.feature);
    if (!frame.gml || !polygon) return;
    if (text !== null && ring && (frame.local === 'posList' || frame.local === 'pos')) {
      readPoints(text, frame, ring);
      text = null;
    } else if (frame.local === 'LinearRing' && ring) {
      const first = ring[0], last = ring.at(-1);
      if (!first || !last || ring.length < 4 || first.some((value, axis) => value !== last[axis])) polygon.valid = false;
      if (polygon.negative) ring.reverse();
      if (stack.at(-1)?.local === 'exterior') polygon.outer = ring;
      else polygon.holes.push(ring);
      ring = null;
    } else if (frame.local === 'Polygon') {
      const { id, kind, feature, outer, holes, valid } = polygon;
      polygon = null;
      if (!outer || !valid) { count('unsupported_polygons'); return; }
      count('faces');
      count(`faces_${kind}`);
      if (id !== null) emittedIds.add(ownString(id));
      onFace({ kind, rings: [outer, ...holes], feature });
    }
  });

  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) parser.write(chunk as string);
  parser.close();
  if (!crsSeen) throw new Error('Missing CityGML srsName; expected EPSG:6697');
  for (const [target, uses] of references) {
    const key = target.startsWith('#') && emittedIds.has(target.slice(1)) ? 'references_to_emitted' : 'references_not_emitted';
    counts[key] = (counts[key] ?? 0) + uses;
  }
  return counts;
}
