# Photos are never stored, a guest's sprite is kept 30 days

A photo of a person is the most sensitive thing this site handles. The browser shrinks it before upload, which also drops its location data. The server holds it in memory until its drawing ends, sends it to the model provider, and never writes it to a database, disk, blob store or log.

A finished sprite is only a few kilobytes, so it lives in Postgres and no file storage is needed. A daily job deletes a guest's 30 days after it was made. An account's stays until its maker deletes it or the account, and signing in moves what the browser made as a guest to the account. (Changed 2026-12-31, issue #338. Before, every sprite went after 30 days.) Its owner can delete it sooner, and deleting an account deletes all of its sprites. (Added 2026-12-27, issue #17.) All of these empty the row and keep its id, its cost and, within 90 days, the keyed hashes of the address and the browser whose free sprite it was. An expired sprite is never shown, so the hours until the job runs don't matter to a visitor.

Beside the sprite is a fingerprint of its photo, so the same photo isn't drawn and paid for twice. It is an HMAC with a server secret and never a plain hash: whoever holds the same file can't confirm that it was uploaded, even with the database. It covers the visitor too, so two visitors with one photo have two fingerprints. It is a column of the sprite's row and goes with the sprite. (Added 2026-12-27, issue #98.) The row has it from the start of the drawing, so that two starts of one photo make one drawing, and a drawing that fails loses it. (Changed 2026-12-30, issue #320.)

Before a drawing the photo also goes to a service that says whether it is safe, and then to Jev, which says whether a sprite can be made of it. (Added 2026-12-27, issue #26.) An unsafe photo goes no further than the first. What was found is not in the database or the log: the browser that sent the photo keeps the answer, encrypted, so that the same photo isn't checked twice. The log says only whether a photo was refused, warned about or fine.

Once a drawing starts, the browser is also told where in the photo the nearest person is, so that the photo's preview shows them. It keeps that in the tab's session storage, for when the same photo gives its saved sprite without a new check. The database and the log don't have it. (Added 2026-12-29, issue #274.)

With group sprites on (`GROUP_SPRITES`, off unless set) a photo may show children. The same two services look at it, and Jev is also asked whether anybody in it is undressed. The encrypted answer counts only under the setting it was given in. (Added 2026-12-28, issue #173.)

The provider may keep its own copy for abuse checks after we have dropped ours. The privacy page says so, without naming a provider or a period (Gautham, 2026-12-27, issue #18). We cannot promise the photo is gone everywhere once the sprite is made.

If the server dies halfway, the visitor uploads the photo again. We accept that cost to avoid storing photos.

One exception, added 2026-12-27: generating from the Match tab on the local dev server (issue 67) saves the photo beside its results, on that computer only. It is for comparing results of the same photo. The code refuses to run in production, and the page says that it saves. Since issue 77 it also sends the photo to the PC that runs the local model, which keeps no copy.

Another exception, added 2026-12-28 (issue 191): a visitor who buys credits with a photo chosen leaves for Stripe's page, and the photo waits in that tab's session storage until they are back. It is the small copy without its location that would be sent anyway. Nobody but that browser has it, and the first load of the home page that knows the balance takes it out. It is kept in one entry with who opened the checkout, by their address or as a guest, and somebody else who comes to the page in that tab doesn't get to see it. When nobody comes back, it goes with the tab. The privacy page says so. The pages `/pricing` and `/coins` keep it the same way, in an entry of its own, and the first page that loads afterwards takes it out. (Added 2027-01-01, issue #396.)
