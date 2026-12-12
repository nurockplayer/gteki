// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

// Keep the order facts in the already-declared preview floor data.
const [floorFile, ...slotFiles] = process.argv.slice(2);
const floors = JSON.parse(readFileSync(floorFile, "utf8"));
floors.slotOrders ??= {};
for (const file of slotFiles) {
  const rows = readFileSync(file, "utf8").trimEnd().split(/\r?\n/).slice(1).map(line => {
    const [name, run, ordinal, side] = line.split("\t");
    return { name, run, ordinal: Number(ordinal), side };
  });
  floors.slotOrders[basename(file, "-slot-order.tsv")] = rows;
}
writeFileSync(floorFile, JSON.stringify(floors, null, 2) + "\n");
