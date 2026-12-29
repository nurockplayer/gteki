// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import fs from "node:fs";

export const EGO_LITE = "/Applications/ego lite.app/Contents/MacOS/ego lite";

/** The browser the QA tools start: GTEKI_BROWSER, else ego-lite where it is installed (the dev Mac). Undefined means Playwright's bundled Chromium. */
export const browserExecutable = (env: { GTEKI_BROWSER?: string } = process.env, exists: (file: string) => boolean = fs.existsSync) =>
  env.GTEKI_BROWSER || (exists(EGO_LITE) ? EGO_LITE : undefined);
