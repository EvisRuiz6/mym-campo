create function public.preserve_weed_composition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  old_item jsonb;
  old_matches jsonb;
  rebuilt jsonb := '[]'::jsonb;
  candidates integer;
begin
  if new.tipo <> 'malezas' or old.tipo <> 'malezas'
    or jsonb_typeof(new.datos #> '{subregistros,malezas_detalle}') is distinct from 'array'
    or jsonb_typeof(old.datos #> '{subregistros,malezas_detalle}') is distinct from 'array' then
    return new;
  end if;
  for item in select value from jsonb_array_elements(new.datos #> '{subregistros,malezas_detalle}') loop
    if not (item ? 'malezas') then
      select count(*), jsonb_agg(d.value) into candidates, old_matches
      from jsonb_array_elements(old.datos #> '{subregistros,malezas_detalle}') d(value)
      where d.value ? 'malezas'
        and (
          (nullif(item ->> 'ID', '') is not null and d.value ->> 'ID' = item ->> 'ID')
          or (
            nullif(item ->> 'ID', '') is null
            and nullif(d.value ->> 'ID', '') is null
            and d.value ->> 'LOTE' = item ->> 'LOTE'
          )
        );
      if candidates > 1 then
        raise exception 'No se pueden conservar los tipos de maleza de una captura ambigua. Actualiza la aplicación.';
      end if;
      if candidates = 1 then
        old_item := old_matches -> 0;
        item := jsonb_set(item, '{malezas}', old_item -> 'malezas', true);
      end if;
    end if;
    rebuilt := rebuilt || jsonb_build_array(item);
  end loop;
  new.datos := jsonb_set(new.datos, '{subregistros,malezas_detalle}', rebuilt);
  return new;
end;
$$;

revoke all on function public.preserve_weed_composition() from public, anon, authenticated;
create trigger preserve_weed_composition
before update on public.field_records
for each row execute function public.preserve_weed_composition();
