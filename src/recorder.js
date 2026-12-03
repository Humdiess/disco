/**
 * VideoRecorder:
 * Captures the Effects Canvas + AudioEngine MediaStream into a downloadable video.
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
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
    ];
    for (const type of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    }
    return 'video/webm';
  }

  start(canvas, audioStream) {
    if (this.isRecording) return;

    const videoStream = canvas.captureStream(30);
    const tracks = [...videoStream.getVideoTracks()];
    if (audioStream) {
      for (const t of audioStream.getAudioTracks()) {
        tracks.push(t);
      }
    }

    const combined = new MediaStream(tracks);
    this.mimeType = this._pickMimeType();
    this.chunks = [];

    this.mediaRecorder = new MediaRecorder(combined, {
      mimeType: this.mimeType,
      videoBitsPerSecond: 4_500_000,
    });

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    this.mediaRecorder.start(250);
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
        const blob = new Blob(this.chunks, { type: this.mimeType });
        const ext = this.mimeType.includes('mp4') ? 'mp4' : 'webm';
        this.isRecording = false;
        resolve({ blob, ext, url: URL.createObjectURL(blob) });
      };

      this.mediaRecorder.stop();
    });
  }

  getElapsedSeconds() {
    if (!this.isRecording) return 0;
    return Math.floor((performance.now() - this.startedAt) / 1000);
  }
}
