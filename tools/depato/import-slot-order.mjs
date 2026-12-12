// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// The web scene and standalone capture tool both load the same JSON.
for (const file of process.argv.slice(2)) {
  const rows = readFileSync(file, "utf8").trimEnd().split(/\r?\n/).slice(1).map(line => {
    const [name, run, ordinal, side] = line.split("\t");
    return { name, run, ordinal: Number(ordinal), side };
  });
  const output = join(dirname(file), basename(file, ".tsv") + ".json");
  writeFileSync(output, `[\n${rows.map(row => "  " + JSON.stringify(row)).join(",\n")}\n]\n`);
}
