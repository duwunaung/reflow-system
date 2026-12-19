# Built-in English → Myanmar dictionary

`en-my.json` is a compact offline dictionary bundled with Reflow. It is lazy-loaded the first
time someone long-presses a word in the reader and is precached by the service worker so word
lookups work without a network connection.

```json
{
  "war": [["n", "စစ်ဖြစ်ချိန်။ စစ်ပွဲ။ တိုက်ဖျက်ချေမှုန်းရေး။"]],
  "book": [
    ["n", "စာအုပ်။"],
    ["v", "စာအုပ်ထဲတွင် ရေးမှတ်သည်။ လက်မှတ်ကြိုတင်ဝယ်သည်။"]
  ]
}
```

- Format: `headword → [part of speech, Burmese definition][]` (1–3 senses, base forms first).
- Source: Ornagai V2 English–Myanmar dictionary sample database (MIT, © 2010 Htain Lin Shwe) —
  see `LICENSE.txt` for the full notice and the list of changes.
- Regenerate with `scripts/build-dictionary.mjs`:

  ```bash
  node scripts/build-dictionary.mjs path/to/dictionary2.sql.zip
  ```

Words that are not in this file (or that cannot be resolved through the reader's small
inflection fallback) are offered as an optional DeepSeek lookup from the popover.
