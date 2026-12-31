-- What a member or a guest buys (lib/credits.ts). Applied after auth.sql, so each statement has to be safe to run again.

-- One row per paid Stripe Checkout session. Its key makes a payment that is reported again add nothing.
create table if not exists credit_purchases (
  checkout_session text primary key,
  member_id text not null references members (id) on delete cascade,
  credits integer not null check (credits > 0),
  bought timestamptz not null default now()
);
-- When a refund or a lost dispute took the pack's unspent credits back.
alter table credit_purchases add column if not exists refunded timestamptz;

-- A guest's pack belongs to the browser that opened its checkout, until they sign in with the address they paid with.
alter table credit_purchases alter column member_id drop not null;
-- A hash of that browser's cookie (lib/guest.ts), null for a member's pack.
alter table credit_purchases add column if not exists browser text;
-- The address the guest paid with, in lower case. Emptied when the pack moves to a member, is refunded or has nothing left.
alter table credit_purchases add column if not exists email text;
-- Never two holders. None once the member's account is deleted (lib/account.ts): the bare row keeps the payment from counting again.
alter table credit_purchases drop constraint if exists credit_purchases_one_holder;
alter table credit_purchases add constraint credit_purchases_one_holder check (member_id is null or browser is null);

-- A drawing holds the credit it was made with, as it holds a free sprite (match.sql). So there is no balance to keep:
-- it is what lib/credits.ts counts. Which pack the credit is from, null for a free sprite. It stays when the credit goes back.
alter table sprite_runs add column if not exists credit_from text references credit_purchases (checkout_session) on delete set null;
-- Which of that pack's credits, from 1. Null once it is given back.
alter table sprite_runs add column if not exists credit_slot smallint;

-- Starts at the same moment can't get the same credit.
create unique index if not exists sprite_runs_credit on sprite_runs (credit_from, credit_slot);

-- Held the balance until drawings held the credits.
drop table if exists credit_balances;

-- Whose sprite a run makes: the member who was signed in at its start, or who signed in later in the browser that made it (lib/auth/auth.ts). Null for a guest. An emptied run forgets it.
-- Without "on delete", the database refuses to delete a member whose runs weren't emptied first (lib/account.ts).
alter table sprite_runs add column if not exists made_by text references members (id);
create index if not exists sprite_runs_made_by on sprite_runs (made_by);

-- An account's finished sprite is emptied only by its maker's delete or the account's, which say 'deleted' (lib/runs.ts). Any other
-- update that would empty one skips that row, whatever rule the daily job has. Code from before this can't delete such sprites. So when
-- the deploy that adds this fails after the migration, or before going back to an older one, run
--   drop trigger if exists sprite_runs_keep on sprite_runs; drop function if exists skip_update();
create or replace function skip_update() returns trigger language plpgsql as 'begin return null; end';
create or replace trigger sprite_runs_keep before update on sprite_runs for each row
  when (old.sprite is not null and old.made_by is not null and new.sprite is null and new.problem is distinct from 'deleted')
  execute function skip_update();

-- How far each attempt to buy a pack got, one row per stage (lib/attempts.ts), for the private page /counts.
create table if not exists checkout_events (
  attempt uuid not null, -- a random number that no other table has. Stripe gets it with the checkout
  stage text not null,
  detail text not null default '', -- how the attempt started, or how the stage ended
  photo boolean, -- at the start: whether a photo was chosen. Null for a start on the page of packs, which doesn't know
  pack smallint, -- at the press on a pack: how many credits it has
  guest boolean, -- and whether a guest pressed
  at timestamptz not null default now(),
  primary key (attempt, stage)
);
-- These words and no others, so that no address, photo or id of Stripe's can get in. Set anew each time, so that a table from before gets new words
-- too. A word stays for as long as rows may have it: 'account' was a button in the menu.
alter table checkout_events drop constraint if exists checkout_events_words;
alter table checkout_events add constraint checkout_events_words check ((stage, detail) in (
  ('start', 'make key'), ('start', 'coin slot'), ('start', 'again'), ('start', 'coins page'), ('start', 'account'),
  ('pack', ''),
  ('checkout', 'opened'), ('checkout', 'failed'),
  ('back', 'paid'), ('back', 'cancelled'),
  ('unconfirmed', ''), ('confirmed', ''),
  ('sprite', 'made'), ('sprite', 'failed'), ('sprite', 'refused'),
  ('sign-in', '')
));
