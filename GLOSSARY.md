# trainer-sprite

A public web tool. A visitor uploads a photo of a person and gets a pixel trainer sprite in the style of early-2000s handheld monster-collecting games.

## Language

**Visitor**:
Anyone using the site, signed in or not.
_Avoid_: User, player

**Guest**:
A visitor who is not signed in.
_Avoid_: Anonymous user

**Member**:
A visitor who is signed in to an account.
_Avoid_: Customer, subscriber

**Photo**:
The picture of a person a visitor uploads. It is user data and is never stored.
_Avoid_: Image, selfie, input

**Sprite**:
The finished result: 80x80 pixels for a trainer sprite or 32x32 for an overworld sprite, at most 16 colors, not counting the transparent background. Always our own generated art.
_Avoid_: Avatar, character, output

**Run**:
One drawing, from its start to its sprite or the reason there is none. It has an id and is running, done or failed.
_Avoid_: Job, task, generation

**Fingerprint**:
A keyed hash of a photo, kept beside its sprite to recognize the same photo. It can't show the photo.
_Avoid_: Photo hash, checksum

**Kind**:
Which view of the person a sprite shows. Only `front` exists: the front-facing battle sprite. Back and overworld kinds come later.
_Avoid_: Type, variant

**Raw image**:
What an image model returns, before the finish step. Never shown to a visitor.
_Avoid_: Sprite, draft

**Finish step**:
The code that turns a raw image into a sprite: crop, resize to the sprite's canvas, reduce the palette, make the background transparent.
_Avoid_: Post-processing, pixelation

**Heads-high**:
A figure's height divided by the height of its head, from the top of the hair or hat to the chin. It says how stylized the body is.
_Avoid_: Head ratio, chibi level

**Generator**:
The one interface that takes a photo and returns a sprite and what it cost. An image model plus the finish step is the first implementation.
_Avoid_: Pipeline, engine

**Scaled copy**:
The sprite enlarged by a whole number with hard pixel edges.
_Avoid_: HD version, upscale

**Share card**:
A picture holding the sprite and the site link, sized for X or Instagram.
_Avoid_: Social image, poster

**Free sprite**:
The one sprite a visitor gets without paying or signing in. Visitors are told apart by network address and by browser here, so people who share an address share it, and a new address doesn't bring another in the same browser.
_Avoid_: Trial, demo

**Credit**:
The right to make one sprite, bought in a pack and held by a member. The machine on the home page draws it as a coin, and only its main key says so in words: "Costs 1 coin". The count beside that coin also includes an unused free sprite.
_Avoid_: Token, point, and coin anywhere else

**Pack**:
Ten credits sold together through Stripe Checkout.
_Avoid_: Bundle, plan, subscription

**Daily cap**:
The most the site spends on free sprites in one UTC day.
_Avoid_: Quota, budget
