# A better trait list and measured colors, against today's prompt

A test for issue #324: do sprites get closer to the photo when the prompt says more accurate things about the person? Nothing in the product changes here.

Neither way is shown to pass. The owner picked the best sprite of each row with the ways hidden, and each of the three won 2 of 6: today's prompt, the better list and the colors from the photo. A way needed to beat today's sprite on 4. Each is known to beat it on 2 and known to lose on 2. The other 2 are unknown, because he named only the best of each row. Neither way dulls the clothes on average.

## The rule, written before the run

A way is worth building only when both hold:

- The owner picks it as better than today's sprite on at least 4 of 6 photos.
- The mean saturation of its clothes is not more than 5% below today's.

A way that passes gets a bigger run before anything changes on the site.

## The two ways

Both send the same pictures and the same prompt as today's sprite, except for the list of traits.

**Better list.** Another question to the model that reads the photo ([`traits.better.txt`](../../scripts/spike/prompts/traits.better.txt)). It adds sleeves, lengths, and what is open or tucked in. On color it says:

> Colours: give each piece its right basic colour, the one somebody would say who held it in daylight. Look past shadow, dim light and a muted or textured fabric: a dark or faded green is "dark green" or "faded green", not "grey", and a deep wine red is "burgundy", not "dark brown". Say grey, black, white or beige only when the piece really has no stronger colour.

The examples leave out teal, because one of the photos has a teal coat. Under the list, the drawing prompt says ([`trainer-better.txt`](../../scripts/spike/prompts/trainer-better.txt)):

> The colour words in this list name the hue of each piece. Keep that hue. The colours may be brighter and more playful than in the photo. Draw the sleeves, lengths and openings as the list says.

**Colors from the photo.** Today's list, then a line such as `- Coat: #05506D` for each part, then ([`trainer-colors.txt`](../../scripts/spike/prompts/trainer-colors.txt)):

> Keep the hue of each measured colour. How bright and how saturated you draw it is up to you. Where a colour word in the list of traits disagrees with a measured colour, the measured one is right. A part with no measured colour keeps the colour in the list.

A color is the median of the photo's pixels in boxes drawn by hand on hair, skin and each piece of clothing. Pixels outside a cutout of the person don't count. The finish step forces no color.

## The run, 2026-12-30

6 photos from a free stock site, one drawing per photo and way. The sprites of today's prompt were saved from an earlier trial. The prompts were committed before the first paid call and not changed. All 12 drawings came back on the first try, and all passed the grid and figure checks of the [earlier trial](candidate-image-model.md). None was drawn again.

It cost $0.8999: $0.0039 for 6 trait lists and $0.8960 for 12 drawings. The limit was $1.00.

## The owner's picks

| Photo | Best | Better list against today | Colors against today |
| --- | --- | --- | --- |
| white-hair-older-head-only | colors | unknown | better |
| navy-dress | better list | better | unknown |
| braids-jersey | today | worse | worse |
| beige-top-white-trousers | better list | better | unknown |
| cowboy-hat-denim | today | worse | worse |
| red-shirt-jeans | colors | unknown | better |

If both unknown photos went its way, a way would reach 4 of 6 and pass. So this run doesn't show that a way fails either.

## The numbers

| | Today | Better list | Colors from the photo |
| --- | --- | --- | --- |
| Saturation of the clothes | 0.340 | 0.343 (+1.0%) | 0.393 (+15.7%) |
| Brightness of the clothes | 0.632 | 0.652 | 0.579 |
| Saturation of the whole figure | 0.407 | 0.399 | 0.414 |
| Brightness of the whole figure | 0.638 | 0.654 | 0.585 |
| Hue from the photo, median degrees | 6.2 | 10.7 | 3.2 |
| Parts drawn grey that have a hue in the photo | 2 of 19 | 2 of 19 | 1 of 19 |

Saturation of the clothes per photo:

| Photo | Today | Better list | Colors from the photo |
| --- | --- | --- | --- |
| white-hair-older-head-only | 0.203 | 0.253 | 0.505 |
| navy-dress | 0.239 | 0.258 | 0.269 |
| braids-jersey | 0.623 | 0.572 | 0.604 |
| beige-top-white-trousers | 0.188 | 0.186 | 0.199 |
| cowboy-hat-denim | 0.441 | 0.395 | 0.342 |
| red-shirt-jeans | 0.345 | 0.394 | 0.439 |

Saturation and brightness go from 0 to 1. Each piece of clothing counts the same within a photo, and each photo the same in the mean. Pixels darker than 0.15 are left out as outline. The pieces were marked by hand on the sprites, by letter, before the key was opened.

What they say:

- **The model follows measured colors.** Their hues are the closest to the photo, and the teal coat came out teal: 3.5 degrees off, against 23.3 today.
- **The gain in saturation is one coat.** Without that photo the measured colors are 1% above today's.
- **Measured colors come out darker.** Brightness of the clothes fell by 8%, though the prompt leaves it to the model.
- **Measured colors copy the light of the photo.** The faded jeans of `cowboy-hat-denim` measure as grey, so they were drawn grey where today's are blue. The saturation there fell by 22%, and the owner picked today's sprite.
- **The better list didn't fix the color it was written for.** It called the teal coat "grey" again. It also gave that person no trousers and no shoes ("the coat covers them"), and the model drew both anyway.

## Limits of this test

- **One drawing per photo and way can't tell a better prompt from a lucky drawing.** The model draws the same request differently each time. Nothing here shows how large that difference is, so a pick may come from chance, and so may a shift in saturation or hue. It also can't show how often a way goes wrong.
- 6 photos are few, and two of them, `white-hair-older-head-only` and `navy-dress`, were chosen because today's list is wrong or thin there. That favors the new ways.
- Only the best sprite of each row is known. The script was changed after the picks to count the other orders as unknown.
- The boxes on the photos and sprites were drawn by hand. The site would need to find hair, skin and each piece by itself, and nothing here tests that.
- The main color is a median of each channel. On a garment with a strong print, such as the scarf or the striped jersey, that can be a color between two others.

`scripts/spike/trait_list.py` makes the calls, the sheet and the numbers. The photos, sprites, key and raw replies are kept outside the repo.
