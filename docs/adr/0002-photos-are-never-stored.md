# Photos are never stored, sprites are kept 30 days

A photo of a person is the most sensitive thing this site handles. The browser shrinks it before upload, which also drops its location data. The server holds it in memory for one request, sends it to the model provider, and never writes it to a database, disk, blob store or log.

A finished sprite is only a few kilobytes, so it lives in Postgres and no file storage is needed. A daily job deletes it 30 days after it was made. Its owner can delete it sooner.

The provider may keep its own copy for abuse checks after we have dropped ours. The privacy page has to name the provider and that period. We cannot promise the photo is gone everywhere once the sprite is made.

If a request dies halfway, the visitor uploads the photo again. We accept that cost to avoid storing photos.
