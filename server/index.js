const nms = require('./media-server');
const { registerRecorder } = require('./recorder');

registerRecorder(nms);

nms.run();

console.log('[MediaServer] RTMP server listening on rtmp://localhost:1935/live');
console.log('[MediaServer] HLS available at http://localhost:8000/live/{streamKey}/index.m3u8');
