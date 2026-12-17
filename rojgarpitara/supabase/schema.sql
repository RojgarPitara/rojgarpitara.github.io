-- RojgarPitara: Telegram posting log
-- Supabase Dashboard -> SQL Editor me poora paste karke Run karo.
-- ⚠️ Neeche 'YOUR_ADMIN_EMAIL' ko apni admin email se badalna zaroori hai.

create table if not exists public.telegram_posts (
  slug        text primary key,                 -- ek post sirf ek baar (primary key double-post rokti hai)
  title       text,
  status      text not null default 'sending' check (status in ('sending', 'sent')),
  message_id  bigint,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

alter table public.telegram_posts enable row level security;

-- Sirf admin padh sakta hai (admin page par "bheja gaya" dikhane ke liye).
-- Likhna sirf Edge Function karta hai (service role RLS ko bypass karta hai).
drop policy if exists "admin can read telegram_posts" on public.telegram_posts;
create policy "admin can read telegram_posts"
  on public.telegram_posts
  for select
  to authenticated
  using ( lower(auth.jwt() ->> 'email') = lower('YOUR_ADMIN_EMAIL') );

-- Public (anon) ko koi access nahi: koi policy nahi => band.


-- =====================================================================
-- VISITOR STATS (kitne log aaye) - privacy friendly
-- Koi naam/email/IP nahi, sirf: din, page ka path, aur browser me bani random id.
-- Ye block bhi isi SQL Editor me Run karo (upar wale ke baad).
-- =====================================================================
create table if not exists public.page_views (
  id    bigint generated always as identity primary key,
  day   date not null default ((now() at time zone 'Asia/Kolkata')::date),
  path  text not null check (char_length(path) between 1 and 200),
  vid   text not null check (char_length(vid) between 8 and 40),
  at    timestamptz not null default now()
);
create index if not exists page_views_day_idx on public.page_views (day);
create index if not exists page_views_path_idx on public.page_views (path);

alter table public.page_views enable row level security;

-- Website ka visitor (anon) sirf ek row JOD sakta hai. Padh, badal ya hata nahi sakta.
drop policy if exists "anyone can add a view" on public.page_views;
create policy "anyone can add a view"
  on public.page_views for insert to anon, authenticated
  with check ( true );
revoke all on public.page_views from anon, authenticated;
grant insert on public.page_views to anon, authenticated;

-- Admin ke liye ginti. Sirf admin email chalega (⚠️ YOUR_ADMIN_EMAIL badalna na bhulo).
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
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> lower('YOUR_ADMIN_EMAIL') then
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
