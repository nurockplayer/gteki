// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Direct names on FY2025 bldg:Building, checked by tools/import-survey-city.ts.
// The key includes the selected LOD1 base part. No generic match on a station name.
interface BuildingName { mesh: number; name: string; ja?: string; en: string }
export const surveyCityNames: ReadonlyMap<string, BuildingName> = new Map<string, BuildingName>([
  ["bldg_a72cedc4-b63f-4a3a-8c00-80b3411912f8:0", { mesh: 53394525, name: "新宿駅", ja: "新宿駅（一部）", en: "Shinjuku Station (part)" }],
  ["bldg_94211378-6710-4ea1-8533-d6f3bbb6b9f7:0", { mesh: 53394535, name: "新宿エルタワー", en: "Shinjuku L Tower" }],
  ["bldg_c09928a2-a356-4c76-9f8f-4fb1fb97475c:0", { mesh: 53394536, name: "新宿区役所", en: "Shinjuku City Office" }],
  ["bldg_5b878542-8872-4724-a49e-c5c3a3a2e698:0", { mesh: 53394536, name: "新宿三郵便局", en: "Shinjuku San Post Office" }],
  ["bldg_079901fb-4c17-4429-a5f3-9777d0370871:0", { mesh: 53394536, name: "西武新宿駅", en: "Seibu-Shinjuku Station" }],
]);
