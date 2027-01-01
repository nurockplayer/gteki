// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
//
// Offline production renderer for GTEki voice assets.
// Reads manifest.json, drives a local VOICEVOX Nemo engine over HTTP, and encodes
// Opus files with ffmpeg. No models, keys or network access beyond the local engine.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MANIFEST_PATH = path.join(import.meta.dirname, "manifest.json");
const FFMPEG = "ffmpeg";

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

function fail(message) {
  throw new Error(message);
}

function requestFor(engineUrl, intonationScale, text, speaker, speed, wav) {
  const query = new URL("/audio_query", engineUrl);
  query.searchParams.set("text", text);
  query.searchParams.set("speaker", String(speaker));
  const synthesis = new URL("/synthesis", engineUrl);
  synthesis.searchParams.set("speaker", String(speaker));
  return {
    text,
    speaker,
    speed,
    intonationScale,
    queryUrl: query.toString(),
    synthesisUrl: synthesis.toString(),
    wav,
  };
}

function requestFromCue(engine, intonationScale, cue, wav, label) {
  if (!cue) fail(`manifest is missing cue ${label}`);
  return requestFor(engine.url, intonationScale, cue.text, cue.speaker, cue.speed, wav);
}

function buildPlan(manifest, outDir) {
  const engine = manifest.engine;
  const intonationScale = manifest.defaults.intonationScale;
  const workDir = path.join(outDir, ".work");
  const encode = manifest.output.encode;
  const crowdMix = manifest.output.crowd;

  const assets = manifest.assets.map((asset) => {
    const outputPath = path.join(outDir, asset.file);
    const base = asset.file.replace(/\.opus$/, "");
    const wav = path.join(workDir, `${base}.wav`);
    const encodeArgs = [
      "-y",
      "-i",
      wav,
      "-af",
      encode.filter,
      "-ar",
      String(encode.sampleRate),
      "-c:a",
      encode.codec,
      "-b:a",
      encode.bitrate,
      "-metadata",
      `artist=${encode.artist}`,
      outputPath,
    ];

    if (asset.kind === "cue") {
      const cue = manifest.cues[asset.cue];
      return {
        file: asset.file,
        kind: asset.kind,
        requests: [requestFromCue(engine, intonationScale, cue, wav, asset.cue)],
        wav,
        outputPath,
        encode: { bin: FFMPEG, args: encodeArgs },
      };
    }

    if (asset.kind === "arrival") {
      const reading = manifest.arrival.readings[asset.key];
      if (!reading) fail(`manifest is missing arrival reading for ${asset.key}`);
      const text = manifest.arrival.template.replaceAll("{reading}", reading);
      return {
        file: asset.file,
        kind: asset.kind,
        requests: [
          requestFor(engine.url, intonationScale, text, manifest.arrival.speaker, manifest.arrival.speed, wav),
        ],
        wav,
        outputPath,
        encode: { bin: FFMPEG, args: encodeArgs },
      };
    }

    if (asset.kind === "crowd") {
      const partWavs = asset.parts.map((part) => path.join(workDir, `crowd-${part}.wav`));
      const requests = asset.parts.map((part, index) =>
        requestFromCue(engine, intonationScale, manifest.cues.crowd[part], partWavs[index], `crowd.${part}`),
      );
      const crowdWav = path.join(workDir, crowdMix.file);
      const mixArgs = [
        "-y",
        ...partWavs.flatMap((partWav) => ["-i", partWav]),
        "-filter_complex",
        crowdMix.filter,
        "-ar",
        String(crowdMix.sampleRate),
        crowdWav,
      ];
      return {
        file: asset.file,
        kind: asset.kind,
        requests,
        wav: crowdWav,
        outputPath,
        mix: { bin: FFMPEG, args: mixArgs },
        encode: { bin: FFMPEG, args: encodeArgs },
      };
    }

    return fail(`manifest asset ${asset.file} has unknown kind ${asset.kind}`);
  });

  return {
    engine: { name: engine.name, url: engine.url, pinnedVersion: engine.pinnedVersion },
    intonationScale,
    outDir,
    workDir,
    assets,
  };
}

function parseArgs(argv) {
  let outDir;
  let planOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") {
      outDir = argv[i + 1];
      i += 1;
      if (!outDir) fail("missing value after --out");
    } else if (arg === "--plan") {
      planOnly = true;
    } else {
      fail(`unknown argument: ${arg}\nUsage: render.mjs --out <new-dir> [--plan]`);
    }
  }
  if (!outDir) fail("missing required --out <new-dir>\nUsage: render.mjs --out <new-dir> [--plan]");
  const resolved = path.resolve(outDir);
  if (fs.existsSync(resolved)) {
    fail(`output directory already exists: ${resolved}; choose a new directory`);
  }
  return { outDir: resolved, planOnly };
}

async function getChecked(url, init, label) {
  try {
    return await fetch(url, init);
  } catch (error) {
    const reason = error.cause?.code ?? error.cause?.message ?? error.message;
    fail(`cannot reach VOICEVOX Nemo engine for ${label} (${url}): ${reason}. Start local VOICEVOX Nemo and retry.`);
  }
}

async function checkEngine(engine) {
  // /engine_manifest carries large images; read only name and uuid and never print the body.
  const manifestUrl = new URL("/engine_manifest", engine.url).toString();
  const manifestRes = await getChecked(manifestUrl, {}, "engine_manifest check");
  if (!manifestRes.ok) {
    fail(`engine check failed: GET ${manifestUrl} -> HTTP ${manifestRes.status}`);
  }
  let info;
  try {
    info = await manifestRes.json();
  } catch {
    fail(`GET ${manifestUrl} did not return JSON`);
  }
  if (!info || typeof info !== "object" || Array.isArray(info)) {
    fail(`GET ${manifestUrl} returned unexpected JSON`);
  }
  if (info.name !== engine.manifestName || info.uuid !== engine.uuid) {
    fail(
      `engine at ${engine.url} is not the pinned VOICEVOX Nemo engine: GET ${manifestUrl} returned ` +
        `name=${JSON.stringify(info.name)} uuid=${JSON.stringify(info.uuid)}; expected ` +
        `name=${JSON.stringify(engine.manifestName)} uuid=${JSON.stringify(engine.uuid)}`,
    );
  }

  const versionUrl = new URL("/version", engine.url).toString();
  const versionRes = await getChecked(versionUrl, {}, "version check");
  if (!versionRes.ok) {
    fail(`engine check failed: GET ${versionUrl} -> HTTP ${versionRes.status}`);
  }
  let version;
  try {
    version = JSON.parse(await versionRes.text());
  } catch {
    fail(`GET ${versionUrl} did not return a JSON string`);
  }
  if (typeof version !== "string") {
    fail(`GET ${versionUrl} did not return a JSON string`);
  }
  if (version !== engine.pinnedVersion) {
    fail(`VOICEVOX Nemo version mismatch: expected ${engine.pinnedVersion}, got ${version || "(empty)"} from ${versionUrl}`);
  }
}

async function responseDetail(res) {
  const text = await res.text().catch(() => "");
  return text.trim().slice(0, 500);
}

async function synthesize(request) {
  const queryRes = await getChecked(request.queryUrl, { method: "POST" }, "audio_query");
  if (!queryRes.ok) {
    fail(`POST ${request.queryUrl} failed with HTTP ${queryRes.status}: ${await responseDetail(queryRes)}`);
  }
  let query;
  try {
    query = await queryRes.json();
  } catch {
    fail(`POST ${request.queryUrl} did not return JSON`);
  }
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    fail(`POST ${request.queryUrl} returned unexpected JSON: ${JSON.stringify(query)}`);
  }
  query.intonationScale = request.intonationScale;
  query.speedScale = request.speed;

  const synthesisRes = await getChecked(
    request.synthesisUrl,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(query),
    },
    "synthesis",
  );
  if (!synthesisRes.ok) {
    fail(`POST ${request.synthesisUrl} failed with HTTP ${synthesisRes.status}: ${await responseDetail(synthesisRes)}`);
  }
  const bytes = Buffer.from(await synthesisRes.arrayBuffer());
  if (bytes.length < 12 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
    fail(
      `POST ${request.synthesisUrl} did not return WAV audio for "${request.text}" ` +
        `(content-type ${synthesisRes.headers.get("content-type") ?? "none"}, ${bytes.length} bytes): ` +
        bytes.toString("utf8", 0, 120),
    );
  }
  fs.writeFileSync(request.wav, bytes);
}

function runFfmpeg({ bin, args }, label) {
  const result = spawnSync(bin, args, { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"] });
  if (result.error) fail(`cannot start ${bin} for ${label}: ${result.error.message}`);
  if (result.status !== 0) {
    const excerpt = (result.stderr ?? "").trim().split("\n").slice(-15).join("\n");
    fail(`${label}: ${bin} failed with exit code ${result.status}\n${excerpt}`);
  }
}

function assertNonEmpty(file, label) {
  if (!fs.existsSync(file)) fail(`${label}: expected output was not created: ${file}`);
  if (fs.statSync(file).size === 0) fail(`${label}: output file is empty: ${file}`);
}

async function main() {
  const { outDir, planOnly } = parseArgs(process.argv.slice(2));
  const manifest = loadManifest();
  const plan = buildPlan(manifest, outDir);

  if (planOnly) {
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }

  await checkEngine(manifest.engine);
  fs.mkdirSync(plan.workDir, { recursive: true });
  try {
    for (const asset of plan.assets) {
      for (const request of asset.requests) {
        try {
          await synthesize(request);
        } catch (error) {
          error.message = `${asset.file}: ${error.message}`;
          throw error;
        }
      }
      if (asset.mix) runFfmpeg(asset.mix, asset.file);
      assertNonEmpty(asset.wav, asset.file);
      runFfmpeg(asset.encode, asset.file);
      assertNonEmpty(asset.outputPath, asset.file);
      console.log(`wrote ${asset.outputPath}`);
    }
  } finally {
    fs.rmSync(plan.workDir, { recursive: true, force: true });
  }
  console.log(`Rendered ${plan.assets.length} voice assets to ${outDir}`);
}

main().catch((error) => {
  console.error(`voice render failed: ${error.message}`);
  process.exitCode = 1;
});
