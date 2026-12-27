import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Station folders the public build carries as link-only trials: `?station=<folder name>` opens one, and nothing
 * lists or searches it. Named one by one on purpose; never a directory glob or an environment variable.
 */
export const trials = ["pilots/shin-koenji", "pilots/koenji"].map((dir) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..", dir));
