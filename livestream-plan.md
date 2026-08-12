# LiveStream Web — Local Setup Plan

## Top-Level Overview

Build a fully local live streaming platform with the following capabilities:

- **Ingest**: Accept an RTMP stream pushed from OBS (or any RTMP client) at `rtmp://localhost:1935/live` with stream key `abc123`.
- **Live Playback**: View the live stream in a browser at `http://localhost:3000/live/abc123` using HLS delivered via hls.js.
- **Recording**: Automatically save every completed stream as an MP4 file (named `{streamKey}_{timestamp}.mp4`) in a local `./recordings/` folder.
- **Past Streams**: Browse and play back all recordings at `http://localhost:3000/recordings`.

**Stack**: node-media-server (RTMP + HLS), Express (static file + API server on port 4000), Next.js (React frontend on port 3000), hls.js (in-browser HLS player), ffmpeg (MP4 conversion on stream end).

**No Docker. No auth. No database. Pure local dev.**

---

## Sub-Tasks

---

### Sub-Task 1 — Project Scaffolding

**Status**: [ ] pending

**Intent**  
Set up the monorepo folder structure and install all dependencies so every subsequent sub-task has a working foundation to build on.

**Expected Outcomes**
- Root folder contains two sub-projects: `server/` and `client/`
- `server/` is an initialized Node.js project with `node-media-server`, `express`, and `cors` installed
- `client/` is an initialized Next.js project with `hls.js` installed
- A root-level `package.json` with `dev` script that starts both server and client concurrently
- `./recordings/` directory exists (git-tracked via `.gitkeep`)
- A root `.gitignore` covering `node_modules`, `/tmp/hls`, and raw `.ts` segment files

**Todo List**
1. Create root `package.json` with a `dev` script using `concurrently` to start both `server` and `client`
2. Create `server/` folder, initialize `package.json`, install `node-media-server`, `express`, `cors`
3. Scaffold `client/` as a Next.js app (App Router), install `hls.js`
4. Create `recordings/` folder with a `.gitkeep` file
5. Add `.gitignore` at root

**Relevant Context**
- node-media-server docs: https://github.com/illuspas/Node-Media-Server
- Next.js App Router scaffold: `npx create-next-app@latest`

---

### Sub-Task 2 — RTMP Ingest + HLS Output (node-media-server)

**Status**: [ ] pending

**Intent**  
Configure node-media-server to accept RTMP streams on port 1935 and produce HLS segments (`.m3u8` + `.ts` files) in `/tmp/hls/{streamKey}/` so the live player can consume them.

**Expected Outcomes**
- `server/media-server.js` starts node-media-server on port 1935 (RTMP) and port 8000 (HTTP for internal HLS)
- Pushing `rtmp://localhost:1935/live/abc123` from OBS causes HLS files to appear at `/tmp/hls/abc123/index.m3u8`
- node-media-server logs stream connect/disconnect events to the console

**Todo List**
1. Create `server/media-server.js` with node-media-server config:
   - RTMP port 1935, chunk size 60000
   - HTTP port 8000, allow origin `*`
   - `trans` config pointing `ffmpeg` at the system binary, output path `/tmp/hls/{streamName}`, HLS flags
2. Export the NMS instance so it can be wired to recording hooks in Sub-Task 3
3. Add `start:media` script to `server/package.json`

**Relevant Context**
- node-media-server `NodeMediaServer` config shape — `rtmp`, `http`, `trans` keys
- ffmpeg must be installed on the host machine (`brew install ffmpeg` on macOS)
- HLS output path pattern: `/tmp/hls/${streamName}/index.m3u8`

---

### Sub-Task 3 — MP4 Recording on Stream End

**Status**: [ ] pending

**Intent**  
When a stream ends, automatically convert the HLS segments to a single MP4 file saved in `./recordings/` with a filename of `{streamKey}_{ISO-timestamp}.mp4`.

**Expected Outcomes**
- After OBS stops streaming, a new `.mp4` file appears in `server/../recordings/`
- Filename format: `abc123_2024-01-15T10-30-00.mp4`
- The conversion is triggered by node-media-server's `postPublish` or `donePublish` hook
- HLS segments are consumed by ffmpeg to produce the MP4 (`ffmpeg -i /tmp/hls/{key}/index.m3u8 -c copy recordings/{file}.mp4`)

**Todo List**
1. In `server/media-server.js`, register a `donePublish` event listener on the NMS instance
2. Inside the handler, build the ffmpeg command: read from `/tmp/hls/{streamName}/index.m3u8`, write to `./recordings/{streamName}_{timestamp}.mp4`
3. Execute the ffmpeg command using Node's `child_process.execFile` (non-blocking)
4. Log success/failure of the recording to the console

**Relevant Context**
- node-media-server event: `nms.on('donePublish', (id, StreamPath, args) => {...})`
- Stream key is extracted from `StreamPath` (format: `/live/{streamKey}`)
- Timestamp format for filename: replace colons with dashes in ISO string to keep it filesystem-safe
- Use `path.resolve(__dirname, '../recordings')` for the output directory

---

### Sub-Task 4 — Express API Server (HLS static files + recordings API)

**Status**: [ ] pending

**Intent**  
Run an Express server on port 4000 that (a) serves HLS segment files from `/tmp/hls/` as static assets so the browser player can fetch them, and (b) exposes a `GET /api/recordings` endpoint that lists all MP4 files in `./recordings/`.

**Expected Outcomes**
- `GET http://localhost:4000/hls/abc123/index.m3u8` returns the HLS manifest
- `GET http://localhost:4000/api/recordings` returns a JSON array of recording objects: `[{ name, url, streamKey, createdAt }]`
- `GET http://localhost:4000/recordings/abc123_2024-01-15T10-30.mp4` streams the MP4 file
- CORS headers allow requests from `http://localhost:3000`

**Todo List**
1. Create `server/api-server.js` with Express
2. Mount `express.static('/tmp/hls')` at `/hls`
3. Mount `express.static('./recordings')` at `/recordings`
4. Add `GET /api/recordings` route: read `./recordings/` directory, filter `.mp4` files, map to `{ name, url, streamKey, createdAt }` objects, return JSON
5. Add `cors({ origin: 'http://localhost:3000' })` middleware
6. Start server on port 4000
7. Add `start:api` script to `server/package.json`

**Relevant Context**
- `streamKey` is derived by splitting filename on `_` and taking the first part
- `createdAt` can be derived from `fs.statSync(filePath).mtime`
- `url` should be `http://localhost:4000/recordings/{filename}`

---

### Sub-Task 5 — Next.js Live Stream Page `/live/[streamKey]`

**Status**: [ ] pending

**Intent**  
Create a Next.js dynamic page at `/live/[streamKey]` that renders an HLS video player using `hls.js`, pointed at `http://localhost:4000/hls/{streamKey}/index.m3u8`.

**Expected Outcomes**
- Navigating to `http://localhost:3000/live/abc123` shows a video player
- The player auto-connects to the HLS stream and plays live video when a stream is active
- If no stream is active, the player shows a loading/waiting state (no crash)
- The page displays the stream key being watched

**Todo List**
1. Create `client/app/live/[streamKey]/page.tsx` as a client component (`'use client'`)
2. On mount (`useEffect`), instantiate `Hls` from `hls.js`, point it at `http://localhost:4000/hls/{streamKey}/index.m3u8`
3. Attach the Hls instance to a `<video>` element ref and call `hls.startLoad()` + `video.play()`
4. Handle `Hls.isSupported()` — fall back to native `video.src` for Safari
5. Destroy the Hls instance on component unmount
6. Add basic UI: page title showing "Live: {streamKey}", the `<video>` element styled full-width

**Relevant Context**
- hls.js usage pattern: `new Hls()` → `hls.loadSource(url)` → `hls.attachMedia(videoEl)`
- Use `useRef` for the video element, `useEffect` for lifecycle
- The page is a dynamic route — `streamKey` comes from `params.streamKey`

---

### Sub-Task 6 — Next.js Recordings Page `/recordings`

**Status**: [ ] pending

**Intent**  
Create a Next.js page at `/recordings` that fetches the list of past recordings from `GET /api/recordings` and displays them as a grid/list where each item can be played back in-browser.

**Expected Outcomes**
- Navigating to `http://localhost:3000/recordings` shows a list of all saved MP4 recordings
- Each recording shows its stream key and creation date
- Clicking a recording plays it in a `<video>` element on the same page (or inline)
- If there are no recordings yet, a friendly empty state message is shown

**Todo List**
1. Create `client/app/recordings/page.tsx` as a client component (`'use client'`)
2. On mount, fetch `http://localhost:4000/api/recordings` and store results in state
3. Render a list/grid of recording cards — each shows: stream key, formatted date, a `<video>` tag with `src` pointing to the recording URL
4. Add an empty state message: "No recordings yet. Start a live stream to see recordings here."
5. Add a nav link from the home page (or a shared navbar) to `/recordings` and `/live/abc123`

**Relevant Context**
- Recording object shape from API: `{ name, url, streamKey, createdAt }`
- `url` is a direct MP4 link — native `<video src={url} controls />` works without hls.js

---

### Sub-Task 7 — Root Dev Script + README

**Status**: [ ] pending

**Intent**  
Wire everything together with a single `npm run dev` command at the root and write a README so any developer can get the project running in under 5 minutes.

**Expected Outcomes**
- Running `npm run dev` at the project root starts node-media-server, Express API server, and Next.js dev server concurrently
- `README.md` at the root explains: prerequisites, install steps, how to start, how to stream from OBS, and the URLs to visit

**Todo List**
1. Install `concurrently` at root level
2. Update root `package.json` `dev` script to run all three processes: `media-server`, `api-server`, `next dev`
3. Write `README.md` covering:
   - Prerequisites: Node.js 18+, ffmpeg
   - Install: `npm install` at root, `server/`, and `client/`
   - Start: `npm run dev`
   - OBS settings: Server = `rtmp://localhost:1935/live`, Stream Key = `abc123`
   - URLs: live player, recordings page

**Relevant Context**
- concurrently command pattern: `concurrently \"npm run start:media --prefix server\" \"npm run start:api --prefix server\" \"npm run dev --prefix client\"`
