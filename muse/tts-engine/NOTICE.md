# TTS engine – source and licence

The files in this folder (`js/`, `vendor/`) are copied from the Hugging Face
Space **monydochev/bgmtts2-demo**
(https://huggingface.co/spaces/monydochev/bgmtts2-demo). Only the small
JavaScript files are copied here, because Hugging Face serves `.js` files as
`text/plain` and browsers refuse module imports with that MIME type. The
models, g2p data and the `.wasm` binary are fetched from Hugging Face at
first use. Two small adaptations in `js/worker.js` are marked
"CX Notes adaptation" (data root URL and ORT `wasmPaths`).

- bgmtts2 / bgmstress models, text front-end and browser worker:
  **MIT License, Copyright (c) 2026 Mony Dochev**
  (https://huggingface.co/monydochev/bgmtts2). The models were trained on
  BRAIN++, the Bulgarian AI Factory.
- `vendor/ort-1.20.1/`: **ONNX Runtime Web 1.20.1**, MIT License,
  Copyright (c) Microsoft Corporation (https://github.com/microsoft/onnxruntime).
