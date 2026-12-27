-- What Better Auth needs for sign-in (lib/auth/auth.ts), with its own column names. Applied like match.sql,
-- so each statement has to be safe to run again. lib/auth/auth.test.ts checks it against the installed version.

-- One row per account. "user" means something else in Postgres, so these have the glossary's name.
create table if not exists members (
  id text primary key,
  name text not null, -- always empty
  email text not null unique,
  "emailVerified" boolean not null,
  image text, -- always empty
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

-- One row per signed-in browser. A new sign-in deletes the browser's old row and all expired ones. The daily job deletes expired ones too.
create table if not exists sessions (
  id text primary key,
  "expiresAt" timestamptz not null,
  token text not null unique,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null,
  "ipAddress" text, -- always empty
  "userAgent" text, -- always empty
  "userId" text not null references members (id) on delete cascade
);
create index if not exists "sessions_userId_idx" on sessions ("userId");

-- One row per linked Google account. The tokens stay empty: sign-in needs them once, and nothing else does.
create table if not exists accounts (
  id text primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references members (id) on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text, -- always empty: there are no passwords
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null
);
create index if not exists "accounts_userId_idx" on accounts ("userId");

-- Emailed links that weren't used yet, by a hash of their token, and Google sign-ins on their way.
-- Better Auth deletes the expired ones when somebody opens a link, and the daily job does too.
create table if not exists verifications (
  id text primary key,
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
create index if not exists verifications_identifier_idx on verifications (identifier);

-- Whose sprite a run makes: the member who was signed in at its start, null for a guest. An emptied run forgets it.
-- Without "on delete", the database refuses to delete a member whose runs weren't emptied first (lib/account.ts).
alter table sprite_runs add column if not exists made_by text references members (id);
create index if not exists sprite_runs_made_by on sprite_runs (made_by);
