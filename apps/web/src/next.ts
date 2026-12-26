/** Same rule as the boot script in index.html. Only next=0 requests the old walk. */
export const nextRequested = (params: URLSearchParams): boolean => params.get("next") !== "0";

/** Resolve the implicit current walk for startup options without rewriting shared URLs. */
export function walkParams(search: string): URLSearchParams {
  const params = new URLSearchParams(search);
  if (!params.has("next")) params.set("next", "1");
  return params;
}
