-- The whole database: tables, who may see what, and the functions the app calls.
-- Every person sees only their own rows. Run it once on a new, empty Supabase project.

create table public.settings (
  user_id uuid not null default auth.uid(),
  workout_days integer[] not null default '{1,3,5}'::integer[],
  timezone text not null default 'Africa/Johannesburg'::text,
  remind_at time not null default '16:00',
  remind_again time,
  remind_rest boolean not null default false,
  remind_from date,
  created_at timestamp with time zone not null default now(),
  constraint settings_pkey PRIMARY KEY (user_id),
  constraint settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint settings_workout_days_check CHECK ((workout_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]))
);

create table public.exercises (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  name text not null,
  unit text not null default 'reps'::text,
  targets integer[] not null,
  start_targets integer[] not null,
  "position" integer not null default 0,
  active boolean not null default true,
  created_at timestamp with time zone not null default now(),
  skill jsonb,
  constraint exercises_skill_check CHECK (skill is null or (jsonb_typeof(skill) = 'object' and jsonb_typeof(skill->'name') = 'string' and char_length(skill->>'name') between 1 and 60 and jsonb_typeof(skill->'targets') = 'array' and jsonb_array_length(skill->'targets') between 1 and 10)),
  constraint exercises_id_user_id_key UNIQUE (id, user_id),
  constraint exercises_pkey PRIMARY KEY (id),
  constraint exercises_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint exercises_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60))),
  constraint exercises_start_targets_check CHECK ((((cardinality(start_targets) >= 1) AND (cardinality(start_targets) <= 10)) AND (1 <= ALL (start_targets)) AND (array_position(start_targets, NULL::integer) IS NULL))),
  constraint exercises_targets_check CHECK ((((cardinality(targets) >= 1) AND (cardinality(targets) <= 10)) AND (1 <= ALL (targets)) AND (1000 >= ALL (targets)) AND (array_position(targets, NULL::integer) IS NULL))),
  constraint exercises_unit_check CHECK ((unit = ANY (ARRAY['reps'::text, 'minutes'::text])))
);

create table public.workouts (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  workout_date date not null,
  energy integer not null,
  note text,
  reason text,
  source text not null,
  adjusted text,
  status text not null default 'planned'::text,
  created_at timestamp with time zone not null default now(),
  completed_at timestamp with time zone,
  skipped text[] not null default '{}'::text[],
  bonus_exercise_id uuid,
  effort integer,
  moves jsonb not null default '[]'::jsonb,
  constraint workouts_id_user_id_key UNIQUE (id, user_id),
  constraint workouts_user_id_workout_date_key UNIQUE (user_id, workout_date),
  constraint workouts_pkey PRIMARY KEY (id),
  constraint workouts_bonus_exercise_id_user_id_fkey FOREIGN KEY (bonus_exercise_id, user_id) REFERENCES exercises(id, user_id) ON DELETE SET NULL (bonus_exercise_id),
  constraint workouts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint workouts_adjusted_check CHECK ((adjusted = ANY (ARRAY['easier'::text, 'harder'::text]))),
  constraint workouts_moves_check CHECK ((jsonb_typeof(moves) = 'array'::text)),
  constraint workouts_effort_check CHECK (((effort >= 0) AND (effort <= 10))),
  constraint workouts_energy_check CHECK (((energy >= 0) AND (energy <= 10))),
  constraint workouts_note_check CHECK ((char_length(note) <= 500)),
  constraint workouts_reason_check CHECK ((char_length(reason) <= 500)),
  constraint workouts_source_check CHECK ((source = ANY (ARRAY['ai'::text, 'fallback'::text, 'rest'::text]))),
  constraint workouts_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'started'::text, 'done'::text, 'rest'::text])))
);

create table public.workout_sets (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  workout_id uuid not null,
  exercise_id uuid,
  exercise_name text not null,
  unit text not null default 'reps'::text,
  "position" integer not null default 0,
  set_no integer not null,
  planned integer not null,
  actual integer,
  rest integer,
  constraint workout_sets_workout_id_exercise_id_set_no_key UNIQUE (workout_id, exercise_id, set_no),
  constraint workout_sets_pkey PRIMARY KEY (id),
  constraint workout_sets_exercise_id_user_id_fkey FOREIGN KEY (exercise_id, user_id) REFERENCES exercises(id, user_id) ON DELETE SET NULL (exercise_id),
  constraint workout_sets_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint workout_sets_workout_id_user_id_fkey FOREIGN KEY (workout_id, user_id) REFERENCES workouts(id, user_id) ON DELETE CASCADE,
  constraint workout_sets_actual_check CHECK (((actual >= 0) AND (actual <= 10000))),
  constraint workout_sets_planned_check CHECK (((planned >= 1) AND (planned <= 1001))),
  constraint workout_sets_rest_check CHECK (((rest >= 30) AND (rest <= 300))),
  constraint workout_sets_set_no_check CHECK (((set_no >= 1) AND (set_no <= 10))),
  constraint workout_sets_unit_check CHECK ((unit = ANY (ARRAY['reps'::text, 'minutes'::text, 'seconds'::text])))
);

create table public.progress_events (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  exercise_id uuid not null,
  workout_id uuid,
  event_date date not null,
  old_targets integer[] not null,
  new_targets integer[] not null,
  kind text,
  old_name text,
  new_name text,
  old_skill jsonb,
  new_skill jsonb,
  created_at timestamp with time zone not null default now(),
  constraint progress_events_kind_check CHECK ((kind = ANY (ARRAY['rep'::text, 'set'::text, 'skill'::text, 'step'::text]))),
  constraint progress_events_exercise_id_event_date_key UNIQUE (exercise_id, event_date),
  constraint progress_events_pkey PRIMARY KEY (id),
  constraint progress_events_exercise_id_user_id_fkey FOREIGN KEY (exercise_id, user_id) REFERENCES exercises(id, user_id) ON DELETE CASCADE,
  constraint progress_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint progress_events_workout_id_user_id_fkey FOREIGN KEY (workout_id, user_id) REFERENCES workouts(id, user_id) ON DELETE SET NULL (workout_id)
);

create table public.goals (
  user_id uuid not null default auth.uid(),
  start_date date not null,
  end_date date not null,
  items jsonb not null,
  note text not null default ''::text,
  updated_at timestamp with time zone not null default now(),
  total integer,
  constraint goals_total_check CHECK (((total >= 1) AND (total <= 400))),
  constraint goals_pkey PRIMARY KEY (user_id),
  constraint goals_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  constraint goals_check CHECK ((end_date > start_date)),
  constraint goals_items_check CHECK ((jsonb_typeof(items) = 'array'::text))
);

CREATE INDEX exercises_user_id_idx ON public.exercises USING btree (user_id);
CREATE INDEX progress_events_exercise_id_user_id_idx ON public.progress_events USING btree (exercise_id, user_id);
CREATE INDEX progress_events_user_id_idx ON public.progress_events USING btree (user_id);
CREATE INDEX progress_events_workout_id_user_id_idx ON public.progress_events USING btree (workout_id, user_id);
CREATE INDEX workout_sets_exercise_id_user_id_idx ON public.workout_sets USING btree (exercise_id, user_id);
CREATE INDEX workout_sets_user_id_idx ON public.workout_sets USING btree (user_id);
CREATE INDEX workout_sets_workout_id_user_id_idx ON public.workout_sets USING btree (workout_id, user_id);
CREATE INDEX workouts_bonus_exercise_id_user_id_idx ON public.workouts USING btree (bonus_exercise_id, user_id);

alter table public.settings enable row level security;
revoke all on public.settings from anon;
grant select, insert, update, delete on public.settings to authenticated;
create policy "own rows only" on public.settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.exercises enable row level security;
revoke all on public.exercises from anon;
grant select, insert, update, delete on public.exercises to authenticated;
create policy "own rows only" on public.exercises for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.workouts enable row level security;
revoke all on public.workouts from anon;
grant select, insert, update, delete on public.workouts to authenticated;
create policy "own rows only" on public.workouts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.workout_sets enable row level security;
revoke all on public.workout_sets from anon;
grant select, insert, update, delete on public.workout_sets to authenticated;
create policy "own rows only" on public.workout_sets for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.progress_events enable row level security;
revoke all on public.progress_events from anon;
grant select, insert, update, delete on public.progress_events to authenticated;
create policy "own rows only" on public.progress_events for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.goals enable row level security;
revoke all on public.goals from anon;
grant select, insert, update, delete on public.goals to authenticated;
create policy "own rows only" on public.goals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.delete_workout(p_date date)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_ev record;
  v_ex record;
  v_new int[];
begin
  select w.id into v_id from public.workouts w where w.user_id = auth.uid() and w.workout_date = p_date for update;
  if v_id is null then return; end if;
  for v_ev in select g.* from public.progress_events g where g.user_id = auth.uid() and g.workout_id = v_id loop
    select e.name, e.targets, e.skill into v_ex from public.exercises e where e.id = v_ev.exercise_id and e.user_id = auth.uid() for update;
    if v_ex.name = coalesce(v_ev.new_name, v_ex.name) and v_ex.targets = v_ev.new_targets and v_ex.skill is not distinct from v_ev.new_skill then
      update public.exercises set name = coalesce(v_ev.old_name, name), targets = v_ev.old_targets, skill = v_ev.old_skill where id = v_ev.exercise_id;
    elsif v_ex.name = v_ev.new_name and v_ev.kind = 'rep' and cardinality(v_ex.targets) = cardinality(v_ev.new_targets) then
      -- it went up again since, so take back only the reps this day gave
      select array_agg(greatest(1, v_ex.targets[i] - (v_ev.new_targets[i] - v_ev.old_targets[i])) order by i) into v_new
        from generate_subscripts(v_ex.targets, 1) i;
      update public.exercises set targets = v_new where id = v_ev.exercise_id;
    end if;
    delete from public.progress_events where id = v_ev.id;
  end loop;
  delete from public.workouts where id = v_id;
end $function$;
revoke all on function public.delete_workout(p_date date) from public, anon;
grant execute on function public.delete_workout(p_date date) to authenticated;

-- Called once by a new person, with the starting level they picked
create function public.start_account(p_timezone text, p_exercises jsonb) returns void
 language plpgsql set search_path to '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then p_timezone := 'Africa/Johannesburg'; end if;
  if jsonb_typeof(p_exercises) is distinct from 'array' or jsonb_array_length(p_exercises) not between 1 and 10 then raise exception 'Pick your starting level first'; end if;
  insert into public.settings (user_id, timezone) values (auth.uid(), p_timezone) on conflict do nothing;
  if found then
    insert into public.exercises (name, targets, start_targets, position)
    select x.name, x.targets, x.targets, x.position
      from jsonb_to_recordset(p_exercises) as x(name text, targets int[], position int);
  end if;
end $$;
revoke all on function public.start_account(text, jsonb) from public, anon;
grant execute on function public.start_account(text, jsonb) to authenticated;

-- Removes the login, and every row of that person goes with it
create function public.delete_account() returns void
 language sql security definer set search_path to '' as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- How often the AI was asked today. Nobody can read or change it, only use_ai() counts.
create table public.ai_use (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day date not null default current_date,
  asked integer not null default 1
);
alter table public.ai_use enable row level security;
revoke all on public.ai_use from anon, authenticated;

create function public.use_ai() returns boolean
 language sql security definer set search_path to '' as $$
  insert into public.ai_use as a (user_id) select auth.uid() where auth.uid() is not null
  on conflict (user_id) do update set asked = case when a.day = current_date then a.asked + 1 else 1 end, day = current_date
  returning asked <= 15;
$$;
revoke all on function public.use_ai() from public, anon;
grant execute on function public.use_ai() to authenticated;

CREATE OR REPLACE FUNCTION public.save_plan(p_energy integer, p_note text, p_reason text, p_source text, p_adjusted text, p_skipped text[], p_bonus uuid, p_sets jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_date date;
  v_count int;
begin
  select (now() at time zone s.timezone)::date into strict v_date
    from public.settings s where s.user_id = auth.uid();

  insert into public.workouts as w
    (workout_date, energy, note, reason, source, adjusted, skipped, bonus_exercise_id, status)
  values (v_date, p_energy, nullif(p_note, ''), p_reason, p_source, p_adjusted, coalesce(p_skipped, '{}'), p_bonus,
    case when jsonb_array_length(p_sets) = 0 then 'rest' else 'planned' end)
  on conflict (user_id, workout_date) do update set
    energy = excluded.energy, note = excluded.note, reason = excluded.reason, source = excluded.source,
    adjusted = excluded.adjusted, skipped = excluded.skipped, bonus_exercise_id = excluded.bonus_exercise_id,
    status = excluded.status
    where w.status in ('planned', 'rest')
  returning w.id into v_id;
  if v_id is null then raise exception 'locked: today''s workout has already started'; end if;

  delete from public.workout_sets where workout_id = v_id;
  insert into public.workout_sets (workout_id, exercise_id, exercise_name, unit, position, set_no, planned, rest)
  select v_id, e.id, e.name, e.unit, e.position, x.set_no, x.planned, x.rest
    from jsonb_to_recordset(p_sets) as x(exercise_id uuid, set_no int, planned int, rest int)
    join public.exercises e on e.id = x.exercise_id and e.user_id = auth.uid() and e.active
   where x.planned <= e.targets[x.set_no];   -- never above the full number
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(p_sets) then raise exception 'plan does not match the current exercises'; end if;
  return v_id;
end $function$;
revoke all on function public.save_plan(p_energy integer, p_note text, p_reason text, p_source text, p_adjusted text, p_skipped text[], p_bonus uuid, p_sets jsonb) from public, anon;
grant execute on function public.save_plan(p_energy integer, p_note text, p_reason text, p_source text, p_adjusted text, p_skipped text[], p_bonus uuid, p_sets jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.sync_workout(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_date date := (p->>'workout_date')::date;
  v_status text := p->>'status';
  v_today date;
  v_old text;
  v_id uuid;
  v_move record;
  v_out jsonb := '[]';
begin
  select (now() at time zone s.timezone)::date into strict v_today from public.settings s where s.user_id = auth.uid();
  if v_date is null or v_date > v_today + 1 or v_date < v_today - 90 then raise exception 'workout date is out of range'; end if;

  select w.status into v_old from public.workouts w where w.user_id = auth.uid() and w.workout_date = v_date for update;
  if v_old = 'done' or (v_old = 'started' and v_status in ('planned', 'rest')) then return v_out; end if;

  insert into public.workouts as w
    (workout_date, energy, note, reason, source, adjusted, skipped, bonus_exercise_id, status, completed_at, effort, moves)
  values (v_date, (p->>'energy')::int, nullif(p->>'note', ''), p->>'reason', p->>'source', p->>'adjusted',
    coalesce(array(select jsonb_array_elements_text(p->'skipped')), '{}'),
    (select e.id from public.exercises e where e.id = (p->>'bonus_exercise_id')::uuid and e.user_id = auth.uid()),
    v_status, case when v_status = 'done' then coalesce((p->>'completed_at')::timestamptz, now()) end,
    case when v_status = 'done' then (p->>'effort')::int end, coalesce(p->'moves', '[]'))
  on conflict (user_id, workout_date) do update set
    energy = excluded.energy, note = excluded.note, reason = excluded.reason, source = excluded.source,
    adjusted = excluded.adjusted, skipped = excluded.skipped, bonus_exercise_id = excluded.bonus_exercise_id,
    status = excluded.status, completed_at = excluded.completed_at, effort = excluded.effort, moves = excluded.moves
  returning w.id into v_id;

  delete from public.workout_sets where workout_id = v_id;
  insert into public.workout_sets (workout_id, exercise_id, exercise_name, unit, position, set_no, planned, actual, rest)
  select v_id, e.id, x.exercise_name, x.unit, x.position, x.set_no, x.planned,
         case when v_status = 'done' then coalesce(x.actual, 0) end, x.rest
    from jsonb_to_recordset(p->'workout_sets') as x(exercise_id uuid, exercise_name text, unit text, position int, set_no int, planned int, actual int, rest int)
    left join public.exercises e on e.id = x.exercise_id and e.user_id = auth.uid();

  if v_status <> 'done' then return v_out; end if;
  if (p->>'effort')::int >= 9 then return v_out; end if;   -- it felt too hard, so the numbers stay

  -- A move up counts only when every set of it was finished, and nobody changed the exercise meanwhile
  for v_move in
    select m.*, e.position from jsonb_to_recordset(coalesce(p->'moves', '[]')) as m(exercise_id uuid, kind text, name text, targets int[], skill jsonb, old_name text, old_targets int[], old_skill jsonb)
      join public.exercises e on e.id = m.exercise_id and e.user_id = auth.uid() and e.active and e.name = m.old_name and e.targets = m.old_targets and e.skill is not distinct from m.old_skill
     where not exists (select 1 from public.progress_events g where g.exercise_id = e.id and g.event_date = v_date)
       and (select count(*) from public.workout_sets s where s.workout_id = v_id and s.exercise_id = e.id and s.actual >= s.planned) >= cardinality(m.targets) + coalesce(jsonb_array_length(m.skill->'targets'), 0)
       and not exists (select 1 from public.workout_sets s where s.workout_id = v_id and s.exercise_id = e.id and s.actual < s.planned)
     order by e.position
  loop
    update public.exercises set name = v_move.name, targets = v_move.targets, skill = v_move.skill where id = v_move.exercise_id;
    insert into public.progress_events (exercise_id, workout_id, event_date, old_targets, new_targets, kind, old_name, new_name, old_skill, new_skill)
    values (v_move.exercise_id, v_id, v_date, v_move.old_targets, v_move.targets, v_move.kind, v_move.old_name, v_move.name, v_move.old_skill, v_move.skill);
    v_out := v_out || jsonb_build_object('name', v_move.name, 'targets', to_jsonb(v_move.targets), 'skill', v_move.skill, 'kind', v_move.kind);
  end loop;
  return v_out;
end $function$;
revoke all on function public.sync_workout(p jsonb) from public, anon;
grant execute on function public.sync_workout(p jsonb) to authenticated;

-- ---- Reminders ----
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- One row for each phone that wants reminders. Only the real push services are allowed as address.
create table public.push_devices (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  hello boolean not null default true,
  last_sent date,
  last_again date,
  created_at timestamptz not null default now(),
  constraint push_devices_endpoint_check check (char_length(endpoint) <= 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
  constraint push_devices_keys_check check (char_length(p256dh) <= 200 and char_length(auth) <= 100)
);
create index push_devices_user_id_idx on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;
grant select, delete on public.push_devices to authenticated;
grant insert (endpoint, p256dh, auth) on public.push_devices to authenticated;
grant select, delete on public.push_devices to service_role;
create policy "own rows only" on public.push_devices for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- What should go out now, at most one thing for each phone:
--   hello    the reminder was just turned on, or a test was asked for
--   workout  a workout day, from the chosen time until two hours later
--   again    the second one, if the person wants it and has not trained yet
--   rest     a kind word on rest days, if the person wants it
-- Nothing goes out while paused, or when today is already done, started or a rest day.
create function public.due_reminders() returns table (endpoint text, p256dh text, auth text, kind text, today date)
 language sql stable security definer set search_path to '' as $$
  select d.endpoint, d.p256dh, d.auth, k.kind, l.t::date from public.push_devices d
    left join public.settings s on s.user_id = d.user_id
    cross join lateral (select now() at time zone coalesce(s.timezone, 'UTC') as t) l
    cross join lateral (select extract(isodow from l.t)::int = any (s.workout_days) as training,
      l.t >= l.t::date + s.remind_at and l.t < l.t::date + s.remind_at + interval '2 hours' and d.last_sent is distinct from l.t::date as first_time,
      l.t >= l.t::date + s.remind_again and l.t < l.t::date + s.remind_again + interval '2 hours' and d.last_again is distinct from l.t::date as second_time) n
    cross join lateral (select case when d.hello then 'hello'
      when l.t::date < s.remind_from or exists (select 1 from public.workouts w where w.user_id = d.user_id and w.workout_date = l.t::date and w.status in ('started', 'done', 'rest')) then null
      when n.training and n.second_time then 'again'
      when n.training and n.first_time then 'workout'
      when not n.training and s.remind_rest and n.first_time then 'rest' end as kind) k
   where k.kind is not null
   limit 500;
$$;

create function public.take_reminders() returns table (endpoint text, p256dh text, auth text, kind text)
 language sql security definer set search_path to '' as $$
  with due as (select * from public.due_reminders()),
  mark as (update public.push_devices d set hello = false,
      last_sent = case when due.kind = 'hello' then d.last_sent else due.today end,
      last_again = case when due.kind = 'again' then due.today else d.last_again end
    from due where d.endpoint = due.endpoint returning d.endpoint)
  select due.endpoint, due.p256dh, due.auth, due.kind from due join mark using (endpoint);
$$;

-- The password between the database and the sender, and the sender's own keys, both kept in the vault
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'remind_key');

create function public.push_keys(p_key text, p_new jsonb) returns jsonb
 language plpgsql security definer set search_path to '' as $$
declare v jsonb;
begin
  if p_key is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'remind_key') then return null; end if;
  select decrypted_secret::jsonb into v from vault.decrypted_secrets where name = 'push_keys';
  if v is null then v := p_new; perform vault.create_secret(v::text, 'push_keys'); end if;
  return v;
end $$;

-- On a new project: change this address, and put the publicKey from the first answer into app.js
create function public.call_remind() returns void
 language sql security definer set search_path to '' as $$
  select net.http_post(url := 'https://wenikctmqauntkixrgys.supabase.co/functions/v1/remind',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-remind-key', (select decrypted_secret from vault.decrypted_secrets where name = 'remind_key')),
    timeout_milliseconds := 15000);
$$;

create function public.greet_device() returns trigger
 language plpgsql security definer set search_path to '' as $$
begin
  if (select count(*) from public.push_devices where user_id = new.user_id) > 5 then raise exception 'Reminders are already on for five devices'; end if;
  perform public.call_remind();
  return null;
end $$;
create trigger greet_device after insert on public.push_devices for each row execute function public.greet_device();

revoke all on function public.due_reminders(), public.take_reminders(), public.push_keys(text, jsonb), public.call_remind(), public.greet_device() from public, anon, authenticated;
grant execute on function public.take_reminders(), public.push_keys(text, jsonb) to service_role;

select cron.schedule('workout-reminders', '*/5 * * * *', $$select public.call_remind() where exists (select 1 from public.due_reminders())$$);
