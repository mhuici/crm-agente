-- Permisos por fila. Sin negocio abierto no se ve nada.
do $$
declare t text;
begin
  foreach t in array array['miembro','abono','invitacion','etapa','campo','contacto','nota','recurso','servicio','servicio_recurso','horario','bloqueo','turno','tarea','seguimiento','seguimiento_hecho','canal','conversacion','mensaje','uso_ia','accion','accion_cambio'] loop
    execute format('alter table %I enable row level security', t);
    if t = 'abono' then
      execute format('create policy ver on %I for all to crm_app using (negocio_id = app_negocio() and app_rol() = ''implementador'') with check (negocio_id = app_negocio() and app_rol() = ''implementador'')', t);
    elsif t in ('invitacion', 'canal', 'miembro') then
      execute format('create policy ver on %I for select to crm_app using (negocio_id = app_negocio())', t);
      execute format('create policy crear on %I for insert to crm_app with check (negocio_id = app_negocio() and app_administra())', t);
      execute format('create policy cambiar on %I for update to crm_app using (negocio_id = app_negocio() and app_administra()) with check (negocio_id = app_negocio())', t);
      execute format('create policy borrar on %I for delete to crm_app using (negocio_id = app_negocio() and app_administra())', t);
    else
      execute format('create policy ver on %I for all to crm_app using (negocio_id = app_negocio()) with check (negocio_id = app_negocio())', t);
    end if;
    execute format('grant select, insert, update, delete on %I to crm_app', t);
  end loop;
end $$;
revoke delete on accion, accion_cambio, uso_ia from crm_app;
revoke insert, update on miembro from crm_app; -- se entra solo por invitación o creando el negocio
grant update (rol) on miembro to crm_app;

alter table negocio enable row level security;
create policy ver on negocio for select to crm_app using (id = app_negocio());
create policy cambiar on negocio for update to crm_app using (id = app_negocio() and app_administra()) with check (id = app_negocio());
grant select, update on negocio to crm_app;
alter table implementador enable row level security; -- sin políticas: solo lo leen las funciones de abajo

-- Puertas de entrada. Corren con permisos del dueño, por eso cada una valida lo suyo.
create function entrar(p_usuario text, p_negocio uuid) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r text;
begin
  select rol into r from miembro where negocio_id = p_negocio and usuario_id = p_usuario;
  if r is null then raise exception 'sin_acceso' using errcode = '42501'; end if;
  perform set_config('app.negocio', p_negocio::text, true), set_config('app.usuario', p_usuario, true), set_config('app.rol', r, true);
  return r;
end $$;
create function entrar_sistema(p_negocio uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from negocio where id = p_negocio) then raise exception 'sin_acceso' using errcode = '42501'; end if;
  perform set_config('app.negocio', p_negocio::text, true), set_config('app.usuario', '', true), set_config('app.rol', 'sistema', true);
end $$;
create function mis_negocios(p_usuario text) returns table (id uuid, nombre text, rubro text, rol text, abono numeric) language sql stable security definer set search_path = public, pg_temp as $$
  select n.id, n.nombre, n.rubro, m.rol, case when m.rol = 'implementador' then a.monto end
  from miembro m join negocio n on n.id = m.negocio_id left join abono a on a.negocio_id = n.id
  where m.usuario_id = p_usuario order by lower(n.nombre), n.id
$$;
create function es_implementador(p_usuario text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from implementador where usuario_id = p_usuario)
$$;
create function crear_negocio(p_usuario text, p_nombre text, p_rubro text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare n uuid;
begin
  if not es_implementador(p_usuario) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  insert into negocio (nombre, rubro) values (p_nombre, p_rubro) returning id into n;
  insert into miembro (negocio_id, usuario_id, rol) values (n, p_usuario, 'implementador');
  return n;
end $$;
create function miembros_del_negocio() returns table (usuario_id text, nombre text, correo text, rol text) language sql stable security definer set search_path = public, pg_temp as $$
  select u.id, u.name, u.email, m.rol from miembro m join "user" u on u.id = m.usuario_id
  where m.negocio_id = app_negocio() and exists (select 1 from miembro y where y.negocio_id = app_negocio() and y.usuario_id = app_usuario())
  order by m.creado_en
$$;
create function ver_invitacion(p_huella text) returns table (negocio text, rol text) language sql stable security definer set search_path = public, pg_temp as $$
  select n.nombre, i.rol from invitacion i join negocio n on n.id = i.negocio_id where i.huella = p_huella and i.usada_en is null and i.vence_en > now()
$$;
create function aceptar_invitacion(p_usuario text, p_huella text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare i invitacion;
begin
  update invitacion set usada_en = now() where huella = p_huella and usada_en is null and vence_en > now() returning * into i;
  if i.id is null then raise exception 'invitacion_vencida' using errcode = 'P0001'; end if;
  insert into miembro (negocio_id, usuario_id, rol) values (i.negocio_id, p_usuario, i.rol) on conflict do nothing;
  return i.negocio_id;
end $$;
-- Un dueño no puede nombrar implementadores ni ver lo que ellos cobran.
create function cuidar_rol() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.rol = 'implementador' and current_user = 'crm_app' and app_rol() is distinct from 'implementador' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger cuidar_rol before insert or update on invitacion for each row execute function cuidar_rol();
create trigger cuidar_rol before update on miembro for each row execute function cuidar_rol();

create function negocio_del_canal(p_numero_id text) returns table (negocio_id uuid, canal_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select negocio_id, id from canal where numero_id = p_numero_id and activo
$$;
create function conversaciones_pendientes(p_limite int) returns table (negocio_id uuid, conversacion_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select negocio_id, id from conversacion
  where responder_desde < now() - interval '20 seconds' and (tomada_hasta is null or tomada_hasta < now()) and intentos < 5
  order by responder_desde limit least(p_limite, 200)
$$;
create function negocios_con_seguimientos() returns table (negocio_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select distinct negocio_id from seguimiento where activo
$$;

-- Deshacer
create function anotar_cambio() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare a text := nullif(current_setting('app.accion', true), '');
begin
  if a is not null then
    insert into accion_cambio (negocio_id, accion_id, tabla, fila_id, antes, despues)
    values (coalesce(new.negocio_id, old.negocio_id), a::uuid, tg_table_name, coalesce(new.id, old.id),
      case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  end if;
  return null;
end $$;
do $$
declare t text;
begin
  foreach t in array array['etapa','campo','contacto','nota','turno','tarea','seguimiento','servicio','recurso','horario','bloqueo'] loop
    execute format('create trigger anotar_cambio after insert or update or delete on %I for each row execute function anotar_cambio()', t);
  end loop;
end $$;
create function deshacer_pedido(p_pedido uuid) returns int language plpgsql set search_path = public, pg_temp as $$
declare c record; ahora jsonb; cols text; n int := 0;
begin
  perform set_config('app.accion', '', true);
  perform 1 from accion where pedido_id = p_pedido and deshecha_en is null for update;
  for c in select k.* from accion_cambio k join accion a on a.negocio_id = k.negocio_id and a.id = k.accion_id
           where a.pedido_id = p_pedido and a.deshecha_en is null order by k.id desc loop
    execute format('select to_jsonb(t) from %I t where id = $1 for update', c.tabla) into ahora using c.fila_id;
    -- Si alguien tocó la fila después, no se pisa su cambio.
    if (ahora - 'actualizado_en') is distinct from (c.despues - 'actualizado_en') then raise exception 'cambio_posterior' using errcode = 'P0001'; end if;
    begin
      if c.antes is null then
        execute format('delete from %I where id = $1', c.tabla) using c.fila_id;
      elsif c.despues is null then
        execute format('insert into %I select * from jsonb_populate_record(null::%I, $1)', c.tabla, c.tabla) using c.antes;
      else
        select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute where attrelid = format('public.%I', c.tabla)::regclass and attnum > 0 and not attisdropped;
        execute format('update %I set (%s) = (select %s from jsonb_populate_record(null::%I, $1)) where id = $2', c.tabla, cols, cols, c.tabla) using c.antes, c.fila_id;
      end if;
    exception when foreign_key_violation or exclusion_violation or unique_violation then
      raise exception 'cambio_posterior' using errcode = 'P0001';
    end;
    n := n + 1;
  end loop;
  update accion set deshecha_en = now() where pedido_id = p_pedido and deshecha_en is null;
  return n;
end $$;

revoke all on all functions in schema public from public;
grant execute on all functions in schema public to crm_app;
