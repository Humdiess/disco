/**
 * AudioEngine:
 * - Uses /lagu.mp3 (public/lagu.mp3) as the default track.
 * - Supports user-uploaded MP3/WAV/OGG files.
 * - Full music player controls: play, pause, seek, volume, mute, restart.
 * - Routes audio to speakers, AnalyserNode (for disco visuals), and MediaStreamDestination (for recording).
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
    this.volume = 0.9;
    this.muted = false;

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
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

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
   * Called when LIKE gesture is detected. Starts music from beginning if idle.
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

  play() {
    this.ensureContext();
    this.isPlaying = true;
    this.audioEl.play().catch(() => {
      this.isPlaying = false;
    });
  }

  pause() {
    this.isPlaying = false;
    if (this.audioEl) {
      this.audioEl.pause();
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  stop() {
    this.isPlaying = false;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.currentTime = 0;
    }
  }

  seek(seconds) {
    this.ensureContext();
    if (this.audioEl && Number.isFinite(seconds)) {
      this.audioEl.currentTime = Math.max(0, seconds);
    }
  }

  setVolume(val) {
    this.volume = Math.min(1, Math.max(0, val));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
    }
    return this.muted;
  }

  getPlayerState() {
    const currentTime = this.audioEl ? this.audioEl.currentTime : 0;
    const duration = this.audioEl && Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0;
    return {
      isPlaying: this.isPlaying,
      currentTime,
      duration,
      volume: this.volume,
      muted: this.muted,
      trackName: this.trackName,
    };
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
