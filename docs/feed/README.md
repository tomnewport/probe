# Probe square feed videos — start here

This is the handoff for [PR #130](https://github.com/tomnewport/probe/pull/130), branch `art/feed-pilot-01`. If the PR is unmerged, fetch these files with that exact branch ref: GitHub code search normally indexes main and will miss them.

## Latest checkpoint — 2 December 2026

**10 square MP4s are committed: the approved pilot plus 9 new review candidates. All generation tasks are finished.**

- Finished posts: 1, 2, 3, 4, 6, 7, 10, 12, 14, 20.
- Audio-ready, unrendered posts: 5, 8, 9, 11, 13, 15, 16, 17, 18, 19. Their raw WAVs and cast assignments are saved; use the assembly helper to recreate masters without another GCP call.
- The additional batch used **3120 Runway credits**, leaving **33**. No model/resolution changes or credit purchase were made.
- The remaining ten posts would cost approximately 3980 credits at the observed settings; check live availability/pricing and user budget before a future batch.
- Start with the review gallery below. Full definitions, prompts, source audio, timings, provenance and finishing scripts are included in this PR.

## Current brief

- The intended feed has 100 prerecorded posts. This batch is **20 total**, including the approved pilot; 19 more were requested.
- **Square 1:1** is the current requirement. It supersedes the earlier vertical-video idea.
- Use the existing illustrated Probe cast and their **exact assigned GCP voices**. Mouths may articulate dialogue. The held-mouth rules for silent reward animations do not apply to these learning clips.
- Most posts are conversations. Vary the format: solos to camera, show promotion, rehearsal/audition candids, warm-ups, backstage, audience interviews and cast goof-offs.
- German dialogue and German captions; short English comprehension questions and options. Each post has **two sequential questions**, testing specific details with plausible confusions. Both correct earn a like.
- A liked post moves into the liked feed. A wrong answer returns it to circulation after a delay. Do not reveal the correct answer. Exact timer/cooldown values are not yet specified.
- Captions and usernames belong to the feed metadata. Keep the tested details in the clip; avoid captions that give the answers away. The video itself has no baked social UI, subtitles or answer labels.
- The user approved the pilot’s look and asked for the remaining posts using the **same settings, as many as the existing credit balance covers**. The balance at batch start was 3,153 Runway credits. Check current balance before further spending. No credit purchase was authorized.
- The user explicitly permitted use of the existing GCP secret **inside Actions** and pushing videos/docs to the public GitHub repository. Push each completed asset and its state promptly so a chat interruption does not lose work.

## Read next

1. [Batch state](batch-status.json): completed posts, in-flight task IDs and budget.
2. [The 20 authored posts](posts-001-020.json): captions, cast dialogue, scene ideas, both questions and authoring answer keys.
3. [Production guide](production-guide.md): the working GCP → Runway → final audio workflow and practical pitfalls.
4. [Pilot](pilot-01/README.md): playable finished file, exact timing, references and acceptance.
5. [Cast registry snapshot](cast-registry.json): useful lookup; the canonical sources remain the character sheets.

The feed UI and its liking/requeue logic have not been implemented by this media work.

## Fresh-chat prompt

> Continue the Probe square-video batch in https://github.com/tomnewport/probe/pull/130. Read docs/feed/README.md, docs/feed/batch-status.json and docs/feed/production-guide.md using ref art/feed-pilot-01 if the PR is unmerged. There are 20 total posts; the pilot is approved. Use the existing character artwork and assigned GCP voices, retain the pilot’s settings, and generate as many of the queued posts as the current Runway balance covers. I authorize using GCP_TTS_KEY inside GitHub Actions and pushing each completed video and updated handoff state to this public-repo PR. Check recorded task IDs before generating anything again. Finish or recover in-flight work first. Keep chat output concise; save detailed prompts, results and learning in the repository.

## State discipline

A successful render is a candidate, not automatic user approval. Keep generation, technical checks, visual review and user acceptance separate. Record task IDs immediately after submission, then push finished files as soon as practical. Store stable task IDs and pinned public source URLs, not expiring signed Runway URLs. At the end of a chat, update the batch state and its next action before writing a short reply.

## Review gallery

| Post | Account | Video | Status |
| --- | --- | --- | --- |
| 01 | @nico | [MP4](pilot-01/video.mp4) | User approved |
| 02 | @mira | [MP4](posts/02/video.mp4) | Ready for review |
| 03 | @alex | [MP4](posts/03/video.mp4) | Ready for review |
| 04 | @maestra_vera | [MP4](posts/04/video.mp4) | Ready for review |
| 06 | @theater | [MP4](posts/06/video.mp4) | Ready for review |
| 07 | @alex | [MP4](posts/07/video.mp4) | Ready for review |
| 10 | @ben | [MP4](posts/10/video.mp4) | Ready for review |
| 12 | @nico | [MP4](posts/12/video.mp4) | Ready for review |
| 14 | @ben | [MP4](posts/14/video.mp4) | Ready for review |
| 20 | @maestra_vera | [MP4](posts/20/video.mp4) | Ready for review |

[Ready-media manifest](media-manifest.json) · [Measured audio/cost plan](audio-plan.json) · [Live state](batch-status.json)
