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
