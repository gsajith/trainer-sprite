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

## 2026-12-27: prompts with head size, block size, symmetry and pupils

The same four photos and two tries, prompts `v3`, 1024x1024, four models on both sprite types: 64 images. Total spend: $4.22, including $0.17 on six calls that tested example sheet sizes.

| Model | Cost per trainer image | Cost per overworld image | Median seconds, trainer and overworld |
| --- | --- | --- | --- |
| `meta/muse-image-2.0` | $0.0100 | $0.0100 | 7.3, 6.1 |
| `bytedance/seedream-5.5` | $0.0360 | $0.0360 | 24.0, 27.8 |
| `openai/gpt-image-2.6-flare`, medium quality | $0.0638 | $0.0661 | 6.9, 6.7 |
| `google/gemini-3-pro-image`, 1K | $0.1421 | $0.1423 | 17.1, 17.4 |

There is no cost per passing sprite, because no sprite passed every rule of issue #34. The rules are stricter than before: heads-high, drawn block size, and for overworld body symmetry and pupils.

## 2026-12-27: trainer sprites with photo and sprite pairs

The same four photos and two tries, trainer sprites only, prompt `trainer.v4`, 1024x1024: 16 images. The example sheet held three pairs, each a photo beside the sprite made from it. Total spend: $0.81.

| Model | Cost per image | Passed | Cost per passing sprite | Median seconds |
| --- | --- | --- | --- | --- |
| `bytedance/seedream-5.5` | $0.0360 | 1 of 8 | $0.288 | 29.5 |
| `openai/gpt-image-2.6-flare`, medium quality | $0.0655 | 4 of 8 | $0.131 | 8.1 |

"Passed" is every trainer rule of issue #38: 3.4 to 4.4 heads high, 70 to 84 drawn rows, no symbol or logo, and the issue #32 rules. With the sprites-only sheet and prompt `v3`, neither model passed any.

## 2026-12-27: overworld sprites with photo and sprite pairs

The same four photos and two tries, overworld sprites only, prompt `overworld.v4`, 1024x1024: 16 images. The example sheet held six pairs. Total spend: $0.82.

| Model | Cost per image | Passed | Cost per passing sprite | Median seconds |
| --- | --- | --- | --- | --- |
| `bytedance/seedream-5.5` | $0.0360 | 0 of 8 | none passed | 32.0 |
| `openai/gpt-image-2.6-flare`, medium quality | $0.0666 | 1 of 8 | $0.533 | 7.8 |

"Passed" is every overworld rule of issue #39: 1.6 to 2.1 heads high, 26 to 33 drawn rows, body symmetry of 90% or more, two matching pupils, no symbol or logo, and the issue #32 rules. Most misses are the drawn grid and pupils that the cleanup broke. With the sprites-only sheet and prompt `v3`, neither model passed any.

## 2026-12-27: four more models with photo and sprite pairs

The same photos, tries, prompts and pair sheets as the two sections above, so the model is the only difference. Total spend: $2.34 for 43 images.

Trainer sprites:

| Model | Cost per image | Passed | Cost per passing sprite | Median seconds |
| --- | --- | --- | --- | --- |
| `openai/gpt-image-2.6-sunburst`, medium quality | $0.0655 | 5 of 8 | $0.105 | 16.6 |
| `minimax/minimax-h3-image` | $0.0419 | 3 of 8 | $0.112 | 23.9 |
| `klingai/kling-image-4.0` | $0.0690 | 0 of 8 | none passed | 56.2 |
| `bfl/flux-3.1-image` | $0.0225 | 0 of 2 | none passed | 6.0 |

FLUX returned the photo almost unchanged twice. Its third call got one combined picture, the pairs on top in blocks of 7 pixels and the photo below at the same width, and still kept real proportions, so it stopped there. Kling and FLUX billed more than their listed $0.063 and $0.015.

Overworld sprites, for the two models worth continuing:

| Model | Cost per image | Passed | Cost per passing sprite | Median seconds |
| --- | --- | --- | --- | --- |
| `openai/gpt-image-2.6-sunburst`, medium quality | $0.0666 | 1 of 8 | $0.533 | 16.7 |
| `minimax/minimax-h3-image` | $0.0415 | 1 of 8 | $0.332 | 22.6 |

"Passed" is the same rule per sprite type as above. The overworld counts rest on one sprite each, and MiniMax's is a close call on the drawn grid.

## 2026-12-27: three more models with photo and sprite pairs

The same photos, tries, prompts and pair sheets as the sections above, so the model is the only difference. Total spend: $2.72 for 48 images. No image passed every rule, so there is no cost per passing sprite.

| Model | Cost per trainer image | Cost per overworld image | Passed, trainer and overworld | Median seconds, trainer and overworld |
| --- | --- | --- | --- | --- |
| `meta/muse-image-2.0` | $0.0100 | $0.0100 | 0 of 8, 0 of 8 | 6.8, 7.0 |
| `microsoft/mai-image-2.7` | $0.0795 | $0.0809 | 0 of 8, 0 of 8 | 25.4, 25.1 |
| `spacexai/grok-imagine-image-2.0` | $0.0800 | $0.0800 | 0 of 8, 0 of 8 | 23.9, 24.5 |

The catalog lists MAI-Image and Grok as text only, but both take the photo and the pairs sheet in one call. Grok's listed price is $0.06, and with two input pictures it billed $0.08.

"Passed" is the same rule per sprite type as above. Most misses are the drawn grid: only 2 of the 48 images have the right number of rows.

## 2026-12-27: the mannequin as a third input picture

The same photos, tries and pair sheets as the sections above, with a grey mannequin picture added and one paragraph about it in the prompts. Total spend: $1.90 for 32 images.

| Model | Type | Cost per image, without and with | Passed, without and with | Cost per passing sprite, with | Median seconds, with |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-image-2.6-sunburst`, medium quality | trainer | $0.0655, $0.0741 | 5 of 8, 4 of 8 | $0.148 | 17.1 |
| `bytedance/seedream-5.5` | trainer | $0.0360, $0.0440 | 1 of 8, 0 of 8 | none passed | 29.2 |
| `openai/gpt-image-2.6-sunburst`, medium quality | overworld | $0.0666, $0.0752 | 1 of 8, 5 of 8 | $0.120 | 17.2 |
| `bytedance/seedream-5.5` | overworld | $0.0360, $0.0440 | 1 of 8, 6 of 8 | $0.059 | 29.9 |

"Passed" is the same rule per sprite type as above. Both columns were cleaned with the cleanup of commit `ae742f6`, which repairs pupils, so the counts without the mannequin can differ from the sections above.

## 2026-12-27: matching a photo to a reference trainer

One call to TypeSafe's Jev (`jev-1.16.0`) per photo, with six questions about the person. Six photos of 1024x1536, each made from a known reference sprite. Costs are the input tokens Jev reported times its listed price. Output tokens are free.

| Price | Cost per photo | Input tokens | Median seconds |
| --- | --- | --- | --- |
| $0.021 per million, until 2026-12-31 | $0.00011 | 5,031 | 0.5 |
| $0.042 per million, from 2027-01-01 | $0.00021 | 5,031 | 0.5 |

The source sprite was in the top 3 for 5 of 6 photos: places 3, 1, 1, 2, 1 and 10. The rule, set before the run, was 4 of 6. The first and fourth photos each tied with one other sprite. If both ties had gone the other way, 4 would still pass.

A second run the same day, with two more questions (how many people, and any large object) and a higher weight for pose, used 5,212 input tokens per photo: $0.00011 now, $0.00022 from January 1. Places 3, 5, 1, 1, 1 and 3, so 5 of 6 again. The first and fourth photos each tied with one other sprite, and 4 would still pass if both ties had gone the other way. None of ten photos of one person got a sprite of two people.

## 2026-12-27: two ways to pick a reference trainer

Both ask Jev 15 questions about the photo and show it the sprites themselves, enlarged 4 times. A sends all 101 sprites in one call. B uses the answers to choose 15 sprites, then sends those in a second call. The same six photos and four photos of strangers, one run each.

| Version | Cost per photo now | From 2027-01-01 | Input tokens | Seconds | Source sprite first |
| --- | --- | --- | --- | --- | --- |
| A, pick from all | $0.00061 | $0.00121 | 28,798 to 29,218 | 0.3 to 0.5 | 6 of 6 |
| B, shortlist, then pick | $0.00022 | $0.00045 | 10,449 to 11,371 | 0.3 to 0.6 | 6 of 6 |

The rule, set before the run, was first on 5 of 6. Asking the same 15 questions about all 101 sprites cost $0.0046, once.

C and D are A and B with only the six pose and build questions, and a pick question that says to ignore clothes, hair and accessories. Fourteen photos and the same six, one run each. There was no rule to pass.

| Version | Cost per photo now | From 2027-01-01 | Seconds | Source sprite first |
| --- | --- | --- | --- | --- |
| C, pose only, pick from all | $0.00059 | $0.00118 | 0.3 to 0.6 | 6 of 6 |
| D, pose only, shortlist, then pick | $0.00021 | $0.00043 | 0.3 to 0.8 | 6 of 6 |

The Match tab runs D, picking from a kept list of 51 sprites. It now puts the sprites of the photo's own build first. The same 14 photos, the six made from sprites and two of children, one run each:

| Version | Cost per photo now | From 2027-01-01 | Input tokens | Seconds | Source sprite first |
| --- | --- | --- | --- | --- | --- |
| D, 51 kept sprites | $0.00021 | $0.00043 | 9,567 to 12,007 | 0.3 to 0.7 | 4 of 4 |

The sources of the other two photos aren't on the kept list. Both photos of children got only child sprites.

## 2026-12-27: from the Match tab to a sprite

The first two pictures made through the page, with the locked model, prompt and cleanup of each type:

| Type | Model | Cost | Seconds |
| --- | --- | --- | --- |
| trainer | `openai/gpt-image-2.6-sunburst`, with a matched mannequin | $0.0742 | 16.8 |
| overworld | `bytedance/seedream-5.5` | $0.0440 | 26.8 |

The trainer cost includes the photo's trait list, $0.0005, which is paid once per photo.

## 2026-12-27: the hosted trainer model beside the local one

The same 14 photos, each with its matched mannequin, one try each. The local model runs on a PC with a graphics card, looks at the person cut out of the photo (strength 0.8) and starts from the mannequin.

| Model | Cost per picture | Seconds per picture |
| --- | --- | --- |
| `openai/gpt-image-2.6-sunburst` | $0.0739 to $0.0768, mean $0.0748 | 13 to 19, mean 16.7 |
| local, one picture at a time | $0 | 54, of which about 35 load the model |
| local, 14 in one batch | $0 | 10.5: 35 to load once, 12.6 for the first, 7.2 for each after |

The hosted cost includes the photo's trait list. The local cost leaves out electricity. Judged by eye, all 14 hosted sprites could be used. Of the local ones, 4 came close to the photo, 8 could be recognised but had a clear fault, and 2 were broken.

The local model then got a plain standing mannequin as its start for every photo, with nearly all of it drawn over (0.97, not 0.85). On a rule written beforehand, 8 of the 14 pass and 7 did before. The pose now follows the photo. Two sprites of photos that end above the feet run off the bottom of the picture. A picture in a batch takes 9.5 seconds instead of 7.2.

## 2026-12-27: the local model on a key color

On white, the local model left white pockets inside bent arms, kept a drawn shadow on the ground and cut feet off. Now the person cut out of the photo and the mannequin are both on magenta, or on green for pink or purple clothes, and the prompt asks for that background. It still costs $0. A picture in a batch takes 8 to 9 seconds.

The rule for a sprite: the background is gone, the figure is whole with its feet, and the pose isn't broken. Judged by eye, one try per photo with the same seeds, 14 of 14 pass at a redraw of 0.90 and 12 of 14 at 0.94: one is cut off at the waist and one has a third leg. On white 5 of 14 did.

| Redraw | One standing photo, 6 tries | Two hard poses, 3 tries each | Together |
| --- | --- | --- | --- |
| 0.90 | 5 | 3 | 8 of 12 |
| 0.94 | 4 | 4 | 8 of 12 |

The default is 0.90, for the 14 photos. It was 0.94 for part of a day, which followed the standing photo's pose more often: both hands on the hips in 5 of 6 tries, against 3. Known limit: about 1 try in 3 fails in this table, and at 0.90 half of those with a hard pose, a kick or a crouch. Failures at 0.90 had a third leg, a tangled leg, a missing hand or no feet, so drawing again matters. At 0.94 a photo that shows only the upper body also came out without feet.

The model never draws the exact color. Asked for `#FF00FF`, the background came out with red 225 to 251, green 20 to 116 and blue 160 to 217, a pinker magenta that differs per photo. Asked for `#00FF00`, it came out with red 0 to 15, green 205 to 229 and blue 1 to 32. Within one picture it is nearly flat. `key_tint.py` therefore goes by the tint of the picture's own border. Clothes near the key's hue turn grey, and ones almost as vivid as the key go with the background, such as something bright green on a person who also wears pink.

## 2026-12-27: reading a photo's traits for the prompt

One call to Jev (`jev-1.16.0`) with 27 questions: the match's six and 21 about framing, clothes, hair and light. It is meant to replace the trait list from `google/gemini-3.1-flash-lite`. Fourteen photos with the longest side at 1152 pixels, one run each. The whole test cost $0.004.

| Call | Mean cost per photo now | Dearest photo | From 2027-01-01 | Input tokens | Median seconds |
| --- | --- | --- | --- | --- | --- |
| All 27 questions | $0.00012 | $0.00014 | $0.00023 | 5,231 to 6,491 | 0.15 |
| 21 questions, after the match has run | $0.00010 | $0.00012 | $0.00021 | 4,482 to 5,742 | 0.14 |
| 21 questions added to the match's first call | $0.00004 | $0.00004 | $0.00008 | 1,945 more | not run |

The photo is most of a call, so a second call after the match saves only 12%. The last row is the first call minus the match's six questions alone, measured on the same photos.

Expected answers for five of the photos were written by eye before the run. Jev agreed on 114 of 125. Asked again in the call after the match, it changed at least one answer on 7 of the 14 photos, 10 answers of 350.

The photo's own heads-high is unreliable. It could be measured on 1 of the 14 photos, 6.9 against 6.8 by hand, because the others cut off the feet, aren't standing or were judged as taken from below. In the call after the match it was 3 of 14. Jev rounds the sides of a box to two decimals, so that 6.9 can be anything from 6.0 to 8.0. On another photo the boxes give 6.5 against 7.6 by hand, and only a close answer about the camera (0.52 to 0.48) kept it out.

## 2026-12-27: the site's own path from photo to sprite

One photo through the generator of the home page: Jev, `api/draw.py` and `api/finish.py`, with the functions running on a Mac.

| Step | Cost | Seconds |
| --- | --- | --- |
| Jev, two calls | $0.0002, reported as $0.0005 | 0.4 |
| trait list, `google/gemini-3.1-flash-lite` | $0.0006 | 1.3 |
| picture, `openai/gpt-image-2.6-sunburst` | $0.0738 | 19.9 |
| finish step | $0 | 1.0 |
| everything | $0.0745, reported as $0.0748 | 23.2 |

The generator reports a flat $0.0005 for Jev, which is its price from 2027-01-01 rounded up.

Jev can now also answer that a photo has no person in it. On 14 photos and 3 pictures without anyone, one run each, it counted all 17 right, and the new answer didn't change the count on any of the 14. That cost $0.0010 for 17 calls.

## 2026-12-27: the photo check, and one person out of two

The check before a drawing: the safety check through the gateway, then one call to Jev with 14 questions. 29 pictures, one run each, on a Mac. The median was 0.54 seconds for the two calls together. A check counts as at most $0.00025, all of it Jev's.

Two photos with two people then went on to a drawing, with only the person nearest the camera cut out of the photo. Both sprites show that one person, whole.

| Photo | Cost | Seconds |
| --- | --- | --- |
| 09 | $0.0742 | 23.2 |
| 11 | $0.0740 | 21.2 |

The cost is the drawing's, without the check. What the check got right and wrong is in pull request #153.

## 2026-12-27: photos of two to five people

For issue #146: one wide picture of everybody (1536x1024, for a 128x80 canvas) against one picture per person from a crop made by hand (1024x1024, 80x80, the site's own prompt). `openai/gpt-image-2.6-sunburst`, medium quality, one drawing per photo and way. So the passes are a hint, not a rate. Each cost includes the trait list. Total spend: $0.79 for 11 drawings, one of them to try the prompt.

| Way | People | Cost | Seconds | Passed |
| --- | --- | --- | --- | --- |
| everybody in one | 2 | $0.0704, $0.0713 | 20, 18 | 2 of 2 |
| everybody in one | 3 | $0.0711 | 18 | 1 of 1 |
| everybody in one | 4 | $0.0719 | 20 | 0 of 1 |
| everybody in one | 5 | $0.0753 | 24 | 1 of 1 |
| one per person | 2 | $0.1432 | 21 + 20 | 1 of 1 |
| one per person | 3 | $0.2165 | 20 + 20 + 20 | 0 of 1 |

"Passed" means the count is right and every person has a whole figure, their own hair, top and bottoms, the closest skin tone, both eyes and a readable pose, with at most one small thing wrong. The rule was written first, and people were judged one by one with the way hidden. Both failures are hair that the trait list named wrongly: "bald" for very short, and "light brown and grey" for grey. In the picture of five the cleanup turned a choker into what looks like a beard, which the rule let pass as one small thing.

The pictures of everybody were scored with the 19 to 49 colors they have at up to 16 per person, over today's limit of 16 per sprite. Copies in 16 colors were made and not scored.

The standard cleanup keeps only the largest separate figure, so `scripts/spike/group_sheet.py` cleans each figure on its own.

## 2026-12-27: family photos

For issue #146: one sprite of a whole family, adults and children together. The same model and quality as above. Seven photos, one drawing each: two family photos from Gautham and five free-licence ones from Wikimedia Commons, one of those to try the prompt. So the passes are a hint, not a rate. Each cost includes the trait list. Total spend: $0.52. The image model refused none of the photos.

| Canvas | Picture | Drawings | Cost each | Seconds |
| --- | --- | --- | --- | --- |
| 80x80 | 1024x1024 | 4 | $0.0764 to $0.0778 | 20 to 25 |
| 128x80 | 1536x1024 | 2 | $0.0726, $0.0734 | 18, 21 |
| 80x120 | 1024x1536 | 1 | $0.0711 | 21 |

All six scored drawings kept the arrangement of their photo. Three passed after cleanup. The other three failed on one thing, a child's eyes, which read in the raw drawing. On the square canvas the model drew 89 to 92 rows where 76 were asked, and cleanup dropped rows to fit 80. With 16 more rows and columns of canvas, five passed. That was tried after seeing the results, so it is an idea to test.

`scripts/spike/family_sheet.py` builds the sheet, with the raw drawing beside the cleaned sprite.

## 2026-12-28: tuning the drawing step for two to four people

For issue #167, through the site's own drawing step (`scripts/spike/draw.py`), prompts `group.v1` and `traits-group.v1`. The same model and quality as above. Five photos, one drawing each: the first to try the wording, which didn't change after it, and four to judge. So the passes are a hint, not a rate. Each cost includes the trait list. Total spend: $0.36, with one more trait list on its own. The image model refused none of the photos.

| Photo | Canvas | Picture | Cost | Seconds | Passed |
| --- | --- | --- | --- | --- | --- |
| four men, one on another's back | 128x80 | 1536x1024 | $0.0722 | 19 | not judged |
| couple, arms round each other | 128x80 | 1536x1024 | $0.0709 | 18 | yes |
| three men, arms over shoulders | 128x80 | 1536x1024 | $0.0737 | 21 | no |
| girl on a man's shoulders, woman in front | 80x120 | 1024x1536 | $0.0721 | 21 | yes |
| four women leaning together | 128x80 | 1536x1024 | $0.0739 | 22 | yes |

"Passed" is judged on the raw drawing, by the rule of the family photos: the right number of people, their arrangement, nobody's looks swapped, no limb wrong, both eyes on every face, and at most one small thing wrong per person. The rule was written first. Whoever judged also made the drawings.

The one that failed has the right people, side by side as in the photo. Three things are wrong with it. Nobody has shoes, because the trait list said "none visible" for feet the photo cuts off. The man in the middle lets his arms hang, where in the photo he holds the other two. His black hair is brown. The code now asks for plain shoes when the list names none, which no paid drawing has shown yet.

Very short hair, which the trait list of #146 called bald, now comes back as "very short" for the same photo.

## 2026-12-28: five or more people in one picture

For issue #201, through the site's own drawing step (`scripts/spike/draw.py`), prompts `large-group.v1` and `traits-large-group.v1`. The same model and quality as above. Eight trait lists and six drawings, one for each photo, so the passes are a hint, not a rate. Six photos are free-licence ones from Wikimedia Commons that nothing was tuned on. The other two, of 5 and 21 people, had been used before and got a list only. The prompts were not changed after the run and nothing was drawn twice. Total spend: $0.50. The image model refused none of the photos.

| Photo | People | Counted | Described | Drawn | Picture | Cost with list | Seconds | Rows and order kept | Passed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| one row | 6 | 6 | 6 | 6 | 2304x1152 | $0.0735 | 22 | yes | yes |
| on stairs, taller than wide | 9 | 9 | 9 | 9 | 1536x1536 | $0.1066 | 33 | yes | all but its cost |
| three sit, eleven stand | 14 | 14 | 14 | 14 | 2304x1152 | $0.0790 | 24 | yes | yes |
| one loose row | 20 | 18 | 18 | 20 | 2304x1152 | $0.0824 | 28 | yes | yes |
| three rows | 39 | 39 | 20 | 39 | 2304x1152 | $0.0817 | 32 | yes | yes |
| a crowd on stairs | about 70 | 65 | 9 | about 66 | 2304x1152 | $0.0753 | 27 | yes | yes |
| side by side | 5 | 5 | 5 | list only | | $0.0016 | 3 | | yes |
| two rows | 21 | 20 | 19 | list only | | $0.0042 | 5 | | yes |

"Passed" is by a rule written before the run. The list's number is right up to 14 people and at most 10% off above, with nobody listed twice. A drawing of up to 21 people has the right number, the rows and order of the photo, nobody's looks swapped, two eyes on every face and nobody cut off. A larger one keeps the rows, is at most 20% off the number, and may have rough faces. Each drawing costs at most $0.105 with its list. Whoever judged also wrote the prompts.

The square picture broke the cost line. 1536x1536 comes back as 2,073 output tokens, against 1,109 for 2304x1152 and, by OpenAI's calculator and not from a bill of ours, 1,449 for 1024x1024, so the picture alone cost $0.1043. The code now holds $0.12 for the picture of a large group, $0.125 with its list. The rest of the run is under $0.105.

The lists of the 21 and the 39 people ran into their limit, at 2,496 tokens. Whoever they left out was drawn from the photo. The crowd's list ended by itself after nine people.

The number that comes back is the list's, not the picture's: it said 18 where 20 were drawn. Small things went wrong inside the rule: red hair came out light brown, a scarf round the neck became a head scarf, and a patterned face covering became stubble.

## 2026-12-31: mirror selfies without the phone

For issue #133, through the site's own drawing step (`scripts/spike/draw.py`), prompts `trainer.v6` with `traits.v4` and `group.v2` with `traits-group.v2`. The same model and quality as above. Ten selfies with a phone and four other photos, from a free stock site. Each was drawn once with the words of the day before and once with each version of the new ones, except that one of the four others, of two people, was not drawn with the final words. The passes are a hint, not a rate. Total spend: $3.05 for 41 drawings, $0.0744 each with the trait list. Nothing was refused.

| Photos | Words | Phone gone | Passed |
| --- | --- | --- | --- |
| 10 selfies | the old ones | 0 | 0 |
| 10 selfies | first version | 10 | 7 |
| 10 selfies, the same | final version | 10 | 9 |
| 3 photos without a phone, one with two cups | final version | | 3 |

A selfie passes when no phone is left, the arm that held it hangs or rests naturally, the face is whole and the person keeps their looks and whatever else they hold. The rule was written before the first call. Whoever judged also wrote the prompts.

The first version left an empty hand raised near the face three times, because the prompt still said to take the arms from the photo. The final one makes an exception for the arm with the phone. The selfie that still fails is the one of two people: its trait list says "both arms raised, hands near face" without naming the phone, and the hands are drawn that way. The words for five or more people got the same change and were not drawn.
