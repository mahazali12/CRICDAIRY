create table if not exists public.cricdairy_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text,
  username_normalized text unique,
  single_team boolean not null default false,
  created_at timestamptz not null default now(),
  constraint cricdairy_username_format check (
    username_normalized is null or username_normalized ~ '^[a-z0-9_]{3,32}$'
  )
);

alter table public.cricdairy_accounts enable row level security;
revoke all on table public.cricdairy_accounts from anon, authenticated;
grant select on table public.cricdairy_accounts to authenticated;
grant select on table public.cricdairy_accounts to service_role;

drop policy if exists "Users read their own CRICDAIRY account" on public.cricdairy_accounts;
create policy "Users read their own CRICDAIRY account"
  on public.cricdairy_accounts for select to authenticated
  using ((select auth.uid()) = user_id);

insert into public.cricdairy_accounts (user_id, single_team)
select id, false from auth.users
on conflict (user_id) do nothing;

create or replace function public.register_cricdairy_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := lower(trim(coalesce(new.raw_user_meta_data->>'username', '')));
begin
  if v_username !~ '^[a-z0-9_]{3,32}$' then
    raise exception 'A username of 3-32 letters, numbers, or underscores is required';
  end if;

  insert into public.cricdairy_accounts (user_id, username, username_normalized, single_team)
  values (new.id, v_username, v_username, true);
  return new;
end;
$$;

revoke all on function public.register_cricdairy_account() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_cricdairy_account on auth.users;
create trigger on_auth_user_created_cricdairy_account
  after insert on auth.users
  for each row execute function public.register_cricdairy_account();

create or replace function public.set_cricdairy_username(p_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_username text := lower(trim(coalesce(p_username, '')));
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if v_username !~ '^[a-z0-9_]{3,32}$' then
    raise exception 'A username of 3-32 letters, numbers, or underscores is required';
  end if;

  update public.cricdairy_accounts
  set username = v_username, username_normalized = v_username
  where user_id = v_user_id;
  if not found then
    raise exception 'Account settings are not initialized';
  end if;
  return v_username;
end;
$$;

revoke all on function public.set_cricdairy_username(text) from public, anon;
grant execute on function public.set_cricdairy_username(text) to authenticated;

create table if not exists public.cricdairy_user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.cricdairy_user_data enable row level security;
revoke all on table public.cricdairy_user_data from anon, authenticated;
grant select on table public.cricdairy_user_data to authenticated;

drop policy if exists "Users read their own CRICDAIRY data" on public.cricdairy_user_data;
create policy "Users read their own CRICDAIRY data"
  on public.cricdairy_user_data for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users create their own CRICDAIRY data" on public.cricdairy_user_data;
create policy "Users create their own CRICDAIRY data"
  on public.cricdairy_user_data for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users update their own CRICDAIRY data" on public.cricdairy_user_data;
create policy "Users update their own CRICDAIRY data"
  on public.cricdairy_user_data for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.save_cricdairy_backup(
  p_payload jsonb,
  p_expected_updated_at timestamptz
)
returns table(updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_updated_at timestamptz := clock_timestamp();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if exists (
    select 1 from public.cricdairy_accounts
    where user_id = v_user_id and single_team
  ) and (
    select count(*)
    from jsonb_array_elements(coalesce(p_payload->'teams', '[]'::jsonb)) as teams(team)
    where coalesce((teams.team->>'managed')::boolean, true)
  ) > 1 then
    raise exception 'CRICDAIRY_ONE_TEAM_LIMIT';
  end if;

  if p_expected_updated_at is null then
    insert into public.cricdairy_user_data (user_id, payload, updated_at)
    values (v_user_id, p_payload, v_updated_at)
    on conflict (user_id) do nothing;
    if not found then
      raise exception 'CRICDAIRY_SYNC_CONFLICT';
    end if;
  else
    update public.cricdairy_user_data
    set payload = p_payload, updated_at = v_updated_at
    where user_id = v_user_id
      and public.cricdairy_user_data.updated_at = p_expected_updated_at;
    if not found then
      raise exception 'CRICDAIRY_SYNC_CONFLICT';
    end if;
  end if;

  return query select v_updated_at;
end;
$$;

revoke all on function public.save_cricdairy_backup(jsonb, timestamptz) from public, anon;
grant execute on function public.save_cricdairy_backup(jsonb, timestamptz) to authenticated;
