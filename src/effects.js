import { GESTURES } from './gestures.js';

const HEART_COLORS = ['#ff2e63', '#ff5e8e', '#ff85a1', '#ff1744', '#ff6ec7', '#ffd166'];
const DISCO_COLORS = ['#ff007f', '#00f5d4', '#fee440', '#9b5de5', '#00bbf9', '#ff5400'];

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

const PYTHON_CODE_LINES = [
  { text: 'import cv2', color: '#c586c0' },
  { text: 'import mediapipe as mp', color: '#c586c0' },
  { text: 'from effects import render_rain_lightning, render_love_spam, render_disco', color: '#9cdcfe' },
  { text: '', color: '#d4d4d4' },
  { text: 'APP_NAME = "Kau goreskan"', color: '#ce9178' },
  { text: 'cap = cv2.VideoCapture(0)', color: '#dcdcaa' },
  { text: 'hands = mp.solutions.hands.Hands(max_num_hands=2)', color: '#4ec9b0' },
  { text: 'segmenter = mp.solutions.selfie_segmentation.SelfieSegmentation(1)', color: '#4ec9b0' },
  { text: '', color: '#d4d4d4' },
  { text: 'while cap.isOpened():', color: '#c586c0' },
  { text: '    ok, frame = cap.read()', color: '#9cdcfe' },
  { text: '    frame = cv2.flip(frame, 1)', color: '#dcdcaa' },
  { text: '    gesture, origin = detect_gesture(hands, frame)', color: '#dcdcaa' },
  { text: '    if gesture == "like":', color: '#c586c0' },
  { text: '        audio_engine.play_if_idle()', color: '#4fc1ff' },
  { text: '    elif gesture == "dislike":', color: '#c586c0' },
  { text: '        frame = render_rain_lightning(frame)', color: '#4fc1ff' },
  { text: '    elif gesture == "love":', color: '#c586c0' },
  { text: '        frame = render_love_spam(frame, origin)', color: '#4fc1ff' },
  { text: '    elif gesture == "metal":', color: '#c586c0' },
  { text: '        mask = segmenter.process(frame).segmentation_mask', color: '#9cdcfe' },
  { text: '        frame = render_disco(frame, mask)', color: '#4fc1ff' },
  { text: '    cv2.imshow(APP_NAME, frame)', color: '#dcdcaa' },
  { text: '    if cv2.waitKey(1) & 0xFF == ord("q"): break', color: '#c586c0' },
];

export class EffectsRenderer {
  constructor() {
    this.rainDrops = [];
    this.splashes = [];
    this.bolts = [];
    this.lightningFlash = 0;
    this.nextBoltAt = 0;

    this.hearts = [];
    this.heartSprites = this._buildHeartSprites();
    this.nextHeartAt = 0;
    this.confetti = [];
    this.bokeh = [];
    this.smokePuffs = [];
    this.likePulses = [];
    this.musicBannerTimer = 0;
    this.scubaGif = this._loadAnimatedGif('/kicau-mania-scuba-kicau.gif');

    this.sceneCanvas = document.createElement('canvas');
    this.sceneCtx = this.sceneCanvas.getContext('2d');
    this.vscodeBgCanvas = document.createElement('canvas');
    this.vscodeBgCtx = this.vscodeBgCanvas.getContext('2d');
    this.vscodeDirty = true;
    this.terminalLogs = [
      '[INFO] Initializing MediaPipe Hands & SelfieSegmenter...',
      '[INFO] Audio armed. Show LIKE (thumbs up) to start music.',
    ];
    this.lastLoggedGesture = null;
  }

  triggerMusicBanner() {
    this.musicBannerTimer = 1.8;
  }

  triggerLikePulse(x, y) {
    this.likePulses.push({ x, y, radius: 16, alpha: 1 });
  }

  _recordTerminalLog(gesture) {
    if (gesture === this.lastLoggedGesture) return;
    this.lastLoggedGesture = gesture;
    const map = {
      [GESTURES.NONE]: '[TRACK] Neutral pose, waiting for gesture...',
      [GESTURES.LIKE]: '[TRIGGER] LIKE detected -> Playing audio track!',
      [GESTURES.DISLIKE]: '[FX] DISLIKE detected -> Storm: Rain + Lightning',
      [GESTURES.LOVE]: '[FX] 2-HAND LOVE detected -> Heart Fountain ON',
      [GESTURES.METAL]: '[FX] METAL detected -> Disco Stage + Segmentation ON',
    };
    this.terminalLogs.push(map[gesture] || `[TRACK] ${gesture}`);
    if (this.terminalLogs.length > 5) {
      this.terminalLogs.shift();
    }
    this.vscodeDirty = true;
  }

  /**
   * Main render entry point. Supports 'portrait', 'landscape', and 'coding' view modes.
   */
  render(ctx, width, height, video, state, dt, nowSec) {
    this._recordTerminalLog(state.gesture);

    if (state.viewMode === 'coding') {
      const winW = Math.round(width * 0.58);
      const winH = Math.round(height * 0.6);
      if (this.sceneCanvas.width !== winW || this.sceneCanvas.height !== winH) {
        this.sceneCanvas.width = winW;
        this.sceneCanvas.height = winH;
      }
      this._renderScene(this.sceneCtx, winW, winH, video, state, dt, nowSec);
      this._renderCodingDesktop(ctx, width, height, this.sceneCanvas, state);
      return;
    }

    this._renderScene(ctx, width, height, video, state, dt, nowSec);
  }

  _renderScene(ctx, width, height, video, state, dt, nowSec) {
    const { gesture, origin, spectrum, segmenter, hands, handGestures, showBoxes } = state;
    const energy = spectrum?.energy || 0;

    const zoom = gesture === GESTURES.METAL ? 1 + energy * 0.05 : 1;
    const shakeX = gesture === GESTURES.METAL ? Math.sin(nowSec * 34) * energy * 7 : 0;
    const shakeY = gesture === GESTURES.METAL ? Math.cos(nowSec * 27) * energy * 5 : 0;

    // 1. Base mirrored webcam layer
    ctx.save();
    ctx.fillStyle = '#090910';
    ctx.fillRect(0, 0, width, height);

    if (video && video.readyState >= 2) {
      this._drawCoverMirroredVideo(ctx, video, width, height, zoom, shakeX, shakeY);
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#141428');
      grad.addColorStop(1, '#1d102b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();

    // 2. Gesture effects
    if (gesture === GESTURES.DISLIKE) {
      this._renderStorm(ctx, width, height, dt, nowSec);
    } else {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3);
    }

    if (gesture === GESTURES.LOVE) {
      const hx = (1 - origin.x) * width;
      const hy = origin.y * height;
      this._drawHeartAura(ctx, hx, hy, nowSec);
      if (nowSec >= this.nextHeartAt) {
        this._spawnHearts(hx, hy, 1);
        this.nextHeartAt = nowSec + 0.085;
      }
    }
    this._updateAndDrawHearts(ctx, dt);

    if (gesture === GESTURES.METAL) {
      if (state.discoStyle === 'laser') {
        this._renderLaser3D(
          ctx,
          width,
          height,
          video,
          segmenter,
          dt,
          nowSec,
          energy,
          spectrum?.bins,
          zoom,
          shakeX,
          shakeY
        );
      } else {
        this._renderDiscoLayered(
          ctx,
          width,
          height,
          video,
          segmenter,
          dt,
          nowSec,
          energy,
          spectrum?.bins,
          zoom,
          shakeX,
          shakeY
        );
      }
    } else {
      this._updateAndDrawConfetti(ctx, width, height, dt, false);
    }

    // 3. Detection boxes & labels (when toggled ON)
    if (showBoxes && hands && hands.length > 0) {
      this._drawDetectionBoxes(ctx, width, height, video, hands, handGestures, gesture, zoom, shakeX, shakeY);
    }

    // 4. Like pulses + Music Started banner
    this._updateLikePulses(ctx, dt);
    if (this.musicBannerTimer > 0) {
      this.musicBannerTimer = Math.max(0, this.musicBannerTimer - dt);
      this._drawMusicBanner(ctx, width, height, this.musicBannerTimer);
    }
  }

  _mapLandmarkToCanvas(lm, video, cw, ch, zoom, sx, sy) {
    const vw = video?.videoWidth || 1280;
    const vh = video?.videoHeight || 720;
    const scale = Math.max(cw / vw, ch / vh) * zoom;
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (cw - dw) * 0.5 + sx;
    const dy = (ch - dh) * 0.5 + sy;

    return {
      x: dx + (1 - lm.x) * dw,
      y: dy + lm.y * dh,
    };
  }

  _drawDetectionBoxes(ctx, width, height, video, hands, handGestures, activeGesture, zoom, sx, sy) {
    const labelColors = {
      [GESTURES.LIKE]: '#22d3ee',
      [GESTURES.DISLIKE]: '#60a5fa',
      [GESTURES.LOVE]: '#ff2e63',
      [GESTURES.METAL]: '#facc15',
      [GESTURES.NONE]: '#a3e635',
    };

    hands.forEach((lm, idx) => {
      const pts = lm.map((p) => this._mapLandmarkToCanvas(p, video, width, height, zoom, sx, sy));
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }

      const pad = 16;
      minX = Math.max(4, minX - pad);
      minY = Math.max(4, minY - pad);
      maxX = Math.min(width - 4, maxX + pad);
      maxY = Math.min(height - 4, maxY + pad);

      const g = activeGesture === GESTURES.LOVE ? GESTURES.LOVE : handGestures?.[idx] || GESTURES.NONE;
      const color = labelColors[g] || '#a3e635';
      const bw = maxX - minX;
      const bh = maxY - minY;
      const corner = Math.min(18, bw * 0.25, bh * 0.25);

      ctx.save();
      // Skeleton lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1.5;
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }

      // Landmark dots
      ctx.fillStyle = color;
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Corner-bracket bounding box
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(minX, minY + corner);
      ctx.lineTo(minX, minY);
      ctx.lineTo(minX + corner, minY);
      // Top-right
      ctx.moveTo(maxX - corner, minY);
      ctx.lineTo(maxX, minY);
      ctx.lineTo(maxX, minY + corner);
      // Bottom-right
      ctx.moveTo(maxX, maxY - corner);
      ctx.lineTo(maxX, maxY);
      ctx.lineTo(maxX - corner, maxY);
      // Bottom-left
      ctx.moveTo(minX + corner, maxY);
      ctx.lineTo(minX, maxY);
      ctx.lineTo(minX, maxY - corner);
      ctx.stroke();

      // Label tag above box
      const text = g === GESTURES.NONE ? `HAND ${idx + 1}: TRACKING` : `HAND ${idx + 1}: ${g.toUpperCase()}`;
      ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(text).width + 14;
      const ly = Math.max(4, minY - 24);
      ctx.fillStyle = color;
      ctx.fillRect(minX, ly, tw, 20);
      ctx.fillStyle = '#090910';
      ctx.fillText(text, minX + 7, ly + 14);
      ctx.restore();
    });
  }

  _drawCoverMirroredVideo(ctx, video, cw, ch, zoom, sx, sy) {
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.max(cw / vw, ch / vh) * zoom;
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (cw - dw) * 0.5 + sx;
    const dy = (ch - dh) * 0.5 + sy;

    ctx.save();
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, cw - dx - dw, dy, dw, dh);
    ctx.restore();
  }

  /* ---------------- DISLIKE: REALISTIC RAIN + CLOUD-GLOW LIGHTNING ---------------- */
  _renderStorm(ctx, width, height, dt, nowSec) {
    ctx.save();
    // Moody stormy atmosphere + ground mist gradient
    ctx.fillStyle = 'rgba(10, 18, 34, 0.48)';
    ctx.fillRect(0, 0, width, height);

    const mistGrad = ctx.createLinearGradient(0, height * 0.65, 0, height);
    mistGrad.addColorStop(0, 'rgba(140, 175, 215, 0)');
    mistGrad.addColorStop(1, 'rgba(160, 195, 230, 0.24)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, height * 0.65, width, height * 0.35);

    while (this.rainDrops.length < 115) {
      const depth = Math.random(); // 0 = far, 1 = near
      this.rainDrops.push({
        x: Math.random() * (width + 140) - 70,
        y: Math.random() * height,
        depth,
        len: 12 + depth * 28,
        speed: 520 + depth * 640,
        alpha: 0.16 + depth * 0.48,
        thick: 0.8 + depth * 1.4,
      });
    }

    ctx.lineCap = 'round';
    for (const d of this.rainDrops) {
      d.x -= d.speed * 0.14 * dt;
      d.y += d.speed * dt;

      if (d.y > height) {
        if (d.depth > 0.45 && Math.random() < 0.35) {
          this.splashes.push({
            x: d.x,
            y: height - 3 - Math.random() * 16,
            r: 1.5,
            alpha: 0.6,
          });
        }
        d.y = -d.len;
        d.x = Math.random() * (width + 140);
      }

      ctx.strokeStyle =
        d.depth > 0.72
          ? `rgba(215, 235, 255, ${d.alpha})`
          : `rgba(155, 195, 235, ${d.alpha})`;
      ctx.lineWidth = d.thick;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + d.len * 0.14, d.y - d.len);
      ctx.stroke();
    }

    for (let i = this.splashes.length - 1; i >= 0; i -= 1) {
      const s = this.splashes[i];
      s.r += dt * 42;
      s.alpha -= dt * 2.4;
      if (s.alpha <= 0) {
        this.splashes.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(200, 230, 255, ${s.alpha})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.r, s.r * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (nowSec >= this.nextBoltAt) {
      this._spawnLightning(width, height);
      this.nextBoltAt = nowSec + 0.65 + Math.random() * 1.6;
    }

    for (let i = this.bolts.length - 1; i >= 0; i -= 1) {
      const b = this.bolts[i];
      b.life -= dt * 3.6;
      if (b.life <= 0) {
        this.bolts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Cloud illumination glow around bolt origin
      const cloudGlow = ctx.createRadialGradient(b.originX, 20, 10, b.originX, 20, width * 0.45);
      cloudGlow.addColorStop(0, `rgba(165, 215, 255, ${b.life * 0.55})`);
      cloudGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = cloudGlow;
      ctx.fillRect(0, 0, width, height * 0.6);

      // Outer electric blue halo
      ctx.strokeStyle = `rgba(96, 165, 250, ${b.life * 0.65})`;
      ctx.lineWidth = 8;
      for (const seg of b.segments) {
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
      // Crisp white-hot core
      ctx.strokeStyle = `rgba(240, 249, 255, ${b.life})`;
      ctx.lineWidth = 2.2;
      for (const seg of b.segments) {
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (this.lightningFlash > 0) {
      ctx.fillStyle = `rgba(215, 235, 255, ${this.lightningFlash * 0.36})`;
      ctx.fillRect(0, 0, width, height);
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.5);
    }

    ctx.restore();
  }

  _spawnLightning(width, height) {
    const startX = width * (0.15 + Math.random() * 0.7);
    const segments = [];
    let cx = startX;
    let cy = 0;
    const steps = 15;
    const stepY = (height * 0.74) / steps;

    for (let i = 0; i < steps; i += 1) {
      const nx = cx + (Math.random() - 0.5) * 68;
      const ny = cy + stepY * (0.7 + Math.random() * 0.5);
      segments.push({ x1: cx, y1: cy, x2: nx, y2: ny });

      if (Math.random() < 0.4) {
        const bx = nx + (Math.random() - 0.5) * 95;
        const by = ny + stepY * 1.4;
        segments.push({ x1: nx, y1: ny, x2: bx, y2: by });
      }
      cx = nx;
      cy = ny;
    }

    this.bolts.push({ originX: startX, segments, life: 1 });
    this.lightningFlash = 1;
  }

  /* ---------------- LOVE: PRE-RENDERED NEON GLOW HEARTS ---------------- */
  _buildHeartSprites() {
    return HEART_COLORS.map((color) => {
      const size = 64;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const g = c.getContext('2d');
      g.translate(size * 0.5, size * 0.54);

      // Soft outer glow layer
      g.globalAlpha = 0.28;
      g.fillStyle = color;
      this._drawHeartShape(g, 52);

      // Mid glow layer
      g.globalAlpha = 0.55;
      this._drawHeartShape(g, 40);

      // Crisp main heart
      g.globalAlpha = 1;
      this._drawHeartShape(g, 30);

      // Bright inner highlight
      g.globalAlpha = 0.45;
      g.fillStyle = '#ffffff';
      g.translate(-3, -4);
      this._drawHeartShape(g, 13);
      return c;
    });
  }

  _drawHeartAura(ctx, x, y, nowSec) {
    const r = 68 + Math.sin(nowSec * 8) * 12;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const grad = ctx.createRadialGradient(x, y, 6, x, y, r);
    grad.addColorStop(0, 'rgba(255, 94, 142, 0.55)');
    grad.addColorStop(0.5, 'rgba(255, 46, 99, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _spawnHearts(x, y, count) {
    for (let i = 0; i < count; i += 1) {
      const spreadX = (Math.random() - 0.5) * 70;
      this.hearts.push({
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 18,
        vx: spreadX,
        vy: -(68 + Math.random() * 65),
        size: 26 + Math.random() * 28,
        rot: (Math.random() - 0.5) * 0.35,
        rotSpeed: (Math.random() - 0.5) * 0.9,
        swayPhase: Math.random() * Math.PI * 2,
        life: 1,
        decay: 0.22 + Math.random() * 0.14,
        spriteIdx: Math.floor(Math.random() * this.heartSprites.length),
      });
    }
    if (this.hearts.length > 48) {
      this.hearts.splice(0, this.hearts.length - 48);
    }
  }

  _updateAndDrawHearts(ctx, dt) {
    for (let i = this.hearts.length - 1; i >= 0; i -= 1) {
      const h = this.hearts[i];
      h.life -= h.decay * dt;
      if (h.life <= 0) {
        this.hearts.splice(i, 1);
        continue;
      }
      h.swayPhase += dt * 2.4;
      h.x += (h.vx + Math.sin(h.swayPhase) * 22) * dt;
      h.y += h.vy * dt;
      h.vy -= 14 * dt; // Gentle upward drift
      h.rot += h.rotSpeed * dt;

      const sprite = this.heartSprites[h.spriteIdx];
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.rot);
      ctx.globalAlpha = Math.min(1, h.life * 1.15);
      ctx.drawImage(sprite, -h.size * 0.5, -h.size * 0.5, h.size, h.size);
      ctx.restore();
    }
  }

  _drawHeartShape(ctx, size) {
    const s = size * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.35);
    ctx.bezierCurveTo(-s, -s * 0.35, -s * 0.55, -s * 1.15, 0, -s * 0.45);
    ctx.bezierCurveTo(s * 0.55, -s * 1.15, s, -s * 0.35, 0, s * 0.35);
    ctx.fill();
  }

  /* ---------------- METAL OPTION 2: CROSSING VOLUMETRIC LASERS + CLUB SMOKE ---------------- */
  _renderLaser3D(ctx, width, height, video, segmenter, dt, nowSec, energy, bins, zoom, sx, sy) {
    const raveColors = ['#ff1a4b', '#a855f7', '#00f5d4', '#ff2e93', '#38bdf8'];
    const mainCol = raveColors[Math.floor(nowSec * 1.6) % raveColors.length];

    // 1. Dark smoky club atmosphere
    ctx.save();
    ctx.fillStyle = 'rgba(4, 3, 12, 0.76)';
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'screen';

    // 2. Drifting club smoke / fog puffs illuminated by party lights
    this._updateAndDrawSmoke(ctx, width, height, dt, nowSec, raveColors, energy);

    // 3. Crossing volumetric laser cones (wide soft shafts, NO stiff 1px stick lines)
    const emitters = [
      { x: -20, y: -20, baseAng: 0.65, speed: 1.35 },
      { x: width + 20, y: -20, baseAng: Math.PI - 0.65, speed: -1.45 },
      { x: -20, y: height * 0.65, baseAng: -0.38, speed: 1.7 },
      { x: width + 20, y: height * 0.65, baseAng: Math.PI + 0.38, speed: -1.6 },
      { x: width * 0.5, y: -25, baseAng: Math.PI * 0.5, speed: 1.15 },
    ];
    const len = Math.hypot(width, height) * 1.25;

    emitters.forEach((em, eIdx) => {
      const col = raveColors[(eIdx + Math.floor(nowSec * 1.9)) % raveColors.length];
      const beamCount = 4;

      for (let b = 0; b < beamCount; b += 1) {
        const wave =
          Math.sin(nowSec * em.speed + b * 0.9 + eIdx) * 0.42 +
          Math.cos(nowSec * 0.8 + b * 1.3) * 0.18;
        const ang = em.baseAng + (b - 1.5) * 0.22 + wave;

        // Wide outer volumetric haze cone
        const outerSpread = 0.08 + energy * 0.05;
        const ox1 = em.x + Math.cos(ang - outerSpread) * len;
        const oy1 = em.y + Math.sin(ang - outerSpread) * len;
        const ox2 = em.x + Math.cos(ang + outerSpread) * len;
        const oy2 = em.y + Math.sin(ang + outerSpread) * len;

        const outerGrad = ctx.createRadialGradient(em.x, em.y, 12, em.x, em.y, len * 0.9);
        outerGrad.addColorStop(0, `${col}99`);
        outerGrad.addColorStop(0.45, `${col}36`);
        outerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = outerGrad;
        ctx.beginPath();
        ctx.moveTo(em.x, em.y);
        ctx.lineTo(ox1, oy1);
        ctx.lineTo(ox2, oy2);
        ctx.closePath();
        ctx.fill();

        // Bright inner volumetric shaft (replaces ugly 1px line)
        const innerSpread = 0.018 + energy * 0.012;
        const ix1 = em.x + Math.cos(ang - innerSpread) * len;
        const iy1 = em.y + Math.sin(ang - innerSpread) * len;
        const ix2 = em.x + Math.cos(ang + innerSpread) * len;
        const iy2 = em.y + Math.sin(ang + innerSpread) * len;

        const innerGrad = ctx.createRadialGradient(em.x, em.y, 6, em.x, em.y, len * 0.78);
        innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
        innerGrad.addColorStop(0.35, `${col}cc`);
        innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = innerGrad;
        ctx.beginPath();
        ctx.moveTo(em.x, em.y);
        ctx.lineTo(ix1, iy1);
        ctx.lineTo(ix2, iy2);
        ctx.closePath();
        ctx.fill();
      }
    });

    this._updateAndDrawBokeh(ctx, width, height, dt, nowSec);
    ctx.restore();

    this._drawEqualizer(ctx, width, height, nowSec, bins);

    // 4. Segmented Person: moody club silhouette + dynamic neon laser aura
    if (segmenter && segmenter.hasMask) {
      segmenter.drawPersonLayer(ctx, video, width, height, zoom, sx, sy, {
        auraColor: mainCol,
        darkenPerson: 0.36,
      });
    }

    // 5. Soft party light wash over the whole scene
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const washAlpha = 0.08 + energy * 0.14 + (Math.sin(nowSec * 12) > 0.92 ? 0.1 : 0);
    ctx.fillStyle = mainCol;
    ctx.globalAlpha = washAlpha;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    this._drawCornerScubaCats(ctx, width, height, nowSec, energy);
  }

  _updateAndDrawSmoke(ctx, width, height, dt, nowSec, colors, energy) {
    while (this.smokePuffs.length < 10) {
      this.smokePuffs.push({
        x: Math.random() * width,
        y: height * (0.45 + Math.random() * 0.52),
        vx: (Math.random() - 0.5) * 32,
        vy: -10 - Math.random() * 18,
        r: Math.max(width, height) * (0.18 + Math.random() * 0.16),
        colorIdx: Math.floor(Math.random() * colors.length),
        alpha: 0.12 + Math.random() * 0.12,
      });
    }

    for (const s of this.smokePuffs) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y < -s.r * 0.4) {
        s.y = height + s.r * 0.3;
        s.x = Math.random() * width;
      }
      if (s.x < -s.r) s.x = width + s.r;
      if (s.x > width + s.r) s.x = -s.r;

      const col = colors[(s.colorIdx + Math.floor(nowSec * 0.7)) % colors.length];
      const grad = ctx.createRadialGradient(s.x, s.y, s.r * 0.1, s.x, s.y, s.r);
      grad.addColorStop(0, `${col}40`);
      grad.addColorStop(0.55, 'rgba(180, 190, 220, 0.14)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.globalAlpha = s.alpha + energy * 0.08;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------------- METAL OPTION 1: LAYERED DISCO STAGE ---------------- */
  _renderDiscoLayered(ctx, width, height, video, segmenter, dt, nowSec, energy, bins, zoom, sx, sy) {
    // LAYER A (BEHIND PERSON): Club darken + Sweeping Lasers + Neon Rings + Disco Ball + Confetti
    ctx.save();
    ctx.fillStyle = 'rgba(8, 5, 22, 0.36)';
    ctx.fillRect(0, 0, width, height);

    // Pulsing neon halo rings in background
    for (let r = 0; r < 3; r += 1) {
      const radius = ((nowSec * 140 + r * 110) % (Math.max(width, height) * 0.65)) + 30;
      const col = DISCO_COLORS[(r + Math.floor(nowSec * 3)) % DISCO_COLORS.length];
      ctx.strokeStyle = col;
      ctx.globalAlpha = Math.max(0.05, 0.38 - radius / (Math.max(width, height) * 0.7));
      ctx.lineWidth = 3 + energy * 4;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.48, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Sweeping spotlight laser beams (strictly behind person!)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const origins = [
      { x: 0, y: 0, base: 0.65 },
      { x: width, y: 0, base: Math.PI - 0.65 },
      { x: width * 0.5, y: 0, base: Math.PI * 0.5 },
      { x: 0, y: height * 0.5, base: 0.1 },
      { x: width, y: height * 0.5, base: Math.PI - 0.1 },
      { x: 0, y: height, base: -0.6 },
      { x: width, y: height, base: -Math.PI + 0.6 },
    ];
    origins.forEach((o, idx) => {
      const sweep = Math.sin(nowSec * (2.5 + idx * 0.42) + idx) * 0.52;
      const angle = o.base + sweep;
      const len = Math.max(width, height) * 1.3;
      const spread = 0.13 + energy * 0.09;
      const col = DISCO_COLORS[(idx + Math.floor(nowSec * 4)) % DISCO_COLORS.length];

      const grad = ctx.createRadialGradient(o.x, o.y, 10, o.x, o.y, len);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.42 + energy * 0.35;
      ctx.beginPath();
      ctx.moveTo(o.x, o.y);
      ctx.lineTo(o.x + Math.cos(angle - spread) * len, o.y + Math.sin(angle - spread) * len);
      ctx.lineTo(o.x + Math.cos(angle + spread) * len, o.y + Math.sin(angle + spread) * len);
      ctx.closePath();
      ctx.fill();
    });
    ctx.restore();

    // Glowing bokeh orbs in background
    this._updateAndDrawBokeh(ctx, width, height, dt, nowSec);

    // Rotating Disco Ball at top center
    this._drawDiscoBall(ctx, width * 0.5, 68, 40 + energy * 7, nowSec);

    // Confetti & Equalizer behind person
    this._updateAndDrawConfetti(ctx, width, height, dt, true);
    this._drawEqualizer(ctx, width, height, nowSec, bins);

    // LAYER B (PERSON FOREGROUND): Segmented person on top so spotlights/lasers NEVER cover them
    if (segmenter && segmenter.hasMask) {
      segmenter.drawPersonLayer(ctx, video, width, height, zoom, sx, sy);
    }

    // LAYER C (OVER PERSON): Disco color wash / tint is allowed to colorize the person!
    ctx.save();
    const colorIdx = Math.floor(nowSec * 5) % DISCO_COLORS.length;
    ctx.fillStyle = DISCO_COLORS[colorIdx];
    ctx.globalAlpha = 0.14 + energy * 0.18 + (Math.sin(nowSec * 15) > 0.9 ? 0.08 : 0);
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    this._drawCornerScubaCats(ctx, width, height, nowSec, energy);
  }

  _loadAnimatedGif(url) {
    const state = { frames: [], totalMs: 0, fallbackImg: null };
    const img = new Image();
    img.src = url;
    state.fallbackImg = img;

    if (typeof ImageDecoder !== 'undefined') {
      fetch(url)
        .then((res) => res.arrayBuffer())
        .then(async (buf) => {
          const decoder = new ImageDecoder({ data: buf, type: 'image/gif' });
          await decoder.tracks.ready;
          const count = decoder.tracks.selectedTrack?.frameCount || 1;
          for (let i = 0; i < count; i += 1) {
            const { image } = await decoder.decode({ frameIndex: i });
            const bitmap = await createImageBitmap(image);
            const durMs = Math.max(40, Math.round((image.duration || 80000) / 1000));
            image.close();
            state.frames.push({ bitmap, durMs });
            state.totalMs += durMs;
          }
          decoder.close();
        })
        .catch(() => {});
    }
    return state;
  }

  _getCurrentGifDrawable(nowSec) {
    const { frames, totalMs, fallbackImg } = this.scubaGif;
    if (frames.length > 0 && totalMs > 0) {
      let t = (nowSec * 1000) % totalMs;
      for (const f of frames) {
        if (t < f.durMs) return f.bitmap;
        t -= f.durMs;
      }
      return frames[0].bitmap;
    }
    if (fallbackImg && fallbackImg.complete && fallbackImg.naturalWidth > 0) {
      return fallbackImg;
    }
    return null;
  }

  _drawCornerScubaCats(ctx, width, height, nowSec, energy) {
    const drawable = this._getCurrentGifDrawable(nowSec);
    if (!drawable) return;

    const size = Math.round(Math.min(width, height) * 0.2);
    const pad = 14;
    const bounce = Math.abs(Math.sin(nowSec * 7)) * (4 + energy * 10);
    const y = height - size - pad - bounce;

    // Bottom-left scuba cat
    ctx.drawImage(drawable, pad, y, size, size);

    // Bottom-right scuba cat (mirrored inward)
    ctx.save();
    ctx.translate(width - pad, y);
    ctx.scale(-1, 1);
    ctx.drawImage(drawable, 0, 0, size, size);
    ctx.restore();
  }

  _updateAndDrawBokeh(ctx, width, height, dt, nowSec) {
    while (this.bokeh.length < 10) {
      this.bokeh.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 40,
        vy: -20 - Math.random() * 40,
        r: 14 + Math.random() * 28,
        color: DISCO_COLORS[Math.floor(Math.random() * DISCO_COLORS.length)],
        phase: Math.random() * Math.PI * 2,
      });
    }
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const b of this.bokeh) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y < -40) {
        b.y = height + 40;
        b.x = Math.random() * width;
      }
      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.16 + 0.12 * Math.sin(nowSec * 4 + b.phase);
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawDiscoBall(ctx, cx, cy, r, nowSec) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, cy - r);
    ctx.stroke();

    ctx.fillStyle = '#d4d4e8';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.clip();
    const rows = 6;
    const cols = 10;
    const phase = (nowSec * 1.5) % 1;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const fx = cx - r + ((col + phase) % cols) * ((r * 2) / cols);
        const fy = cy - r + row * ((r * 2) / rows);
        const bright = Math.sin(row * 2.1 + col * 1.7 + nowSec * 9);
        ctx.fillStyle =
          bright > 0.45
            ? '#ffffff'
            : bright > 0
              ? DISCO_COLORS[(row + col) % DISCO_COLORS.length]
              : '#6b7280';
        ctx.fillRect(fx, fy, (r * 2) / cols - 1.5, (r * 2) / rows - 1.5);
      }
    }
    ctx.restore();
  }

  _updateAndDrawConfetti(ctx, width, height, dt, spawnActive) {
    if (spawnActive) {
      while (this.confetti.length < 55) {
        this.confetti.push({
          x: Math.random() * width,
          y: -15 - Math.random() * 80,
          vx: (Math.random() - 0.5) * 160,
          vy: 150 + Math.random() * 230,
          w: 7 + Math.random() * 7,
          h: 5 + Math.random() * 6,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 8,
          color: DISCO_COLORS[Math.floor(Math.random() * DISCO_COLORS.length)],
        });
      }
    }

    for (let i = this.confetti.length - 1; i >= 0; i -= 1) {
      const c = this.confetti[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.rotSpeed * dt;

      if (c.y > height + 20) {
        if (spawnActive) {
          c.y = -15;
          c.x = Math.random() * width;
        } else {
          this.confetti.splice(i, 1);
          continue;
        }
      }

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);
      ctx.restore();
    }
  }

  _drawEqualizer(ctx, width, height, nowSec, bins) {
    const bars = 28;
    const barW = width / bars;
    ctx.save();
    for (let i = 0; i < bars; i += 1) {
      const val = bins
        ? bins[i % bins.length] / 255
        : 0.25 + 0.5 * Math.abs(Math.sin(nowSec * 9 + i * 0.45));
      const bh = 14 + val * 96;
      ctx.fillStyle = DISCO_COLORS[i % DISCO_COLORS.length];
      ctx.globalAlpha = 0.82;
      ctx.fillRect(i * barW + 2, height - bh, barW - 4, bh);
    }
    ctx.restore();
  }

  /* ---------------- CODING MODE: VS CODE (CACHED FOR LOW-END SPEED) + PYTHON WINDOW ---------------- */
  _renderCodingDesktop(ctx, width, height, sceneCanvas, state) {
    if (
      this.vscodeBgCanvas.width !== width ||
      this.vscodeBgCanvas.height !== height ||
      this.vscodeDirty
    ) {
      this.vscodeBgCanvas.width = width;
      this.vscodeBgCanvas.height = height;
      this._paintVsCodeBackdrop(this.vscodeBgCtx, width, height, state);
      this.vscodeDirty = false;
    }

    ctx.drawImage(this.vscodeBgCanvas, 0, 0);

    // 2. Foreground Floating Python OpenCV Window
    const winW = sceneCanvas.width;
    const winH = sceneCanvas.height;
    const winX = width - winW - 20;
    const winY = 56;

    ctx.fillStyle = '#202124';
    ctx.fillRect(winX, winY - 28, winW, winH + 28);
    ctx.strokeStyle = '#3f424e';
    ctx.lineWidth = 1;
    ctx.strokeRect(winX, winY - 28, winW, winH + 28);

    ctx.fillStyle = '#e5e7eb';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Kau goreskan (Python OpenCV)', winX + 12, winY - 9);
    ctx.fillStyle = '#9ca3af';
    ctx.fillText('—    □    ×', winX + winW - 64, winY - 9);

    ctx.drawImage(sceneCanvas, winX, winY, winW, winH);
  }

  _paintVsCodeBackdrop(ctx, width, height, state) {
    // 1. VS Code Background Shell (Shoji Night dark palette matching screenshot)
    ctx.fillStyle = '#0f1117';
    ctx.fillRect(0, 0, width, height);

    // Top title bar
    ctx.fillStyle = '#14161f';
    ctx.fillRect(0, 0, width, 32);
    ctx.strokeStyle = '#232634';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 32);
    ctx.lineTo(width, 32);
    ctx.stroke();

    // VS Code blue ribbon icon
    ctx.fillStyle = '#007acc';
    ctx.fillRect(12, 8, 14, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.fillText('</>', 12, 18);

    // Menu bar items
    ctx.fillStyle = '#c5cad8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('File   Edit   Selection   View   Go   Run   ...', 36, 20);

    // Center search bar
    const searchW = 300;
    const searchX = (width - searchW) * 0.5;
    ctx.fillStyle = '#1d202c';
    ctx.strokeStyle = '#2e3346';
    ctx.fillRect(searchX, 5, searchW, 22);
    ctx.strokeRect(searchX, 5, searchW, 22);
    ctx.fillStyle = '#9ca3af';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('Kau goreskan [Administrator]', searchX + 12, 19);

    // Top-right window controls
    ctx.fillStyle = '#9ca3af';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('—    □    ×', width - 70, 20);

    // Left Activity Bar
    ctx.fillStyle = '#14161f';
    ctx.fillRect(0, 32, 46, height - 54);
    ctx.strokeStyle = '#232634';
    ctx.beginPath();
    ctx.moveTo(46, 32);
    ctx.lineTo(46, height - 22);
    ctx.stroke();

    // Active indicator on Explorer icon
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 42, 2, 28);

    // Activity Bar Icons (drawn cleanly)
    this._drawActivityIcons(ctx);

    // Explorer Sidebar
    ctx.fillStyle = '#11131a';
    ctx.fillRect(46, 32, 198, height - 54);
    ctx.strokeStyle = '#232634';
    ctx.beginPath();
    ctx.moveTo(244, 32);
    ctx.lineTo(244, height - 22);
    ctx.stroke();

    ctx.fillStyle = '#9ca3af';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText('EXPLORER', 58, 52);
    ctx.fillText('...', 222, 52);

    ctx.fillStyle = '#e5e7eb';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText('v  DISCO', 56, 74);

    const treeItems = [
      { name: 'dist', type: 'folder', color: '#f472b6', indent: 0, open: false },
      { name: 'node_modules', type: 'folder', color: '#34d399', indent: 0, open: false },
      { name: 'public', type: 'folder', color: '#38bdf8', indent: 0, open: false },
      { name: 'src', type: 'folder', color: '#4ade80', indent: 0, open: true },
      { name: 'audio.py', type: 'py', color: '#3b82f6', indent: 1 },
      { name: 'effects.py', type: 'py', color: '#3b82f6', indent: 1 },
      { name: 'gestures.py', type: 'py', color: '#3b82f6', indent: 1 },
      { name: 'main.py', type: 'py', color: '#facc15', indent: 1, active: true },
      { name: 'segmenter.py', type: 'py', color: '#3b82f6', indent: 1 },
      { name: 'style.css', type: 'css', color: '#a855f7', indent: 1 },
      { name: '.gitignore', type: 'git', color: '#f97316', indent: 0 },
      { name: 'index.html', type: 'html', color: '#fb923c', indent: 0 },
      { name: 'package.json', type: 'json', color: '#22c55e', indent: 0 },
      { name: 'vercel.json', type: 'vercel', color: '#e5e7eb', indent: 0 },
    ];

    treeItems.forEach((item, idx) => {
      const y = 96 + idx * 22;
      if (y > height - 76) return;
      if (item.active) {
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(46, y - 14, 198, 21);
      }
      const ix = 62 + item.indent * 14;
      this._drawExplorerIcon(ctx, item.type, item.color, ix, y - 10, item.open);

      ctx.fillStyle = item.active ? '#ffffff' : '#cbd5e1';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(item.name, ix + 18, y);
    });

    // Bottom Explorer sections
    ctx.strokeStyle = '#232634';
    ctx.beginPath();
    ctx.moveTo(46, height - 68);
    ctx.lineTo(244, height - 68);
    ctx.moveTo(46, height - 45);
    ctx.lineTo(244, height - 45);
    ctx.stroke();
    ctx.fillStyle = '#9ca3af';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('>  OUTLINE', 56, height - 53);
    ctx.fillText('>  TIMELINE', 56, height - 30);

    // Editor Tab Bar
    ctx.fillStyle = '#14161f';
    ctx.fillRect(244, 32, width - 244, 34);

    // Tab 1: index.html
    ctx.fillStyle = '#14161f';
    ctx.fillRect(244, 32, 118, 34);
    this._drawExplorerIcon(ctx, 'html', '#fb923c', 256, 44, false);
    ctx.fillStyle = '#9ca3af';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('index.html', 274, 53);

    // Tab 2: main.py (Active)
    ctx.fillStyle = '#0f1117';
    ctx.fillRect(362, 32, 126, 34);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(362, 32, 126, 2);
    this._drawExplorerIcon(ctx, 'py', '#facc15', 374, 44, false);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('main.py', 392, 53);
    ctx.fillStyle = '#9ca3af';
    ctx.fillText('×', 470, 53);

    // Breadcrumb
    ctx.fillStyle = '#9ca3af';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('src  >  main.py', 258, 82);

    // Python code lines in editor
    ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
    PYTHON_CODE_LINES.forEach((line, idx) => {
      const ly = 104 + idx * 20;
      if (ly > height - 188) return;
      ctx.fillStyle = '#4b5563';
      ctx.fillText(String(idx + 1).padStart(2, ' '), 256, ly);
      ctx.fillStyle = line.color;
      ctx.fillText(line.text, 286, ly);
    });

    // Integrated Terminal at bottom
    const termY = height - 172;
    ctx.fillStyle = '#0f1117';
    ctx.fillRect(244, termY, width - 244, 150);
    ctx.strokeStyle = '#232634';
    ctx.beginPath();
    ctx.moveTo(244, termY);
    ctx.lineTo(width, termY);
    ctx.stroke();

    ctx.fillStyle = '#9ca3af';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.fillText('PROBLEMS      OUTPUT      DEBUG CONSOLE', 258, termY + 18);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('TERMINAL', 500, termY + 18);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(498, termY + 23, 56, 2);
    ctx.fillStyle = '#9ca3af';
    ctx.fillText('PORTS      DEVDB', 572, termY + 18);

    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#34d399';
    ctx.fillText('hmzin on D:/Hudi/Projects/cool/disco (main)', 258, termY + 44);
    ctx.fillStyle = '#facc15';
    ctx.fillText('# python main.py', 258, termY + 62);

    this.terminalLogs.forEach((log, idx) => {
      ctx.fillStyle = log.includes('[TRIGGER]') || log.includes('[FX]') ? '#fde047' : '#93c5fd';
      ctx.fillText(log, 258, termY + 82 + idx * 16);
    });

    // Bottom Status Bar (matching Shoji Night dark bar)
    ctx.fillStyle = '#14161f';
    ctx.fillRect(0, height - 22, width, 22);
    ctx.strokeStyle = '#232634';
    ctx.beginPath();
    ctx.moveTo(0, height - 22);
    ctx.lineTo(width, height - 22);
    ctx.stroke();

    ctx.fillStyle = '#9ca3af';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('0   0   Turbo v3.30.0   Connected to Discord', 14, height - 7);
    ctx.fillText(
      `Ln 1, Col 1   Spaces: 2   UTF-8   LF   {} Python   Gesture: ${state.gesture.toUpperCase()}   Shoji Night`,
      width - 510,
      height - 7
    );
  }

  _drawActivityIcons(ctx) {
    ctx.save();
    ctx.strokeStyle = '#8b93a7';
    ctx.lineWidth = 1.6;

    // 1. Explorer (white active)
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(16, 46, 12, 16);
    ctx.strokeRect(19, 43, 12, 16);

    // 2. Blocks / Extensions + blue badge '1'
    ctx.strokeStyle = '#8b93a7';
    ctx.strokeRect(15, 86, 8, 8);
    ctx.strokeRect(24, 86, 8, 8);
    ctx.strokeRect(15, 95, 8, 8);
    ctx.fillStyle = '#007acc';
    ctx.beginPath();
    ctx.arc(31, 102, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.fillText('1', 28, 105);

    // 3. Search magnifying glass
    ctx.beginPath();
    ctx.arc(21, 134, 6, 0, Math.PI * 2);
    ctx.moveTo(26, 139);
    ctx.lineTo(31, 144);
    ctx.stroke();

    // 4. Git Source Control
    ctx.beginPath();
    ctx.arc(18, 168, 2.5, 0, Math.PI * 2);
    ctx.arc(18, 182, 2.5, 0, Math.PI * 2);
    ctx.arc(28, 174, 2.5, 0, Math.PI * 2);
    ctx.moveTo(18, 170.5);
    ctx.lineTo(18, 179.5);
    ctx.moveTo(18, 175);
    ctx.lineTo(25.5, 174);
    ctx.stroke();

    // 5. Debug / Extensions square
    ctx.strokeRect(16, 206, 14, 14);

    // 6. Bottom Settings Gear
    ctx.beginPath();
    ctx.arc(23, 666, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawExplorerIcon(ctx, type, color, x, y, isOpen) {
    ctx.save();
    if (type === 'folder') {
      ctx.fillStyle = '#9ca3af';
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(isOpen ? 'v' : '>', x - 9, y + 9);
      ctx.fillStyle = color;
      ctx.fillRect(x, y + 2, 13, 9);
      ctx.fillRect(x, y, 6, 3);
    } else if (type === 'py') {
      ctx.fillStyle = color;
      ctx.fillRect(x, y + 1, 13, 11);
      ctx.fillStyle = '#0f1117';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.fillText('PY', x + 1, y + 9);
    } else if (type === 'html') {
      ctx.fillStyle = color;
      ctx.fillRect(x, y + 1, 12, 11);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.fillText('5', x + 3, y + 9);
    } else if (type === 'css') {
      ctx.fillStyle = color;
      ctx.fillRect(x, y + 1, 12, 11);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 8px system-ui, sans-serif';
      ctx.fillText('#', x + 3, y + 9);
    } else if (type === 'vercel') {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x + 6, y + 1);
      ctx.lineTo(x + 12, y + 11);
      ctx.lineTo(x, y + 11);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 6, y + 6, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- LIKE PULSES & BANNER ---------------- */
  _updateLikePulses(ctx, dt) {
    for (let i = this.likePulses.length - 1; i >= 0; i -= 1) {
      const p = this.likePulses[i];
      p.radius += dt * 260;
      p.alpha -= dt * 1.4;
      if (p.alpha <= 0) {
        this.likePulses.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = `rgba(34, 211, 238, ${p.alpha})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawMusicBanner(ctx, width, height, timer) {
    const alpha = Math.min(1, timer * 1.5);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#22d3ee';
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 16;
    ctx.fillText('MUSIC ON!', width * 0.5, height * 0.16);
    ctx.restore();
  }
}
