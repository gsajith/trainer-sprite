# Take the free sprite or credit before calling the model

Every sprite is a paid model call, so the count is lowered before the call, never after. Each take is one SQL statement that succeeds only when enough is left. Two requests at once cannot spend the same free sprite or credit. A read followed by a write is not allowed here.

The browser sends an id with each request, and the sprite row uses it as its key. A repeated request finds the row and does not charge or generate again. The row is emptied when its sprite is deleted or expires, but never removed, so an id works once.

That row is a run: running, done or failed (issue #98). A unique index allows one running run per browser, so a second start gets the first one instead of a second paid call. Free sprites count per network address instead, because a browser's cookie is easy to clear. A free run holds one of its address's free sprites, and a second unique index allows one run for each. (Added 2026-12-27, issue #11.) A paid run holds one numbered credit of a pack the same way, under a third unique index. No balance is stored: it is the credits of a member's packs that no run holds. (Added 2026-12-27, issue #16.) The drawing goes on after the reply, whether or not the page is still open. After six minutes its server has stopped for certain, and only then does a run without a result count as failed.

When the model fails, the free sprite or credit is given back once. The number of times a guest can get one back in a day is limited, because a failed call can still cost money. A member always gets the credit back, but waits once the failed drawings of 24 hours have cost ten times the most a drawing can. Deleting a sprite or an account gives nothing back.

Free sprites also reserve the most they can cost from the daily cap in one statement, and settle to the real cost afterwards. When the server died nobody knows the real cost, so the reservation stays counted. Paid sprites are recorded but do not count toward the cap, since the member has already paid. A spend limit at the provider backs up both.
