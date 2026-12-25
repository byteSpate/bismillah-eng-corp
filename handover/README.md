# Handover: videos and user manuals

For the client, in Bangla. Every name, phone number and amount in them is a sample.

| App | Video | User manual |
|---|---|---|
| Inventory | [Inventory-video.mp4](Inventory-video.mp4) | [Inventory-user-manual.pdf](Inventory-user-manual.pdf) |
| Engineering | [Engineering-video.mp4](Engineering-video.mp4) | [Engineering-user-manual.pdf](Engineering-user-manual.pdf) |

## Making them again

Run from the repo root after a screen changes. The Python steps need `edge-tts` and `imageio-ffmpeg`.

1. `python handover/source/narrate.py <app>`: only when a caption in `<app>.demo.ts` changed. It sends the caption text to Microsoft's voice service; the company name is left out.
2. `sh handover/source/record.sh <app>`: films the app and takes the manual's pictures.
3. `python handover/source/join-voice.py <app>`: puts the voice on the film.
4. `node handover/source/build-manuals.mjs`: builds both manuals. Their text is in `manual-<app>.mjs`.

The raw recordings (`source/raw`, `source/*.webm`) are not committed.
