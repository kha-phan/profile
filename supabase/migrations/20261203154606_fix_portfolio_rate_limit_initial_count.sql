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
  values (p_rate_key, v_now, 0)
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
