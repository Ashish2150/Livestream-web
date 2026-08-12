# LiveStream Web

A fully local live streaming platform. Broadcast from your browser (webcam or screen) or push via OBS/RTMP — viewers watch live, and every session is saved as a playable recording.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Install](#2-install)
3. [Start the Platform](#3-start-the-platform)
4. [How to Go Live (Browser Broadcast)](#4-how-to-go-live-browser-broadcast)
5. [How to Watch a Live Stream](#5-how-to-watch-a-live-stream)
6. [How to View Past Recordings](#6-how-to-view-past-recordings)
7. [Streaming from OBS (RTMP)](#7-streaming-from-obs-rtmp)
8. [Custom ffmpeg Path](#8-custom-ffmpeg-path)
9. [Project Structure](#9-project-structure)
10. [Architecture](#10-architecture)

---

## 1. Prerequisites

| Requirement | Version | Install |
|---|---|---|
| **Node.js** | 18+ | https://nodejs.org |
| **ffmpeg** | any recent | `brew install ffmpeg` (macOS) / `sudo apt install ffmpeg` (Linux) |

Verify both are available:

```bash
node -v
ffmpeg -version
```

---

## 2. Install

Run once from the project root — installs dependencies for all three packages:

```bash
npm run install:all
```

<details>
<summary>Manual install (if the above fails)</summary>

```bash
npm install                    # root — installs concurrently
npm install --prefix server    # node-media-server, express, cors
npm install --prefix client    # Next.js, hls.js
```

</details>

---

## 3. Start the Platform

```bash
npm run dev
```

This starts **three processes** at once:

| Process | Port | What it does |
|---|---|---|
| node-media-server | 1935 (RTMP), 8000 (HLS) | Accepts OBS/RTMP streams, outputs HLS segments |
| Express API server | 4000 | Serves HLS files, recordings, and stream status |
| Next.js frontend | 3000 | The browser UI |

Open **http://localhost:3000** — you should see the home page.

> Keep this terminal open while using the platform.

---

## 4. How to Go Live (Browser Broadcast)

No OBS needed — broadcast directly from your browser using your webcam or screen.

**Step 1 — Open the broadcaster URL**

```
http://localhost:3000/live/abc123?broadcast=1
```

Replace `abc123` with any stream key you want (e.g. `mystream`, `demo`, `test`).

**Step 2 — Choose your source**

| Button | What it captures |
|---|---|
| 📷 Webcam | Your camera and microphone |
| 🖥 Screen | Your entire screen or a specific window |

**Step 3 — Click ▶ Start Broadcast**

- Browser will ask for camera/microphone/screen permission — allow it
- Your live preview appears in the player
- The **Viewer URL** box below shows the link to share with viewers

**Step 4 — Share the viewer link**

Copy the URL from the **👁 Viewer URL** box:

```
http://localhost:3000/live/abc123
```

Anyone opening that URL will see your live stream in real time.

**Step 5 — Stop the broadcast**

Click **■ Stop Broadcast**. The page will show "⏳ Saving recording…" while it uploads the full recording to the server and remuxes it with ffmpeg. Once done it shows "✅ Broadcast ended — recording saved".

> The recording will appear on the [Recordings page](#6-how-to-view-past-recordings) immediately after saving.

---

## 5. How to Watch a Live Stream

**Viewer URL format:**

```
http://localhost:3000/live/{streamKey}
```

**Example:**

```
http://localhost:3000/live/abc123
```

**What the viewer page does:**

- Polls every 1.5 seconds until a broadcast starts
- Shows **⏳ Waiting for broadcast to start…** until the broadcaster goes live
- Switches to **⏳ Connecting to stream…** once detected
- Plays the stream automatically when enough data arrives
- Shows **📴 Stream has ended** when the broadcaster stops

> You can open the viewer page *before* the broadcast starts — it will wait and connect automatically.

---

## 6. How to View Past Recordings

**Step 1 — Open the Recordings page**

```
http://localhost:3000/recordings
```

Or click **🎬 Recordings** in the top navigation bar.

**Step 2 — Browse your recordings**

Each recording card shows:
- Stream key (e.g. `abc123`)
- Filename with timestamp
- Date and time recorded
- File size

**Step 3 — Play a recording**

Click **▶ Play Recording** on any card. The video player expands inline — no page navigation needed. Click **✕ Close** to collapse it.

**Recording files are stored at:**

```
./recordings/{streamKey}_{timestamp}.webm
```

Example: `recordings/abc123_2026-08-12T18-30-00.webm`

> Recordings are proper seekable WebM files remuxed by ffmpeg — you can seek, pause, and replay them freely.

---

## 7. Streaming from OBS (RTMP)

You can also stream from OBS or any RTMP client instead of using the browser broadcaster.

**Step 1 — Configure OBS**

1. Open OBS → **Settings** → **Stream**
2. Set **Service** to `Custom...`
3. Set **Server** to:
   ```
   rtmp://localhost:1935/live
   ```
4. Set **Stream Key** to your chosen key (e.g. `abc123`)
5. Click **OK** then **Start Streaming**

**Step 2 — Watch the stream**

```
http://localhost:3000/live/abc123
```

Replace `abc123` with whatever stream key you set in OBS.

**Step 3 — Stop streaming**

Click **Stop Streaming** in OBS. The server will automatically convert the HLS segments to an MP4 file saved in `./recordings/`.

---

## 8. Custom ffmpeg Path

If ffmpeg is not at the default `/opt/homebrew/bin/ffmpeg`, set the `FFMPEG_PATH` environment variable:

```bash
FFMPEG_PATH=/usr/local/bin/ffmpeg npm run dev
```

Find your ffmpeg path with:

```bash
which ffmpeg
```

---

## 9. Project Structure

```
LiveStream-web/
├── package.json              ← root dev script (concurrently)
├── README.md
├── recordings/               ← saved .webm recordings appear here
│
├── server/
│   ├── index.js              ← entry point: starts NMS + recorder
│   ├── media-server.js       ← node-media-server config (RTMP :1935, HLS)
│   ├── recorder.js           ← RTMP donePublish hook → ffmpeg → MP4
│   ├── api-server.js         ← Express :4000
│   │                            /api/stream/:key/active  — live status
│   │                            /api/stream/:key/init    — WebM init segment
│   │                            /api/stream/:key/chunk   — live chunks
│   │                            /api/stream/:key/save    — full blob + ffmpeg remux
│   │                            /api/stream/:key/events  — SSE for viewers
│   │                            /api/stream/:key/end     — end signal
│   │                            /api/recordings          — list recordings
│   │                            /recordings/*            — serve recording files
│   │                            /hls/*                   — serve HLS segments
│   └── package.json
│
└── client/
    └── app/
        ├── layout.tsx              ← navbar + global styles
        ├── page.tsx                ← home page (OBS setup + quick links)
        ├── live/[streamKey]/
        │   └── page.tsx            ← broadcaster view + viewer view
        └── recordings/
            └── page.tsx            ← recordings list + inline playback
```

---

## 10. Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Browser (Broadcaster)                                      │
│  /live/abc123?broadcast=1                                   │
│  MediaRecorder → chunks every 2s                            │
└───────────────┬─────────────────────┬───────────────────────┘
                │ POST /init          │ POST /save (full blob on stop)
                │ POST /chunk         │
                ▼                     ▼
┌─────────────────────────────────────────────────────────────┐
│  Express API Server  :4000                                  │
│  /tmp/browser-streams/{key}.webm  (live chunks)             │
│  recordings/{key}_{ts}.webm       (remuxed by ffmpeg)       │
│  SSE → notifies viewers of new chunks                       │
└───────────────┬─────────────────────────────────────────────┘
                │ SSE events + range requests
                ▼
┌─────────────────────────────────────────────────────────────┐
│  Browser (Viewer)                                           │
│  /live/abc123                                               │
│  MediaSource + SourceBuffer → live playback                 │
└─────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────┐
│  OBS / RTMP Client                                          │
│  rtmp://localhost:1935/live  key: abc123                    │
└───────────────┬─────────────────────────────────────────────┘
                │ RTMP
                ▼
┌─────────────────────────────────────────────────────────────┐
│  node-media-server  :1935                                   │
│  → ffmpeg → HLS segments → /tmp/hls/live/abc123/            │
│  → on stream end → ffmpeg → recordings/{key}_{ts}.mp4       │
└───────────────┬─────────────────────────────────────────────┘
                │ HLS served via Express :4000/hls/
                ▼
┌─────────────────────────────────────────────────────────────┐
│  Browser (Viewer)                                           │
│  /live/abc123                                               │
│  hls.js → live HLS playback                                 │
└─────────────────────────────────────────────────────────────┘
```
