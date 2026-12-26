// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors

// Runs floor-ocr-vision.swift with the Swift of this Mac. The pixels go through a pipe, so no copy of the plan is written.
// Starting the helper takes longer than reading a small image, so one helper reads as many images as a caller has.

import { spawn } from 'node:child_process';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { ReadText, Reading } from './floor-ocr.js';

const HELPER = fileURLToPath(new URL('./floor-ocr-vision.swift', import.meta.url));
/** The longest answer to take. A length beyond this is other output of the helper. */
const ANSWER_BYTES = 64e6;
/** How long the helper may take to stop once its input has ended. */
const STOP_MS = 60_000;

const failure = (reason: string) =>
  new Error(`Apple Vision did not read the plan: ${reason}\nfloor-ocr needs macOS 13 or later and the Xcode command line tools (xcode-select --install)`);

/** The answers of the helper: the length of each in four bytes, little endian, then its JSON. */
async function* readAnswers(output: Readable): AsyncGenerator<Reading, void> {
  let received = Buffer.alloc(0);
  for await (const part of output) {
    received = Buffer.concat([received, part]);
    while (received.length >= 4) {
      const end = 4 + received.readUInt32LE();
      if (end > ANSWER_BYTES) throw new Error('The helper wrote something that is not an answer');
      if (received.length < end) break;
      yield JSON.parse(received.toString('utf8', 4, end)) as Reading;
      received = received.subarray(end);
    }
  }
  if (received.length) throw new Error('The helper stopped inside an answer');
}

function start() {
  const child = spawn('/usr/bin/swift', [HELPER]), answers = readAnswers(child.stdout);
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr += text; });
  // A helper that stops early closes the pipe. Its exit code and stderr say why.
  child.stdin.on('error', () => {});
  /** What was wrong with the way it ended, if anything, once it has ended. */
  const ended = new Promise<string>(done => {
    child.on('error', ({ message }) => done(message));
    child.on('close', (code, signal) => done(code === 0 ? '' : `The helper ended with ${signal ?? `exit code ${code}`}`));
  });

  /** Ends the input and waits until the helper is gone. Returns why it failed, or null if all went well. */
  const stop = async (problem = ''): Promise<Error | null> => {
    let late = '';
    const timer = setTimeout(() => {
      late = `The helper did not stop within ${STOP_MS / 1000} seconds`;
      child.kill('SIGKILL');
    }, STOP_MS);
    child.stdin.end();
    // Nothing may follow the last answer.
    const rest = await answers.next().then(({ done }) => done ? '' : 'The helper answered more than it was asked', ({ message }) => message as string);
    await answers.return();
    const reason = await ended;
    clearTimeout(timer);
    const why = late || reason && stderr.trim() || reason || problem || rest;
    return why ? failure(why) : null;
  };
  /** Sends one image and waits for its answer, so at most one is on its way. */
  const read: ReadText = async ({ width, height, data }, regions) => {
    child.stdin.write(Buffer.from(Uint32Array.from([width, height, regions.length, ...regions.flat()]).buffer));
    child.stdin.write(data);
    const answer = await answers.next().catch((error: Error) => error);
    if (!(answer instanceof Error) && answer.value) return answer.value;
    throw await stop(answer instanceof Error ? answer.message : 'The helper stopped before its answer');
  };
  return { read, stop, kill: () => child.kill('SIGKILL') };
}

/** Lets `use` read any number of images, one after another, with one helper. It starts with the first image and is gone at the end. */
export async function withVision<T>(use: (readText: ReadText) => Promise<T>): Promise<T> {
  if (process.platform !== 'darwin') throw new Error(`floor-ocr reads text with Apple Vision, which needs macOS 13 or later. This host is ${process.platform}`);
  let helper: ReturnType<typeof start> | undefined;
  try {
    const result = await use(async (plan, regions) => {
      // The helper would wait for the missing pixels.
      if (plan.data.length !== 4 * plan.width * plan.height) throw failure(`The pixels do not make an image of ${plan.width} x ${plan.height}`);
      helper ??= start();
      return helper.read(plan, regions);
    });
    const error = await helper?.stop();
    if (error) throw error;
    return result;
  } catch (error) {
    helper?.kill();
    await helper?.stop();
    throw error;
  }
}

export const readTextOffline: ReadText = (plan, regions) => withVision(readText => readText(plan, regions));
