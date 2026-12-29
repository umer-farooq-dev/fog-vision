/* Finds vehicles, people and animals in a camera frame, off the main thread so the picture stays smooth. */
let detector = null;
const LABELS = ['person', 'bicycle', 'car', 'motorcycle', 'bus', 'truck', 'dog', 'cow', 'horse', 'sheep'];

async function start(files) {
  const { ObjectDetector } = await import(files.bundle);
  const wasm = { wasmLoaderPath: files.loader, wasmBinaryPath: files.wasm };
  const create = (model, delegate) => ObjectDetector.createFromOptions(wasm, {
    baseOptions: { modelAssetPath: model, delegate }, runningMode: 'IMAGE',
    scoreThreshold: 0.4, maxResults: 10, categoryAllowlist: LABELS });
  // The GPU runs the larger, more accurate model; phones without it use the small one on the CPU.
  try {
    detector = await create(files.modelGpu, 'GPU');
    detector.detect(new OffscreenCanvas(320, 320));  // fails here rather than on the road
  } catch (error) {
    console.warn('GPU detection unavailable, using the CPU', error);
    detector = await create(files.model, 'CPU');
  }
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
