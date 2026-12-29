# Markdown table preview notes

The app renders Markdown tables in note preview/read mode as HTML tables.

Normal table:

```md
| Field | Type | Description |
| - | - | - |
| availability | string | Availability |
| propertytype | string | Property type |
```

Renders as a bordered HTML table with a header row.

Editing mode keeps the original Markdown text unchanged.
Because this table starts with a pipe, the note title/body pipe-splitting logic must not treat the first `|` as a note title separator.

Note (2026-12-27): `%%` is no longer a borderless-table directive — that definition was removed. In the editor `%%` now opens the note-link picker (added 2026-12-26).
