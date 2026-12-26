// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
export function grandReturn(params: URLSearchParams, active: string) {
  if (params.get("via") !== "grand" || params.get("station") !== active) return null;
  if (active === "tokyo") return { href: "./grand.html?ride=chuo-shinjuku", label: "搭中央線快速回新宿" };
  if (active === "ikebukuro") return { href: "./grand.html?ride=yamanote-shinjuku", label: "搭山手線回新宿" };
  return null;
}
