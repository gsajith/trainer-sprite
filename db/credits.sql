-- What a member buys (lib/credits.ts). Applied after auth.sql, so each statement has to be safe to run again.

-- One row per paid Stripe Checkout session. Its key makes a payment that is reported again add nothing.
create table if not exists credit_purchases (
  checkout_session text primary key,
  member_id text not null references members (id) on delete cascade,
  credits integer not null check (credits > 0),
  bought timestamptz not null default now()
);

-- Credits a member has bought and not spent yet. No row means none. They don't expire.
create table if not exists credit_balances (
  member_id text primary key references members (id) on delete cascade,
  balance integer not null check (balance >= 0)
);
