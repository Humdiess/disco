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
  update(video, nowMs) {
    if (!this.segmenter || !video || video.readyState < 2) {
      return false;
    }
    if (video.currentTime === this.lastVideoTime || nowMs - this.lastSegMs < 66) {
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
   */
  drawPersonLayer(targetCtx, video, cw, ch, zoom, sx, sy) {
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

    targetCtx.drawImage(this.personCanvas, 0, 0, cw, ch);
  }
}
