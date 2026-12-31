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
The picture of a person, or of several, a visitor uploads. It is user data and is never stored.
_Avoid_: Image, selfie, input

**Group photo**:
A photo that is about two or more people, families included. People in the background don't count.
_Avoid_: Team photo, party

**Large group**:
Five or more people in a group photo. There is no most.
_Avoid_: Crowd photo, big group

**Sprite**:
The finished result: 80x80 pixels for a trainer sprite or 32x32 for an overworld sprite, at most 16 colors, not counting the transparent background. A group sprite is larger and has more colors. Always our own generated art.
_Avoid_: Avatar, character, output

**Group sprite**:
The one trainer sprite made from a group photo, with everybody in it. For two to four people it is 144x96, 96x96 or 96x136 pixels, by the shape of the raw image, with at most 16 colors for each person. For a large group its size follows the number of people, up to 256x128 or 192x192 pixels, with nothing empty around them and at most 64 colors.
_Avoid_: Team sprite, party

**Run**:
One drawing, from its start to its sprite or the reason there is none. It has an id and is running, done or failed.
_Avoid_: Job, task, generation

**Fingerprint**:
A keyed hash of a photo, kept with its run from the start of the drawing to recognize the same photo. It goes with a failure and with the sprite. It can't show the photo.
_Avoid_: Photo hash, checksum

**Check**:
The look at a photo before anything is drawn from it. It ends in a refusal, a warning or nothing.
_Avoid_: Moderation, validation, scan

**Refusal**:
The check's answer that no sprite is made of this photo.
_Avoid_: Red flag, block, rejection

**Warning**:
The check's answer that the sprite may come out wrong. The visitor may go on.
_Avoid_: Yellow flag, error

**Kind**:
Which view of the person a sprite shows. Only `front` exists: the front-facing battle sprite. Back and overworld kinds come later.
_Avoid_: Type, variant

**Raw image**:
What an image model returns, before the finish step. Never shown to a visitor.
_Avoid_: Sprite, draft

**Finish step**:
The code that turns a raw image into a sprite: crop, resize to the sprite's canvas, reduce the palette, make the background transparent. For a group sprite it is told how many people there are, and it keeps everybody where they were drawn. A large group it can't clean in time is only scaled down.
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

**Finished picture**:
What a visitor saves or shares: their sprite on a scene, with or without buddies, in a shape they choose. It has no words and no site address on it.
_Avoid_: Share card, social image, poster

**Scene**:
What stands behind the sprite on a finished picture: the visitor's photo, the meadow by day or at night, a plain color, or nothing. With nothing, the picture is the sprite and its buddies alone, cut close.
_Avoid_: Wallpaper

**Buddy**:
A creature that a visitor puts beside their sprite on a finished picture, up to six of them. Its picture comes from an open collection on another site and goes straight to the visitor's browser. It isn't a sprite of ours.
_Avoid_: Companion, pet, party, team

**Free sprite**:
The one sprite a visitor gets without paying or signing in. Visitors are told apart by network address and by browser here, so people who share an address share it, and a new address doesn't bring another in the same browser.
_Avoid_: Trial, demo

**Credit**:
The right to make one sprite, bought in a pack and held by a member, or by a guest's browser until they sign in with the address they paid with. Code and docs say "credit"; every text a person sees says "coin". The count beside the coin on the home page also includes an unused free sprite.
_Avoid_: Token, point, and "credit" in any text a person sees

**Pack**:
10, 30 or 100 credits sold together through Stripe Checkout.
_Avoid_: Bundle, plan, subscription

**Attempt**:
One try at buying a pack, from the press that shows the packs to the sprite made after paying. It has a random number and no visitor.
_Avoid_: Funnel, conversion, session

**Stage**:
How far an attempt got: start, pack, checkout, back, unconfirmed, confirmed, sprite or sign-in. Each counts once per attempt.
_Avoid_: Step in the funnel, analytics event

**Daily cap**:
The most the site spends on free sprites in one UTC day.
_Avoid_: Quota, budget
