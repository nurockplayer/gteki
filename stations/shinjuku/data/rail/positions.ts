// Autumn 2026 Shinjuku. ENU metres above the street proxy (TP 37.50 m).
// PLATEAU surveyed the floor (first source ID) and closure surfaces in 2023.
// Gate identities and centres are inferred. B1 is local to each station.
const survey = { geometryEvidence: "measured-floor-and-opening", sourceDate: "2024-03-15 JST" } as const;
const unmeasured = {
  enu: null, geometryEvidence: "not-measured", identityConfidence: null, sourceIds: [], sourceDate: null,
} as const;

// Places for the illustrative hall only, never for navigation. Plan points are fitted, heights are drawn, not surveyed.
// residualM: gates, distance to the S03 point (itself uncertain by 10.3 m for JR, 5 m for Odakyu). Platforms, distance
// from the deck axis to the middle of its PLATEAU canopy (bldg_ ID) at the recorded point.
const inferred = { geometryEvidence: "inferred", use: "illustrative-only", sourceDate: null } as const;

export const positions = [
  { ...survey, id: "jr-west-gate", levelId: "jr-b1", enu: [64.20, 467.64, -4.53],
    identityConfidence: "medium-low", sourceIds: ["a5c2cc87", "762cba53", "85937246"] },
  { ...survey, id: "jr-east-gate", levelId: "jr-b1", enu: [129.17, 471.69, -4.22],
    identityConfidence: "medium", sourceIds: ["eb00a0ad", "3580927c"] },
  { ...survey, id: "m08-east-gate", levelId: "metro-m08-b1", enu: [168.14, 581.85, -7.55],
    identityConfidence: "high", sourceIds: ["979911ab", "7e5c8373"] },
  { ...survey, id: "m08-west-gate", levelId: "metro-m08-b1", enu: [16.86, 572.99, -6.77],
    identityConfidence: "medium", sourceIds: ["795d5ea7", "94465a89"] },
  { ...inferred, id: "jr-south-gate", levelId: "jr-2f", enu: [74.51, 292.73, 7], residualM: 23.9,
    identityConfidence: "medium-low", sourceIds: ["tokyo-s03-zip", "df40b0c1"] },
  { ...inferred, id: "odakyu-south-gate", levelId: "odakyu-2f", enu: [36.20, 275.32, 7], residualM: 3.0,
    identityConfidence: "medium", sourceIds: ["tokyo-s03-zip"] },
  { ...inferred, id: "jr-platform-14", levelId: "jr-1f", enu: [70.42, 348.58, 1.1], residualM: 2.2,
    identityConfidence: "medium", sourceIds: ["4712e66f"] },
  { ...inferred, id: "jr-platform-15", levelId: "jr-1f", enu: [54.16, 347.36, 1.1], residualM: 1.6,
    identityConfidence: "medium", sourceIds: ["b1a6073a"] },
  // The other JR islands.
  { ...unmeasured, id: "jr-platforms", levelId: null },
  { ...unmeasured, id: "m08-platform", levelId: "metro-m08-b2" },
  { ...unmeasured, id: "e27", levelId: "toei-nwd-m1" },
] as const;

// Neither passage is a navigation link. validTo is the exclusive closure date.
export const passages = [
  { id: "west-gap", access: "unknown", gapM: 24.7, validFrom: null, validTo: null,
    sourceIds: ["9d89fcbb", "a60f6c22"] },
  { id: "historical-passage", access: "historical", validFrom: null, validTo: "2026-12-19 JST",
    sourceIds: ["#2527"] },
] as const;
