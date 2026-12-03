/**
 * VideoRecorder:
 * Captures the Effects Canvas + AudioEngine MediaStream into a downloadable video.
 * Includes codec fallback and chunk recovery so the preview/download modal always opens.
 */
export class VideoRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.startedAt = 0;
    this.mimeType = 'video/webm';
    this.lastError = '';
  }

  _getCandidateMimeTypes() {
    const candidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
      'video/mp4',
    ];
    return candidates.filter(
      (type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)
    );
  }

  start(canvas, audioStream, fps = 24) {
    if (this.isRecording) return true;
    this.lastError = '';

    const videoStream = canvas.captureStream(fps);
    const videoTracks = videoStream.getVideoTracks();
    const audioTracks = audioStream
      ? audioStream.getAudioTracks().filter((t) => t.readyState === 'live')
      : [];

    const streamsToTry = [
      new MediaStream([...videoTracks, ...audioTracks]),
      new MediaStream([...videoTracks]), // fallback without audio if muxing fails
    ];

    const mimeCandidates = [...this._getCandidateMimeTypes(), ''];

    for (const stream of streamsToTry) {
      for (const mime of mimeCandidates) {
        try {
          const options = { videoBitsPerSecond: 1_800_000 };
          if (mime) options.mimeType = mime;
          const mr = new MediaRecorder(stream, options);
          this.mediaRecorder = mr;
          this.mimeType = mr.mimeType || mime || 'video/webm';
          this.chunks = [];

          mr.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
              this.chunks.push(e.data);
            }
          };
          mr.onerror = (ev) => {
            this.lastError = ev?.error?.message || 'MediaRecorder error';
          };

          mr.start(1000);
          this.isRecording = true;
          this.startedAt = performance.now();
          return true;
        } catch (err) {
          this.lastError = err?.message || String(err);
        }
      }
    }

    return false;
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.mediaRecorder) {
        this.isRecording = false;
        resolve(null);
        return;
      }

      const finalize = () => {
        const finalType = this.mediaRecorder?.mimeType || this.mimeType || 'video/webm';
        this.isRecording = false;
        if (this.chunks.length === 0) {
          resolve(null);
          return;
        }
        const blob = new Blob(this.chunks, { type: finalType });
        const ext = finalType.includes('mp4') ? 'mp4' : 'webm';
        if (blob.size === 0) {
          resolve(null);
          return;
        }
        resolve({ blob, ext, url: URL.createObjectURL(blob) });
      };

      if (this.mediaRecorder.state === 'recording' || this.mediaRecorder.state === 'paused') {
        this.mediaRecorder.onstop = finalize;
        try {
          this.mediaRecorder.requestData();
        } catch {
          // Ignore
        }
        try {
          this.mediaRecorder.stop();
        } catch {
          finalize();
        }
      } else {
        finalize();
      }
    });
  }

  getElapsedSeconds() {
    if (!this.isRecording) return 0;
    return Math.floor((performance.now() - this.startedAt) / 1000);
  }
}
