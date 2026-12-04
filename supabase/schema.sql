-- Setup template: replace calendar-owner@example.com with your allowed account before applying.
-- Personal Calendar: versioned records and atomic, field-aware updates.
-- The browser receives only a publishable key. Access requires the owner account.
create table public.calendar_entries (
  owner_id uuid not null references auth.users(id) on delete cascade,
  entity_key text not null check (length(entity_key) between 1 and 450),
  kind text not null check (kind in ('task','history')),
  data jsonb not null,
  deleted boolean not null default false,
  version bigint not null default 1 check (version > 0),
  last_mutation uuid not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, entity_key),
  constraint calendar_entry_shape check (
    jsonb_typeof(data) = 'object'
    and coalesce(jsonb_typeof(data->'id') = 'string', false)
    and entity_key = kind || ':' || (data->>'id')
    and coalesce(length(data->>'title') between 1 and 10000, false)
    and coalesce((data->>'category') in ('academic','development','marketing','deep','light','studying','time'), false)
    and coalesce(jsonb_typeof(data->'completed') = 'boolean', false)
  )
);
alter table public.calendar_entries enable row level security;
revoke all on public.calendar_entries from anon;
grant select, insert, update on public.calendar_entries to authenticated;
create policy calendar_owner_select on public.calendar_entries for select to authenticated
using (owner_id = (select auth.uid()) and lower((select auth.jwt())->>'email') = 'calendar-owner@example.com');
create policy calendar_owner_insert on public.calendar_entries for insert to authenticated
with check (owner_id = (select auth.uid()) and lower((select auth.jwt())->>'email') = 'calendar-owner@example.com');
create policy calendar_owner_update on public.calendar_entries for update to authenticated
using (owner_id = (select auth.uid()) and lower((select auth.jwt())->>'email') = 'calendar-owner@example.com')
with check (owner_id = (select auth.uid()) and lower((select auth.jwt())->>'email') = 'calendar-owner@example.com');

create function public.calendar_stamp_entry() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_id <> old.owner_id or new.entity_key <> old.entity_key or new.kind <> old.kind then
      raise exception 'Record identity cannot change';
    end if;
    new.version := old.version + 1;
  else
    new.version := 1;
  end if;
  new.updated_at := clock_timestamp();
  new.data := jsonb_set(new.data, '{updatedAt}', to_jsonb(to_char(new.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
  return new;
end $$;
revoke all on function public.calendar_stamp_entry() from public, anon;
grant execute on function public.calendar_stamp_entry() to authenticated;
create trigger calendar_stamp before insert or update on public.calendar_entries
for each row execute function public.calendar_stamp_entry();

create function public.calendar_access() returns boolean
language sql stable security invoker set search_path = '' as $$
  select auth.uid() is not null and lower(auth.jwt()->>'email') = 'calendar-owner@example.com';
$$;
revoke all on function public.calendar_access() from public, anon;
grant execute on function public.calendar_access() to authenticated;

create function public.calendar_apply_changes(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  existing public.calendar_entries%rowtype;
  written public.calendar_entries%rowtype;
  results jsonb := '[]'::jsonb;
  field text;
  mutation uuid;
  target_deleted boolean;
  target_data jsonb;
  owner uuid := auth.uid();
begin
  if owner is null or not coalesce(public.calendar_access(), false) then
    raise insufficient_privilege using message = 'Calendar access denied';
  end if;
  if jsonb_typeof(changes) <> 'array' or jsonb_array_length(changes) > 100 then
    raise exception 'Expected at most 100 changes';
  end if;
  -- Serialize batches for this account so simultaneous inserts cannot race.
  perform pg_advisory_xact_lock(hashtextextended(owner::text, 0));
  for item in select value from jsonb_array_elements(changes) order by value->>'entity_key' loop
    if not coalesce(jsonb_typeof(item->'patch')='object' and jsonb_typeof(item->'base_data')='object' and jsonb_typeof(item->'base_version')='number' and (item->>'base_version')::bigint >= 0 and (item->>'kind') in ('task','history') and item->>'mutation_id' is not null, false) then raise exception 'Invalid change'; end if;
    mutation := (item->>'mutation_id')::uuid;
    target_deleted := coalesce((item->>'deleted')::boolean, false);
    select * into existing from public.calendar_entries
      where owner_id = owner and entity_key = item->>'entity_key' for update;
    if found then
      if existing.last_mutation = mutation then
        results := results || jsonb_build_array(to_jsonb(existing));
        continue;
      end if;
      -- Two devices can materialize the same recurring occurrence at once.
      -- A deterministic occurrence already in the cloud wins, including tombstones.
      if (item->>'base_version')::bigint = 0 and item->>'kind' = 'task'
         and item->'patch'->>'id' ~ '^recurring:[^:]+:\d{4}-\d{2}-\d{2}$'
         and item->>'entity_key' = 'task:' || (item->'patch'->>'id') then
        results := results || jsonb_build_array(to_jsonb(existing));
        continue;
      end if;
      if existing.kind <> item->>'kind' then raise exception 'Invalid record kind'; end if;
      if existing.version <> (item->>'base_version')::bigint then
        if target_deleted or existing.deleted or (item->>'base_version')::bigint = 0 then
          raise exception using errcode='P0001', message='CALENDAR_CONFLICT', detail=item->>'entity_key';
        end if;
        for field in select jsonb_object_keys(item->'patch') loop
          if field <> 'updatedAt' and (existing.data->field) is distinct from (item->'base_data'->field) then
            raise exception using errcode='P0001', message='CALENDAR_CONFLICT', detail=item->>'entity_key';
          end if;
        end loop;
      end if;
      target_data := existing.data || (item->'patch');
      update public.calendar_entries set data=target_data, deleted=target_deleted, last_mutation=mutation
        where owner_id=owner and entity_key=item->>'entity_key' returning * into written;
    else
      if (item->>'base_version')::bigint <> 0 or target_deleted then
        raise exception using errcode='P0001', message='CALENDAR_CONFLICT', detail=item->>'entity_key';
      end if;
      insert into public.calendar_entries(owner_id,entity_key,kind,data,deleted,last_mutation)
        values(owner,item->>'entity_key',item->>'kind',item->'patch',false,mutation)
        returning * into written;
    end if;
    results := results || jsonb_build_array(to_jsonb(written));
  end loop;
  return results;
end $$;
revoke all on function public.calendar_apply_changes(jsonb) from public, anon;
grant execute on function public.calendar_apply_changes(jsonb) to authenticated;

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='calendar_entries') then
    alter publication supabase_realtime add table public.calendar_entries;
  end if;
end $$;
