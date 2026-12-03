/**
 * AudioEngine:
 * - Uses /lagu.mp3 (public/lagu.mp3) as the default track.
 * - Supports user-uploaded MP3/WAV/OGG files.
 * - Routes audio to speakers, AnalyserNode (for disco visuals), and MediaStreamDestination (for recording).
 * - Starts ONLY when triggered by the LIKE gesture.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.analyser = null;
    this.recordDest = null;
    this.freqData = null;

    this.isPlaying = false;
    this.mode = 'default'; // 'default' | 'custom'
    this.trackName = 'lagu.mp3';

    this.audioEl = null;
    this.mediaSource = null;
    this.customObjectUrl = null;
    this.currentSrc = '';
    this.keepAliveStarted = false;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.9;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.recordDest = this.ctx.createMediaStreamDestination();

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.masterGain.connect(this.recordDest);
      this._startKeepAlive();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    if (!this.currentSrc) {
      this._ensureAudioElement('/lagu.mp3');
    }
  }

  /**
   * Keeps silent audio frames flowing to recordDest so MediaRecorder always
   * initializes the audio track even before LIKE starts the song.
   */
  _startKeepAlive() {
    if (this.keepAliveStarted || !this.ctx || !this.recordDest) return;
    const osc = this.ctx.createOscillator();
    const silentGain = this.ctx.createGain();
    silentGain.gain.value = 0.00001;
    osc.connect(silentGain);
    silentGain.connect(this.recordDest);
    osc.start();
    this.keepAliveStarted = true;
  }

  _ensureAudioElement(src) {
    if (!this.audioEl) {
      this.audioEl = new Audio(src);
      this.audioEl.loop = true;
      this.audioEl.preload = 'auto';
      this.audioEl.crossOrigin = 'anonymous';
      this.mediaSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.masterGain);
      this.currentSrc = src;
    } else if (this.currentSrc !== src) {
      this.audioEl.src = src;
      this.audioEl.load();
      this.currentSrc = src;
    }
  }

  getRecordingAudioStream() {
    this.ensureContext();
    return this.recordDest.stream;
  }

  async setCustomFile(file) {
    this.stop();
    this.ensureContext();

    if (this.customObjectUrl) {
      URL.revokeObjectURL(this.customObjectUrl);
    }
    this.customObjectUrl = URL.createObjectURL(file);
    this._ensureAudioElement(this.customObjectUrl);
    this.mode = 'custom';
    this.trackName = file.name;
  }

  useDefaultTrack() {
    this.stop();
    this.ensureContext();
    this._ensureAudioElement('/lagu.mp3');
    this.mode = 'default';
    this.trackName = 'lagu.mp3';
  }

  /**
   * Called when LIKE gesture is detected. Starts music if not already playing.
   * Returns true if playback newly started.
   */
  triggerStart() {
    if (this.isPlaying) return false;
    this.ensureContext();
    this.isPlaying = true;
    this.audioEl.currentTime = 0;
    this.audioEl.play().catch(() => {
      this.isPlaying = false;
    });
    return true;
  }

  stop() {
    this.isPlaying = false;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
  }

  getSpectrum() {
    if (!this.analyser || !this.isPlaying) {
      return { energy: 0, bins: null };
    }
    this.analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    for (let i = 0; i < this.freqData.length; i += 1) {
      sum += this.freqData[i];
    }
    const energy = sum / (this.freqData.length * 255);
    return { energy, bins: this.freqData };
  }
}
