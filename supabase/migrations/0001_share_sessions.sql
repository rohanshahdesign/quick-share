-- Short-lived sharing sessions. Only session codes and timestamps are stored:
-- no names, no device identifiers, and never any transferred content.

create table if not exists public.share_sessions (
  code        text primary key check (code ~ '^[A-Za-z0-9]{12,64}$'),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '5 minutes',
  joined_at   timestamptz,
  status      text not null default 'waiting'
              check (status in ('waiting', 'joined', 'ended'))
);

create index if not exists share_sessions_expires_idx on public.share_sessions (expires_at);

-- RLS on with no policies: clients cannot read or write the table directly,
-- only through the security-definer functions below.
alter table public.share_sessions enable row level security;

create or replace function public.create_share_session(p_code text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz;
begin
  -- Opportunistic cleanup keeps the table tiny without needing pg_cron.
  delete from share_sessions where expires_at < now() - interval '10 minutes';

  insert into share_sessions (code) values (p_code)
  returning expires_at into v_expires;
  return v_expires;
end;
$$;

create or replace function public.join_share_session(p_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row share_sessions%rowtype;
begin
  select * into v_row from share_sessions where code = p_code for update;
  if not found then
    return 'not_found';
  end if;
  if v_row.status = 'ended' or v_row.expires_at < now() then
    return 'expired';
  end if;
  if v_row.status = 'joined' then
    return 'used';
  end if;

  update share_sessions
     set status = 'joined', joined_at = now()
   where code = p_code;
  return 'ok';
end;
$$;

create or replace function public.end_share_session(p_code text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from share_sessions where code = p_code;
$$;

revoke all on function public.create_share_session(text) from public;
revoke all on function public.join_share_session(text) from public;
revoke all on function public.end_share_session(text) from public;
grant execute on function public.create_share_session(text) to anon, authenticated;
grant execute on function public.join_share_session(text) to anon, authenticated;
grant execute on function public.end_share_session(text) to anon, authenticated;
