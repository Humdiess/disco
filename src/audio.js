/**
 * AudioEngine:
 * - Decodes /lagu.mp3 (or uploaded audio file) into an AudioBuffer and plays via AudioBufferSourceNode.
 * - Pure Web Audio PCM routing guarantees MediaRecorder captures audio reliably on all browsers.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.analyser = null;
    this.recordDest = null;
    this.freqData = null;

    this.audioBuffer = null;
    this.bufferSource = null;
    this.loadingPromise = null;

    this.isPlaying = false;
    this.mode = 'default'; // 'default' | 'custom'
    this.trackName = 'lagu.mp3';
    this.volume = 0.9;
    this.muted = false;

    this.offsetTime = 0;
    this.startedAtCtx = 0;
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
    if (!this.audioBuffer && !this.loadingPromise) {
      this.loadUrl('/lagu.mp3', 'lagu.mp3', 'default');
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

  async loadUrl(url, name, mode = 'default') {
    this.ensureContext();
    this.trackName = name;
    this.mode = mode;
    this.loadingPromise = fetch(url)
      .then((res) => res.arrayBuffer())
      .then((buf) => this.ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.audioBuffer = decoded;
        this.offsetTime = 0;
        return decoded;
      })
      .catch(() => null);
    return this.loadingPromise;
  }

  async setCustomFile(file) {
    this.stop();
    this.ensureContext();
    this.trackName = file.name;
    this.mode = 'custom';
    this.audioBuffer = null;
    this.loadingPromise = file
      .arrayBuffer()
      .then((buf) => this.ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.audioBuffer = decoded;
        this.offsetTime = 0;
        return decoded;
      })
      .catch(() => null);
    return this.loadingPromise;
  }

  async useDefaultTrack() {
    this.stop();
    this.audioBuffer = null;
    this.loadingPromise = null;
    return this.loadUrl('/lagu.mp3', 'lagu.mp3', 'default');
  }

  async ensureReady() {
    this.ensureContext();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (!this.audioBuffer && this.loadingPromise) {
      await this.loadingPromise;
    }
  }

  getRecordingAudioStream() {
    this.ensureContext();
    return this.recordDest.stream;
  }

  _stopSourceNode() {
    if (this.bufferSource) {
      try {
        this.bufferSource.onended = null;
        this.bufferSource.stop();
        this.bufferSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.bufferSource = null;
    }
  }

  async _startFromOffset(offset) {
    this.ensureContext();
    if (!this.audioBuffer && this.loadingPromise) {
      await this.loadingPromise;
    }
    if (!this.audioBuffer) {
      this.isPlaying = false;
      return;
    }

    this._stopSourceNode();
    const dur = this.audioBuffer.duration || 1;
    const clamped = ((offset % dur) + dur) % dur;

    const src = this.ctx.createBufferSource();
    src.buffer = this.audioBuffer;
    src.loop = true;
    src.connect(this.masterGain);
    src.start(0, clamped);

    this.bufferSource = src;
    this.offsetTime = clamped;
    this.startedAtCtx = this.ctx.currentTime;
    this.isPlaying = true;
  }

  triggerStart() {
    if (this.isPlaying) return false;
    this.isPlaying = true;
    this._startFromOffset(this.offsetTime);
    return true;
  }

  play() {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this._startFromOffset(this.offsetTime);
  }

  pause() {
    if (!this.isPlaying) return;
    if (this.ctx && this.audioBuffer) {
      const elapsed = this.ctx.currentTime - this.startedAtCtx;
      this.offsetTime = (this.offsetTime + elapsed) % (this.audioBuffer.duration || 1);
    }
    this._stopSourceNode();
    this.isPlaying = false;
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  stop() {
    this._stopSourceNode();
    this.isPlaying = false;
    this.offsetTime = 0;
  }

  seek(seconds) {
    if (!Number.isFinite(seconds)) return;
    const next = Math.max(0, seconds);
    this.offsetTime = next;
    if (this.isPlaying) {
      this._startFromOffset(next);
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
    const duration = this.audioBuffer ? this.audioBuffer.duration : 0;
    let currentTime = this.offsetTime;
    if (this.isPlaying && this.ctx && duration > 0) {
      currentTime = (this.offsetTime + (this.ctx.currentTime - this.startedAtCtx)) % duration;
    }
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
