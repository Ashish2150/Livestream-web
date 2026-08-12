const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 4000;

const RECORDINGS_DIR = path.resolve(__dirname, '../recordings');
const HLS_DIR = '/tmp/hls';
const BROWSER_STREAMS_DIR = '/tmp/browser-streams';

// SSE clients map: streamKey -> Set of response objects
const sseClients = new Map();

// Active browser streams registry: streamKey -> { mimeType }
const activeStreams = new Map();

// Ensure browser streams dir exists
fs.mkdirSync(BROWSER_STREAMS_DIR, { recursive: true });

// CORS must be before all routes including express.static
app.use(cors({ origin: 'http://localhost:3000', methods: ['GET', 'POST', 'HEAD', 'OPTIONS'] }));
// express.raw with a function bypasses type-is entirely — needed because
// MediaRecorder sends Content-Type: video/webm;codecs=vp9,opus which type-is
// rejects when matching 'video/*' or even '*/*' due to the codec parameter.
app.use(express.raw({ type: () => true, limit: '10mb' }));

// ---------------------------------------------------------------------------
// Browser broadcast endpoints
// ---------------------------------------------------------------------------

// GET /api/stream/:key/active — viewer polls this to know if browser broadcast is live
app.get('/api/stream/:key/active', (req, res) => {
  const info = activeStreams.get(req.params.key);
  res.json({ active: !!info, mimeType: info?.mimeType || null });
});

// POST /api/stream/:key/init — broadcaster sends the first chunk (WebM init segment)
app.post('/api/stream/:key/init', (req, res) => {
  const { key } = req.params;
  const mimeType = req.headers['x-mime-type'] || 'video/webm';

  if (!req.body || req.body.length === 0) {
    console.error(`[Stream] /init for "${key}" — body empty, check express.raw middleware`);
    return res.status(400).json({ error: 'Empty body' });
  }

  const initPath = path.join(BROWSER_STREAMS_DIR, `${key}.init.webm`);
  const dataPath = path.join(BROWSER_STREAMS_DIR, `${key}.webm`);

  fs.writeFileSync(initPath, req.body);
  fs.writeFileSync(dataPath, req.body);

  activeStreams.set(key, { mimeType });
  console.log(`[Stream] Init received for "${key}" (${req.body.length} bytes, mime: ${mimeType})`);

  res.sendStatus(200);
});

// POST /api/stream/:key/chunk — broadcaster uploads subsequent binary webm chunks
app.post('/api/stream/:key/chunk', (req, res) => {
  const { key } = req.params;
  const dataPath = path.join(BROWSER_STREAMS_DIR, `${key}.webm`);

  if (!req.body || req.body.length === 0) {
    return res.status(400).json({ error: 'Empty body' });
  }

  // Append chunk to the accumulating webm file
  fs.appendFileSync(dataPath, req.body);

  // Notify all SSE viewers for this stream
  const clients = sseClients.get(key);
  if (clients) {
    for (const client of clients) {
      client.write(`data: chunk\n\n`);
    }
  }

  res.sendStatus(200);
});

// GET /api/stream/:key/init — viewer fetches init segment to prime SourceBuffer
app.get('/api/stream/:key/init', (req, res) => {
  const { key } = req.params;
  const initPath = path.join(BROWSER_STREAMS_DIR, `${key}.init.webm`);

  if (!fs.existsSync(initPath)) {
    return res.status(404).end();
  }
  res.setHeader('Content-Type', 'video/webm');
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
  fs.createReadStream(initPath).pipe(res);
});

// GET /api/stream/:key/chunks — serve the accumulated webm for range requests
app.get('/api/stream/:key/chunks', (req, res) => {
  const { key } = req.params;
  const chunkPath = path.join(BROWSER_STREAMS_DIR, `${key}.webm`);

  if (!fs.existsSync(chunkPath)) {
    return res.status(404).json({ error: 'Stream not started' });
  }

  res.setHeader('Content-Type', 'video/webm');
  res.setHeader('Accept-Ranges', 'bytes');
  // Allow browser video engine to send Range header cross-origin without preflight
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');

  const stat = fs.statSync(chunkPath);
  const rangeHeader = req.headers.range;

  if (rangeHeader) {
    const [startStr, endStr] = rangeHeader.replace(/bytes=/, '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : stat.size - 1;
    const chunkSize = end - start + 1;

    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', chunkSize);
    res.status(206);
    fs.createReadStream(chunkPath, { start, end }).pipe(res);
  } else {
    res.setHeader('Content-Length', stat.size);
    fs.createReadStream(chunkPath).pipe(res);
  }
});

// GET /api/stream/:key/events — SSE channel for viewers
app.get('/api/stream/:key/events', (req, res) => {
  const { key } = req.params;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  if (!sseClients.has(key)) sseClients.set(key, new Set());
  sseClients.get(key).add(res);

  req.on('close', () => {
    sseClients.get(key)?.delete(res);
  });
});

// POST /api/stream/:key/save — receives the full recording blob, remuxes with ffmpeg to fix duration
app.post('/api/stream/:key/save', (req, res) => {
  const { key } = req.params;

  if (!req.body || req.body.length === 0) {
    return res.status(400).json({ error: 'Empty body' });
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/:/g, '-')
    .replace(/\..+/, '');

  const rawPath = path.join(BROWSER_STREAMS_DIR, `${key}_raw_${timestamp}.webm`);
  const destPath = path.join(RECORDINGS_DIR, `${key}_${timestamp}.webm`);

  fs.writeFileSync(rawPath, req.body);

  const ffmpeg = process.env.FFMPEG_PATH || '/opt/homebrew/bin/ffmpeg';

  // Remux: copy streams, write duration into WebM header so browsers can seek/play
  require('child_process').execFile(
    ffmpeg,
    ['-y', '-i', rawPath, '-c', 'copy', '-movflags', '+faststart', destPath],
    (err) => {
      fs.unlinkSync(rawPath); // clean up raw file regardless
      if (err) {
        console.error(`[Save] ffmpeg remux failed for "${key}":`, err.message);
        // Fall back: copy raw webm as-is so the recording isn't lost
        try { fs.copyFileSync(rawPath, destPath); } catch { /* ignore */ }
        return res.status(500).json({ error: 'remux failed, raw file saved' });
      }
      console.log(`[Save] Recording saved: ${destPath}`);
      res.json({ ok: true, file: path.basename(destPath) });
    }
  );
});

// POST /api/stream/:key/end — broadcaster signals stream end; save recording
app.post('/api/stream/:key/end', (req, res) => {
  const { key } = req.params;
  const dataPath = path.join(BROWSER_STREAMS_DIR, `${key}.webm`);
  const initPath = path.join(BROWSER_STREAMS_DIR, `${key}.init.webm`);

  if (!fs.existsSync(dataPath)) {
    return res.status(404).json({ error: 'No stream data found' });
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/:/g, '-')
    .replace(/\..+/, '');

  const destPath = path.join(RECORDINGS_DIR, `${key}_${timestamp}.webm`);
  fs.copyFileSync(dataPath, destPath);
  fs.unlinkSync(dataPath);
  if (fs.existsSync(initPath)) fs.unlinkSync(initPath);

  // Remove from active registry
  activeStreams.delete(key);

  // Notify viewers stream ended
  const clients = sseClients.get(key);
  if (clients) {
    for (const client of clients) {
      client.write(`data: end\n\n`);
    }
    sseClients.delete(key);
  }

  console.log(`[Browser Stream] Saved recording: ${destPath}`);
  res.json({ ok: true, file: path.basename(destPath) });
});

// ---------------------------------------------------------------------------
// HLS (RTMP) static files
// ---------------------------------------------------------------------------

// Serve HLS segments: GET /hls/live/{streamKey}/index.m3u8
app.use('/hls', express.static(HLS_DIR));

// Serve recorded files with CORS so cross-origin <video> can load them
app.use('/recordings', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  next();
}, express.static(RECORDINGS_DIR));

// List all recordings
app.get('/api/recordings', (req, res) => {
  if (!fs.existsSync(RECORDINGS_DIR)) {
    return res.json([]);
  }

  const files = fs.readdirSync(RECORDINGS_DIR).filter((f) => f.endsWith('.mp4') || f.endsWith('.webm'));

  const recordings = files.map((filename) => {
    const filePath = path.join(RECORDINGS_DIR, filename);
    const stat = fs.statSync(filePath);
    // filename: {streamKey}_{timestamp}.mp4
    const streamKey = filename.split('_')[0];
    return {
      name: filename,
      streamKey,
      url: `http://localhost:${PORT}/recordings/${filename}`,
      createdAt: stat.mtime.toISOString(),
      sizeBytes: stat.size,
    };
  });

  // Newest first
  recordings.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json(recordings);
});

app.listen(PORT, () => {
  console.log(`[API Server] Running at http://localhost:${PORT}`);
  console.log(`[API Server] HLS: http://localhost:${PORT}/hls/live/{streamKey}/index.m3u8`);
  console.log(`[API Server] Recordings: http://localhost:${PORT}/api/recordings`);
});
