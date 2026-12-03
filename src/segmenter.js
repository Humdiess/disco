import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

const SEGMENTER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

/**
 * PersonSegmenter:
 * Uses MediaPipe Selfie Segmenter to isolate the person foreground
 * so disco spotlights/lasers render behind the person while color wash tints over them.
 */
export class PersonSegmenter {
  constructor() {
    this.segmenter = null;
    this.lastVideoTime = -1;
    this.lastSegMs = 0;
    this.maskCanvas = document.createElement('canvas');
    this.maskCtx = this.maskCanvas.getContext('2d');
    this.personCanvas = document.createElement('canvas');
    this.personCtx = this.personCanvas.getContext('2d');
    this.auraCanvas = document.createElement('canvas');
    this.auraCtx = this.auraCanvas.getContext('2d');
    this.imageData = null;
    this.hasMask = false;
  }

  async init() {
    const vision = await FilesetResolver.forVisionTasks('/wasm');
    this.segmenter = await ImageSegmenter.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: SEGMENTER_MODEL_URL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
  }

  /**
   * Updates internal person mask from the current video frame.
   */
  update(video, nowMs, minIntervalMs = 100) {
    if (!this.segmenter || !video || video.readyState < 2) {
      return false;
    }
    if (video.currentTime === this.lastVideoTime || nowMs - this.lastSegMs < minIntervalMs) {
      return this.hasMask;
    }
    this.lastVideoTime = video.currentTime;
    this.lastSegMs = nowMs;

    const result = this.segmenter.segmentForVideo(video, nowMs);
    const masks = result.confidenceMasks;
    if (!masks || masks.length === 0) {
      return false;
    }

    const mask = masks[0];
    const mw = mask.width;
    const mh = mask.height;
    const data = mask.getAsFloat32Array();

    if (this.maskCanvas.width !== mw || this.maskCanvas.height !== mh) {
      this.maskCanvas.width = mw;
      this.maskCanvas.height = mh;
      this.imageData = this.maskCtx.createImageData(mw, mh);
    }

    const pixels = this.imageData.data;
    for (let i = 0; i < data.length; i += 1) {
      // Soft threshold for clean anti-aliased person edges
      const conf = data[i];
      const alpha = conf > 0.55 ? 255 : conf > 0.3 ? Math.floor(((conf - 0.3) / 0.25) * 255) : 0;
      const idx = i * 4;
      pixels[idx] = 255;
      pixels[idx + 1] = 255;
      pixels[idx + 2] = 255;
      pixels[idx + 3] = alpha;
    }

    this.maskCtx.putImageData(this.imageData, 0, 0);
    mask.close();
    this.hasMask = true;
    return true;
  }

  /**
   * Draws only the segmented person (mirrored + cover-cropped) at 0.5x scale for low-end speed.
   * Optional auraColor draws a glowing laser rim aura behind the person!
   */
  drawPersonLayer(targetCtx, video, cw, ch, zoom, sx, sy, options = {}) {
    if (!this.hasMask || !video || video.readyState < 2) return;

    const pw = Math.max(160, Math.floor(cw * 0.5));
    const ph = Math.max(160, Math.floor(ch * 0.5));

    if (this.personCanvas.width !== pw || this.personCanvas.height !== ph) {
      this.personCanvas.width = pw;
      this.personCanvas.height = ph;
    }

    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const scale = Math.max(pw / vw, ph / vh) * zoom;
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (pw - dw) * 0.5 + sx * 0.5;
    const dy = (ph - dh) * 0.5 + sy * 0.5;

    // Optional laser aura around segmented person
    if (options.auraColor) {
      if (this.auraCanvas.width !== pw || this.auraCanvas.height !== ph) {
        this.auraCanvas.width = pw;
        this.auraCanvas.height = ph;
      }
      const aCtx = this.auraCtx;
      aCtx.clearRect(0, 0, pw, ph);
      aCtx.save();
      aCtx.translate(pw, 0);
      aCtx.scale(-1, 1);
      aCtx.drawImage(this.maskCanvas, pw - dx - dw, dy, dw, dh);
      aCtx.globalCompositeOperation = 'source-in';
      aCtx.fillStyle = options.auraColor;
      aCtx.fillRect(0, 0, pw, ph);
      aCtx.restore();

      targetCtx.save();
      targetCtx.globalCompositeOperation = 'screen';
      targetCtx.globalAlpha = 0.65;
      // Draw slightly offset/expanded passes for fast aura without shadowBlur
      const off = 4;
      targetCtx.drawImage(this.auraCanvas, -off, 0, cw + off * 2, ch);
      targetCtx.drawImage(this.auraCanvas, 0, -off, cw, ch + off * 2);
      targetCtx.restore();
    }

    const pCtx = this.personCtx;
    pCtx.clearRect(0, 0, pw, ph);

    pCtx.save();
    pCtx.globalCompositeOperation = 'source-over';
    pCtx.translate(pw, 0);
    pCtx.scale(-1, 1);
    pCtx.drawImage(this.maskCanvas, pw - dx - dw, dy, dw, dh);

    pCtx.globalCompositeOperation = 'source-in';
    pCtx.drawImage(video, pw - dx - dw, dy, dw, dh);
    pCtx.restore();

    if (options.darkenPerson) {
      pCtx.save();
      pCtx.globalCompositeOperation = 'source-atop';
      pCtx.fillStyle = `rgba(4, 6, 16, ${options.darkenPerson})`;
      pCtx.fillRect(0, 0, pw, ph);
      pCtx.restore();
    }

    targetCtx.drawImage(this.personCanvas, 0, 0, cw, ch);
  }
}
