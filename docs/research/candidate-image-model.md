# A cheaper candidate image model against today's

A test for issue #295: can a cheaper image model draw our sprites as well as the one the site uses? Nothing in the product changes here.

## The rule, written before the run

A sprite is usable when all of these hold:

- It is on a clean pixel grid. The finish step squares off any picture, even a blurred one, so the script measures the raw drawing: at least 75% of its blocks hold one flat color, and its edges repeat at the block size with a score of at least 0.30. The finish step also has to accept it.
- It shows one whole figure for each person in the photo. The script counts them. Faces in a group are hard to count that way, so there a count by eye can overrule it, and the results say where.
- It keeps hair color and shape, skin tone, glasses, hat and the main clothing color. This is judged by eye.

The candidate passes when both hold:

- It has at least as many usable sprites as the current model, minus 2.
- With the model names hidden, its sprite is equal or better on at least 60% of the photos.

A photo a model refuses to draw counts as not usable. It isn't sent again.

The two limits of the grid check come from saved drawings of the current model, before the candidate drew anything. The 17 drawings in this test had 79 to 97% flat blocks and scored 0.40 to 0.62. Blurred copies of saved drawings and plain photos failed at least one limit.

## The photos

30 photos: 28 from a free stock site and 2 made by AI. They include a crouch, a couple, three women, three men cut off at the thigh, four people, one person cut off above the feet, glasses, and hats. No private photo is in it. There are no children.

For 17 of them a drawing of the current model was saved, with the prompt it was drawn from. The candidate got that same prompt and the same three pictures: the photo, the example sheet and the grey figure. The other 13 were drawn by both models for this test.

## Results, 2026-12-30

The candidate fails both parts of the rule.

| | Current | Candidate |
| --- | --- | --- |
| Usable, of 30 | 30 | 1 |
| On a clean grid | 30 | 4 |
| Right number of whole figures | 30 | 9 |
| Drawn | 30 | 28 |
| All traits kept, by eye | 30 | 16 |
| Judged better, names hidden | 27 | 0 |
| Seconds per sprite, median (slowest) | 18.8 (26.2) | 18.1 (34.0) |
| Cost per sprite | $0.0734 | 47.27 credits, $0.007 to $0.019 |

Three photos were judged equal, so the candidate was equal or better on 10%. It needed 60%.

The run used 1,323.47 credits of the candidate's plan, read from its page before and after, for 28 drawings. The plan is $3 for 20,000 credits with a discount and $8 without. That makes a sprite about a tenth of today's price with the discount, and about a quarter without.

A picture going in costs about 10.3 credits. A test call with words alone cost 16.44, and each sprite sends three pictures: the photo, the example sheet and the grey figure. So the pictures going in are 31 of the 47 credits. This assumes the two refused calls cost nothing.

What went wrong:

- **Too many figures.** On 19 of its 28 drawings the figure count was wrong or a side of the picture cut somebody off. It often drew the person two to six times in rows, like the example sheet, and added the grey guide figure. The finish step keeps the largest figure, which was the grey one on two photos.
- **No clean grid.** Its blocks are smaller and less even than the ones asked for. The finish step then guesses the wrong block size, and the sprite turns into a few large squares or loses its face.
- **Two refusals.** It turned down 2 of the 30 photos over suspected intellectual property, one a stock photo and one made by AI. They weren't sent again.

The verdict doesn't rest on the script's checks. Without the grid check and the figure count, at most the 16 drawings that kept every trait could be usable, and 28 were needed.

## Limits of this test

- One drawing per photo and model.
- One agent judged the traits and the better sprite. The names were hidden, but the two models draw so differently that they could be told apart.
- The prompt and the example sheet were tuned on the current model. The candidate got them unchanged, as the issue asks. Its raw drawings show the right people and clothes, so other wording, or no example sheet, might stop the repeated figures. That wasn't tried.
- The current model's seconds are for the drawing call alone. The candidate's include fetching the finished picture.

`scripts/spike/candidate.py` makes the calls, the sheet and the table. The photos, sprites and raw replies are kept outside the repo.
