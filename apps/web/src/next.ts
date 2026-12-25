/** The accepted walk is the default; `?next=0` opens the old one. index.html repeats this rule, for its poster and the build's preload script, before any module loads. */
export const nextRequested = (params: URLSearchParams): boolean => params.get("next") !== "0";
