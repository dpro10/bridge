-- Room codes: one invite that many computers can use, for a room full of people.
-- A normal invite is a room code with max_uses = 1.

alter table public.invites
  add column max_uses int not null default 1 check (max_uses between 1 and 500),
  add column uses int not null default 0;

-- used_at now means "full": set when the last allowed computer joins.

-- Claims one use of a code in a single statement, so a full or expired code can never be used.
create or replace function public.claim_invite(p_code text) returns uuid
language sql security definer set search_path = '' as $$
  update public.invites
  set uses = uses + 1,
      used_at = case when uses + 1 >= max_uses then now() else null end
  where code = p_code and uses < max_uses and expires_at > now()
  returning owner_id;
$$;

-- Gives a use back if joining failed halfway.
create or replace function public.release_invite(p_code text) returns void
language sql security definer set search_path = '' as $$
  update public.invites set uses = greatest(uses - 1, 0), used_at = null where code = p_code;
$$;

revoke execute on function public.claim_invite(text) from public, anon, authenticated;
revoke execute on function public.release_invite(text) from public, anon, authenticated;
grant execute on function public.claim_invite(text) to service_role;
grant execute on function public.release_invite(text) to service_role;

-- Owners make room codes from the website.
create or replace function public.create_room_code(max_uses int default 50, hours int default 4) returns text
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
  insert into public.invites (code, owner_id, max_uses, expires_at)
  values (c, auth.uid(), least(greatest(max_uses, 1), 500), now() + make_interval(hours => least(greatest(hours, 1), 72)));
  return c;
end $$;

revoke execute on function public.create_room_code(int, int) from public, anon;
grant execute on function public.create_room_code(int, int) to authenticated;

-- The website shows open codes live, so a room code's count goes up as people join.
alter publication supabase_realtime add table public.invites;
