# Image models: prices, sizes and terms

Read from the providers' own pages on 2026-12-26. No model was called. The model spike compares results.

## Prices

| Model | Output price | Notes |
| --- | --- | --- |
| `gemini-nano-banana-3` | $0.0336 per 1K image | Transparent background built in. $1.50 per 1M input tokens, $7.50 per 1M thinking tokens |
| `gemini-nano-banana-2.1` | $0.0336 per 1K image | Same rates, no built-in transparency |
| `gemini-3.1-flash-lite-image` | $0.0336 per 1K image | $0.25 per 1M input tokens |
| `gpt-image-2.6-sunburst`, `gpt-image-2.6-flare` | $30 per 1M output tokens | The calculator showed 824 tokens, $0.0247, for a size and quality we could not read. $8 per 1M image input tokens. Transparent background supported |

Sources: [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing), [Gemini image generation](https://ai.google.dev/gemini-api/docs/image-generation), [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [OpenAI image generation](https://developers.openai.com/api/docs/guides/image-generation).

A pack at $3 for 10 is 30 cents a sprite, before Stripe's fee, input tokens and retries.

## Size

None of these models can return 80x80, the trainer sprite's size, or 32x32, the overworld sprite's. The Gemini models above start at 1K, and OpenAI needs at least 655,360 pixels. A finish step is required whichever one wins.

## The SDXL LoRA

[sWizad/pokemon-trainer-sprite-pixelart](https://huggingface.co/sWizad/pokemon-trainer-sprite-pixelart) takes text only, so a vision model has to describe the photo first. The card says to generate at 768x768 and downsize 8 times to 96x96.

- **The license is contradictory.** The [license the model card links](https://multimodal.art/civitai-licenses?allowNoCredit=True&allowCommercialUse=Image&allowDerivatives=True&allowDifferentLicense=True) allows selling images it makes, and forbids running it "on services that generate images for money". That describes this site. The author's [CivitAI listing](https://civitai.com/models/159333) for the same model currently allows renting and selling. Do not build on it until the author settles this in writing.
- **It was trained on the games' own sprites.** The card says so, and says it recognizes some trainers by name. That sits badly with our rule that sprites are our own art.

## Terms

- **Minors.** The [Gemini API terms](https://ai.google.dev/gemini-api/terms) bar use in an app "directed towards or is likely to be accessed by individuals under the age of 18". Whether this site falls under that is an open decision for Gautham.
- **Retention.** Google keeps prompts and context [55 days](https://ai.google.dev/gemini-api/docs/usage-policies) for abuse checks. OpenAI keeps abuse logs [up to 30 days](https://developers.openai.com/api/docs/guides/your-data) by default for image edits.
