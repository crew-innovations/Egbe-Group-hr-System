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

export async function descriptorFromImage(source) {
  const face = await api();
  await loadFaceModels();
  const detection = await face
    .detectSingleFace(source, new face.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.4 }))
    .withFaceLandmarks()
    .withFaceDescriptor();
  if (!detection) return null;
  return Array.from(detection.descriptor);
}

export function dataUrlFromCanvas(canvas, quality = 0.85) {
  return canvas.toDataURL('image/jpeg', quality);
}

export async function captureFromVideo(video) {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth || 640;
  canvas.height = video.videoHeight || 480;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const photo = dataUrlFromCanvas(canvas);
  const descriptor = await descriptorFromImage(canvas);
  return { photo, descriptor };
}
