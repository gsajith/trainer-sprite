# Cost log

Measured cost and time per sprite for each route we try. Costs come from the gateway's reported cost per call.

## 2026-12-26: one hosted image call per sprite

Four photos, two sprite types, two tries each, prompts `v1` in `scripts/spike/prompts`, 1024x1024. Total spend: $4.34.

"Usable" is a judgement by eye on the sprite cleaned to 64x64, the size at the time: whole figure, no background left, readable eyes or glasses, main traits kept.

| Model | Cost per image | Usable | Cost per usable sprite | Median seconds |
| --- | --- | --- | --- | --- |
| `bytedance/seedream-5.5` | $0.0280 | 15 of 16 | $0.030 | 21.9 |
| `meta/muse-image-2.0` | $0.0100 | 13 of 16 | $0.012 | 5.9 |
| `openai/gpt-image-2.6-flare`, medium quality | $0.0523 | 13 of 16 | $0.064 | 7.2 |
| `google/gemini-3-pro-image`, 1K | $0.1406 | 11 of 16 | $0.204 | 16.8 |
| `bfl/flux-kontext-pro` | $0.0400 | 1 of 16 | $0.640 | 5.3 |

The trait list from `google/gemini-3.1-flash-lite` adds $0.0006 and 1.3 seconds per photo.

## 2026-12-27: photo and example sheet in one hosted image call

The same four photos, two sprite types and two tries, prompts `v2`, 1024x1024. Each call also sent a sheet of six example sprites, enlarged to 1920x320. Sprites were cleaned to 80x80 (trainer) and 32x32 (overworld). Total spend: $1.73.

| Model | Cost per image | Change from photo only | Passed | Cost per passing sprite | Median seconds |
| --- | --- | --- | --- | --- | --- |
| `meta/muse-image-2.0` | $0.0100 | none | 12 of 16 | $0.013 | 6.0 |
| `bytedance/seedream-5.5` | $0.0360 | +$0.0080 | 14 of 16 | $0.041 | 24.4 |
| `openai/gpt-image-2.6-flare`, medium quality | $0.0620 | +$0.0097 | 16 of 16 | $0.062 | 6.6 |

Muse charges a flat price per image. GPT Image bills input pictures as tokens, so the sheet explains most of its rise. Seedream's listed price also went up between the two runs, so we can't say the sheet caused its rise.

"Passed" is the rule in issue #32: background removed, height within limits, at most 15 colors, and one whole person facing the viewer with both eyes or lenses showing. Three of the six failures are eyes that the cleanup erased. It is not the "usable" rule above, so the two counts don't compare.
