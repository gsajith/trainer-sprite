# A cheaper candidate image model against today's

A test for issue #295: can a cheaper image model draw our sprites as well as the one the site uses? Nothing in the product changes here.

The candidate fails the rule in both rounds, the second time by one photo. With the site's own prompt and pictures it had 1 usable sprite of 30. With a prompt written for it and only the photo going in, it had 9 usable of 10, but it was equal or better on 5 of 10 photos and needed 6. The owner then judged the round 2 sheet with the names hidden and picked the candidate's sprite as the worse one in all 10 pairs. His decision is to drop the candidate, and there is no third round.

## The rule, written before round 1

A sprite is usable when all of these hold:

- It is on a clean pixel grid. The finish step squares off any picture, even a blurred one, so the script measures the raw drawing: at least 75% of its blocks hold one flat color, and its edges repeat at the block size with a score of at least 0.30. The finish step also has to accept it.
- It shows one whole figure for each person in the photo. The script counts them. Faces in a group are hard to count that way, so there a count by eye can overrule it, and the results say where.
- It keeps hair color and shape, skin tone, glasses, hat and the main clothing color. This is judged by eye.

The candidate passes when both hold:

- It has at least as many usable sprites as the current model, minus 2.
- With the model names hidden, its sprite is equal or better on at least 60% of the photos.

A photo a model refuses to draw counts as not usable. It isn't sent again.

The two limits of the grid check come from saved drawings of the current model, before the candidate drew anything. The 17 drawings in this test had 79 to 97% flat blocks and scored 0.40 to 0.62. Blurred copies of saved drawings and plain photos failed at least one limit.

## Round 1: the photos

30 photos: 28 from a free stock site and 2 made by AI. They include a crouch, a couple, three women, three men cut off at the thigh, four people, one person cut off above the feet, glasses, and hats. No private photo is in it. There are no children.

For 17 of them a drawing of the current model was saved, with the prompt it was drawn from. The candidate got that same prompt and the same three pictures: the photo, the example sheet and the grey figure. The other 13 were drawn by both models for this test.

## Round 1: results, 2026-12-30

The candidate fails both parts of the rule. It got the site's own prompt and pictures.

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

## Round 2: a prompt of its own, 2026-12-30

In round 1 the candidate copied the example sheet and the grey figure into its drawings. So round 2 asks what it does with wording and pictures chosen for it. The rule, set before the first call of the round: at least as many usable sprites as the current model minus 1, and equal or better on at least 6 of 10 photos. The usable check is the same as in round 1.

The wording was tuned on 5 photos. It describes the finished picture in plain sentences instead of giving orders, says how many figures there are, and says how large one square of the grid is. It never mentions a sheet or a guide figure. Each way drew the 5 photos once:

| Way | Prompt | Picture pixels per square | Pictures going in | On a clean grid, of 5 |
| --- | --- | --- | --- | --- |
| words | v1 | 12 | photo | 4 |
| example | v1 | 12 | photo and one finished sprite | 4 |
| words-small | v1 | 8 | photo | 4 |
| example-small | v1 | 8 | photo and one finished sprite | 4 |
| words-2 | v2, livelier faces | 12 | photo | 3 |
| words-2-small | v2, livelier faces | 8 | photo | 2 |
| words-3 | v3, livelier faces and the pose of the photo | 12 | photo | 5 |

The figure count was right on all 35 drawings. Version 2 mentions glasses, and the candidate then drew them on people who wear none, so version 3 leaves them to the trait list. A finished sprite as a second picture didn't help. `words-3` was picked, and its prompt was not changed after that.

It then drew 10 photos that weren't used for tuning, once each: a crouch, a couple and a person cut off above the feet, plus 7 picked at random from the rest. The two photos it refused in round 1 were left out of the draw. The current model's sprites are the ones from round 1.

| | Current | Candidate |
| --- | --- | --- |
| Usable, of 10 | 10 | 9 |
| On a clean grid | 10 | 10 |
| Right number of whole figures | 10 | 10 |
| Drawn | 10 | 10 |
| All traits kept, by eye | 10 | 9 |
| Judged better, names hidden | 5 | 1 |
| Seconds per sprite, median (slowest) | 19.2 (24.7) | 10.4 (15.7) |
| Cost per sprite | $0.0734 | 26.7 credits, $0.004 to $0.011 |

Verdict per photo:

| Photo | People | Better | Candidate |
| --- | --- | --- | --- |
| crouch-hand-up | 1 | current | usable |
| couple-holding-hands | 2 | equal | usable |
| white-hair-older-head-only | 1 | current | not usable: a grey coat instead of teal |
| beige-top-white-trousers | 1 | current | usable |
| camel-coat-turtleneck | 1 | equal | usable |
| cowboy-hat-denim | 1 | current | usable |
| four-women-headscarves | 4 | current | usable |
| glasses-curly-hair-half | 1 | candidate | usable |
| neon-green-crouch | 1 | equal | usable |
| red-shirt-jeans | 1 | equal | usable |

The usable half of the rule passes. The other half fails by one photo: equal or better on 5 of 10, where 6 were needed. The script counted 5 faces in the candidate's four women and there are 4 by eye, so the count by eye holds.

The round took 45 calls, 35 for tuning and 10 for scoring, with no refusals. It used 1,304.96 credits, read from the plan's page before and after, which is 29.0 a call. That covers 45 pictures coming out and 55 going in, because 10 tuning calls sent a second picture. The scored way sends one photo. At 16.44 credits for the picture coming out and 10.3 for the photo, that is 26.7 a sprite. The same two prices give 1,305 for the whole round, so they fit what was charged.

### The owner's verdict, 2026-12-30

The owner looked at the same 10 pairs with the names hidden and picked the worse sprite in each. All 10 picks were the candidate's. That is stricter than the table above, where the agent called 4 pairs equal and 1 better for the candidate. By his eye the candidate misses the 6 of 10 by six photos, not one. The site stays on the current model.

## Limits of this test

- One drawing per photo and model.
- One agent judged the traits and the better sprite in the tables. The owner judged the better sprite in round 2 only. The names were hidden, but in round 1 the two models drew so differently that they could be told apart. In round 2 the agent had already seen the current model's sprites in round 1.
- In round 2 one photo decides the outcome by the agent's verdicts, and 10 photos are few. Another drawing of the same photos could turn that count either way. The owner's verdict isn't that close.
- The round 2 prompt was fixed before the 10 photos were drawn, but it was committed after they were judged.
- In round 1 the candidate got a prompt and an example sheet tuned on the current model. In round 2 its own prompt had 35 drawings of tuning.
- The current model's seconds are for the drawing call alone. The candidate's include fetching the finished picture.

`scripts/spike/candidate.py` makes the calls, the sheet and the table. The photos, sprites and raw replies are kept outside the repo.
