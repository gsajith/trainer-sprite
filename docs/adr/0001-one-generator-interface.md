# One generator interface returns a finished sprite

The first version asks an image model for a picture. A later version will ask a vision model about the hat, top, hair and hair color, then draw the sprite with a script. These share no middle step, so the interface sits around the whole job: a photo goes in, a finished 64x64 sprite and its cost in dollars come out.

The finish step belongs to the image model implementation, not to the callers. Routes, credits, storage and the share card only see the generator, so the scripted version can replace the first one without changing them.

The generator also takes a `kind`. Only `front` exists. Back and overworld sprites add a kind later.
