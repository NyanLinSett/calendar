-- Weekly targets use an independent store so older open calendars cannot overwrite them.
create table public.calendar_weekly_targets (
  owner_id uuid not null references auth.users(id) on delete cascade,
  entity_key text not null check (length(entity_key) between 1 and 450),
  kind text not null check (kind = 'target'),
  data jsonb not null,
  deleted boolean not null default false,
  version bigint not null default 1 check (version > 0),
  last_mutation uuid not null,
  updated_at timestamptz not null default now(),
  primary key (owner_id, entity_key),
  constraint weekly_target_shape check (
    jsonb_typeof(data) = 'object'
    and coalesce(jsonb_typeof(data->'id') = 'string', false)
    and entity_key = 'target:' || (data->>'id')
    and coalesce(length(btrim(data->>'title')) between 1 and 500, false)
    and coalesce(jsonb_typeof(data->'completed') = 'boolean', false)
    and coalesce((data->>'week') ~ '^\d{4}-\d{2}-\d{2}$', false)
    and extract(isodow from (data->>'week')::date) = 1
  )
);
alter table public.calendar_weekly_targets enable row level security;
revoke all on public.calendar_weekly_targets from anon;
grant select, insert, update on public.calendar_weekly_targets to authenticated;
create policy weekly_target_owner_select on public.calendar_weekly_targets for select to authenticated
using (owner_id = (select auth.uid()) and (select public.calendar_access()));
create policy weekly_target_owner_insert on public.calendar_weekly_targets for insert to authenticated
with check (owner_id = (select auth.uid()) and (select public.calendar_access()));
create policy weekly_target_owner_update on public.calendar_weekly_targets for update to authenticated
using (owner_id = (select auth.uid()) and (select public.calendar_access()))
with check (owner_id = (select auth.uid()) and (select public.calendar_access()));
create trigger weekly_target_stamp before insert or update on public.calendar_weekly_targets
for each row execute function public.calendar_stamp_entry();
create function public.calendar_apply_target_changes(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  existing public.calendar_weekly_targets%rowtype;
  written public.calendar_weekly_targets%rowtype;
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
    if not coalesce(jsonb_typeof(item->'patch')='object' and jsonb_typeof(item->'base_data')='object' and jsonb_typeof(item->'base_version')='number' and (item->>'base_version')::bigint >= 0 and (item->>'kind') in ('target') and item->>'mutation_id' is not null, false) then raise exception 'Invalid change'; end if;
    mutation := (item->>'mutation_id')::uuid;
    target_deleted := coalesce((item->>'deleted')::boolean, false);
    select * into existing from public.calendar_weekly_targets
      where owner_id = owner and entity_key = item->>'entity_key' for update;
    if found then
      if existing.last_mutation = mutation then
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
      update public.calendar_weekly_targets set data=target_data, deleted=target_deleted, last_mutation=mutation
        where owner_id=owner and entity_key=item->>'entity_key' returning * into written;
    else
      if (item->>'base_version')::bigint <> 0 or target_deleted then
        raise exception using errcode='P0001', message='CALENDAR_CONFLICT', detail=item->>'entity_key';
      end if;
      insert into public.calendar_weekly_targets(owner_id,entity_key,kind,data,deleted,last_mutation)
        values(owner,item->>'entity_key',item->>'kind',item->'patch',false,mutation)
        returning * into written;
    end if;
    results := results || jsonb_build_array(to_jsonb(written));
  end loop;
  return results;
end $$;
revoke all on function public.calendar_apply_target_changes(jsonb) from public, anon;
grant execute on function public.calendar_apply_target_changes(jsonb) to authenticated;

alter publication supabase_realtime add table public.calendar_weekly_targets;
