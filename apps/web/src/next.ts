/** Same rule as the boot script in index.html. Only next=0 requests the old walk. */
export const nextRequested = (params: URLSearchParams): boolean => params.get("next") !== "0";

/** Resolve the implicit current walk for startup options without rewriting shared URLs. */
export function walkParams(search: string): URLSearchParams {
  const params = new URLSearchParams(search);
  if (!params.has("next")) params.set("next", "1");
  return params;
}

/** Keep the first value's meaning when a shared link contains several next keys. */
export function canonicalizeWalk(params: URLSearchParams): void {
  if (nextRequested(params)) params.delete("next");
  else params.set("next", "0");
}
