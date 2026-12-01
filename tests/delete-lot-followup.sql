-- Run against a migrated test database; all fixtures are rolled back.
begin;
do $$
declare
  admin_id uuid := gen_random_uuid();
  lot_a text := 'test_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 18);
  lot_b text := 'test_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 18);
  single_id uuid := gen_random_uuid();
  linked_id uuid := gen_random_uuid();
  shared_id uuid := gen_random_uuid();
  unrelated_id uuid := gen_random_uuid();
  v_program_id uuid := gen_random_uuid();
  zone_name text;
  username text := 'test_' || substr(replace(admin_id::text, '-', ''), 1, 20);
  blocked boolean := false;
begin
  select zone into zone_name from public.field_lots order by lot_code limit 1;
  if zone_name is null then raise exception 'A configured zone is required'; end if;
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  values (admin_id, username || '@example.invalid',
    jsonb_build_object('username', username, 'display_name', 'Test'), '{}'::jsonb);
  update public.profiles set role = 'admin', status = 'active' where id = admin_id;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  insert into public.field_lots(lot_code, zone, finca) values
    (lot_a, zone_name, 'Finca prueba'), (lot_b, zone_name, 'Finca prueba');
  insert into public.lot_visit_plans(lot_code, cycle_date, visit_dates) values
    (lot_a, '2026-01-01', array['2026-01-02'::date, '2026-01-03'::date, '2026-01-04'::date]), (lot_b, '2026-01-01', array[]::date[]);
  insert into public.field_records(id, owner_id, tipo, schema_version, datos) values
    (single_id, admin_id, 'malezas', 5,
      jsonb_build_object('LOTE', lot_a, 'FECHA', '2026-01-02')),
    (shared_id, admin_id, 'malezas', 5,
      jsonb_build_object('LOTE', lot_a, 'FECHA', '2026-01-03', 'subregistros',
        jsonb_build_object('malezas_detalle', jsonb_build_array(
          jsonb_build_object('ID', 'detail-a', 'LOTE', lot_a, 'FECHA', '2026-01-03'),
          jsonb_build_object('ID', 'detail-b', 'LOTE', lot_b, 'FECHA', '2026-01-03',
            'malezas', jsonb_build_array(jsonb_build_object('tipo', 'Pasto', 'porcentaje_cobertura', '60'))))))),
    (unrelated_id, admin_id, 'vuelos', 5, jsonb_build_object('LOTE', lot_a));
  update public.field_records
  set datos = datos #- '{subregistros,malezas_detalle,1,malezas}'
  where id = shared_id;
  if not exists (
    select 1 from public.field_records where id = shared_id
      and datos #>> '{subregistros,malezas_detalle,1,malezas,0,tipo}' = 'Pasto'
  ) then raise exception 'An older app removed weed composition when editing'; end if;
  update public.field_records
  set datos = jsonb_set(datos, '{subregistros,malezas_detalle,1,malezas}', '[]'::jsonb)
  where id = shared_id;
  if not exists (
    select 1 from public.field_records where id = shared_id
      and datos #> '{subregistros,malezas_detalle,1,malezas}' = '[]'::jsonb
  ) then raise exception 'A current app could not remove weed composition'; end if;
  update public.field_records
  set datos = jsonb_set(datos, '{subregistros,malezas_detalle,1,malezas}',
    '[{"tipo":"Pasto","porcentaje_cobertura":"60"}]'::jsonb)
  where id = shared_id;
  perform public.save_lot_visit_capture(linked_id, lot_a, '2026-01-01', 3, '2026-01-04',
    jsonb_build_object('ID', linked_id::text, 'FECHA', '2026-01-04', 'FINCA', 'Finca prueba', 'ZONA', zone_name,
      'subregistros', jsonb_build_object('malezas_detalle', jsonb_build_array(
        jsonb_build_object('ID_NEW', linked_id::text, 'LOTE', lot_a, 'FECHA', '2026-01-04', 'LABOR', 'Soca')))));
  insert into public.lot_weekly_visit_programs(id, farm, week_start, scheduled_date)
  values (v_program_id, 'Finca prueba ' || username, '2026-01-05', '2026-01-05');
  insert into public.lot_weekly_visit_program_lots(program_id, lot_code, reference_date)
  values (v_program_id, lot_a, '2026-01-01'), (v_program_id, lot_b, '2026-01-01');

  update public.profiles set role = 'supervisor' where id = admin_id;
  begin
    perform public.delete_lot_followup(lot_a);
  exception when insufficient_privilege then blocked := true;
  end;
  if not blocked then raise exception 'A non-admin was allowed to delete a plan'; end if;
  update public.profiles set role = 'admin' where id = admin_id;
  perform public.delete_lot_followup(lot_a);
  if not exists (select 1 from public.field_lots where lot_code = lot_a)
    or exists (select 1 from public.lot_visit_plans where lot_code = lot_a)
    or exists (select 1 from public.field_records where id = single_id)
    or exists (select 1 from public.field_records where id = linked_id)
    or exists (select 1 from public.lot_visit_capture_links where record_id = linked_id)
    or not exists (select 1 from public.field_records where id = unrelated_id) then
    raise exception 'Lot catalog, plan, visit or unrelated capture was handled incorrectly';
  end if;
  if not exists (
    select 1 from public.field_records
    where id = shared_id and datos ->> 'LOTE' = lot_b
      and jsonb_array_length(datos #> '{subregistros,malezas_detalle}') = 1
      and datos #>> '{subregistros,malezas_detalle,0,LOTE}' = lot_b
      and datos #>> '{subregistros,malezas_detalle,0,malezas,0,tipo}' = 'Pasto'
  ) then raise exception 'The other lot in a shared capture was not preserved'; end if;
  if exists (select 1 from public.lot_weekly_visit_program_lots where program_id = v_program_id and lot_code = lot_a)
    or not exists (select 1 from public.lot_weekly_visit_program_lots where program_id = v_program_id and lot_code = lot_b) then
    raise exception 'Weekly program membership was not preserved correctly';
  end if;
end;
$$;
rollback;
