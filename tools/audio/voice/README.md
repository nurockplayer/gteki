<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- SPDX-FileCopyrightText: GTEki contributors -->
# Voice production (offline)

Source manifest, renderer and tests for GTEki's human voice lines. Everything here is offline production tooling run by the lead on a Mac with a local VOICEVOX Nemo engine. The repository bundles no model, voice data or keys, and nothing here runs at app runtime or build time.

Updated 2027-01-02 JST.

## Voice source and license

All human voices come from **VOICEVOX Nemo**, used with the Owner's approval. Terms: <https://voicevox.hiroshiba.jp/nemo/term/>. Credit **VOICEVOX Nemo** in game credits and any published use; rendered files carry `artist=VOICEVOX Nemo` metadata.

- No real recordings and no impersonation of real people.
- No keys, credentials or model files are stored here. Only text, speaker IDs, speeds and ffmpeg settings.
- Check the terms before changing speaker IDs or using the output outside GTEki.

## What renders

One command produces exactly twelve Opus files (48 kHz, libopus 56 kbps, stereo for `crowd.opus`, mono otherwise). All scripts, readings, speaker IDs and speeds live in `manifest.json`; this README does not repeat them.

| File | Line | Speaker | Speed |
| --- | --- | --- | --- |
| `arrival-ikebukuro.opus` | arrival reading `ikebukuro` | 10007 | 0.97 |
| `arrival-shinjuku.opus` | arrival reading `shinjuku` | 10007 | 0.97 |
| `arrival-shibuya.opus` | arrival reading `shibuya` | 10007 | 0.97 |
| `arrival-tokyo.opus` | arrival reading `tokyo` | 10007 | 0.97 |
| `arrival-koenji.opus` | arrival reading `koenji` | 10007 | 0.97 |
| `arrival-yoyogi.opus` | arrival reading `yoyogi` | 10007 | 0.97 |
| `hall.opus` | cue `hall` | 10006 | 0.94 |
| `platform.opus` | cue `platform` | 10000 | 1.00 |
| `handrail.opus` | cue `handrail` (safety announcement) | 10006 | 0.96 |
| `baggage.opus` | cue `baggage` (safety announcement) | 10000 | 0.98 |
| `walking-phone.opus` | cue `walking-phone` (safety announcement) | 10006 | 0.97 |
| `crowd.opus` | crowd mix of parts a–f | see manifest | see manifest |

Arrival files substitute both `{reading}` placeholders in the manifest's arrival template using the manifest's readings. Crowd parts a–f are mixed in that order. Preview-only `car` is discarded and not rendered.

`manifest.json` is the source for every line and for future lines. `render.mjs` holds no script text; edit the manifest instead.

## Requirements (lead's machine only)

- Local **VOICEVOX Nemo 0.26.0** listening at `http://127.0.0.1:50987`. The lead starts and verifies the engine; this tool does not install, download or launch it.
- `ffmpeg` on `PATH`, built with `libopus`.
- Node from the repo's pnpm workspace (use `pnpm exec node`).

## Render

Always write into a new directory; the tool refuses an existing path and creates only that directory:

```sh
pnpm exec node tools/audio/voice/render.mjs --out /tmp/gteki-voice-2027-01-02
```

It checks the engine before creating anything: `GET /engine_manifest` must return name `VOICEVOX Nemo Engine` and uuid `208cf94d-43d2-4cf5-abc0-9783cac36d29` (the body carries large images and is never printed), and `GET /version` must return the JSON string `"0.26.0"`. There is no fallback: a mismatch fails the run. It then, per line, calls:

1. `POST /audio_query?text=<script>&speaker=<id>`
2. Sets `intonationScale = 0.94` and `speedScale` to the line's speed, leaving all other query defaults as returned.
3. `POST /synthesis?speaker=<id>` with the modified query JSON as the request body.

The returned WAVs stay in `<out>/.work/` while rendering. Crowd parts a–f are mixed by ffmpeg with the stereo pan/delay/echo chain from the manifest into `crowd.wav`, then every final WAV (crowd included) is encoded with:

```sh
ffmpeg -y -i <wav> -af loudnorm=I=-21:TP=-3:LRA=7 -ar 48000 -c:a libopus -b:a 56k -metadata artist='VOICEVOX Nemo' <out>/<asset>.opus
```

On success `<out>` holds exactly the twelve `.opus` files and `.work/` is removed. Non-2xx engine responses, non-WAV synthesis bodies, ffmpeg failures and empty outputs stop the run with a clear error and non-zero exit; partial output stays in the new directory for inspection.

To inspect the exact requests and ffmpeg commands without touching the network or disk:

```sh
pnpm exec node tools/audio/voice/render.mjs --plan --out /tmp/gteki-voice-plan
```

## Tests

No network, no engine and no ffmpeg needed:

```sh
tachi-run --light -- node --test tools/audio/voice/render.test.mjs
```

The tests cover the manifest contents (twelve asset names, scripts, readings, speaker IDs, speeds, license, credit and engine identity), the render plan (`/audio_query` and `/synthesis` URLs, `intonationScale`, `speedScale`, crowd mix order and filter, final encode arguments) and CLI rejection of missing/existing output directories.

## Listening and approval

The lead renders locally, then approves the set before the integration worker ships it:

1. Render into a fresh directory as above and confirm twelve files were written.
2. Verify container and metadata:

   ```sh
   for f in <out>/*.opus; do
     ffprobe -v error -show_entries format=duration:stream=codec_name,sample_rate,channels:stream_tags:format_tags -of compact "$f"
   done
   ```

   Expect `codec_name=opus`, `sample_rate=48000`, `tag:artist=VOICEVOX Nemo` and one channel for every file except `crowd.opus` (two channels).
3. Listen to all twelve files end to end: correct Japanese lines, natural pronunciation of every station name, intended speed, audible hall/platform and safety-announcement cues, and a balanced stereo crowd mix whose voices overlap but remain intelligible.
4. Record approval (who, when in JST, commit and output directory or checksums) outside the repo or in the integration PR; then hand the output directory to the integration worker. Do not commit generated Opus files here.

## Future lines

Add or change scripts, readings, speaker IDs, speeds and assets in `manifest.json`, keep `render.test.mjs` aligned with the approved recipe, run the tests, and render into a new directory. The manifest remains the single source for the render set.
