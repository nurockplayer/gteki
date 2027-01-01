/** Browser used by the QA tools: ego-lite where it is installed, else Playwright's bundled Chromium; GTEKI_BROWSER overrides the executable. */
import { browserExecutable } from "../../../tools/browser.ts";
export const browserTarget = () => ({ executablePath: browserExecutable() });
