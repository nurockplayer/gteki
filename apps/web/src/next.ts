/** Same rule as the boot script in index.html. Only next=0 requests the old walk. */
export const nextRequested = (params: URLSearchParams): boolean => params.get("next") !== "0";
