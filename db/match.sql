-- Applied on every production deploy, before the build (scripts/migrate.mjs), so each statement has
-- to be safe to run again.

-- The reference sprites the Match tab shows. They aren't ours to publish, so they live here and not
-- in the repo. scripts/load-reference-sprites.py fills it.
create table if not exists reference_sprites (
  id text primary key,
  png bytea not null,
  kept boolean not null, -- the matcher picks from these only
  enlarged bytea not null -- 4 times the size, on white, for Jev, which refuses sides under 280 pixels
);

-- What the image model gets beside a visitor's photo: the example sheet, named sheet, and a grey mannequin
-- for each kept sprite, by its id. Not ours to publish either. scripts/load-drawing-pictures.py fills it.
create table if not exists drawing_pictures (
  name text primary key,
  png bytea not null
);

-- One row per limit: how many were used since its window opened. A visitor is a keyed hash of their
-- address and a support message is its id at Resend, both deleted by the first request after a day. No photo, and nothing about one, is ever stored.
create table if not exists match_limits (
  key text primary key,
  since timestamptz not null,
  used integer not null
);
