# Code and models from others

| What | Where it is used | Source | Licence |
|---|---|---|---|
| Fog filter: shaders (unchanged) and GPU pipeline (adapted), upstream commit 66f1b25 | `static/js/shaders.js`, `static/js/pipeline.js` | https://github.com/nsisodiya/fog-vision | MIT, `licenses/fog-vision-MIT.txt` |
| MediaPipe Tasks Vision 1.5.0 (runtime; only the source map comment removed) | `static/vendor/mediapipe/` | https://github.com/google-ai-edge/mediapipe | Apache-2.0, `licenses/mediapipe-Apache-2.0.txt`, `licenses/mediapipe-NOTICE.txt` |
| EfficientDet-Lite0 int8 object detector, version 1, SHA-256 `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb` | `static/models/` | MediaPipe model store | Apache-2.0 |
| EfficientDet-Lite0 float16 object detector (for the GPU), version 1, SHA-256 `4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993` | `static/models/` | MediaPipe model store | Apache-2.0 |

Add a row here, and the licence file in `licenses/`, before adding any model or library.
Do not add AGPL code or models (for example Ultralytics YOLO) without a licence decision.
