# Cost log

Measured cost and time per sprite for each route we try. Costs come from the gateway's reported cost per call.

"Usable" is a judgement by eye on the cleaned 64x64 sprite: whole figure, no background left, readable eyes or glasses, main traits kept. These counts predate the 96x96 trainer canvas, so the trainer half was judged at 64x64.

## 2026-12-26: one hosted image call per sprite

Four photos, two sprite types, two tries each, prompts `v1` in `scripts/spike/prompts`, 1024x1024. Total spend: $4.34.

| Model | Cost per image | Usable | Cost per usable sprite | Median seconds |
| --- | --- | --- | --- | --- |
| `bytedance/seedream-5.5` | $0.0280 | 15 of 16 | $0.030 | 21.9 |
| `meta/muse-image-2.0` | $0.0100 | 13 of 16 | $0.012 | 5.9 |
| `openai/gpt-image-2.6-flare`, medium quality | $0.0523 | 13 of 16 | $0.064 | 7.2 |
| `google/gemini-3-pro-image`, 1K | $0.1406 | 11 of 16 | $0.204 | 16.8 |
| `bfl/flux-kontext-pro` | $0.0400 | 1 of 16 | $0.640 | 5.3 |

The trait list from `google/gemini-3.1-flash-lite` adds $0.0006 and 1.3 seconds per photo.
