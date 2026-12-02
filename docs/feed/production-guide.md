# Production guide

## Canonical material and style

Probe is a German-learning PWA for singers (secure A2 context), set in a German opera house. The scenario plan is issue #60; rehearsal material is #62. The broader tracks are Vorsingen, Ankommen, Probe, Bühne, Vorstellung, Technik, Alltag and Kantine.

Read `docs/characters/<characterId>.md` for personality, role, visual identity and the JSON block under Voice assignment. Use `<characterId>-neutral.png` (and other pose references when useful). Preserve faces, clothes, skin tones, signature props and the flat block-colour drawing style. Nico and Alex use they/them.

The approved pilot is the visual baseline: chunky graphic characters, clear charcoal outlines, warm illustrated theatre environments, readable faces, restrained physical acting. Use context-appropriate environments for the other formats; do not put every post on the same stage.

Voice snapshot from the sheets used in the pilot:

| Character | ID | Exact GCP voice |
| --- | --- | --- |
| Ben | `ben` | `de-DE-Chirp3-HD-Algenib` |
| Mira | `mira` | `de-DE-Chirp3-HD-Aoede` |
| Alex | `alex` | `de-DE-Chirp3-HD-Iapetus` |
| Nico | `nico` | `de-DE-Chirp3-HD-Puck` |
| Karl | `karl` | `de-DE-Chirp3-HD-Algieba` |
| Ines | `ines` | `de-DE-Chirp3-HD-Erinome` |
| Toni | `toni` | `de-DE-Chirp3-HD-Leda` |
| Frau Klose | `frau-klose` | `de-DE-Chirp3-HD-Gacrux` |
| Herr Berger | `herr-berger` | `de-DE-Chirp3-HD-Achird` |
| Maestra Vera | `maestra-vera` | `de-DE-Chirp3-HD-Kore` |

All are de-DE. The sheets, not this snapshot, are the source of truth. Resolve every spoken turn by character ID; fail on missing/invalid assignments. Never silently substitute a voice.

## Working audio route

GitHub does not return stored secret values. **Do not extract, print, download or send GCP_TTS_KEY to Runway.** Run the existing Google authentication/synthesis code inside GitHub Actions and export only audio plus metadata.

Relevant existing code:
- `src/tts/google.ts`: authHeaders and synthesize. Handles the existing service-account JSON/API-key secret without exposing it.
- `src/tts/cast.ts`: loadCast; reads and validates the canonical sheets.
- `src/tts/cli.ts`: existing encodeMp3 helper.
- `scripts/feed-pilot-audio.mjs`: working pilot-specific generator. --plan validates speaker/voice mappings without authenticating. --raw emits the three Google LINEAR16 WAVs and manifest.
- `.github/workflows/feed-pilot-audio.yml`: branch-scoped push workflow, using the existing secret only in its generation step.
- Successful pilot run: https://github.com/tomnewport/probe/actions/runs/46783966242

The pilot script is deliberately specific to post 1; do not blindly rerun it expecting another post. For a new batch, add a manifest-driven raw-audio generator/workflow that reads the authored post data and explicit post numbers. Keep output paths distinct. Generate only the requested dialogue, not every course clip. Reuse unchanged output when possible.

Plain text at the assigned voice’s native pace/pitch was used. Do not add SSML or voice replacements casually. Synthesize each character turn separately. Concatenate the PCM WAVs, leaving approximately 0.35 s at the beginning, 0.30 s between turns and 0.65 s at the end. Measure the actual durations; use them to choose the video length and provide explicit speaker timings.

An early attempt stalled during apt/ffmpeg installation in Actions. The successful route removed that installation: emit raw WAVs in Actions and assemble/encode with ffmpeg locally. Both voices in the pilot have compatible mono 24 kHz, 16-bit PCM output; validate formats before concatenating. Local sound finishing uses the project convention loudnorm=I=-16:TP=-2:LRA=11.

## Working Runway route

Use the connected Runway app tools. Check whoami for current access, models, deprecations and balance before a batch. User authorization is to retain the approved pilot settings, within existing credits.

Pilot settings:
- Reference composition: nano-banana-pro, one 1K image, 1:1, PNG; observed cost 20 credits.
- Animation: seedance-2.5, 720p, **1:1**, 11 seconds for the 10.4-second pilot dialogue, generated audio enabled; observed cost 30 credits per output second.
- The pilot cost 350 credits total. Other clips need lengths based on their actual dialogue, not a blanket 11 seconds. Never truncate speech to fit.
- The pilot output was 960 × 960. 720p is the model setting, not a claim that the square file is 720 × 720.
- Do not silently switch model/resolution to stretch the balance. The user chose to keep settings and make as many as the balance covers.

First compose one scene image from the canonical cast images; inspect it, then animate it. Use clear two-shots for conversations and readable faces. Only the current speaker articulates their line; listening reactions are silent. The new learning videos intentionally allow moving mouths. Preserve props and staging; finish instruction scenes before the requested action when carrying it out would disclose the answer.

The successful generation call used:
- referenceImages: the composed image by taskId, plus tagged canonical character image URLs;
- referenceAudio: a publicly readable, pinned GitHub URL for the assembled MP3 and its durationSeconds;
- a prompt with exact words, character identities/screen positions, per-turn times, camera/acting guidance and no extra speech or music.

Public raw GitHub image/audio URLs were accepted and imported by the tool. Generated local files are not ChatGPT user attachments; do not assume the upload tool can read an arbitrary local path. Publishing the intended media to this approved public repo and passing a pinned HTTPS URL worked.

Save exact successful argument objects in the post’s prompts.json, without signed URL tokens. Reuse existing tasks through taskId. Do not regenerate a pending task because a chat ended.

## Finish with the original voices

Treat reference audio as conditioning, not a promise that the generated soundtrack is bit-identical. The delivered pilot explicitly remuxes the original GCP voice recording onto the rendered video, with silence padded to the video duration. This guarantees the assigned source voices are retained.

Inspect speaker turns and timing first. Loudness-normalize the assembled original recording, then map source video plus that audio into the final MP4. Use AAC mono, 24 kHz, 96 kb/s. H.264/yuv420p and faststart work for playback. The pilot was subsequently encoded at CRF 20 / preset slow: about 1.03 MB at 960 × 960, visually matching the approved render and practical for the feed. Keep the source Runway task so the original can be recovered.

Use ffprobe to confirm square dimensions, duration, video/audio codecs and a real audio stream. Sample frames at each speaker turn and check the complete playback when available. Do not declare native-speaker review or precise phoneme-level lip-sync validation if it has not happened.

## Persistence and compact chats

The user specifically requested immediate pushes to PR #130. Put each finished MP4 at its post path, update production.json and batch-status.json, and push in the same small commit. Record any in-flight image/video tasks before starting the next stage. Keep the approved pilot available.

Prefer tool calls that store full responses privately and print only IDs, status, paths and small validation summaries. Do not dump full registries, base64 media, repeated prompts, whole repository trees or massive hydrated search results into the chat. This session’s early large tool output was avoidable.

For GitHub binary writes, create_blob with encoding base64 worked. Read the local binary in chunks divisible by three when joining base64 strings, validate length and compare the returned blob SHA with git’s blob SHA-1. Then create a tree from the observed branch tree, create a commit, and update the branch ref with expected_sha. Keep writes sequential; do not overwrite concurrent progress. No force push is needed.

Useful connector routes:
- GET /repos/tomnewport/probe/actions/runs?branch=art%2Ffeed-pilot-01&per_page=5 worked.
- GET /repos/tomnewport/probe/commits?sha=art%2Ffeed-pilot-01&per_page=1 worked for the tip of the slash-named branch.
- An encoded branch name in the /branches/<name> fetch path was rejected by the connector. Use the commits query or an observed ref instead.
- The local gh CLI was unauthenticated, and the browser was signed out. Existing GitHub connector writes, branch pushes, Actions execution and artifact reads worked; no additional GitHub login was required.
- The connector did not expose a direct workflow-dispatch write. The branch-scoped push workflow solved this without extracting credentials.
- Live job logs were not downloadable before the job finished. Use step status while running.
- The video took roughly eight minutes and stayed at the reported 98% for several minutes. A pending task is not a reason to resubmit and pay again. Poll only when needed for the requested finished result, with roughly 60 seconds between checks.

Current files in a fresh chat should be read from the PR branch until merged. Do not rely on another chat’s scratch files or access another conversation’s Library.

## Current batch tooling (added after the pilot)

- `scripts/feed-batch-audio.mjs` validates requested post numbers and canonical voices, reuses unchanged raw clips by a text/voice hash, and generates raw WAVs only. `--posts 2-20 --plan` is free of synthesis calls.
- `.github/workflows/feed-batch-audio.yml` runs that generator on the pilot branch without installing ffmpeg. Successful full-batch audio run: https://github.com/tomnewport/probe/actions/runs/46787189822 . All posts 2–20 have their raw WAVs and manifests committed.
- `scripts/assemble-feed-batch.py --ref <observed-commit-sha> --output <local-dir> --posts 2-20` downloads the saved raw audio, checks the exact script/voice mapping and WAV formats, and creates the joined master, normalized master, MP3 and timing.json locally. Run it from the repository root. It requires ffmpeg and Python; it does not need the GCP credential.
- `scripts/finish-feed-video.py --number N --root <local-dir> --sources <private-source-url-map.json>` downloads the retrieved render and exports the final H.264/AAC square video using the original normalized GCP master. The source map is a transient JSON object keyed by post number, containing fresh signed media URLs; do not commit it. It requires Pillow for its inspection contact sheet. Exported checks include the Git blob SHA.
- `docs/feed/audio-plan.json` contains measured dialogue lengths and estimated unchanged-setting costs. The selected new posts are 2, 3, 4, 6, 7, 10, 12, 14 and 20. This maximizes completed count within 3,153 credits; the planned spend is 3,120, leaving 33. The ten other posts keep their raw audio ready for a future budget.
- Check spoken initialisms and vowel names during user playback (for example BO in post 15 and u in post 5); the scripts are spoken dialogue, not singing.

## Final session checkpoint

All ten published videos are 960 × 960 H.264/AAC files with their original assigned-voice GCP recordings. Nine new candidates passed format checks and sampled visual review; they await user playback review. The user approved the pilot’s rendered look. The nine-clip batch spent 3,120 credits and left 33, exactly matching the measured-duration plan. No paid render remains pending. The repository’s media-manifest.json is the compact index of actual committed MP4s; posts-001-020.json includes the entire authored queue. The other ten posts retain raw audio and need only scene/video generation plus local finishing when a future budget is authorized.
