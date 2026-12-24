-- RojgarPitara: Supabase database setup
-- Run in Supabase Dashboard -> SQL Editor.
-- Admin authorization uses the user's JWT app_metadata.role = "admin".
-- Set this on ONLY your own Auth user in Authentication -> Users -> Edit user -> Raw App Metadata.

create table if not exists public.telegram_posts (
  slug        text primary key,
  title       text,
  status      text not null default 'sending' check (status in ('sending', 'sent')),
  message_id  bigint,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

alter table public.telegram_posts enable row level security;

create or replace function public.is_site_admin()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin';
$$;

revoke all on function public.is_site_admin() from public, anon;
grant execute on function public.is_site_admin() to authenticated;

drop policy if exists "admin can read telegram_posts" on public.telegram_posts;
create policy "admin can read telegram_posts"
  on public.telegram_posts
  for select
  to authenticated
  using (public.is_site_admin());

-- Visitor statistics. This is approximate analytics, not bot-proof unique-user measurement.
create table if not exists public.page_views (
  id    bigint generated always as identity primary key,
  day   date not null default ((now() at time zone 'Asia/Kolkata')::date),
  path  text not null check (char_length(path) between 1 and 200),
  vid   text not null check (char_length(vid) between 8 and 40),
  at    timestamptz not null default now()
);

create index if not exists page_views_day_idx on public.page_views (day);
create index if not exists page_views_path_idx on public.page_views (path);

-- Clean up historical duplicate rows before enforcing one row per browser-id/page/day.
delete from public.page_views a
using public.page_views b
where a.day = b.day
  and a.path = b.path
  and a.vid = b.vid
  and a.id > b.id;

create unique index if not exists page_views_day_path_vid_uidx
  on public.page_views (day, path, vid);

alter table public.page_views enable row level security;
drop policy if exists "anyone can add a view" on public.page_views;
create policy "anyone can add a view"
  on public.page_views
  for insert
  to anon, authenticated
  with check (
    char_length(path) between 1 and 200
    and left(path, 1) = '/'
    and char_length(vid) between 8 and 40
    and vid ~ '^[A-Za-z0-9_-]+$'
  );

revoke all on public.page_views from anon, authenticated;
grant insert on public.page_views to anon, authenticated;

create or replace function public.get_stats()
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  res json;
begin
  if not public.is_site_admin() then
    raise exception 'not allowed';
  end if;

  select json_build_object(
    'total_views',      (select count(*) from page_views),
    'total_visitors',   (select count(distinct vid) from page_views),
    'today_views',      (select count(*) from page_views where day = today),
    'today_visitors',   (select count(distinct vid) from page_views where day = today),
    'week_views',       (select count(*) from page_views where day > today - 7),
    'week_visitors',    (select count(distinct vid) from page_views where day > today - 7),
    'month_views',      (select count(*) from page_views where day > today - 30),
    'month_visitors',   (select count(distinct vid) from page_views where day > today - 30),
    'days', (select coalesce(json_agg(x order by x.d), '[]'::json) from (
               select g::date as d,
                      (select count(*) from page_views v where v.day = g::date) as views,
                      (select count(distinct vid) from page_views v where v.day = g::date) as visitors
               from generate_series(today - 13, today, interval '1 day') g) x),
    'top', (select coalesce(json_agg(y), '[]'::json) from (
               select path, count(*) as views, count(distinct vid) as visitors
               from page_views group by path order by count(*) desc limit 300) y)
  ) into res;
  return res;
end;
$$;

revoke all on function public.get_stats() from public, anon;
grant execute on function public.get_stats() to authenticated;
