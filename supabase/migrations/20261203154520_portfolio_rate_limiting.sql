create table if not exists public.portfolio_rate_limits (
  rate_key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);
alter table public.portfolio_rate_limits enable row level security;

create or replace function public.consume_portfolio_rate_limit(
  p_rate_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_count integer;
  v_started timestamptz;
begin
  if p_rate_key is null or length(p_rate_key) < 32
     or p_max_requests < 1 or p_window_seconds < 1 then
    return false;
  end if;

  insert into public.portfolio_rate_limits(rate_key, window_started_at, request_count)
  values (p_rate_key, v_now, 1)
  on conflict (rate_key) do nothing;

  select request_count, window_started_at
    into v_count, v_started
    from public.portfolio_rate_limits
    where rate_key = p_rate_key
    for update;

  if v_started <= v_now - make_interval(secs => p_window_seconds) then
    update public.portfolio_rate_limits
      set window_started_at = v_now, request_count = 1
      where rate_key = p_rate_key;
    return true;
  end if;

  if v_count >= p_max_requests then
    return false;
  end if;

  update public.portfolio_rate_limits
    set request_count = request_count + 1
    where rate_key = p_rate_key;
  return true;
end;
$$;

revoke all on function public.consume_portfolio_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_portfolio_rate_limit(text, integer, integer) to service_role;
revoke all on table public.portfolio_rate_limits from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.portfolio_rate_limits to service_role;

create index if not exists portfolio_rate_limits_window_idx
  on public.portfolio_rate_limits (window_started_at);

create or replace function public.cleanup_portfolio_rate_limits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.portfolio_rate_limits
    where window_started_at < clock_timestamp() - interval '2 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.cleanup_portfolio_rate_limits() from public, anon, authenticated;
grant execute on function public.cleanup_portfolio_rate_limits() to service_role;
