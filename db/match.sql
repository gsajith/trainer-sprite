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

-- What the image model gets beside a visitor's photo: the example sheet, named sheet, a grey mannequin for
-- each kept sprite, by its id, and the grey standing adult for photos of several people, named adult (ADULT in lib/draw.ts). Not
-- ours to publish either. scripts/load-drawing-pictures.py fills it.
create table if not exists drawing_pictures (
  name text primary key,
  png bytea not null
);

-- One row per limit: how many were used since its window opened. A visitor is a keyed hash of their
-- address and a support message is its id at Resend, both deleted after a day, by the daily job at the latest.
create table if not exists match_limits (
  key text primary key,
  since timestamptz not null,
  used integer not null
);

-- One row per drawing, from its start to its sprite or the reason there is none. The id comes from the
-- browser, so a repeated request finds its row (ADR 0003). No photo is ever stored (ADR 0002). lib/runs.ts
-- empties the row 30 days after the start, or after a day when there is no sprite. An account's sprite stays
-- until it is deleted. The row keeps the id, so that nobody can use it again, and what the counts below need.
create table if not exists sprite_runs (
  id uuid primary key,
  visitor text not null, -- a keyed hash of the cookie that tells browsers apart
  kind text not null default 'front', -- the only kind there is (GLOSSARY.md)
  started timestamptz not null default now(),
  cost numeric, -- dollars, once it has ended. A failed drawing can have a cost too
  problem text, -- why there is no sprite, once the row is emptied 'deleted' if somebody deleted it, else 'gone'. Neither a problem nor a sprite means it is running
  sprite bytea,
  scaled bytea,
  fingerprint text -- its photo's, keyed with a secret (lib/fingerprint.ts), from the start. It goes with a failure and with the sprite
);

-- A visitor has one running drawing of a photo at most, so a second start can't pay twice.
create unique index if not exists sprite_runs_one_per_photo on sprite_runs (visitor, coalesce(fingerprint, '')) where sprite is null and problem is null;

-- Null once the row is emptied.
alter table sprite_runs alter column visitor drop not null;
-- Whose free sprite it is: a keyed hash of the network address. Forgotten within 90 days, and null for a run that isn't free.
alter table sprite_runs add column if not exists free_for text;
-- Which of that address's free sprites, from 1. Null once it is given back.
alter table sprite_runs add column if not exists free_slot smallint;

-- Starts at the same moment can't get the same free sprite.
create unique index if not exists sprite_runs_free on sprite_runs (free_for, free_slot);

-- Which browser got that free sprite: the same keyed hash as visitor. It stays when the row is emptied. Null after a failure, and forgotten together with free_for.
alter table sprite_runs add column if not exists free_browser text;
-- One per browser, whatever its address.
create unique index if not exists sprite_runs_free_browser on sprite_runs (free_browser) where free_slot is not null;

-- What free sprites cost per UTC day, in dollars, with the most that each unfinished one can cost. The daily cap is checked against it.
create table if not exists free_spend (
  day date primary key,
  usd numeric not null
);
