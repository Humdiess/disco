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

function isFingerExtended(lm, mcpIdx, pipIdx, tipIdx, palmSize) {
  const wrist = lm[0];
  return (
    dist(wrist, lm[tipIdx]) > dist(wrist, lm[pipIdx]) * 1.1 &&
    dist(lm[mcpIdx], lm[tipIdx]) > palmSize * 0.58
  );
}

function isFingerCurled(lm, pipIdx, tipIdx) {
  const wrist = lm[0];
  return dist(wrist, lm[tipIdx]) < dist(wrist, lm[pipIdx]) * 1.12;
}

/**
 * Classify a single hand's 21 landmarks into like / dislike / metal / none.
 * Note: LOVE is strictly a two-hand heart gesture handled in classifyHands().
 */
export function classifySingleHand(lm) {
  const wrist = lm[0];
  const thumbMcp = lm[2];
  const thumbIp = lm[3];
  const thumbTip = lm[4];
  const indexMcp = lm[5];
  const middleMcp = lm[9];

  const palmSize = Math.max(dist(wrist, middleMcp), 0.04);

  const indexExt = isFingerExtended(lm, 5, 6, 8, palmSize);
  const pinkyExt = isFingerExtended(lm, 17, 18, 20, palmSize);

  const indexCurled = isFingerCurled(lm, 6, 8);
  const middleCurled = isFingerCurled(lm, 10, 12);
  const ringCurled = isFingerCurled(lm, 14, 16);
  const pinkyCurled = isFingerCurled(lm, 18, 20);

  // 1. METAL: Index + Pinky extended, Middle + Ring curled
  if (indexExt && pinkyExt && middleCurled && ringCurled) {
    return {
      gesture: GESTURES.METAL,
      origin: { x: lm[9].x, y: lm[9].y },
    };
  }

  // 2. LIKE / DISLIKE: 4 fingers curled, thumb extended vertically
  const allFourCurled = indexCurled && middleCurled && ringCurled && pinkyCurled;
  const thumbExtended =
    dist(thumbTip, indexMcp) > palmSize * 0.48 &&
    dist(wrist, thumbTip) > dist(wrist, thumbIp) * 1.05;

  if (allFourCurled && thumbExtended) {
    const dy = thumbTip.y - thumbMcp.y;
    if (dy < -palmSize * 0.38) {
      return {
        gesture: GESTURES.LIKE,
        origin: { x: thumbTip.x, y: thumbTip.y },
      };
    }
    if (dy > palmSize * 0.38) {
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
 * LOVE = two hands forming a heart (top fingers close + bottom thumbs close).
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
    const palm = Math.max(dist(a[0], a[9]), dist(b[0], b[9]), 0.05);

    const topDist = Math.min(dist(a[8], b[8]), dist(a[12], b[12]));
    const thumbDist = dist(a[4], b[4]);
    const topY = (a[8].y + b[8].y) * 0.5;
    const bottomY = (a[4].y + b[4].y) * 0.5;
    const wristsSeparated = Math.abs(a[0].x - b[0].x) > palm * 0.35;

    if (topDist < palm * 1.35 && thumbDist < palm * 1.35 && topY < bottomY + palm * 0.35 && wristsSeparated) {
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
    this.stableGesture = GESTURES.NONE;
    this.candidateGesture = GESTURES.NONE;
    this.candidateCount = 0;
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
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
  }

  detect(video, nowMs) {
    if (!this.landmarker || video.readyState < 2) {
      return {
        gesture: this.stableGesture,
        origin: this.lastOrigin,
        hands: this.lastHands,
        handGestures: this.lastHandGestures,
      };
    }

    if (video.currentTime === this.lastVideoTime) {
      return {
        gesture: this.stableGesture,
        origin: this.lastOrigin,
        hands: this.lastHands,
        handGestures: this.lastHandGestures,
      };
    }
    this.lastVideoTime = video.currentTime;

    const result = this.landmarker.detectForVideo(video, nowMs);
    const raw = classifyHands(result.landmarks);
    this.lastHands = raw.hands;
    this.lastHandGestures = raw.handGestures;

    if (raw.gesture === GESTURES.NONE) {
      this.noneCount += 1;
      this.candidateCount = 0;
      if (this.noneCount >= 6) {
        this.stableGesture = GESTURES.NONE;
      }
    } else {
      this.noneCount = 0;
      if (raw.gesture === this.stableGesture) {
        this.lastOrigin = raw.origin;
        this.candidateCount = 0;
      } else if (raw.gesture === this.candidateGesture) {
        this.candidateCount += 1;
        if (this.candidateCount >= 2) {
          this.stableGesture = raw.gesture;
          this.lastOrigin = raw.origin;
          this.candidateCount = 0;
        }
      } else {
        this.candidateGesture = raw.gesture;
        this.candidateCount = 1;
      }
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
