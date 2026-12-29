/*
  Deshacer vuelve atrás solo lo que el agente cambió, columna por columna.
  Antes comparaba y restauraba el contacto entero: una nota no se podía deshacer si después alguien movía a ese contacto de etapa.
  Lo demás es igual que en 030_interno.sql.
*/
create or replace function deshacer_pedido(p_pedido uuid) returns int language plpgsql set search_path = public, pg_temp set timezone = 'UTC' as $$
declare c record; cambio text[]; mirar text[]; ahora jsonb; cols text; n int; por jsonb; v_tabla text; v_regla text;
begin
  perform set_config('app.accion', '', true);
  -- El segundo que llega espera acá, y cuando sigue ya no encuentra nada por deshacer.
  perform 1 from accion where pedido_id = p_pedido and deshecha_en is null order by id for update;
  for c in select k.* from accion_cambio k join accion a on a.negocio_id = k.negocio_id and a.id = k.accion_id
           where a.pedido_id = p_pedido and a.deshecha_en is null order by k.id desc loop
    por := null;
    if c.antes is not null and c.despues is not null then
      select coalesce(array_agg(d.key), '{}') into cambio from jsonb_each(c.despues) d where d.key <> 'actualizado_en' and c.antes -> d.key is distinct from d.value;
    end if;
    -- Un turno se mira entero: correrlo de vuelta no tiene sentido si después se canceló.
    mirar := case when c.antes is not null and c.despues is not null and c.tabla <> 'turno' then cambio else array(select k from jsonb_object_keys(c.despues) k where k <> 'actualizado_en') end;
    execute format('select to_jsonb(t) from %I t where id = $1 for update', c.tabla) into ahora using c.fila_id;
    -- La fecha de último cambio vuelve si nadie tocó la fila después. No impide deshacer.
    if c.antes ? 'actualizado_en' and ahora -> 'actualizado_en' = c.despues -> 'actualizado_en' then cambio := cambio || 'actualizado_en'::text; end if;
    if app_rol() = 'equipo' and c.tabla in ('etapa', 'campo', 'seguimiento', 'servicio', 'recurso', 'horario') then
      por := jsonb_build_object('por', 'permiso');
    elsif ahora is null and c.despues is not null then
      por := jsonb_build_object('por', 'borrado');
    -- Si alguien tocó después lo mismo, no se pisa su cambio. Una columna que todavía no existía al anotar no cuenta.
    elsif c.despues is null and ahora is not null or exists (select 1 from jsonb_each(c.despues) d where d.key = any(mirar) and ahora -> d.key is distinct from d.value) then
      por := jsonb_build_object('por', 'cambio', 'campos', (select jsonb_agg(d.key order by d.key) from jsonb_each(c.despues) d where d.key = any(mirar) and ahora -> d.key is distinct from d.value));
    -- Los datos propios se guardan dentro del contacto, sin clave foránea que los cuide.
    elsif c.tabla = 'campo' and c.antes is null and exists (select 1 from contacto where datos ? c.fila_id::text) then
      por := jsonb_build_object('por', 'uso', 'quien', 'contacto');
    end if;
    if por is null then
      begin
        if c.antes is null then
          execute format('delete from %I where id = $1', c.tabla) using c.fila_id;
        elsif c.despues is null then
          execute format('insert into %I select * from jsonb_populate_record(null::%I, $1)', c.tabla, c.tabla) using c.antes;
        else
          select string_agg(quote_ident(k), ', ' order by k) into cols from unnest(cambio) k
          where exists (select 1 from pg_attribute where attrelid = format('public.%I', c.tabla)::regclass and attname = k and attnum > 0 and not attisdropped);
          continue when cols is null;
          execute format('update %I set (%s) = (select %s from jsonb_populate_record(null::%I, $1)) where id = $2', c.tabla, cols, cols, c.tabla) using c.antes, c.fila_id;
        end if;
      exception when foreign_key_violation or exclusion_violation or unique_violation then
        get stacked diagnostics v_tabla = table_name, v_regla = constraint_name;
        por := case when sqlstate = '23503' then jsonb_build_object('por', 'uso', 'quien', v_tabla) else jsonb_build_object('por', 'choque', 'regla', v_regla) end;
      end;
    end if;
    if por is not null then
      raise exception 'cambio_posterior' using errcode = 'P0001', detail = (por || jsonb_build_object(
        'tabla', c.tabla,
        'nombre', coalesce(c.despues, c.antes) ->> case c.tabla when 'turno' then 'titulo' when 'tarea' then 'texto' when 'nota' then 'texto' when 'seguimiento' then 'texto' else 'nombre' end,
        'contacto', (select nombre from contacto where id = (coalesce(c.despues, c.antes) ->> 'contacto_id')::uuid)))::text;
    end if;
  end loop;
  update accion set deshecha_en = now(), deshecha_por = app_usuario() where pedido_id = p_pedido and deshecha_en is null;
  get diagnostics n = row_count;
  return n;
end $$;
