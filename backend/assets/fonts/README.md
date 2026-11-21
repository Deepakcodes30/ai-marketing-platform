# Bundled fonts

Used to draw text on carousel slides and video shot frames, so the output looks the same on every server and does not depend on which fonts the machine has installed.
They are loaded by `src/utils/fonts.util.js` at startup.

| Font | Files | Used for | Licence |
|---|---|---|---|
| Inter | 400, 500, 600, 700, 800, 900 | all sans text | SIL OFL 1.1 (`OFL-Inter.txt`) |
| Noto Serif | 400, 700 | editorial serif headings | SIL OFL 1.1 (`OFL-NotoSerif.txt`) |
| Noto Sans Devanagari | 400, 700 | Hindi and Marathi text | SIL OFL 1.1 (`OFL-NotoSansDevanagari.txt`) |

To add a font, copy the `.ttf` file here with its licence. No other change is needed.
