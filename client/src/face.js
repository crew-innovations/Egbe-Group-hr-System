const MODEL_URL = 'https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights';
let faceapi = null;
let loading = null;

async function api() {
  if (!faceapi) {
    faceapi = await import('face-api.js');
  }
  return faceapi;
}

export async function loadFaceModels() {
  const face = await api();
  if (!loading) {
    loading = Promise.all([
      face.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      face.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      face.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);
  }
  await loading;
}

function avgPoint(points) {
  const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function sampleDarkRatio(ctx, x0, y0, x1, y1, steps = 18) {
  let dark = 0;
  let total = 0;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    const pixel = ctx.getImageData(Math.max(0, x), Math.max(0, y), 1, 1).data;
    const luma = (pixel[0] * 0.299) + (pixel[1] * 0.587) + (pixel[2] * 0.114);
    total += 1;
    if (luma < 70) dark += 1;
  }
  return total ? dark / total : 0;
}

/** Landmark / image heuristics for pose + accessories (cap, glasses). */
export function assessFaceQuality(detection, canvas) {
  if (!detection?.landmarks || !detection?.detection) {
    return { ok: false, guidance: 'Face the camera', issues: ['no_face'], yaw: 0 };
  }
  const positions = detection.landmarks.positions;
  const box = detection.detection.box;
  const leftEye = avgPoint(positions.slice(36, 42));
  const rightEye = avgPoint(positions.slice(42, 48));
  const nose = positions[30];
  const leftBrow = avgPoint(positions.slice(17, 22));
  const rightBrow = avgPoint(positions.slice(22, 27));
  const brow = { x: (leftBrow.x + rightBrow.x) / 2, y: (leftBrow.y + rightBrow.y) / 2 };
  const eyeMid = { x: (leftEye.x + rightEye.x) / 2, y: (leftEye.y + rightEye.y) / 2 };
  const eyeDist = Math.max(1, rightEye.x - leftEye.x);
  const yaw = (nose.x - eyeMid.x) / eyeDist;
  const issues = [];
  let guidance = 'Hold still — scanning…';

  if (yaw > 0.18) {
    issues.push('look_left');
    guidance = 'Turn your face slightly left toward the camera';
  } else if (yaw < -0.18) {
    issues.push('look_right');
    guidance = 'Turn your face slightly right toward the camera';
  } else if (Math.abs(yaw) > 0.1) {
    issues.push('look_center');
    guidance = 'Look straight at the camera';
  }

  const foreheadRatio = (brow.y - box.y) / Math.max(1, box.height);
  if (foreheadRatio < 0.11) {
    issues.push('cap');
    guidance = 'Remove any cap or hat and try again';
  }

  if (canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      const leftFrame = sampleDarkRatio(ctx, leftBrow.x, leftBrow.y, leftEye.x, leftEye.y);
      const rightFrame = sampleDarkRatio(ctx, rightBrow.x, rightBrow.y, rightEye.x, rightEye.y);
      const bridge = sampleDarkRatio(ctx, leftEye.x, (leftBrow.y + leftEye.y) / 2, rightEye.x, (rightBrow.y + rightEye.y) / 2);
      if ((leftFrame > 0.45 && rightFrame > 0.45) || bridge > 0.55) {
        issues.push('glasses');
        guidance = 'Remove glasses and try again';
      }
    }
  }

  const score = detection.detection.score || 0;
  if (score < 0.55) {
    issues.push('unclear');
    guidance = 'Move closer and face the light';
  }

  const blocking = issues.filter((item) => item !== 'look_center');
  const ok = blocking.length === 0 && Math.abs(yaw) <= 0.1;
  if (ok) guidance = 'Face looks good — signing in…';
  return { ok, guidance, issues, yaw };
}

export async function descriptorFromImage(source) {
  const face = await api();
  await loadFaceModels();
  const detection = await face
    .detectSingleFace(source, new face.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 }))
    .withFaceLandmarks()
    .withFaceDescriptor();
  if (!detection) return null;
  return Array.from(detection.descriptor);
}

export function dataUrlFromCanvas(canvas, quality = 0.85) {
  return canvas.toDataURL('image/jpeg', quality);
}

export async function captureFromVideo(video) {
  const analyzed = await analyzeVideoFrame(video);
  return {
    photo: analyzed.photo,
    descriptor: analyzed.descriptor,
    quality: analyzed.quality,
  };
}

/** Live frame analysis for guided auto sign-in. */
export async function analyzeVideoFrame(video) {
  const face = await api();
  await loadFaceModels();
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const photo = dataUrlFromCanvas(canvas);
  const detection = await face
    .detectSingleFace(canvas, new face.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.45 }))
    .withFaceLandmarks()
    .withFaceDescriptor();
  if (!detection) {
    return {
      photo,
      descriptor: null,
      quality: { ok: false, guidance: 'Show your face clearly in the frame', issues: ['no_face'], yaw: 0 },
    };
  }
  const quality = assessFaceQuality(detection, canvas);
  return {
    photo,
    descriptor: Array.from(detection.descriptor),
    quality,
  };
}
