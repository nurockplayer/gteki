// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readStation } from '../src/station-reader.js';
import type { Face } from '../src/station-types.js';

type Feature = NonNullable<Face['feature']>;
const origin = { lat: 35.7, lon: 139.7 };
const CRS = 'http://www.opengis.net/def/crs/EPSG/0/6697';
const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });

async function read(xml: string) {
  const dir = await mkdtemp(join(tmpdir(), 'gteki-station-reader-')); dirs.push(dir);
  const path = join(dir, 'station.gml');
  await writeFile(path, xml);
  const faces: Face[] = [], unlocated: Feature[] = [];
  const counts = await readStation(path, origin, (face) => faces.push(face), (feature) => unlocated.push(feature));
  return { faces, counts, unlocated };
}
/** Type, id and name of the object that owns a face, then of each object around it. */
const owners = ({ feature }: Face): unknown[] => {
  const chain: unknown[] = [];
  for (let object: Feature | null = feature ?? null; object; object = object.parent) chain.push([object.type, object.id, object.name]);
  return chain;
};

/** A closed square at height h; offsets are in 1e-4 degrees from the origin (about 11.1 m north, 9.05 m east). */
const square = (from: number, to: number, h: number): string =>
  [[from, from], [from, to], [to, to], [to, from], [from, from]].map(([n, e]) => `${35.7 + n! * 1e-4} ${139.7 + e! * 1e-4} ${h}`).join(' ');
const ring = (side: string, positions: string): string => `<gml:${side}><gml:LinearRing><gml:posList>${positions}</gml:posList></gml:LinearRing></gml:${side}>`;
const polygon = (h: number, id = '', holes = ''): string => `<gml:Polygon${id && ` gml:id="${id}"`}>${ring('exterior', square(0, 4, h))}${holes}</gml:Polygon>`;
const surface = (members: string): string => `<bldg:lod4MultiSurface><gml:MultiSurface><gml:surfaceMember>${members}</gml:surfaceMember></gml:MultiSurface></bldg:lod4MultiSurface>`;
const bounded = (type: string, content: string): string => `<bldg:boundedBy><bldg:${type}>${content}</bldg:${type}></bldg:boundedBy>`;
const room = (content: string): string => `<bldg:interiorRoom><bldg:Room>${content}</bldg:Room></bldg:interiorRoom>`;
const building = (content: string): string => `<core:cityObjectMember><uro:UndergroundBuilding>${content}</uro:UndergroundBuilding></core:cityObjectMember>`;
const model = (content: string, { srs = CRS as string | null, uro = '3.2', prolog = '' } = {}): string => `<?xml version="1.0" encoding="UTF-8"?>${prolog}
<core:CityModel xmlns:core="http://www.opengis.net/citygml/2.0" xmlns:bldg="http://www.opengis.net/citygml/building/2.0" xmlns:uro="https://www.geospatial.jp/iur/uro/${uro}" xmlns:gml="http://www.opengis.net/gml" xmlns:xlink="http://www.w3.org/1999/xlink">
${srs === null ? '' : `<gml:boundedBy><gml:Envelope srsName="${srs}" srsDimension="3"><gml:lowerCorner>35.7 139.7 0</gml:lowerCorner><gml:upperCorner>35.8 139.8 9</gml:upperCorner></gml:Envelope></gml:boundedBy>`}
${content}</core:CityModel>`;

describe('readStation', () => {
  it('emits closed rings in station metres, outer ring first, holes kept', async () => {
    const hole = ring('interior', square(1, 2, -6.5));
    const { faces } = await read(model(building(room(bounded('FloorSurface', surface(polygon(-6.5, '', hole)))))));
    expect(faces).toHaveLength(1);
    const [outer, inner] = faces[0]!.rings;
    expect(faces[0]!.kind).toBe('floor');
    expect(faces[0]!.rings).toHaveLength(2);
    expect(outer).toHaveLength(5);
    expect(outer![4]).toEqual(outer![0]);
    expect(inner![4]).toEqual(inner![0]);
    // East, north, TP height: 4e-4 degrees is about 36.2 m of longitude and 44.4 m of latitude here.
    expect(outer![0]![0]).toBeCloseTo(0, 6);
    expect(outer![0]![1]).toBeCloseTo(0, 6);
    expect(outer![1]![0]).toBeCloseTo(36.2, 0);
    expect(outer![1]![1]).toBeCloseTo(0, 2);
    expect(outer![3]![0]).toBeCloseTo(0, 2);
    expect(outer![3]![1]).toBeCloseTo(44.4, 0);
    expect(inner![0]![0]).toBeCloseTo(9.05, 1);
    expect(outer!.every((point) => point[2] === -6.5)).toBe(true);
  });

  it('classifies by the nearest semantic ancestor across rooms and buildings', async () => {
    const opening = (type: string, h: number): string => `<bldg:opening><bldg:${type}>${surface(polygon(h))}</bldg:${type}></bldg:opening>`;
    const wall = bounded('InteriorWallSurface', `${surface(polygon(1))}${opening('Door', 2)}${opening('Window', 3)}`);
    const fitment = `<bldg:roomInstallation><bldg:IntBuildingInstallation><bldg:lod4Geometry><gml:MultiSurface><gml:surfaceMember>${polygon(4)}</gml:surfaceMember></gml:MultiSurface></bldg:lod4Geometry></bldg:IntBuildingInstallation></bldg:roomInstallation>`;
    const { faces, counts } = await read(model(
      building(room(wall + fitment) + room(bounded('CeilingSurface', surface(polygon(5))))) + building(bounded('WallSurface', surface(polygon(6)))),
      { uro: '3.0' },
    ));
    expect(faces.map((face) => [face.kind, face.rings[0]![0]![2]])).toEqual([['wall', 1], ['door', 2], ['window', 3], ['fitment', 4], ['ceiling', 5], ['wall', 6]]);
    expect(counts).toMatchObject({ rooms: 2, buildings: 2, faces: 6, faces_wall: 2, faces_door: 1, unclassified_polygons: 0 });
  });

  it('reads the same faces whatever the namespace prefixes are', async () => {
    const xml = model(building(room(bounded('FloorSurface', surface(polygon(1, 'a'))))));
    const renamed = xml.replaceAll('gml:', 'g:').replaceAll('xmlns:gml=', 'xmlns:g=')
      .replaceAll('<bldg:', '<').replaceAll('</bldg:', '</').replaceAll('xmlns:bldg=', 'xmlns=');
    expect(renamed).toContain('<FloorSurface>');
    expect(renamed).toContain('<g:Polygon g:id="a">');
    const result = await read(renamed);
    expect(result.faces).toHaveLength(1);
    expect(result).toEqual(await read(xml));
  });

  it('skips and counts references, and does not emit a referenced polygon twice', async () => {
    const solid = `<bldg:lod4Solid><gml:Solid><gml:exterior><gml:CompositeSurface>
      <gml:surfaceMember><gml:OrientableSurface orientation="-"><gml:baseSurface xlink:href="#floor"/></gml:OrientableSurface></gml:surfaceMember>
      <gml:surfaceMember xlink:href="#floor"/><gml:surfaceMember xlink:href="#missing"/>
    </gml:CompositeSurface></gml:exterior></gml:Solid></bldg:lod4Solid>`;
    const { faces, counts } = await read(model(building(room(solid + bounded('FloorSurface', surface(polygon(1, 'floor')))))));
    expect(faces).toHaveLength(1);
    expect(counts).toMatchObject({ references_skipped: 3, references_to_emitted: 2, references_not_emitted: 1 });
  });

  it('counts unclassified and unsupported geometry instead of emitting it', async () => {
    const shell = `<bldg:lod1Solid><gml:Solid><gml:exterior><gml:CompositeSurface><gml:surfaceMember>${polygon(0)}</gml:surfaceMember></gml:CompositeSurface></gml:exterior></gml:Solid></bldg:lod1Solid>`;
    const open = `<gml:Polygon>${ring('exterior', square(0, 4, 1).split(' ').slice(0, 12).join(' '))}</gml:Polygon>`;
    const triangle = `<gml:Triangle>${ring('exterior', square(0, 4, 1))}</gml:Triangle>`;
    const { faces, counts } = await read(model(building(shell + room(bounded('ClosureSurface', surface(polygon(1))) + bounded('FloorSurface', surface(open) + surface(triangle))))));
    expect(faces).toEqual([]);
    expect(counts).toMatchObject({ unclassified_polygons: 2, unclassified_UndergroundBuilding: 1, unclassified_ClosureSurface: 1, unsupported_polygons: 1, unsupported_Triangle: 1 });
  });

  it('reverses inline polygons of a negatively oriented surface', async () => {
    const plain = await read(model(building(bounded('FloorSurface', surface(polygon(1))))));
    const flipped = await read(model(building(bounded('FloorSurface', surface(`<gml:OrientableSurface orientation="-"><gml:baseSurface>${polygon(1)}</gml:baseSurface></gml:OrientableSurface>`)))));
    expect(flipped.faces[0]!.rings[0]).toEqual(plain.faces[0]!.rings[0]!.toReversed());
  });

  it('gives each face its owner and the objects around it, each with its own id and name only', async () => {
    const named = (type: string, id: string, name: string, content: string): string =>
      `<bldg:${type} gml:id="${id}"><gml:name>${name}</gml:name>${content}</bldg:${type}>`;
    // None of these names or ids belongs to the wall: they are an ADE's, another vocabulary's, the geometry's and in no namespace.
    const wall = `<bldg:boundedBy><bldg:WallSurface id="plain"><uro:name>ADE</uro:name><x:name xmlns:x="urn:x">Other</x:name>
      ${surface(polygon(2)).replace('<gml:MultiSurface>', '<gml:MultiSurface gml:id="shape"><gml:name>Shape</gml:name>')}</bldg:WallSurface></bldg:boundedBy>`;
    const stair = `<bldg:roomInstallation>${named('IntBuildingInstallation', 'stair', 'Stair &lt;1&gt; &amp;<![CDATA[ "2" & up]]>', wall)}</bldg:roomInstallation>`;
    const { faces } = await read(model(`<gml:name>Whole dataset</gml:name>${building(
      `<bldg:interiorRoom>${named('Room', 'a', 'Room A', bounded('FloorSurface', surface(polygon(1))) + stair)}</bldg:interiorRoom>
      <bldg:interiorRoom>${named('Room', 'b', ' Room B ', `<bldg:boundedBy>${named('FloorSurface', 'a', 'Floor B', surface(polygon(3)))}</bldg:boundedBy>`)}</bldg:interiorRoom>
      ${bounded('WallSurface', surface(polygon(4)))}`,
    )}`));
    const station = ['UndergroundBuilding', null, null];
    expect(faces.map((face) => [face.rings[0]![0]![2], ...owners(face)])).toEqual([
      [1, ['FloorSurface', null, null], ['Room', 'a', 'Room A'], station],
      [2, ['WallSurface', null, null], ['IntBuildingInstallation', 'stair', 'Stair <1> & "2" & up'], ['Room', 'a', 'Room A'], station],
      [3, ['FloorSurface', 'a', 'Floor B'], ['Room', 'b', 'Room B'], station],
      [4, ['WallSurface', null, null], station],
    ]);
  });

  it('reports named objects without geometry apart from every face, whatever they say they contain', async () => {
    const member = '<grp:groupMember xmlns:grp="http://www.opengis.net/citygml/cityobjectgroup/2.0" xlink:href="#room"/>';
    const storey = building(`<gml:name>B1F</gml:name>${member}<uro:ifcBuildingStoreyAttribute><uro:IfcBuildingStorey><uro:name>Level</uro:name></uro:IfcBuildingStorey></uro:ifcBuildingStoreyAttribute>`);
    const group = `<core:cityObjectMember><grp:CityObjectGroup xmlns:grp="http://www.opengis.net/citygml/cityobjectgroup/2.0" gml:id="group"><gml:name>B2F</gml:name>${member}</grp:CityObjectGroup></core:cityObjectMember>`;
    // The closure surface is not converted, but it has geometry. The second building has no name.
    const closure = bounded('ClosureSurface', `<gml:name>Virtual</gml:name>${surface(polygon(1))}`);
    const station = building(`<gml:name>Station</gml:name><bldg:interiorRoom><bldg:Room gml:id="room">${closure}${bounded('FloorSurface', surface(polygon(2)))}</bldg:Room></bldg:interiorRoom>`);
    const { faces, unlocated, counts } = await read(model(storey + building('') + group + station));
    expect(unlocated).toEqual([
      { type: 'UndergroundBuilding', id: null, name: 'B1F', parent: null },
      { type: 'CityObjectGroup', id: 'group', name: 'B2F', parent: null },
    ]);
    expect(faces.map(owners)).toEqual([[['FloorSurface', null, null], ['Room', 'room', null], ['UndergroundBuilding', null, 'Station']]]);
    expect(counts).toEqual({
      rooms: 1, buildings: 3, faces: 1, faces_floor: 1, unclassified_polygons: 1, unclassified_ClosureSurface: 1, unsupported_polygons: 0,
      references_skipped: 0, references_to_emitted: 0, references_not_emitted: 0,
    });
  });

  it('accepts EPSG:6697 declared on the geometry and rejects a missing or different CRS', async () => {
    const content = building(bounded('FloorSurface', surface(polygon(1))));
    const declared = model(content, { srs: null }).replace('<gml:MultiSurface>', '<gml:MultiSurface srsName="urn:ogc:def:crs:EPSG::6697" srsDimension="3">');
    expect((await read(declared)).faces).toHaveLength(1);
    await expect(read(model(content, { srs: null }))).rejects.toThrow('Missing srsName');
    await expect(read(model('', { srs: null }))).rejects.toThrow('Missing CityGML srsName');
    await expect(read(model(content, { srs: CRS.replace('6697', '6668') }))).rejects.toThrow('Unsupported CityGML CRS');
    await expect(read(model(content).replace('<gml:MultiSurface>', '<gml:MultiSurface srsName="EPSG:4326">'))).rejects.toThrow('Unsupported CityGML CRS');
  });

  it('rejects swapped axes and DTDs', async () => {
    const swapped = `<gml:Polygon>${ring('exterior', '139.7 35.7 0 139.8 35.7 0 139.8 35.8 0 139.7 35.7 0')}</gml:Polygon>`;
    await expect(read(model(building(bounded('FloorSurface', surface(swapped)))))).rejects.toThrow('axis guard');
    await expect(read(model('', { prolog: '<!DOCTYPE x SYSTEM "http://example.invalid/x.dtd">' }))).rejects.toThrow('DOCTYPE');
  });
});
