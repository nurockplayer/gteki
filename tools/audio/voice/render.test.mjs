// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: GTEki contributors
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const manifestPath = path.join(here, "manifest.json");
const renderPath = path.join(here, "render.mjs");

const manifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, "utf8"))
  : null;

const CROWD_FILTER = "[0]adelay=180,pan=stereo|c0=1*c0|c1=0.35*c0[a];[1]adelay=500,pan=stereo|c0=0.3*c0|c1=1*c0[b];[2]adelay=1200,pan=stereo|c0=0.65*c0|c1=0.8*c0[c];[3]adelay=2880,pan=stereo|c0=1*c0|c1=0.3*c0[d];[4]adelay=2200,pan=stereo|c0=0.2*c0|c1=1*c0[e];[5]adelay=30,pan=stereo|c0=0.6*c0|c1=0.5*c0[f];[a][b][c][d][e][f]amix=inputs=6:normalize=0,highpass=f=230,lowpass=f=1300,aecho=0.7:0.72:53|123:0.28|0.17,afade=t=out:st=3.5:d=0.95,loudnorm=I=-29:TP=-3:LRA=7";

function newPlanDir() {
  return path.join(os.tmpdir(), `gteki-voice-plan-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
}

function runRender(args) {
  return spawnSync(process.execPath, [renderPath, ...args], { encoding: "utf8" });
}

function plan() {
  const outDir = newPlanDir();
  const result = runRender(["--plan", "--out", outDir]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(outDir), false, "--plan must not create the output directory");
  return JSON.parse(result.stdout);
}

test("manifest lists the exact twelve final assets", () => {
  assert.ok(manifest, "manifest.json must exist");
  assert.deepEqual(
    manifest.assets.map((asset) => asset.file),
    [
      "arrival-ikebukuro.opus",
      "arrival-shinjuku.opus",
      "arrival-shibuya.opus",
      "arrival-tokyo.opus",
      "arrival-koenji.opus",
      "arrival-yoyogi.opus",
      "hall.opus",
      "platform.opus",
      "handrail.opus",
      "baggage.opus",
      "walking-phone.opus",
      "crowd.opus",
    ],
  );
  assert.equal(new Set(manifest.assets.map((asset) => asset.file)).size, 12);
  assert.equal(manifest.assets.some((asset) => asset.file.includes("car")), false);
});

test("manifest pins the engine, license, credit, scripts, readings, speakers and speeds", () => {
  assert.ok(manifest, "manifest.json must exist");
  assert.equal(manifest.engine.name, "VOICEVOX Nemo");
  assert.equal(manifest.engine.manifestName, "VOICEVOX Nemo Engine");
  assert.equal(manifest.engine.uuid, "208cf94d-43d2-4cf5-abc0-9783cac36d29");
  assert.equal(manifest.engine.pinnedVersion, "0.26.0");
  assert.equal(manifest.engine.url, "http://127.0.0.1:50987");
  assert.equal(manifest.engine.license, "https://voicevox.hiroshiba.jp/nemo/term/");
  assert.equal(manifest.engine.credit, "VOICEVOX Nemo");
  assert.equal(manifest.defaults.intonationScale, 0.94);

  assert.equal(manifest.arrival.speaker, 10007);
  assert.equal(manifest.arrival.speed, 0.97);
  assert.equal(manifest.arrival.template, "まもなく、{reading}、{reading}です。");
  assert.deepEqual(manifest.arrival.readings, {
    ikebukuro: "いけぶくろ",
    shinjuku: "しんじゅく",
    shibuya: "しぶや",
    tokyo: "とうきょう",
    koenji: "こうえんじ",
    yoyogi: "よよぎ",
  });

  assert.deepEqual(manifest.cues.hall, {
    speaker: 10006,
    speed: 0.94,
    text: "本日も、池袋駅をご利用いただき、ありがとうございます。",
  });
  assert.deepEqual(manifest.cues.platform, {
    speaker: 10000,
    speed: 1.0,
    text: "まもなく、電車がまいります。黄色い線の内側まで、お下がりください。",
  });
  assert.deepEqual(manifest.cues.handrail, {
    speaker: 10006,
    speed: 0.96,
    text: "エスカレーターをご利用の際は、手すりにおつかまりください。",
  });
  assert.deepEqual(manifest.cues.baggage, {
    speaker: 10000,
    speed: 0.98,
    text: "お荷物は、お体の近くでしっかりとお持ちください。",
  });
  assert.deepEqual(manifest.cues["walking-phone"], {
    speaker: 10006,
    speed: 0.97,
    text: "歩きながらのスマートフォンの操作は、危険ですのでおやめください。",
  });
  assert.deepEqual(manifest.cues.crowd, {
    a: { speaker: 10005, speed: 1.09, text: "あ、ちょっと待って。こっちだよ。" },
    b: { speaker: 10002, speed: 1.07, text: "うん、もう着いたよ。今どこ？" },
    c: { speaker: 10004, speed: 1.12, text: "えっ、ほんとに？　それ、いいね。" },
    d: { speaker: 10001, speed: 1.04, text: "じゃあ、またあとで。" },
    e: { speaker: 10008, speed: 1.07, text: "この先の、右のほうかな。" },
    f: { speaker: 10003, speed: 1.11, text: "うん、そうそう。あそこ、見える？" },
  });
});

test("plan builds /audio_query and /synthesis requests for every line", () => {
  const planned = plan();
  assert.equal(planned.engine.url, "http://127.0.0.1:50987");
  assert.equal(planned.engine.pinnedVersion, "0.26.0");
  assert.deepEqual(
    planned.assets.map((asset) => asset.file),
    manifest.assets.map((asset) => asset.file),
  );

  const byFile = Object.fromEntries(planned.assets.map((asset) => [asset.file, asset]));
  const expected = {
    "arrival-ikebukuro.opus": [
      ["まもなく、いけぶくろ、いけぶくろです。", 10007, 0.97],
    ],
    "arrival-shinjuku.opus": [
      ["まもなく、しんじゅく、しんじゅくです。", 10007, 0.97],
    ],
    "arrival-shibuya.opus": [
      ["まもなく、しぶや、しぶやです。", 10007, 0.97],
    ],
    "arrival-tokyo.opus": [
      ["まもなく、とうきょう、とうきょうです。", 10007, 0.97],
    ],
    "arrival-koenji.opus": [
      ["まもなく、こうえんじ、こうえんじです。", 10007, 0.97],
    ],
    "arrival-yoyogi.opus": [
      ["まもなく、よよぎ、よよぎです。", 10007, 0.97],
    ],
    "hall.opus": [
      ["本日も、池袋駅をご利用いただき、ありがとうございます。", 10006, 0.94],
    ],
    "platform.opus": [
      ["まもなく、電車がまいります。黄色い線の内側まで、お下がりください。", 10000, 1.0],
    ],
    "handrail.opus": [
      ["エスカレーターをご利用の際は、手すりにおつかまりください。", 10006, 0.96],
    ],
    "baggage.opus": [
      ["お荷物は、お体の近くでしっかりとお持ちください。", 10000, 0.98],
    ],
    "walking-phone.opus": [
      ["歩きながらのスマートフォンの操作は、危険ですのでおやめください。", 10006, 0.97],
    ],
    "crowd.opus": [
      ["あ、ちょっと待って。こっちだよ。", 10005, 1.09],
      ["うん、もう着いたよ。今どこ？", 10002, 1.07],
      ["えっ、ほんとに？　それ、いいね。", 10004, 1.12],
      ["じゃあ、またあとで。", 10001, 1.04],
      ["この先の、右のほうかな。", 10008, 1.07],
      ["うん、そうそう。あそこ、見える？", 10003, 1.11],
    ],
  };

  for (const [file, lines] of Object.entries(expected)) {
    const asset = byFile[file];
    assert.ok(asset, `missing planned asset ${file}`);
    assert.equal(asset.requests.length, lines.length, `${file} request count`);
    lines.forEach(([text, speaker, speed], index) => {
      const request = asset.requests[index];
      assert.equal(request.text, text, `${file} request ${index} text`);
      assert.equal(request.speaker, speaker, `${file} request ${index} speaker`);
      assert.equal(request.speed, speed, `${file} request ${index} speed`);
      assert.equal(request.intonationScale, 0.94, `${file} request ${index} intonationScale`);

      const query = new URL(request.queryUrl);
      assert.equal(query.origin, "http://127.0.0.1:50987");
      assert.equal(query.pathname, "/audio_query");
      assert.equal(query.searchParams.get("text"), text);
      assert.equal(query.searchParams.get("speaker"), String(speaker));

      const synthesis = new URL(request.synthesisUrl);
      assert.equal(synthesis.origin, "http://127.0.0.1:50987");
      assert.equal(synthesis.pathname, "/synthesis");
      assert.equal(synthesis.searchParams.get("speaker"), String(speaker));
    });
  }
});

test("plan mixes crowd parts a-f in order and encodes every final wav the same way", () => {
  const planned = plan();
  const byFile = Object.fromEntries(planned.assets.map((asset) => [asset.file, asset]));
  const crowd = byFile["crowd.opus"];

  assert.ok(crowd.mix, "crowd asset must have a mix step");
  assert.equal(crowd.mix.bin, "ffmpeg");
  const mixArgs = crowd.mix.args;
  const inputPaths = [];
  for (let i = 1; i < mixArgs.length - 1; i += 1) {
    if (mixArgs[i] === "-i") inputPaths.push(mixArgs[i + 1]);
  }
  assert.deepEqual(
    inputPaths,
    crowd.requests.map((request) => request.wav),
    "crowd mix inputs must be the a-f wavs in order",
  );
  inputPaths.forEach((input, index) => {
    assert.match(path.basename(input), new RegExp(`(^|-)${"abcdef"[index]}(\\.wav)$`));
  });
  const filterIndex = mixArgs.indexOf("-filter_complex");
  assert.notEqual(filterIndex, -1, "crowd mix must pass -filter_complex");
  assert.equal(mixArgs[filterIndex + 1], CROWD_FILTER);
  const arIndex = mixArgs.indexOf("-ar");
  assert.notEqual(arIndex, -1, "crowd mix must set -ar");
  assert.equal(mixArgs[arIndex + 1], "48000");
  assert.match(mixArgs.at(-1), /crowd\.wav$/);

  for (const asset of planned.assets) {
    assert.equal(asset.encode.bin, "ffmpeg");
    const encodeArgs = asset.encode.args;
    assert.deepEqual(
      encodeArgs,

      [
        "-y",
        "-i",
        asset.wav,
        "-af",
        "loudnorm=I=-21:TP=-3:LRA=7",
        "-ar",
        "48000",
        "-c:a",
        "libopus",
        "-b:a",
        "56k",
        "-metadata",
        "artist=VOICEVOX Nemo",
        asset.outputPath,
      ],
      `${asset.file} encode args`,
    );
    assert.match(asset.outputPath, new RegExp(`${asset.file.replace(".", "\\.")}$`));
  }
  assert.match(crowd.wav, /crowd\.wav$/);
});

test("render CLI rejects a missing or existing output directory without touching the engine", () => {
  const missing = runRender([]);
  assert.notEqual(missing.status, 0, "missing --out must fail");
  assert.match(missing.stderr, /--out/);

  const existing = fs.mkdtempSync(path.join(os.tmpdir(), "gteki-voice-existing-"));
  try {
    const result = runRender(["--out", existing]);
    assert.notEqual(result.status, 0, "existing output directory must fail");
    assert.match(result.stderr, /exists|new directory/i);
    assert.deepEqual(fs.readdirSync(existing), [], "existing directory must stay untouched");
  } finally {
    fs.rmSync(existing, { recursive: true, force: true });
  }

  const unknown = runRender(["--plan", "--out", newPlanDir(), "--bogus"]);
  assert.notEqual(unknown.status, 0, "unknown arguments must fail");
  assert.match(unknown.stderr, /--bogus/);
});
