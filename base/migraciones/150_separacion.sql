-- Quién entra y qué queda de una persona que se borra.

-- Un enlace vale mientras quien lo hizo siga pudiendo invitar: si lo sacan del negocio, los que dejó pendientes no sirven más.
create or replace function ver_invitacion(p_huella text) returns table (negocio text, rol text) language sql stable security definer set search_path = public, pg_temp as $$
  select n.nombre, i.rol from invitacion i join negocio n on n.id = i.negocio_id
    join miembro m on m.negocio_id = i.negocio_id and m.usuario_id = i.creada_por and m.rol <> 'equipo' and (i.rol <> 'implementador' or m.rol = 'implementador')
    where i.huella = p_huella and i.usada_en is null and i.vence_en > now()
$$;

create or replace function aceptar_invitacion(p_usuario text, p_huella text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare i invitacion; v_tiene text; v_orden text[] := array['equipo', 'duenio', 'implementador'];
begin
  select * into i from invitacion where huella = p_huella and usada_en is null for update;
  if i.id is null or not exists (select 1 from ver_invitacion(p_huella)) then raise exception 'invitacion_vencida' using errcode = 'P0001'; end if;
  -- Quien ya está con ese permiso o uno mayor solo la estaba mirando: queda para la persona a la que se la van a mandar.
  select rol into v_tiene from miembro where negocio_id = i.negocio_id and usuario_id = p_usuario;
  if array_position(v_orden, v_tiene) >= array_position(v_orden, i.rol) then return i.negocio_id; end if;
  update invitacion set usada_en = now() where id = i.id;
  insert into miembro (negocio_id, usuario_id, rol) values (i.negocio_id, p_usuario, i.rol) on conflict (negocio_id, usuario_id) do update set rol = excluded.rol;
  return i.negocio_id;
end $$;

-- Las palabras de un texto, sin tildes ni signos y con un espacio de cada lado: así "Ana" no está en "Mariana".
create function palabras(t text) returns text language sql immutable parallel safe set search_path = public, pg_temp as $$
  select ' ' || btrim(regexp_replace(sin_tildes(t), '[^[:alnum:]]+', ' ', 'g')) || ' '
$$;
create function nombra(t text, p_nombre text, p_telefono text, p_correo text) returns boolean language sql immutable parallel safe set search_path = public, pg_temp as $$
  select coalesce(position(p_nombre in palabras(t)) > 0, false) or (length(p_telefono) = 8 and position(p_telefono in regexp_replace(t, '\D', '', 'g')) > 0) or (p_correo <> '' and position(lower(p_correo) in lower(t)) > 0)
$$;

/*
  Lo que queda de un contacto borrado en el historial de los agentes. Además de lo que tiene una copia para deshacer, lo que lo nombra: las
  copias se borran a los 90 días y una pregunta nunca tuvo. Si queda otro contacto con ese nombre no se sabe de cuál habla, y no se toca.
*/
drop function olvidar_contacto(uuid);
create function olvidar_contacto(p_contacto uuid, p_nombre text default '', p_telefono text default '', p_correo text default '') returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_acciones uuid[]; v_nombre text := palabras(p_nombre); v_telefono text := coalesce(right(p_telefono, 8), ''); v_correo text := coalesce(p_correo, '');
begin
  if app_negocio() is null or exists (select 1 from contacto where id = p_contacto) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if length(v_nombre) < 5 or exists (select 1 from contacto where negocio_id = app_negocio() and position(v_nombre in palabras(nombre)) > 0) then v_nombre := null; end if;
  with borrados as (
    delete from accion_cambio where negocio_id = app_negocio()
      and (fila_id = p_contacto or antes->>'contacto_id' = p_contacto::text or despues->>'contacto_id' = p_contacto::text)
    returning accion_id)
  select coalesce(array_agg(distinct accion_id), '{}') into v_acciones from borrados;
  update pedido set texto = 'Pedido sobre un contacto que se borró' where negocio_id = app_negocio()
    and (id in (select pedido_id from accion where negocio_id = app_negocio() and id = any(v_acciones)) or nombra(texto, v_nombre, v_telefono, v_correo));
  update accion set resumen = 'Cambio sobre un contacto que se borró' where negocio_id = app_negocio() and (id = any(v_acciones) or nombra(resumen, v_nombre, v_telefono, v_correo));
end $$;

revoke all on function palabras(text), nombra(text, text, text, text), olvidar_contacto(uuid, text, text, text) from public;
grant execute on function palabras(text), nombra(text, text, text, text), olvidar_contacto(uuid, text, text, text) to crm_app;
