// The PDF's built-in Helvetica only covers Windows-1252. If a string holds even one character
// outside it ("−", "→", an emoji, a narrow no-break space), jsPDF encodes the whole string
// differently and it prints with gaps between every letter, running into whatever is next to it.
// Every string goes through pdfSafe() before it's measured or drawn.

/** Windows-1252 characters above Latin-1 that the built-in fonts can draw. */
const WIN1252_EXTRA = new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"]);

const REPLACE: Record<string, string> = {
  "−": "-", // minus sign
  "‐": "-",
  "‑": "-",
  "‒": "-",
  "―": "—",
  "→": "->",
  "←": "<-",
  "↔": "<->",
  "⇒": "=>",
  "≥": ">=",
  "≤": "<=",
  "≠": "!=",
  "≈": "~",
  "′": "'",
  "″": '"',
  "✓": "v",
  "✔": "v",
  "✗": "x",
  "‧": "·",
  "∙": "·",
  "●": "•",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": " ",
  " ": "\n",
  " ": "\n",
  "\t": " ",
  "\r": "",
};

const drawable = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || ch === "\n" || WIN1252_EXTRA.has(ch);
};

// Control and zero-width characters, variation selectors and emoji are dropped rather than shown as "?".
const SILENT = /[\u0000-\u001f\u007f-\u009f​-‍⁠︀-️﻿]|[\u{1f000}-\u{1faff}]|[\u{2600}-\u{27bf}]|[\u{e0000}-\u{e007f}]/u;

export function pdfSafe(text: string): string {
  let out = "";
  for (const ch of text) {
    if (drawable(ch)) out += ch;
    else if (ch in REPLACE) out += REPLACE[ch];
    else if (SILENT.test(ch)) continue;
    else {
      // Accented letters outside Latin-1 (ő, ł, ễ) lose the accent rather than the letter.
      const base = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      out += base && [...base].every(drawable) ? base : "?";
    }
  }
  return out;
}
