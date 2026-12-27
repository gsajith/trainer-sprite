# Marks for eyes, glasses and mouths

The rule for the marks that `count_marks.py` counts. Judge the sprite beside its raw picture, enlarged 4 times or more. The raw picture says what should be there. A mark isn't about whether the raw picture itself is drawn well.

A picture gets a mark for a feature only when its raw picture shows it. Leave the cell empty when it doesn't: eyes behind dark glasses, or a mouth behind a hand or never drawn.

| Feature | `ok` | `no` |
| --- | --- | --- |
| Eyes | Both eyes that the raw picture shows are there, each with a dark pupil that stands apart from what is around it. If the raw eye has white, there is white beside the pupil. | An eye is missing, closed, one flat color, or joined to the hair or the brow. Or the white took the color of the skin. |
| Glasses | The frame goes around each lens, or across it if it is drawn that way, and the lens has another color than the skin. | A gap in the frame that the raw picture doesn't have, a lens that is gone, or a frame that took the color of the skin or the hair. |
| Mouth | One pixel or more where the raw mouth is, darker or redder than the skin around it. | Nothing there, or only a shadow of the nose or the chin. Or a mark so large that the face looks open or bearded when the raw one doesn't. |

Two cases that came up:

- **A mouth of one dot is `ok`.** It has to be on the row of the raw mouth or the next one.
- **Eye whites that turned grey or beige are `ok` as long as they are lighter than the skin.** Say it in the message all the same. `lost_colors.py` counts them.

When unsure, mark `no` and name the picture in the message. Mark both cleanups of a picture one after the other, so the same rule holds for both.
