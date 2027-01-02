# States and ways of the machine

Made from `app/machine/states.ts`. Change that file, then run `npx vitest run app/machine/states.test.ts -u`.

Every page for visitors shows one machine. These are the states it can stand in, and every way between two of them.

## States

| State | Page | Sign or title | Screen | Keys | Pill | Width | Box |
| --- | --- | --- | --- | --- | --- | --- | --- |
| empty | `/` | Sign: Trainer sprite | a spot for the photo, and the examples | Choose a photo, coin slot |  | wide | yes |
| chosen | `/` | Sign: Trainer sprite | the photo, and the examples | Make my sprite, coin slot | Change | wide | yes |
| checking | `/` | Sign: Trainer sprite, then a bar | the photo, and the examples, and as the machine grows the photo alone | One moment..., coin slot, until the coin is in |  | wide | yes |
| warned | `/` | Sign: Trainer sprite | the photo, and the examples, with a yellow strip | Continue anyway, coin slot | Change | wide | yes |
| photo refused | `/` | Sign: Trainer sprite | the photo, and the examples or its spot, with a strip | Choose a photo, coin slot | Change, when there is a photo | wide | yes |
| drawing failed | `/` | Sign: Trainer sprite | the photo, and the examples or its spot, with a strip | Make my sprite, off when no more can be made today, or Choose a photo, coin slot | Change, when there is a photo | wide | yes |
| payment open | `/` | Sign: Trainer sprite | the photo, and the examples or its spot, with a yellow strip | One moment..., coin slot | Change, when there is a photo | wide | yes |
| out of coins | `/` | Sign: Need coins? | the chest and its words, beside a chosen photo, with a strip when the checkout didn't open | the packs, one of them Opening checkout after a press | Back | wide | yes |
| coin dialog | `/` | Sign: Trainer sprite | the photo, and the examples or its spot, under a dialog with the packs, with a strip in that when the checkout didn't open | in the dialog, the packs, one of them Opening checkout after a press, and Close | Change, when there is a photo | wide | yes |
| making | `/`, `/sprite/[run]` | Sign: a bar | the chosen photo, large, with a light that goes up and down it, or one box without a photo, and how long it takes |  |  | wide |  |
| making on its page | `/sprite/[run]` | Sign: a bar | one box, and how long it takes |  | Back, when it was opened from the box | wide |  |
| finished | `/`, `/sprite/[run]` | Sign: Trainer sprite, not on a phone | the picture and its controls | the keys that save it | New photo, or Back when it was opened from the box | wide |  |
| somebody else's | `/sprite/[run]` | Sign: Trainer sprite, not on a phone | the picture and its controls | the keys that save it |  | wide |  |
| gone | `/sprite/[run]` | Sign: No sprite here | words | Make a sprite |  | wide |  |
| packs | `/coins` | Sign: Need coins? | the chest and its words, with a strip when the checkout didn't open | the packs, one of them Opening checkout after a press | Back | wide | yes |
| paid | `/coins` | Sign: Thank you! | the chest and how many coins came | Back to home, coin slot |  | wide | yes |
| sign in | `/sign-in` | Title: Sign in | the email key and Google's, with a strip after a problem |  | Back | narrow |  |
| typing | `/sign-in` | Title: Sign in | the email field, its key and Google's, with a strip after a problem |  | Back | narrow |  |
| sending | `/sign-in` | Title: Sign in | as typing, with the key off |  | Back | narrow |  |
| link sent | `/sign-in` | Title: Link sent | words, the key for another email and Google's |  | Back | narrow |  |
| link opened | `/sign-in/link` | Title: Sign in | words | Sign in |  | narrow |  |
| account | `/account` | Title: Your account | the address and the coins | Buy more coins | Back | narrow |  |
| deleted | `/account/deleted` | Title: Your account is deleted | the key Make a sprite |  |  | narrow |  |
| privacy | `/privacy` | Title: Privacy | text |  | Back | wide |  |
| terms | `/terms` | Title: Terms | text |  | Back | wide |  |
| pricing | `/pricing` | Title: Free features, or Free on a phone, under a wide sign: Pricing | a card for each free feature, and a second machine with what coins buy and the packs, one of them Opening checkout after a press, with a strip when the checkout didn't open |  | Back | wide |  |

## Motions

Somebody who asked for less motion sees the new state at once. After a phone's swipe back, which the browser shows itself, nothing moves a second time.

| Motion | What it does | File in `app/machine` |
| --- | --- | --- |
| title | The old sign or title goes up behind the machine's upper edge, and the new one comes down from there. | `hand-over.ts` |
| turn | The sign turns over to its new words. | `sign.ts` |
| merge | On a phone the sign goes into the screen of a finished sprite, and comes out of it again. | `sign.ts` |
| flip | Tiles flip away one after another, and the next ones flip in. | `flip.ts` |
| chest | The chest and its words grow where they stand once the tiles have gone, or shrink away before the tiles come. | `buy.tsx` |
| slide | Keys and controls slide out to one side, cut off 8 px inside the machine's border, and the next ones slide in. | `hand-over.ts` |
| controls | The controls of a finished sprite and its keys come in from past both ends, and go out there again. | `entrance.tsx` |
| swap | One set of keys goes out to the left as the other comes in from the right, and so do the email field and the words after it. | `swap.tsx` |
| rise | The page of text comes up from the machine's lower edge, or goes down behind it. | `hand-over.ts` |
| body | The machine goes from its old place and size to the new one. The site's name and the box keep their distance to it. | `hand-over.ts` |
| split | The second machine comes out sideways from behind the first one, or goes back there. Where it stands under that, it comes up from below the window. | `hand-over.ts` |
| board | The sign over both machines comes up from behind their upper edge, or goes down there. | `hand-over.ts` |
| grow | The machine gets taller or shorter with its screen, on one page. | `reshape.ts` |
| pill | The pill grows or shrinks where it stands, or changes its words. | `pill.tsx` |
| box | The box closes until it has shrunk away, or opens. | `hand-over.ts` |
| shut | On the home page the box closes as a drawing starts, and opens once the machine has come back. | `under.ts` |
| tuck | The words on the grass come down from behind the machine's lower edge, or go up there. | `under.ts` |
| push | The machine pushes the box out of the window, or lets it in again. | `hand-over.ts` |
| travel | The sprite goes from its tile in the box to its place on the picture, or back. | `travel.ts` |
| fall | The new sprite falls into its box and travels to its place on the picture. | `entrance.tsx` |
| photo | The photo grows into its spot, also over another photo, or the picture shrinks into it. | `back.ts` |
| coin | The coin goes into its slot, or comes back out when nothing was taken. | `slot.tsx` |
| keys | The key and the coin slot flip away, and their room goes to the photo. Without a sprite they come back round. | `input.tsx` |
| scan | A light goes up and down the photo, and off its edge at the end. | `chosen.tsx` |
| dialog | The dialog comes up from the window's lower edge and goes back down there. The dark behind it fades in and out where it is. | `coin-dialog.tsx` |
| strip | The strip with a warning or a problem unfolds, or folds shut. | `strip.tsx` |
| words | A key's words change at once, or roll over. | `input.tsx` |
| fold | The email field unfolds, and what is under it moves along. | `../sign-in/sign-in-form.tsx` |

## Ways

A way with something in the last column runs backwards from there. The browser's Forward runs it again.

| From | To | By | Motions | Back by |
| --- | --- | --- | --- | --- |
| empty, photo refused | chosen | a photo is chosen | photo, strip, words, pill |  |
| warned, drawing failed | chosen | Change, or another photo dropped on the page | photo, strip, words, pill |  |
| empty, chosen, warned, drawing failed, payment open | photo refused | a file that is too large or no photo | photo, strip, words, pill |  |
| photo refused | payment open | a good photo while a payment is still waited for | photo, strip, words, pill |  |
| chosen, warned, drawing failed | checking | Make my sprite, or Continue anyway | words, strip, pill, coin, turn, flip, keys, grow, shut |  |
| checking | warned, photo refused, drawing failed | the check's answer | strip, words, pill, coin, turn, flip, keys, grow, shut |  |
| empty, chosen, warned, photo refused, drawing failed, payment open | out of coins | the key or the coin slot, with no coins left | flip, chest, turn, swap, strip, pill | Back, or coins that come |
| empty, chosen, warned, photo refused, drawing failed, payment open | coin dialog | the coin slot, with coins left | dialog | Close, Escape or a press beside the dialog |
| coin dialog | photo refused | a pack, with a photo that can't be read | dialog, photo, strip, words, pill |  |
| checking | out of coins | the free sprite turns out to be used | coin, keys, grow, shut, flip, chest, turn, swap, pill |  |
| out of coins | photo refused | a pack, with a photo that can't be read | chest, flip, turn, swap, strip, pill |  |
| checking | making | the drawing starts, while the machine is on its way | coin, turn, flip, keys, grow, shut, scan |  |
| making | finished | the sprite is there | scan, fall, controls, grow, pill, merge, tuck |  |
| making | drawing failed | there is no sprite | scan, grow, keys, coin, flip, turn, strip, shut, pill |  |
| finished | empty | New photo | controls, tuck, flip, photo, grow, merge, pill, shut |  |
| finished | chosen, photo refused | a file dropped on the page. The machine goes back as after New photo, and then takes the file | controls, tuck, flip, photo, grow, merge, strip, pill, shut |  |
| payment open | empty, chosen | the payment is confirmed, or half an hour is over | strip, words |  |
| chosen, warned, photo refused, drawing failed | empty | Sign out | photo, strip, words, pill |  |
| making on its page | finished | the sprite is there | fall, controls, grow, merge, pill, tuck |  |
| making on its page | somebody else's | the sprite is there | fall, controls, grow, merge, tuck |  |
| making on its page | gone | somebody else's drawing ends without a sprite | flip, turn, slide, pill, body |  |
| finished | gone | Delete | controls, tuck, flip, turn, title, slide, pill, body |  |
| finished | somebody else's | Sign out | pill |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, packs, paid | finished | a sprite in the box | travel, box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, packs, paid | making on its page | a sprite in the box that is still made | box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, packs, paid | gone | a sprite in the box that was deleted elsewhere | box, flip, title, slide, pill, body | the browser's Back |
| making on its page, finished, somebody else's, gone | empty, chosen | New photo, Make your own, Make a sprite or the site's name | box, slide, title, flip, pill, body | the browser's Back |
| making on its page | drawing failed | there is no sprite | box, grow, keys, flip, turn, strip, pill |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making | packs | Buy more coins in the menu | flip, chest, turn, swap, box, pill, body | Back, on the machine or in the browser |
| packs | empty, chosen | the site's name | chest, flip, turn, swap, pill, body | the browser's Back |
| paid | empty | Back to home, or the coin slot | chest, flip, turn, swap, pill, body | the browser's Back |
| making on its page, finished, somebody else's, gone, account | packs | Buy more coins | box, slide, title, flip, pill, body | Back, on the machine or in the browser |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | sign in | Sign in | box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| making on its page, finished, somebody else's, gone, privacy, terms | sign in | Sign in | slide, rise, title, pill, body | Back, on the machine or in the browser |
| pricing | sign in | Sign in | slide, rise, title, pill, body, split, board | Back, on the machine or in the browser |
| sign in | typing | Sign in with your email | fold, words |  |
| typing | sending | Email me a link | words |  |
| sending | link sent | the email is on its way | swap, words, title |  |
| sending | typing | the email couldn't be sent | strip, words |  |
| link sent | typing | Use a different email | swap, words, title |  |
| typing, sending, link sent | empty, chosen, packs | Back, on the machine or in the browser | slide, title, box, flip, pill, body |  |
| typing, sending, link sent | making on its page, finished, somebody else's, gone, privacy, terms | Back, on the machine or in the browser | slide, title, rise, pill, body |  |
| typing, sending, link sent | pricing | Back, on the machine or in the browser | slide, title, rise, pill, body, split, board |  |
| sign in, typing, sending, link sent | empty, chosen | the site's name | slide, title, box, flip, pill, body | the browser's Back |
| link opened | empty | the site's name | slide, title, box, flip, body | the browser's Back |
| link opened | empty, packs | Sign in | slide, title, box, flip, pill, body |  |
| link opened | making on its page, finished, somebody else's, gone, account, privacy, terms | Sign in, when it was asked for there | slide, title, rise, pill, body |  |
| link opened | pricing | Sign in, when it was asked for there | slide, title, rise, pill, body, split, board |  |
| link opened | typing | Sign in, with a link that was used or is too old | slide, title, strip, pill, body |  |
| account | sign in | Sign out | slide, title, pill, body |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | account | the address in the menu | box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| making on its page, finished, somebody else's, gone, privacy, terms | account | the address in the menu | slide, rise, title, pill, body | Back, on the machine or in the browser |
| pricing | account | the address in the menu | slide, rise, title, pill, body, split, board | Back, on the machine or in the browser |
| account | deleted | Delete your account | slide, title, pill, body |  |
| account | empty, chosen | the site's name | slide, title, box, flip, pill, body | the browser's Back |
| deleted | empty | Make a sprite, or the site's name | slide, title, box, flip, body | the browser's Back |
| deleted | sign in | the browser's Back | slide, title, pill, body |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | privacy, terms | Privacy or Terms in the corner | push, flip, slide, title, rise, pill, body | Back, on the machine or in the browser |
| making on its page, finished, somebody else's | privacy, terms | Privacy or Terms in the corner | slide, title, rise, pill, body | Back, on the machine or in the browser |
| privacy | terms | a link in the text | rise, title, body | Back, on the machine or in the browser |
| terms | privacy | a link in the text | rise, title, body | Back, on the machine or in the browser |
| out of coins, packs, paid | pricing | How to use coins | push, chest, slide, title, rise, pill, body, split, board | Back, on the machine or in the browser |
| privacy, terms | empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making | the site's name, or Make a sprite in the text | push, rise, title, flip, pill, body | the browser's Back |
| pricing | empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making | the site's name, or Claim my free sprite | push, rise, title, flip, pill, body, split, board | the browser's Back |
| privacy, terms | packs | Buy more coins in the menu | push, rise, title, flip, pill, body | Back, on the machine or in the browser |
| pricing | packs | Buy more coins in the menu | push, rise, title, flip, pill, body, split, board | Back, on the machine or in the browser |

The home page and the coins page stay as they are under a page of text. The way back from any other page loads them anew: a chosen photo is there again, but not what was said of it, and the packs instead of the thanks. A drawing goes on, and is found on its own page.

A reload, the payment page, Google and an emailed link load the page anew, so nothing moves there.
`/account/deleted` has ways only to and from `/account`, `/`, `/sign-in`: there is no account any more.
`/sign-in/link` has ways only to and from `/`, `/sprite/[run]`, `/coins`, `/account`, `/sign-in`, `/privacy`, `/terms`, `/pricing`: an email leads there, and from there it goes to the page that asked for the sign-in.
`/pricing` has ways only to and from `/`, `/coins`, `/account`, `/sign-in`, `/sign-in/link`: only the screen of somebody who is out of coins and the page of packs link to it.
