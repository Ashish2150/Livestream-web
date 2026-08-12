const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const RECORDINGS_DIR = path.resolve(__dirname, '../recordings');
const FFMPEG = process.env.FFMPEG_PATH || '/opt/homebrew/bin/ffmpeg';

function registerRecorder(nms) {
  nms.on('donePublish', (id, StreamPath) => {
    // StreamPath format: /live/{streamKey}
    const parts = StreamPath.split('/');
    const streamKey = parts[parts.length - 1];

    const timestamp = new Date()
      .toISOString()
      .replace(/:/g, '-')
      .replace(/\..+/, '');

    const hlsInput = `/tmp/hls/live/${streamKey}/index.m3u8`;
    const outputFile = path.join(RECORDINGS_DIR, `${streamKey}_${timestamp}.mp4`);

    // Small delay to ensure ffmpeg has flushed last segments before we read
    setTimeout(() => {
      if (!fs.existsSync(hlsInput)) {
        console.warn(`[Recorder] HLS manifest not found: ${hlsInput} — skipping recording`);
        return;
      }

      console.log(`[Recorder] Converting stream "${streamKey}" -> ${outputFile}`);

      execFile(
        FFMPEG,
        ['-i', hlsInput, '-c', 'copy', '-movflags', '+faststart', outputFile],
        (err, stdout, stderr) => {
          if (err) {
            console.error(`[Recorder] ffmpeg error for "${streamKey}":`, err.message);
            return;
          }
          console.log(`[Recorder] Saved recording: ${outputFile}`);
        }
      );
    }, 3000);
  });
}

module.exports = { registerRecorder };
