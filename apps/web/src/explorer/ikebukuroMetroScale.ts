// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Published by Tokyo Metro (pp. 1-2, read 2026-12-24 JST): the three gauges, which are clear
// distances between the inner faces of the rail heads, and M25's six-car trains.
// https://www.tokyometro.jp/corporate/business/procurement/pdf/overview_rolling_stock_fleet_jp.pdf
// The rest is illustrative: the other car counts, the spacing of the cars, their door
// centres from the middle of a car, and `first`, where the leading car stands in the room.
export const metroScale = {
  M25: { gauge: 1.435, first: 44, cars: 6, pitch: 18, doors: [-6, 0, 6] },
  Y09: { gauge: 1.067, first: 92.5, cars: 10, pitch: 20, doors: [-7.5, -2.5, 2.5, 7.5] },
  F09: { gauge: 1.067, first: 72.5, cars: 8, pitch: 20, doors: [-7.5, -2.5, 2.5, 7.5] },
};

export const railHead = 0.101;

/** From the middle of the track to the middle of a rail head, and of the wheels on it. */
export const railCentre = (code: keyof typeof metroScale) => (metroScale[code].gauge + railHead) / 2;
