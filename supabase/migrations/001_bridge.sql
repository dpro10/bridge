-- Bridge: your AI asks, the person at the other computer decides, Supabase carries it across.

-- People whose AI asks. One row per signed-in owner (an auth user).
create table public.owners (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Me',
  created_at timestamptz not null default now()
);

-- Keys an owner gives to Claude. Only a hash is stored.
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  key_hash text not null unique,
  hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index api_keys_owner_idx on public.api_keys (owner_id);

-- One-time codes that let a computer join an owner.
create table public.invites (
  code text primary key,
  owner_id uuid not null references public.owners(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  used_at timestamptz,
  computer_id uuid
);
create index invites_owner_idx on public.invites (owner_id);

-- Computers that joined. Each signs in as its own auth user (device_user).
create table public.computers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  device_user uuid unique references auth.users(id) on delete cascade,
  name text not null,
  person text,
  platform text,
  home_dir text,
  version text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index computers_owner_idx on public.computers (owner_id);

-- Every request the AI makes, and what happened.
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.owners(id) on delete cascade,
  computer_id uuid not null references public.computers(id) on delete cascade,
  kind text not null check (kind in ('run', 'read', 'list', 'write', 'screen', 'claude')),
  input jsonb not null default '{}'::jsonb,
  reason text not null default '',
  status text not null default 'waiting'
    check (status in ('waiting', 'running', 'done', 'failed', 'denied', 'expired')),
  approval text check (approval in ('once', 'always', 'auto', 'denied')),
  result jsonb,
  progress jsonb not null default '[]'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  finished_at timestamptz
);
create index requests_owner_created_idx on public.requests (owner_id, created_at desc);
create index requests_computer_status_idx on public.requests (computer_id, status);

alter table public.owners enable row level security;
alter table public.api_keys enable row level security;
alter table public.invites enable row level security;
alter table public.computers enable row level security;
alter table public.requests enable row level security;

-- Owners see their own things.
create policy "owner reads self" on public.owners for select to authenticated using (id = (select auth.uid()));
create policy "owner renames self" on public.owners for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "owner reads own key hints" on public.api_keys for select to authenticated using (owner_id = (select auth.uid()));
create policy "owner reads own invites" on public.invites for select to authenticated using (owner_id = (select auth.uid()));
create policy "owner reads own computers" on public.computers for select to authenticated using (owner_id = (select auth.uid()));
create policy "owner reads own requests" on public.requests for select to authenticated using (owner_id = (select auth.uid()));
revoke update on public.owners from authenticated;
grant update (name) on public.owners to authenticated;
revoke select on public.api_keys from authenticated;
grant select (id, owner_id, hint, created_at, last_used_at) on public.api_keys to authenticated;

-- A computer sees and updates only itself and the requests sent to it, and may only fill in the answer.
create policy "computer reads self" on public.computers for select to authenticated using (device_user = (select auth.uid()));
create policy "computer updates self" on public.computers for update to authenticated
  using (device_user = (select auth.uid())) with check (device_user = (select auth.uid()));
revoke update on public.computers from authenticated;
grant update (name, platform, home_dir, version, last_seen_at) on public.computers to authenticated;

create policy "computer reads its requests" on public.requests for select to authenticated
  using (computer_id in (select c.id from public.computers c where c.device_user = (select auth.uid())));
create policy "computer answers its requests" on public.requests for update to authenticated
  using (computer_id in (select c.id from public.computers c where c.device_user = (select auth.uid())))
  with check (computer_id in (select c.id from public.computers c where c.device_user = (select auth.uid())));
revoke update on public.requests from authenticated;
grant update (status, approval, result, progress, error, decided_at, finished_at) on public.requests to authenticated;

-- An owner can also send a request from the website, but only to their own computers.
create policy "owner sends requests" on public.requests for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and computer_id in (select c.id from public.computers c where c.owner_id = (select auth.uid()))
  );
revoke insert on public.requests from authenticated;
grant insert (owner_id, computer_id, kind, input, reason) on public.requests to authenticated;

create policy "owner deletes own keys" on public.api_keys for delete to authenticated using (owner_id = (select auth.uid()));

-- Owner actions that need server-made secrets, done inside the database.
create or replace function public.create_api_key() returns text
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if auth.uid() is null or not exists (select 1 from public.owners where id = auth.uid()) then
    raise exception 'not an owner';
  end if;
  k := 'brg_' || replace(replace(rtrim(encode(extensions.gen_random_bytes(30), 'base64'), '='), '+', '-'), '/', '_');
  insert into public.api_keys (owner_id, key_hash, hint)
  values (auth.uid(), encode(extensions.digest(k, 'sha256'), 'hex'), right(k, 4));
  return k;
end $$;

create or replace function public.create_invite() returns text
language plpgsql security definer set search_path = '' as $$
declare c text := '';
declare alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
declare b bytea := extensions.gen_random_bytes(8);
begin
  if auth.uid() is null or not exists (select 1 from public.owners where id = auth.uid()) then
    raise exception 'not an owner';
  end if;
  for i in 0..7 loop
    c := c || substr(alphabet, (get_byte(b, i) % length(alphabet)) + 1, 1);
  end loop;
  insert into public.invites (code, owner_id) values (c, auth.uid());
  return c;
end $$;

-- Removing a computer also deletes its sign-in, so the helper there stops working at once.
create or replace function public.remove_computer(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare du uuid;
begin
  select device_user into du from public.computers where id = target and owner_id = auth.uid();
  if not found then
    raise exception 'not your computer';
  end if;
  delete from public.computers where id = target;
  if du is not null then
    delete from auth.users where id = du;
  end if;
end $$;

revoke execute on function public.remove_computer(uuid) from public, anon;
grant execute on function public.remove_computer(uuid) to authenticated;
revoke execute on function public.create_api_key() from public, anon;
revoke execute on function public.create_invite() from public, anon;
grant execute on function public.create_api_key() to authenticated;
grant execute on function public.create_invite() to authenticated;

-- Live updates for the website and the helpers.
alter publication supabase_realtime add table public.requests;
alter publication supabase_realtime add table public.computers;

-- Files and screenshots travel through a private bucket, one folder per request.
insert into storage.buckets (id, name, public, file_size_limit)
values ('transfers', 'transfers', false, 52428800);
-- Ready-made helper downloads.
insert into storage.buckets (id, name, public, file_size_limit)
values ('downloads', 'downloads', true, 52428800);

create policy "computer uploads answers" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'transfers'
    and (storage.foldername(name))[1] in (
      select r.id::text from public.requests r
      join public.computers c on c.id = r.computer_id
      where c.device_user = (select auth.uid())
    )
  );
create policy "owner reads answers" on storage.objects for select to authenticated
  using (
    bucket_id = 'transfers'
    and (storage.foldername(name))[1] in (
      select r.id::text from public.requests r where r.owner_id = (select auth.uid())
    )
  );
