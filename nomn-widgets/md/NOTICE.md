# TTS engine – source and licence

The Bulgarian text-to-speech engine in CX Notes is **bgmtts3-fast**
(six voices, q8 model), copied unchanged into `tts/vendor-bgmtts3-fast/`
from the Hugging Face Space **monydochev/bgmtts3-fast-demo**
(https://huggingface.co/spaces/monydochev/bgmtts3-fast-demo) and served
same-origin from the project folder, so the first load comes from the
app's own host instead of Hugging Face. Our own conductor is
`tts/worker.js`; the panel is `tts.js`. See `README.md` in this folder
for the boundary between our folder and the replaceable vendor folder.

- Voice model: **CC BY 4.0, Mony Dochev**, adapted from
  Kartoffel-TinyVoca-v0.4 by Sebastian Bodza (CC BY 4.0). The models were
  trained on BRAIN++, the Bulgarian AI Factory.
- Stress model, text front-end (g2p) and browser engine code:
  **MIT License, Copyright (c) 2026 Mony Dochev**.
- `vendor/ort-1.20.1/`: **ONNX Runtime Web 1.20.1**, MIT License,
  Copyright (c) Microsoft Corporation (https://github.com/microsoft/onnxruntime).

## phonemizer.js / espeak-ng

`phonemizer.js` is, unchanged, `dist/phonemizer.js` of the npm package
**[phonemizer 1.2.1](https://www.npmjs.com/package/phonemizer/v/1.2.1)**
(source and build scripts: https://github.com/xenova/phonemizer.js; MD5 8aec1388800cbe30f5aca93135d5159a).
It is **espeak-ng** (text to phonemes) compiled to WebAssembly, with its language data. CX Notes uses it only to turn
English words into IPA, in the browser.

- **espeak-ng: GNU General Public License v3.0 or later** (https://www.gnu.org/licenses/gpl-3.0.html).
  Source code: https://github.com/espeak-ng/espeak-ng
- **The phonemizer.js wrapper and build: Apache-2.0** (its license: `LICENSE-phonemizer.js-Apache-2.0.txt`).
- This file is NOT covered by the MIT license of the rest of the engine. It is distributed unchanged, under its own licenses.
- The worker loads phonemizer.js as a separate file and only reads the phoneme strings it returns.

MIT License (applies to the MIT parts above, with their respective copyright holders):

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
