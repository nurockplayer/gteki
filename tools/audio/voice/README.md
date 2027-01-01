<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- SPDX-FileCopyrightText: GTEki contributors -->
# Voice production (offline)

Edit the script and mix in `manifest.json`, then render with a local VOICEVOX Nemo engine. The game loads the resulting [Opus clips](../../../apps/web/src/audio/voice/SOURCES.md) on demand. Builds and player devices need no speech engine, models, API keys or system voices.

Updated 2027-01-02 JST.

## Voice source and license

All spoken lines use **VOICEVOX Nemo**. Follow the [terms of use](https://voicevox.hiroshiba.jp/nemo/term/) and keep the visible VOICEVOX Nemo credit in both games. Rendered files carry `artist=VOICEVOX Nemo` metadata.

- Write original dialogue. Do not imitate railway staff or reproduce railway recordings.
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

Arrival files substitute both `{reading}` placeholders in the manifest's arrival template using the manifest's readings. Crowd parts a–f are mixed in that order.

`manifest.json` is the source for every line and for future lines. `render.mjs` holds no script text; edit the manifest instead.

## Production requirements

- Local **VOICEVOX Nemo 0.26.0** listening at `http://127.0.0.1:50987`. Start the engine before rendering.
- `ffmpeg` on `PATH`, built with `libopus`.
- The repository's Node and pnpm toolchain.

## Render

Choose a new output directory. The renderer refuses to overwrite an existing path.

```sh
out="$(mktemp -d)/voice"
pnpm voice:render --out "$out"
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
pnpm voice:render --plan --out /tmp/gteki-voice-plan
```

## Tests

The check runs offline without an engine or ffmpeg. It compares the manifest, shipped Opus headers, credits and player keys, then exercises playback and cancellation.

```sh
tachi-run --light -- pnpm voice:check
```

The tests cover the manifest contents (twelve asset names, scripts, readings, speaker IDs, speeds, license, credit and engine identity), the render plan (`/audio_query` and `/synthesis` URLs, `intonationScale`, `speedScale`, crowd mix order and filter, final encode arguments) and CLI rejection of missing/existing output directories.

## Audition and integrate

1. Render into a fresh directory as above and confirm twelve files were written.
2. Verify container and metadata:

   ```sh
   for f in "$out"/*.opus; do
     ffprobe -v error -show_entries format=duration:stream=codec_name,sample_rate,channels:stream_tags:format_tags -of compact "$f"
   done
   ```

   Expect `codec_name=opus`, `sample_rate=48000`, `tag:artist=VOICEVOX Nemo` and one channel for every file except `crowd.opus` (two channels).
3. Listen to all twelve files end to end: correct Japanese lines, natural pronunciation of every station name, intended speed, audible hall/platform and safety-announcement cues, and a quiet overlapping stereo crowd behind the announcements.
4. Copy the reviewed clips into `apps/web/src/audio/voice/`. Commit the changed clips together with the manifest, attribution and any new keys in [the shared player](../../../stations/shared/voice.ts). Keep the WAV intermediates and engine outside the game.
5. Check the actual mix in the Explorer and standalone Shinjuku app. Confirm that PA lines do not overlap, arrivals match the destination, and muting or leaving stops pending as well as playing voices.

## Future lines

Add or change scripts, readings, speaker IDs, speeds and assets in `manifest.json`, keep `render.test.mjs` aligned with the approved recipe, run the tests, and render into a new directory. The manifest remains the single source for the render set.
