/* Finds vehicles, people and animals in a camera frame, off the main thread so the picture stays smooth. */
let detector = null;
const LABELS = ['person', 'bicycle', 'car', 'motorcycle', 'bus', 'truck', 'dog', 'cow', 'horse', 'sheep'];

async function start(files) {
  const { ObjectDetector } = await import(files.bundle);
  // On the CPU on purpose: the fog filter needs the whole GPU to keep the picture smooth.
  detector = await ObjectDetector.createFromOptions(
    { wasmLoaderPath: files.loader, wasmBinaryPath: files.wasm },
    { baseOptions: { modelAssetPath: files.model, delegate: 'CPU' }, runningMode: 'IMAGE',
      scoreThreshold: 0.4, maxResults: 10, categoryAllowlist: LABELS });
}

self.onmessage = async (event) => {
  const message = event.data;
  try {
    if (message.files) {
      await start(message.files);
      self.postMessage({ ready: true });
      return;
    }
    const { width, height } = message.frame;
    const found = detector.detect(message.frame).detections;
    message.frame.close();
    self.postMessage({ id: message.id, boxes: found.map((d) => ({
      label: d.categories[0].categoryName, score: d.categories[0].score,
      x: d.boundingBox.originX / width, y: d.boundingBox.originY / height,
      w: d.boundingBox.width / width, h: d.boundingBox.height / height })) });
  } catch (error) {
    self.postMessage({ failed: String(error && error.message || error) });
  }
};
