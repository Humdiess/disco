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
    if (video.currentTime === this.lastVideoTime) {
      return this.hasMask;
    }
    this.lastVideoTime = video.currentTime;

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
   * Draws only the segmented person (mirrored + cover-cropped) onto targetCtx.
   */
  drawPersonLayer(targetCtx, video, cw, ch, zoom, sx, sy) {
    if (!this.hasMask || !video || video.readyState < 2) return;

    if (this.personCanvas.width !== cw || this.personCanvas.height !== ch) {
      this.personCanvas.width = cw;
      this.personCanvas.height = ch;
    }

    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.max(cw / vw, ch / vh) * zoom;
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (cw - dw) * 0.5 + sx;
    const dy = (ch - dh) * 0.5 + sy;

    const pCtx = this.personCtx;
    pCtx.clearRect(0, 0, cw, ch);

    // Draw mirrored mask
    pCtx.save();
    pCtx.globalCompositeOperation = 'source-over';
    pCtx.translate(cw, 0);
    pCtx.scale(-1, 1);
    pCtx.drawImage(this.maskCanvas, cw - dx - dw, dy, dw, dh);

    // Keep only video pixels inside the person mask
    pCtx.globalCompositeOperation = 'source-in';
    pCtx.drawImage(video, cw - dx - dw, dy, dw, dh);
    pCtx.restore();

    targetCtx.drawImage(this.personCanvas, 0, 0);
  }
}
