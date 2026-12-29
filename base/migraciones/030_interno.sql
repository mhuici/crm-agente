-- Pedidos al agente interno: qué se pidió, quién y cuándo. Sirve para el historial y para contar el tope por día.
create table pedido (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  usuario_id text references "user" (id) on delete set null,
  texto text not null check (char_length(texto) between 1 and 2000),
  creado_en timestamptz not null default now(),
  unique (negocio_id, id)
);
create index pedido_reciente on pedido (negocio_id, creado_en desc);
alter table pedido enable row level security;
create policy ver on pedido for all to crm_app using (negocio_id = app_negocio()) with check (negocio_id = app_negocio());
grant select, insert on pedido to crm_app;

alter table accion add column deshecha_por text references "user" (id) on delete set null;

-- Para buscar "Perez" y encontrar "Pérez".
create function sin_tildes(t text) returns text language sql immutable parallel safe set search_path = public, pg_temp as $$
  -- Las mayúsculas con tilde van aparte: según cómo esté creada la base, lower() no las toca.
  select translate(lower(t), 'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ', 'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc')
$$;

-- Las fechas guardadas en accion_cambio se comparan como texto: tienen que salir siempre en la misma zona.
alter function anotar_cambio() set timezone = 'UTC';

/*
  Deshace un pedido entero o nada. Cuando no se puede, "detail" dice por qué, en JSON, para poder explicarlo:
    por: cambio (campos: cuáles) | borrado | uso (quien: la tabla que lo usa) | choque (regla: la que lo impide) | permiso
  Devuelve cuántas acciones deshizo: 0 si ya estaba deshecho o si no existe.
*/
create or replace function deshacer_pedido(p_pedido uuid) returns int language plpgsql set search_path = public, pg_temp set timezone = 'UTC' as $$
declare c record; ahora jsonb; cols text; n int; por jsonb; v_tabla text; v_regla text;
begin
  perform set_config('app.accion', '', true);
  -- El segundo que llega espera acá, y cuando sigue ya no encuentra nada por deshacer.
  perform 1 from accion where pedido_id = p_pedido and deshecha_en is null order by id for update;
  for c in select k.* from accion_cambio k join accion a on a.negocio_id = k.negocio_id and a.id = k.accion_id
           where a.pedido_id = p_pedido and a.deshecha_en is null order by k.id desc loop
    por := null;
    execute format('select to_jsonb(t) from %I t where id = $1 for update', c.tabla) into ahora using c.fila_id;
    if app_rol() = 'equipo' and c.tabla in ('etapa', 'campo', 'seguimiento', 'servicio', 'recurso', 'horario') then
      por := jsonb_build_object('por', 'permiso');
    elsif ahora is null and c.despues is not null then
      por := jsonb_build_object('por', 'borrado');
    -- Si alguien tocó la fila después, no se pisa su cambio. Una columna que todavía no existía al anotar no cuenta.
    elsif c.despues is null and ahora is not null or exists (select 1 from jsonb_each(c.despues - 'actualizado_en') d where ahora -> d.key is distinct from d.value) then
      por := jsonb_build_object('por', 'cambio', 'campos', (select jsonb_agg(d.key order by d.key) from jsonb_each(c.despues - 'actualizado_en') d where ahora -> d.key is distinct from d.value));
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
          select string_agg(quote_ident(k), ', ' order by k) into cols from jsonb_object_keys(c.antes) k
          where exists (select 1 from pg_attribute where attrelid = format('public.%I', c.tabla)::regclass and attname = k and attnum > 0 and not attisdropped);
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

revoke all on function sin_tildes(text) from public;
grant execute on function sin_tildes(text) to crm_app;
