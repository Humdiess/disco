/**
 * VideoRecorder:
 * Captures the Effects Canvas + AudioEngine MediaStream into a downloadable video.
 * Uses VP8 + Opus at 25fps / 2.5Mbps so low-end devices never crash or drop frames.
 */
export class VideoRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.startedAt = 0;
    this.mimeType = 'video/webm';
  }

  _pickMimeType() {
    const candidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
      'video/mp4',
    ];
    for (const type of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    }
    return '';
  }

  start(canvas, audioStream) {
    if (this.isRecording) return;

    const videoStream = canvas.captureStream(25);
    const tracks = [...videoStream.getVideoTracks()];
    if (audioStream) {
      for (const t of audioStream.getAudioTracks()) {
        if (t.readyState === 'live') {
          tracks.push(t);
        }
      }
    }

    const combined = new MediaStream(tracks);
    this.mimeType = this._pickMimeType();
    this.chunks = [];

    const options = { videoBitsPerSecond: 2_500_000 };
    if (this.mimeType) {
      options.mimeType = this.mimeType;
    }

    this.mediaRecorder = new MediaRecorder(combined, options);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };
    this.mediaRecorder.onerror = () => {
      this.isRecording = false;
    };

    this.mediaRecorder.start(500);
    this.isRecording = true;
    this.startedAt = performance.now();
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || !this.isRecording) {
        resolve(null);
        return;
      }

      this.mediaRecorder.onstop = () => {
        const finalType = this.mediaRecorder?.mimeType || this.mimeType || 'video/webm';
        const blob = new Blob(this.chunks, { type: finalType });
        const ext = finalType.includes('mp4') ? 'mp4' : 'webm';
        this.isRecording = false;
        if (blob.size === 0) {
          resolve(null);
          return;
        }
        resolve({ blob, ext, url: URL.createObjectURL(blob) });
      };

      if (this.mediaRecorder.state === 'recording') {
        try {
          this.mediaRecorder.requestData();
        } catch {
          // Ignore if requestData is unsupported
        }
        this.mediaRecorder.stop();
      } else {
        this.isRecording = false;
        resolve(null);
      }
    });
  }

  getElapsedSeconds() {
    if (!this.isRecording) return 0;
    return Math.floor((performance.now() - this.startedAt) / 1000);
  }
}
