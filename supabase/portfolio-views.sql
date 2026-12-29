-- Portfolio view counter for Supabase.
-- Uses one anonymous visitor hash per day. The browser receives only the
-- publishable key; direct table access is denied and writes go through RPC.

create table if not exists public.portfolio_views (
  visitor_hash text not null check (visitor_hash ~ '^[a-f0-9]{64}$'),
  view_date date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now(),
  primary key (visitor_hash, view_date)
);

alter table public.portfolio_views enable row level security;

revoke all on table public.portfolio_views from anon, authenticated;
grant select on table public.portfolio_views to service_role;

create or replace function public.record_portfolio_view(p_visitor_hash text)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  total_views bigint;
begin
  if p_visitor_hash is null or p_visitor_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid visitor token';
  end if;

  insert into public.portfolio_views (visitor_hash, view_date)
  values (lower(p_visitor_hash), (now() at time zone 'utc')::date)
  on conflict (visitor_hash, view_date) do nothing;

  select count(*) into total_views from public.portfolio_views;
  return total_views;
end;
$$;

revoke all on function public.record_portfolio_view(text) from public;
grant execute on function public.record_portfolio_view(text) to anon, authenticated;
