create function public.delete_lot_followup(p_lot_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  capture public.field_records%rowtype;
  remaining jsonb;
  payload jsonb;
  programs uuid[];
  header_lot text;
  replacement_lot text;
begin
  if not exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and status = 'active'
  ) then
    raise exception using errcode = '42501', message = 'Solo un administrador activo puede eliminar el seguimiento.';
  end if;

  perform 1 from public.lot_visit_plans where lot_code = p_lot_code for update;
  if not found then raise exception 'El lote no tiene un plan de seguimiento.'; end if;
  if exists (
    select 1 from public.lot_visit_capture_links link
    join public.field_records r on r.id = link.record_id
    where link.lot_code = p_lot_code and (
      r.tipo <> 'malezas'
      or not exists (select 1 from public.lot_visit_details(r.datos, r.created_at::date) v where v.lot_code = p_lot_code)
    )
  ) then raise exception 'Una visita vinculada no coincide con su lote; revísala antes de eliminar el seguimiento.'; end if;

  for capture in
    select r.* from public.field_records r
    where r.tipo = 'malezas'
      and exists (select 1 from public.lot_visit_details(r.datos, r.created_at::date) v where v.lot_code = p_lot_code)
    order by r.id
    for update
  loop
    if jsonb_typeof(capture.datos #> '{subregistros,malezas_detalle}') = 'array'
      and jsonb_array_length(capture.datos #> '{subregistros,malezas_detalle}') > 0 then
      select coalesce(jsonb_agg(d.value order by d.ordinality), '[]'::jsonb) into remaining
      from jsonb_array_elements(capture.datos #> '{subregistros,malezas_detalle}') with ordinality as d(value, ordinality)
      where not exists (
        select 1 from public.lot_visit_details(d.value, capture.created_at::date) v
        where v.lot_code = p_lot_code
      );
    else
      remaining := '[]'::jsonb;
    end if;

    if jsonb_array_length(remaining) = 0 then
      delete from public.field_records where id = capture.id;
    else
      payload := jsonb_set(capture.datos, '{subregistros,malezas_detalle}', remaining);
      select v.lot_code into replacement_lot
      from public.lot_visit_details(remaining -> 0, capture.created_at::date) v limit 1;
      foreach header_lot in array array['LOTE', 'lote'] loop
        if exists (
          select 1 from public.lot_visit_details(jsonb_build_object('LOTE', payload ->> header_lot), capture.created_at::date) v
          where v.lot_code = p_lot_code
        ) then
          if replacement_lot is null then raise exception 'No se puede conservar la captura compartida sin identificar sus lotes.'; end if;
          payload := jsonb_set(payload, array[header_lot], to_jsonb(replacement_lot));
        end if;
      end loop;
      update public.field_records set datos = payload where id = capture.id;
    end if;
  end loop;

  select array_agg(program_id) into programs
  from public.lot_weekly_visit_program_lots where lot_code = p_lot_code;
  delete from public.lot_weekly_visit_program_lots where lot_code = p_lot_code;
  delete from public.lot_weekly_visit_programs p
  where p.id = any(coalesce(programs, array[]::uuid[]))
    and not exists (select 1 from public.lot_weekly_visit_program_lots m where m.program_id = p.id);
  delete from public.lot_visit_plans where lot_code = p_lot_code;
end;
$$;

revoke all on function public.delete_lot_followup(text) from public, anon;
grant execute on function public.delete_lot_followup(text) to authenticated;
