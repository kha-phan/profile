-- Portfolio engagement schema. Run in the Supabase SQL Editor.
create table if not exists public.portfolio_page_views (
  id bigint generated always as identity primary key,
  visitor_id text not null,
  path text not null default '/',
  created_at timestamptz not null default now()
);
create index if not exists portfolio_page_views_created_at_idx on public.portfolio_page_views (created_at desc);

create table if not exists public.portfolio_likes (
  id bigint generated always as identity primary key,
  visitor_id text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.portfolio_comments (
  id bigint generated always as identity primary key,
  visitor_id text not null,
  name text not null,
  email text,
  message text not null,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists portfolio_comments_approved_created_idx
  on public.portfolio_comments (approved, created_at desc);

alter table public.portfolio_page_views enable row level security;
alter table public.portfolio_likes enable row level security;
alter table public.portfolio_comments enable row level security;

-- All reads/writes go through the Edge Function using its server-side service role.
-- Do not add public table policies and never expose the service-role key in the website.
