// Autumn 2026 Shinjuku. ENU metres above the street proxy (TP 37.50 m).
// PLATEAU surveyed the floor (first source ID) and closure surfaces in 2023.
// Gate identities and centres are inferred. B1 is local to each station.
const survey = { geometryEvidence: "measured-floor-and-opening", sourceDate: "2024-03-15 JST" } as const;
const unmeasured = {
  enu: null, geometryEvidence: "not-measured", identityConfidence: null, sourceIds: [], sourceDate: null,
} as const;

export const positions = [
  { ...survey, id: "jr-west-gate", levelId: "jr-b1", enu: [64.20, 467.64, -4.53],
    identityConfidence: "medium-low", sourceIds: ["a5c2cc87", "762cba53", "85937246"] },
  { ...survey, id: "jr-east-gate", levelId: "jr-b1", enu: [129.17, 471.69, -4.22],
    identityConfidence: "medium", sourceIds: ["eb00a0ad", "3580927c"] },
  { ...survey, id: "m08-east-gate", levelId: "metro-m08-b1", enu: [168.14, 581.85, -7.55],
    identityConfidence: "high", sourceIds: ["979911ab", "7e5c8373"] },
  { ...survey, id: "m08-west-gate", levelId: "metro-m08-b1", enu: [16.86, 572.99, -6.77],
    identityConfidence: "medium", sourceIds: ["795d5ea7", "94465a89"] },
  { ...unmeasured, id: "jr-south-gate", levelId: null },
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
