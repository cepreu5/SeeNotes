# bgmtts3-fast trial — source and licence

Files in this folder are copied from the Hugging Face Space
**monydochev/bgmtts3-fast-demo** and the model **monydochev/bgmtts3-fast**
(Mony Dochev, Glas BG / BRAIN++), with small adaptations marked
"CX Notes adaptation" in `js/worker.js`:

- ORT (ONNX Runtime Web 1.20.1, MIT, Microsoft) and the stress model
  are shared with `../tts-engine/` instead of duplicated. `symbols.json`
  is the model's own table (`models/symbols.json`, ʦ at index 122): the
  bgmtts2 table in `../tts-engine/` has ʘ there and no ʦ at all, which
  silently dropped every ц from the speech while it was shared.
- Only the q8 model (`models/bgmtts3fq/`, ~33 MB) is included; the fp16
  variant's `sound.fp16.onnx` is 32.5 MB, over the GitHub web-upload limit.
- The worker does not delete the bgmtts2 engine's stress cache.

Licences:

- bgmtts3-fast model: **CC-BY-4.0**, Mony Dochev
  (https://huggingface.co/monydochev/bgmtts3-fast), fine-tuned from
  SebastianBodza/Kartoffel-TinyVoca-v0.4.
- Engine JS, g2p and stress model: **MIT**, Mony Dochev.
- `vendor/espeak-ng/phonemizer.js`: Apache-2.0, see its LICENSE/NOTICE files.
- ONNX Runtime Web: MIT, Microsoft (shared from `../tts-engine/`).

`index.html` is a CX Notes benchmark page comparing this engine with the
current bgmtts2q engine in `../tts-engine/` on the same text.
