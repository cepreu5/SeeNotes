# TTS engine – source and licence

The files in this folder (`js/`, `vendor/`, `models/`, `stress/`, `g2p/`)
are copied unchanged from the Hugging Face Space
**monydochev/bgmtts2-demo**
(https://huggingface.co/spaces/monydochev/bgmtts2-demo) and served
same-origin from the project folder, so the first load comes from the
app's own host instead of Hugging Face. Only the small model copy
(`models/bgmtts2q/`, five voices) and the small stress model
(`stress/small.onnx.part00`) are included. Adaptations in `js/worker.js`
are marked "CX Notes adaptation" (data root URL and ORT `wasmPaths`,
both same-origin).

- bgmtts2 / bgmstress models, text front-end and browser worker:
  **MIT License, Copyright (c) 2026 Mony Dochev**
  (https://huggingface.co/monydochev/bgmtts2). The models were trained on
  BRAIN++, the Bulgarian AI Factory.
- `vendor/ort-1.20.1/`: **ONNX Runtime Web 1.20.1**, MIT License,
  Copyright (c) Microsoft Corporation (https://github.com/microsoft/onnxruntime).

MIT License (applies to both, with their respective copyright holders):

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to
deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
