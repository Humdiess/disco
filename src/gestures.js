import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

export const GESTURES = {
  NONE: 'none',
  LIKE: 'like',
  DISLIKE: 'dislike',
  LOVE: 'love',
  METAL: 'metal',
};

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getPalmScale(lm) {
  // Use max of palm height (0->9) and palm width (5->17) to resist foreshortening
  return Math.max(dist(lm[0], lm[9]), dist(lm[5], lm[17]), 0.08);
}

function isFingerExtended(lm, mcpIdx, pipIdx, tipIdx, palmSize) {
  const wrist = lm[0];
  return (
    dist(wrist, lm[tipIdx]) > dist(wrist, lm[pipIdx]) * 1.04 &&
    dist(lm[mcpIdx], lm[tipIdx]) > palmSize * 0.42
  );
}

function isFingerCurled(lm, pipIdx, tipIdx) {
  const wrist = lm[0];
  return dist(wrist, lm[tipIdx]) < dist(wrist, lm[pipIdx]) * 1.18;
}

/**
 * Classify a single hand's 21 landmarks into like / dislike / metal / none.
 * Note: LOVE is a two-hand heart gesture handled in classifyHands().
 */
export function classifySingleHand(lm) {
  const wrist = lm[0];
  const thumbMcp = lm[2];
  const thumbIp = lm[3];
  const thumbTip = lm[4];
  const indexMcp = lm[5];
  const middleMcp = lm[9];

  const palmSize = getPalmScale(lm);

  const indexExt = isFingerExtended(lm, 5, 6, 8, palmSize);
  const middleExt = isFingerExtended(lm, 9, 10, 12, palmSize);
  const ringExt = isFingerExtended(lm, 13, 14, 16, palmSize);
  const pinkyExt = isFingerExtended(lm, 17, 18, 20, palmSize);

  const curledCount = [
    isFingerCurled(lm, 6, 8),
    isFingerCurled(lm, 10, 12),
    isFingerCurled(lm, 14, 16),
    isFingerCurled(lm, 18, 20),
  ].filter(Boolean).length;

  // 1. METAL: Index + Pinky extended, Middle + Ring not extended
  if (indexExt && pinkyExt && !middleExt && !ringExt) {
    return {
      gesture: GESTURES.METAL,
      origin: { x: middleMcp.x, y: middleMcp.y },
    };
  }

  // 2. LIKE / DISLIKE: At least 3 fingers curled, thumb extended vertically
  const thumbExtended =
    dist(thumbTip, indexMcp) > palmSize * 0.38 &&
    dist(wrist, thumbTip) > dist(wrist, thumbIp) * 1.01;

  if (curledCount >= 3 && thumbExtended) {
    const dy = thumbTip.y - thumbMcp.y;
    if (dy < -palmSize * 0.28 && thumbTip.y < indexMcp.y - palmSize * 0.1) {
      return {
        gesture: GESTURES.LIKE,
        origin: { x: thumbTip.x, y: thumbTip.y },
      };
    }
    if (dy > palmSize * 0.28 && thumbTip.y > indexMcp.y + palmSize * 0.1) {
      return {
        gesture: GESTURES.DISLIKE,
        origin: { x: thumbTip.x, y: thumbTip.y },
      };
    }
  }

  return { gesture: GESTURES.NONE, origin: { x: middleMcp.x, y: middleMcp.y } };
}

/**
 * Classify all detected hands.
 * LOVE = two hands forming a heart (forgiving thresholds for natural hand poses).
 */
export function classifyHands(landmarksList) {
  if (!landmarksList || landmarksList.length === 0) {
    return { gesture: GESTURES.NONE, origin: { x: 0.5, y: 0.5 }, hands: [], handGestures: [] };
  }

  const handGestures = landmarksList.map((lm) => classifySingleHand(lm).gesture);

  // Two-hand heart: both hands close together forming a heart arch
  if (landmarksList.length >= 2) {
    const a = landmarksList[0];
    const b = landmarksList[1];
    const palm = Math.max(getPalmScale(a), getPalmScale(b), 0.09);

    const topDist = Math.min(
      dist(a[8], b[8]),
      dist(a[12], b[12]),
      dist(a[8], b[12]),
      dist(a[12], b[8])
    );
    const thumbDist = Math.min(dist(a[4], b[4]), dist(a[3], b[3]));
    const topY = (a[8].y + b[8].y) * 0.5;
    const bottomY = (a[4].y + b[4].y) * 0.5;
    const handsNear = dist(a[9], b[9]) < palm * 3.2;

    if (
      handsNear &&
      topDist < palm * 1.9 &&
      thumbDist < palm * 2.1 &&
      topY < bottomY + palm * 0.55
    ) {
      return {
        gesture: GESTURES.LOVE,
        origin: {
          x: (a[8].x + b[8].x + a[4].x + b[4].x) * 0.25,
          y: (a[8].y + b[8].y + a[4].y + b[4].y) * 0.25,
        },
        hands: landmarksList,
        handGestures: landmarksList.map(() => GESTURES.LOVE),
      };
    }
  }

  const priority = {
    [GESTURES.METAL]: 4,
    [GESTURES.LOVE]: 3,
    [GESTURES.DISLIKE]: 2,
    [GESTURES.LIKE]: 1,
    [GESTURES.NONE]: 0,
  };

  let best = { gesture: GESTURES.NONE, origin: { x: 0.5, y: 0.5 } };
  for (const lm of landmarksList) {
    const res = classifySingleHand(lm);
    if (priority[res.gesture] > priority[best.gesture]) {
      best = res;
    }
  }

  return { ...best, hands: landmarksList, handGestures };
}

export class GestureTracker {
  constructor() {
    this.landmarker = null;
    this.lastVideoTime = -1;
    this.lastDetectMs = 0;
    this.stableGesture = GESTURES.NONE;
    this.noneCount = 0;
    this.lastOrigin = { x: 0.5, y: 0.5 };
    this.lastHands = [];
    this.lastHandGestures = [];
  }

  async init() {
    const vision = await FilesetResolver.forVisionTasks('/wasm');
    this.landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: MODEL_URL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.35,
      minHandPresenceConfidence: 0.35,
      minTrackingConfidence: 0.35,
    });
  }

  detect(video, nowMs, minIntervalMs = 75) {
    if (!this.landmarker || video.readyState < 2) {
      return {
        gesture: this.stableGesture,
        origin: this.lastOrigin,
        hands: this.lastHands,
        handGestures: this.lastHandGestures,
      };
    }

    if (video.currentTime === this.lastVideoTime || nowMs - this.lastDetectMs < minIntervalMs) {
      return {
        gesture: this.stableGesture,
        origin: this.lastOrigin,
        hands: this.lastHands,
        handGestures: this.lastHandGestures,
      };
    }
    this.lastVideoTime = video.currentTime;
    this.lastDetectMs = nowMs;

    const result = this.landmarker.detectForVideo(video, nowMs);
    const raw = classifyHands(result.landmarks);
    this.lastHands = raw.hands;
    this.lastHandGestures = raw.handGestures;

    if (raw.gesture === GESTURES.NONE) {
      this.noneCount += 1;
      if (this.noneCount >= 8) {
        this.stableGesture = GESTURES.NONE;
      }
    } else {
      this.noneCount = 0;
      this.stableGesture = raw.gesture;
      this.lastOrigin = raw.origin;
    }

    return {
      gesture: this.stableGesture,
      rawGesture: raw.gesture,
      origin: this.lastOrigin,
      hands: this.lastHands,
      handGestures: this.lastHandGestures,
    };
  }
}
