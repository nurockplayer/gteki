// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

export type Category = 'floor' | 'wall' | 'ceiling' | 'door' | 'window' | 'fitment';
/** East, north and orthometric height in metres. Exterior first, then holes, all closed. */
export type Point = [number, number, number];
export interface Face { kind: Category; rings: Point[][]; /** The object that owns the polygon. */ feature?: Feature }
/** A source object: its class, its own gml:id and gml:name (null where the source gives none) and the object around it. */
interface Feature { type: string; id: string | null; name: string | null; parent: Feature | null }
