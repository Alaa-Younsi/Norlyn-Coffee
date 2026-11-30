-- Meta Conversions API (server-side Purchase), Nov 30 2026.
--
-- The browser pixel misses buyers whose iPhone / ad blocker stops fbevents.js.
-- The `order-signal` edge function sends the same Purchase from the server,
-- with the SAME event_id (the order number) so Meta keeps one of the two.
--
-- 1. meta_capi_tokens — the access token per pixel. RLS on and NO policy:
--    nobody can read it through the API, not even the owner; only the edge
--    function (service role) uses it. The admin sets / removes it through
--    set_meta_capi_token() and sees only whether one is set.
-- 2. meta_capi_log — one row per (order, pixel): the edge function inserts it
--    BEFORE sending, so each order is reported once per pixel however many
--    times the confirmation page is reloaded or the endpoint is called.

create table if not exists meta_capi_tokens (
  pixel       uuid primary key references meta_pixels(id) on delete cascade,
  token       text not null check (length(token) between 20 and 1000),
  updated_at  timestamptz not null default now()
);
alter table meta_capi_tokens enable row level security;
revoke all on meta_capi_tokens from anon, authenticated;

create table if not exists meta_capi_log (
  order_id   uuid not null references orders(id) on delete cascade,
  pixel      uuid not null references meta_pixels(id) on delete cascade,
  sent_at    timestamptz not null default now(),
  ok         boolean,
  detail     text,
  primary key (order_id, pixel)
);
create index if not exists meta_capi_log_pixel_sent_idx on meta_capi_log (pixel, sent_at desc);
alter table meta_capi_log enable row level security;
drop policy if exists "pixels staff read capi log" on meta_capi_log;
create policy "pixels staff read capi log" on meta_capi_log
  for select to authenticated using (has_section('pixels'));

-- set (or, with an empty token, remove) a pixel's token
create or replace function public.set_meta_capi_token(p_pixel uuid, p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text := nullif(btrim(coalesce(p_token, '')), '');
begin
  if not has_section('pixels') then
    raise exception 'ERR_FORBIDDEN';
  end if;
  if not exists (select 1 from meta_pixels where id = p_pixel) then
    raise exception 'ERR_INVALID_INPUT: pixel';
  end if;
  if v_token is null then
    delete from meta_capi_tokens where pixel = p_pixel;
    return;
  end if;
  if length(v_token) < 20 or length(v_token) > 1000 or v_token ~ '\s' then
    raise exception 'ERR_INVALID_INPUT: token';
  end if;
  insert into meta_capi_tokens (pixel, token, updated_at)
  values (p_pixel, v_token, now())
  on conflict (pixel) do update set token = excluded.token, updated_at = now();
end;
$$;

-- which pixels have a token (never the token itself) + their last sends
create or replace function public.meta_capi_status()
returns table (pixel uuid, has_token boolean, token_updated_at timestamptz, sent_24h bigint, failed_24h bigint, last_sent_at timestamptz, last_ok boolean, last_detail text)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    t.pixel is not null,
    t.updated_at,
    (select count(*) from meta_capi_log l where l.pixel = p.id and l.sent_at > now() - interval '24 hours'),
    (select count(*) from meta_capi_log l where l.pixel = p.id and l.sent_at > now() - interval '24 hours' and l.ok is false),
    last.sent_at,
    last.ok,
    last.detail
  from meta_pixels p
  left join meta_capi_tokens t on t.pixel = p.id
  left join lateral (
    select l.sent_at, l.ok, l.detail from meta_capi_log l where l.pixel = p.id order by l.sent_at desc limit 1
  ) last on true
  where has_section('pixels');
$$;

revoke all on function public.set_meta_capi_token(uuid, text) from public, anon;
revoke all on function public.meta_capi_status() from public, anon;
grant execute on function public.set_meta_capi_token(uuid, text) to authenticated;
grant execute on function public.meta_capi_status() to authenticated;
