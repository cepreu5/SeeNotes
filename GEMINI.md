## Правила за работа по Smart модула

При работа по Smart модула (в `nomn/` или друга папка с тези файлове) задължително спазвай следните правила:

1. **Изолация на промените:** Промените се правят **само** във файловете на новия модул — `smart.js`, `smart-editor.js` и `smart.html`.

2. **Избягване на промени в `main.js`:** Не променяй `main.js`, освен ако всички опити да се избегне промяна в него са изчерпани.

3. **Къде да се пипа в `main.js` (при крайна необходимост):** Ако все пак се наложи промяна в `main.js`, тя трябва да се записва по възможност в **края на файла**, където се намира API за Smart модула.

## Hardcoded texts

When changing `main.js` or other parts of the program that are not specifically tied to the Bulgarian TTS, all user-facing messages go in the language files (`lang/i18n-bg.json` and `lang/i18n-en.json` in the relevant folder), via `_('key')` — never hardcoded in one language in the code.

- A new text means a new key in both language files, Bulgarian and English.
- Exception: texts specific to the Bulgarian TTS (e.g. in `tts.js`), shown only with the Bulgarian interface.
- Code comments are not user-facing messages and are not covered by this rule.

(Sergey, 2026-12-25)
