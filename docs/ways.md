# States and ways of the machine

Made from `app/machine/states.ts`. Change that file, then run `npx vitest run app/machine/states.test.ts -u`.

Every page for visitors shows one machine. These are the states it can stand in, and every way between two of them.

## States

| State | Page | Sign or title | Screen | Keys | Pill | Width | Box |
| --- | --- | --- | --- | --- | --- | --- | --- |
| empty | `/` | Sign: Trainer sprite | a spot for the photo, and the examples | Choose a photo, coin slot |  | wide | yes |
| chosen | `/` | Sign: Trainer sprite | the photo, and the examples | Make my sprite, coin slot | Change | wide | yes |
| checking | `/` | Sign: Trainer sprite | the photo, and the examples | One moment..., coin slot | Change, off | wide | yes |
| warned | `/` | Sign: Trainer sprite | the photo, and the examples, with a yellow strip | Continue anyway, coin slot | Change | wide | yes |
| photo refused | `/` | Sign: Trainer sprite | the photo, and the examples or its spot, with a strip | Choose a photo, coin slot | Change, when there is a photo | wide | yes |
| drawing failed | `/` | Sign: Trainer sprite | the photo, and the examples, with a strip | Make my sprite, unless nothing more can be made, coin slot | Change | wide | yes |
| payment open | `/` | Sign: Trainer sprite | the photo, and the examples or its spot, with a yellow strip | One moment..., coin slot | Change, when there is a photo | wide | yes |
| out of coins | `/` | Sign: Need coins? | the chest and its words, beside a chosen photo | the packs | Back | wide | yes |
| making | `/`, `/sprite/[run]` | Sign: a bar | one box, beside a chosen photo | the pressed key, coin slot |  | wide | yes |
| making on its page | `/sprite/[run]` | Sign: a bar | one box | the pressed key and coin slot, for its maker | Back, when it was opened from the box | wide |  |
| finished | `/`, `/sprite/[run]` | Sign: Trainer sprite, not on a phone | the picture and its controls | the keys that save it | New photo, or Back when it was opened from the box | wide |  |
| somebody else's | `/sprite/[run]` | Sign: Trainer sprite, not on a phone | the picture and its controls | the keys that save it |  | wide |  |
| gone | `/sprite/[run]` | Sign: No sprite here | words | Make a sprite |  | wide |  |
| packs | `/coins` | Sign: Need coins? | the chest and its words | the packs | Back | wide | yes |
| paid | `/coins` | Sign: Thank you! | the chest and how many coins came | Back to home, coin slot |  | wide | yes |
| sign in | `/sign-in` | Title: Sign in | the email key and Google's |  | Back | narrow |  |
| typing | `/sign-in` | Title: Sign in | the email field, its key and Google's, with a strip after a problem |  | Back | narrow |  |
| sending | `/sign-in` | Title: Sign in | as typing, with the key off |  | Back | narrow |  |
| link sent | `/sign-in` | Title: Link sent | words, the key for another email and Google's |  | Back | narrow |  |
| link opened | `/sign-in/link` | Title: Sign in | words | Sign in |  | narrow |  |
| account | `/account` | Title: Your account | the address and the coins | Buy more coins |  | narrow |  |
| deleted | `/account/deleted` | Title: Your account is deleted | the key Make a sprite |  |  | narrow |  |
| privacy | `/privacy` | Title: Privacy | text |  | Back | wide |  |
| terms | `/terms` | Title: Terms | text |  | Back | wide |  |

## Motions

Somebody who asked for less motion sees the new state at once. After a phone's swipe back, which the browser shows itself, nothing moves a second time.

| Motion | What it does | File in `app/machine` |
| --- | --- | --- |
| title | The old sign or title goes up behind the machine's upper edge, and the new one comes down from there. | `hand-over.ts` |
| turn | The sign turns over to its new words. | `sign.ts` |
| flip | Tiles flip away one after another, and the next ones flip in. | `flip.ts` |
| chest | The chest and its words come as the tiles have gone, or go before the tiles come. | `buy.tsx` |
| slide | Keys and controls slide out to one side, cut off 8 px inside the machine's border, and the next ones slide in. | `hand-over.ts` |
| swap | One set of keys goes out to the left as the other comes in from the right. | `swap.tsx` |
| rise | The page of text comes up from the machine's lower edge, or goes down behind it. | `hand-over.ts` |
| body | The machine goes from its old place and size to the new one. The site's name and the box keep their distance to it. | `hand-over.ts` |
| grow | The machine gets taller or shorter as one page's machine becomes the other. | `machine.tsx` |
| pill | The pill grows or shrinks where it stands, or changes its words. | `pill.tsx` |
| box | The box closes until it has shrunk away, or opens. | `hand-over.ts` |
| push | The machine pushes the box out of the window, or lets it in again. | `hand-over.ts` |
| travel | The sprite goes from its tile in the box to its place on the picture, or back. | `travel.ts` |
| fall | The new sprite falls into its box and travels to its place on the picture. | `entrance.tsx` |
| photo | The photo grows into its spot, or the picture shrinks into it. | `back.ts` |
| coin | The coin goes into its slot. | `slot.tsx` |
| strip | The strip with a warning or a problem unfolds, or folds shut. | `strip.tsx` |
| words | A key's words change at once, or roll over. | `input.tsx` |
| fold | The field or the words unfold, or fold shut, and what is under them moves along. | `../sign-in/sign-in-form.tsx` |

## Ways

A way with something in the last column runs backwards from there. The browser's Forward runs it again.

| From | To | By | Motions | Back by |
| --- | --- | --- | --- | --- |
| empty, photo refused, payment open | chosen | a photo is chosen | photo, words, pill |  |
| empty, chosen | photo refused | the file is too large or no photo | strip, words |  |
| chosen, drawing failed, warned | checking | Make my sprite, or Continue anyway | words, strip |  |
| checking | warned, photo refused, drawing failed | the check's answer | strip, words |  |
| empty, chosen, warned, drawing failed | out of coins | the key or the coin slot, with no coins left | flip, chest, turn, swap, pill | Back, or coins that come |
| checking | making | the drawing starts | coin, turn, flip, grow, pill |  |
| making | finished | the sprite is there | fall, slide, grow, pill |  |
| making | drawing failed | there is no sprite | grow, flip, turn, strip, pill |  |
| finished | empty, chosen | New photo | slide, photo, grow, pill |  |
| payment open | empty, chosen | the payment is confirmed | strip, words |  |
| making on its page | finished, somebody else's | the sprite is there | fall, slide, grow |  |
| finished | gone | Delete | slide, title, pill, body |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | finished | a sprite in the box | travel, box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | making on its page | a sprite in the box that is still made | box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | gone | a sprite in the box that was deleted elsewhere | box, flip, title, slide, body, pill | the browser's Back |
| making on its page, finished, somebody else's, gone | empty | New photo, Make your own, Make a sprite or the site's name | box, slide, title, flip, pill, body | the browser's Back |
| making on its page | drawing failed | there is no sprite | box, grow, flip, turn, strip |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making | packs | Buy more coins in the menu | flip, chest, turn, swap, pill, body | Back, on the machine or in the browser |
| paid | empty, chosen | Back to home, or the coin slot | chest, flip, turn, swap, body, pill | the browser's Back |
| making on its page, finished, somebody else's, gone | packs | Buy more coins in the menu | box, slide, title, flip, pill, body | Back, on the machine or in the browser |
| account | packs | Buy more coins | box, slide, title, flip, pill, body | Back, on the machine or in the browser |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | sign in | Sign in | box, flip, title, slide, pill, body | Back, on the machine or in the browser |
| making on its page, finished, somebody else's, gone, privacy, terms | sign in | Sign in | slide, title, pill, body | Back, on the machine or in the browser |
| sign in | typing | Sign in with your email | fold, words |  |
| typing | sending | Email me a link | words |  |
| sending | link sent | the email is on its way | fold, words, title |  |
| sending | typing | the email couldn't be sent | strip, words |  |
| link sent | typing | Use a different email | fold, words, title |  |
| typing, sending, link sent | empty, chosen, making, packs, paid | Back | slide, title, box, flip, pill, body |  |
| typing, sending, link sent | finished, making on its page, somebody else's, gone, privacy, terms | Back | slide, title, pill, body |  |
| link opened | empty, chosen, packs | Sign in | slide, title, box, flip, body, pill |  |
| link opened | finished, account | Sign in | slide, title, body, pill |  |
| account | sign in | Sign out in the menu, or in another tab | slide, title, pill, body |  |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | account | the address in the menu | box, flip, title, slide, body, pill | the browser's Back |
| making on its page, finished, somebody else's, gone, privacy, terms | account | the address in the menu | slide, title, body, pill | the browser's Back |
| account | deleted | Delete your account | slide, title, body |  |
| deleted, account | empty | Make a sprite, or the site's name | slide, title, box, flip, body | the browser's Back |
| empty, chosen, checking, warned, photo refused, drawing failed, payment open, out of coins, making, packs, paid | privacy, terms | Privacy or Terms in the corner | push, flip, slide, title, rise, pill, body | Back, on the machine or in the browser |
| making on its page | privacy, terms | Privacy or Terms in the corner | slide, title, rise, pill, body | Back, on the machine or in the browser |
| finished, somebody else's | privacy, terms | Privacy or Terms in the corner | slide, title, rise, pill, body | Back, on the machine or in the browser |
| privacy | terms | a link in the text | rise, title, body | Back, on the machine or in the browser |
| privacy, terms | empty, packs | the site's name, Make a sprite, or Buy more coins in the menu | push, rise, title, flip, pill, body | the browser's Back |

On the way back to the home page a chosen photo is there again, but not the check or the warning it had. A drawing is found on its own page.

A reload, the payment page, Google and an emailed link load the page anew, so nothing moves there.
`/account/deleted` has ways only to and from `/account`, `/`: there is no account any more.
`/sign-in/link` has ways only to and from `/`, `/sprite/[run]`, `/coins`, `/account`: an email leads there, and from there it goes to the page that asked for the sign-in.
