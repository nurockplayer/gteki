// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

export type Category = 'floor' | 'wall' | 'ceiling' | 'door' | 'window' | 'fitment';
/** East, north and orthometric height in metres. Exterior first, then holes, all closed. */
export type Point = [number, number, number];
export interface Face { kind: Category; rings: Point[][] }
