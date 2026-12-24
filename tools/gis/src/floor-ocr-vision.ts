// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Runs floor-ocr-vision.swift with the Swift of this Mac. The pixels go through a pipe, so no copy of the plan is written.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { ReadText, Reading } from './floor-ocr.js';

const HELPER = fileURLToPath(new URL('./floor-ocr-vision.swift', import.meta.url));

export const readTextOffline: ReadText = async ({ width, height, data }, regions) => {
  if (process.platform !== 'darwin') throw new Error(`floor-ocr reads text with Apple Vision, which needs macOS 13 or later. This host is ${process.platform}`);
  const run = promisify(execFile)('/usr/bin/swift', [HELPER, ...[width, height, ...regions.flat()].map(String)], { maxBuffer: 64e6 });
  // A helper that stops early closes the pipe. Its exit code and stderr say why.
  run.child.stdin!.on('error', () => {}).end(data);
  try {
    return JSON.parse((await run).stdout) as Reading;
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    throw new Error(`Apple Vision did not read the plan: ${stderr?.trim() || message}\nfloor-ocr needs macOS 13 or later and the Xcode command line tools (xcode-select --install)`);
  }
};
