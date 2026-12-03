import './style.css';
import { GESTURES, GestureTracker } from './gestures.js';
import { PersonSegmenter } from './segmenter.js';
import { AudioEngine } from './audio.js';
import { EffectsRenderer } from './effects.js';
import { VideoRecorder } from './recorder.js';

const video = document.getElementById('webcam');
const canvas = document.getElementById('fxCanvas');
const ctx = canvas.getContext('2d');

const stageFrame = document.getElementById('stageFrame');
const modeBreadcrumb = document.getElementById('modeBreadcrumb');
const loadingOverlay = document.getElementById('loadingOverlay');
const loadingText = document.getElementById('loadingText');
const btnStartCam = document.getElementById('btnStartCam');

const musicPill = document.getElementById('musicPill');
const musicStatusText = document.getElementById('musicStatusText');
const musicBadge = document.getElementById('musicBadge');
const seekBar = document.getElementById('seekBar');
const timeCurrent = document.getElementById('timeCurrent');
const timeDuration = document.getElementById('timeDuration');
const btnPlayPause = document.getElementById('btnPlayPause');
const btnMute = document.getElementById('btnMute');
const volumeBar = document.getElementById('volumeBar');
const volumeText = document.getElementById('volumeText');

const audioUpload = document.getElementById('audioUpload');
const audioUploadSide = document.getElementById('audioUploadSide');
const btnDefaultTrack = document.getElementById('btnDefaultTrack');
const btnResetMusic = document.getElementById('btnResetMusic');
const btnToggleLite = document.getElementById('btnToggleLite');
const btnToggleBoxes = document.getElementById('btnToggleBoxes');
const modeButtons = document.querySelectorAll('.mode-btn');
const discoButtons = document.querySelectorAll('.disco-btn');

const gestureBadge = document.getElementById('gestureBadge');
const gestureSub = document.getElementById('gestureSub');
const recBadge = document.getElementById('recBadge');
const recTimer = document.getElementById('recTimer');
const countdownOverlay = document.getElementById('countdownOverlay');
const chkCountdown = document.getElementById('chkCountdown');
const btnRecord = document.getElementById('btnRecord');
const recordHint = document.getElementById('recordHint');

const previewModal = document.getElementById('previewModal');
const previewVideo = document.getElementById('previewVideo');
const btnDownload = document.getElementById('btnDownload');
const btnCloseModal = document.getElementById('btnCloseModal');

const btnOpenGuide = document.getElementById('btnOpenGuide');
const guideModal = document.getElementById('guideModal');
const btnCloseGuide = document.getElementById('btnCloseGuide');

const tracker = new GestureTracker();
const segmenter = new PersonSegmenter();
const audio = new AudioEngine();
const effects = new EffectsRenderer();
const recorder = new VideoRecorder();

let viewMode = 'coding'; // 'portrait' | 'landscape' | 'coding'
let discoStyle = 'party'; // 'party' | 'laser'
let showBoxes = false;
// Auto-enable Mode Ringan on low-core CPUs (e.g. Celeron N4020 = 2 cores)
let liteMode = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 4;
let isSeeking = false;
let simulatedGesture = null;
let lastFrameMs = performance.now();
let lastRenderMs = 0;
let lastHandSeenMs = performance.now();
let lastPreviewUrl = null;

const GESTURE_INFO = {
  [GESTURES.NONE]: { title: 'Menunggu tangan', sub: 'Arahkan tangan ke kamera' },
  [GESTURES.LIKE]: { title: 'LIKE', sub: 'Lagu diputar dari awal' },
  [GESTURES.DISLIKE]: { title: 'DISLIKE', sub: 'Efek hujan dan petir aktif' },
  [GESTURES.LOVE]: { title: 'LOVE (2 Tangan)', sub: 'Spam love keluar dari tangan' },
  [GESTURES.METAL]: { title: 'METAL', sub: 'Lampu disco stage aktif' },
};

const MODE_NAMES = {
  coding: 'Coding (VS Code)',
  portrait: 'Portrait 9:16',
  landscape: 'Landscape 16:9',
};

function formatTime(totalSec) {
  const safe = Math.max(0, Math.floor(totalSec || 0));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function updateMusicPlayerUI() {
  const st = audio.getPlayerState();
  musicStatusText.textContent = st.trackName;
  musicBadge.textContent = st.isPlaying ? 'PLAYING' : 'SIAP';
  musicPill.classList.toggle('pill-playing', st.isPlaying);
  btnPlayPause.textContent = st.isPlaying ? 'Pause' : 'Play';

  if (!isSeeking) {
    seekBar.max = st.duration > 0 ? String(st.duration) : '100';
    seekBar.value = st.duration > 0 ? String(st.currentTime) : '0';
  }
  timeCurrent.textContent = formatTime(st.currentTime);
  timeDuration.textContent = formatTime(st.duration);

  btnMute.setAttribute('aria-pressed', String(st.muted));
  btnMute.textContent = st.muted ? 'Mute' : 'Vol';
  const pct = Math.round((st.muted ? 0 : st.volume) * 100);
  volumeBar.value = String(pct);
  volumeText.textContent = `${pct}%`;
}

function updateGuideHighlight(gesture) {
  document.querySelectorAll('.guide-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.gesture === gesture);
  });
  const info = GESTURE_INFO[gesture] || GESTURE_INFO[GESTURES.NONE];
  gestureBadge.textContent = info.title;
  gestureSub.textContent = info.sub;
}

function applyCanvasResolution() {
  if (viewMode === 'portrait') {
    canvas.width = liteMode ? 360 : 540;
    canvas.height = liteMode ? 640 : 960;
    stageFrame.classList.add('ratio-portrait');
    stageFrame.classList.remove('ratio-landscape');
  } else {
    canvas.width = liteMode ? 640 : 960;
    canvas.height = liteMode ? 360 : 540;
    stageFrame.classList.remove('ratio-portrait');
    stageFrame.classList.add('ratio-landscape');
  }
}

function setViewMode(nextMode) {
  if (recorder.isRecording) return;
  viewMode = nextMode;
  modeBreadcrumb.textContent = MODE_NAMES[nextMode] || nextMode;

  modeButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === nextMode);
  });

  applyCanvasResolution();
}

function updateLiteButton() {
  btnToggleLite.setAttribute('aria-pressed', String(liteMode));
  btnToggleLite.textContent = liteMode ? 'Mode Ringan: ON' : 'Mode Ringan: OFF';
}

function toggleLiteMode() {
  if (recorder.isRecording) return;
  liteMode = !liteMode;
  updateLiteButton();
  applyCanvasResolution();
}

function toggleBoxes() {
  showBoxes = !showBoxes;
  btnToggleBoxes.setAttribute('aria-pressed', String(showBoxes));
  btnToggleBoxes.textContent = showBoxes ? 'Box Deteksi: ON' : 'Box Deteksi: OFF';
}

async function startCamera() {
  loadingOverlay.classList.remove('hidden');
  btnStartCam.classList.add('hidden');
  loadingText.textContent = 'Mengaktifkan kamera dan model deteksi...';

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();

    if (!tracker.landmarker) {
      loadingText.textContent = 'Memuat model tangan dan segmentasi orang...';
      await Promise.all([tracker.init(), segmenter.init()]);
    }

    loadingOverlay.classList.add('hidden');
  } catch (err) {
    loadingText.textContent = `Kamera tidak aktif (${err.message}). Gunakan tombol Tes Efek 1 sampai 4.`;
    btnStartCam.classList.remove('hidden');
  }
}

function triggerLikeGesture(origin) {
  const startedNow = audio.triggerStart();
  if (startedNow) {
    effects.triggerMusicBanner();
    updateMusicPlayerUI();
  }
  const px = (1 - origin.x) * canvas.width;
  const py = origin.y * canvas.height;
  effects.triggerLikePulse(px, py);
}

function runLoop(nowMs) {
  requestAnimationFrame(runLoop);

  // Cap frame rate (~24fps in Mode Ringan, ~30fps normal) to save CPU/GPU on Celeron/low-end
  const targetInterval = liteMode ? 42 : 33;
  if (nowMs - lastRenderMs < targetInterval) return;
  lastRenderMs = nowMs;

  const dt = Math.min(0.08, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  const detected = tracker.detect(video, nowMs, liteMode ? 120 : 75);
  const activeGesture = simulatedGesture ?? detected.gesture;
  const activeOrigin = simulatedGesture ? { x: 0.5, y: 0.55 } : detected.origin;

  if (detected.hands.length > 0 || simulatedGesture) {
    lastHandSeenMs = nowMs;
  } else if (!recorder.isRecording && audio.isPlaying && nowMs - lastHandSeenMs > 850) {
    // Pause music automatically when no hand/object is detected (only when not recording)
    audio.pause();
  }

  if (activeGesture === GESTURES.METAL) {
    segmenter.update(video, nowMs, liteMode ? 170 : 100);
  }

  if (activeGesture === GESTURES.LIKE) {
    triggerLikeGesture(activeOrigin);
  }

  updateGuideHighlight(activeGesture);
  updateMusicPlayerUI();

  const spectrum = audio.getSpectrum();
  effects.render(
    ctx,
    canvas.width,
    canvas.height,
    video,
    {
      gesture: activeGesture,
      origin: activeOrigin,
      hands: detected.hands,
      handGestures: detected.handGestures,
      spectrum,
      segmenter,
      showBoxes,
      viewMode,
      discoStyle,
    },
    dt,
    nowMs / 1000
  );

  if (recorder.isRecording) {
    recTimer.textContent = formatTime(recorder.getElapsedSeconds());
  }
}

/* ---------------- UI EVENTS ---------------- */
btnStartCam.addEventListener('click', startCamera);
btnToggleLite.addEventListener('click', toggleLiteMode);
btnToggleBoxes.addEventListener('click', toggleBoxes);

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => setViewMode(btn.dataset.mode));
});

discoButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    discoStyle = btn.dataset.disco;
    discoButtons.forEach((b) => b.classList.toggle('active', b.dataset.disco === discoStyle));
  });
});

async function handleAudioFileChange(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  await audio.setCustomFile(file);
  updateMusicPlayerUI();
}

audioUpload.addEventListener('change', handleAudioFileChange);
audioUploadSide.addEventListener('change', handleAudioFileChange);

btnPlayPause.addEventListener('click', () => {
  audio.togglePlay();
  updateMusicPlayerUI();
});

btnDefaultTrack.addEventListener('click', () => {
  audio.useDefaultTrack();
  updateMusicPlayerUI();
});

btnResetMusic.addEventListener('click', () => {
  audio.stop();
  updateMusicPlayerUI();
});

seekBar.addEventListener('pointerdown', () => {
  isSeeking = true;
});

seekBar.addEventListener('input', () => {
  timeCurrent.textContent = formatTime(Number(seekBar.value));
});

seekBar.addEventListener('change', () => {
  audio.seek(Number(seekBar.value));
  isSeeking = false;
  updateMusicPlayerUI();
});

volumeBar.addEventListener('input', () => {
  audio.setVolume(Number(volumeBar.value) / 100);
  updateMusicPlayerUI();
});

btnMute.addEventListener('click', () => {
  audio.toggleMute();
  updateMusicPlayerUI();
});

function setSimulated(g) {
  simulatedGesture = g === GESTURES.NONE ? null : g;
  if (g === GESTURES.LIKE) {
    triggerLikeGesture({ x: 0.5, y: 0.55 });
  }
}

document.querySelectorAll('[data-sim]').forEach((btn) => {
  btn.addEventListener('click', () => setSimulated(btn.dataset.sim));
});

btnOpenGuide.addEventListener('click', () => {
  guideModal.classList.remove('hidden');
});

btnCloseGuide.addEventListener('click', () => {
  guideModal.classList.add('hidden');
});

window.addEventListener('keydown', (e) => {
  if (e.key === '1') setSimulated(GESTURES.LIKE);
  if (e.key === '2') setSimulated(GESTURES.DISLIKE);
  if (e.key === '3') setSimulated(GESTURES.LOVE);
  if (e.key === '4') setSimulated(GESTURES.METAL);
  if (e.key === '0') setSimulated(GESTURES.NONE);
  if (e.key.toLowerCase() === 'b') toggleBoxes();
  if (e.key === 'Escape') {
    if (!previewModal.classList.contains('hidden')) {
      previewModal.classList.add('hidden');
      previewVideo.pause();
    }
    if (!guideModal.classList.contains('hidden')) {
      guideModal.classList.add('hidden');
    }
  }
});

async function startRecordingFlow() {
  try {
    await audio.ensureReady();
  } catch {
    // Continue even if audio decode fails
  }
  if (chkCountdown.checked) {
    countdownOverlay.classList.remove('hidden');
    for (let n = 3; n >= 1; n -= 1) {
      countdownOverlay.textContent = String(n);
      await new Promise((r) => setTimeout(r, 750));
    }
    countdownOverlay.classList.add('hidden');
  }

  const audioStream = audio.getRecordingAudioStream();
  const started = recorder.start(canvas, audioStream, liteMode ? 20 : 25);
  if (!started) {
    recordHint.textContent = `Gagal rekam: ${recorder.lastError || 'Browser tidak mendukung'}`;
    return;
  }
  btnRecord.classList.add('recording');
  recBadge.classList.remove('hidden');
  recordHint.textContent = 'Merekam... Tekan lagi untuk Stop';
}

async function stopRecordingFlow() {
  const result = await recorder.stop();
  btnRecord.classList.remove('recording');
  recBadge.classList.add('hidden');

  if (result) {
    recordHint.textContent = 'Tekan untuk Rekam Layar';
    if (lastPreviewUrl) URL.revokeObjectURL(lastPreviewUrl);
    lastPreviewUrl = result.url;
    previewVideo.src = result.url;
    previewVideo.load();
    btnDownload.href = result.url;
    btnDownload.download = `kau-goreskan.${result.ext}`;
    previewModal.classList.remove('hidden');
  } else {
    recordHint.textContent = `Video kosong (${recorder.lastError || 'coba rekam lebih dari 1 detik'})`;
  }
}

btnRecord.addEventListener('click', () => {
  if (recorder.isRecording) {
    stopRecordingFlow();
  } else {
    startRecordingFlow();
  }
});

btnCloseModal.addEventListener('click', () => {
  previewModal.classList.add('hidden');
  previewVideo.pause();
});

// Boot
updateLiteButton();
applyCanvasResolution();
updateMusicPlayerUI();
startCamera();
requestAnimationFrame(runLoop);
