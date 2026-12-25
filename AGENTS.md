## Hardcoded texts

When changing `main.js` or other parts of the program that are not specifically tied to the Bulgarian TTS, all user-facing messages go in the language files (`lang/i18n-bg.json` and `lang/i18n-en.json` in the relevant folder), via `_('key')` — never hardcoded in one language in the code.

- A new text means a new key in both language files, Bulgarian and English.
- Exception: texts specific to the Bulgarian TTS (e.g. in `tts.js`), shown only with the Bulgarian interface.
- Code comments are not user-facing messages and are not covered by this rule.

(Sergey, 2026-12-25)
