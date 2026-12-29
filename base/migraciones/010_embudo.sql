-- Lo próximo de cada contacto se busca por contacto, no por fecha.
create index tarea_contacto on tarea (negocio_id, contacto_id) where contacto_id is not null;

-- El registro para deshacer guarda copias de las filas. Al borrar a una persona hay que borrar también esas copias,
-- y crm_app no puede tocar el registro: por eso esta puerta, que alcanza solo a un contacto del negocio abierto que ya no existe.
create function olvidar_contacto(p_contacto uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if app_negocio() is null or exists (select 1 from contacto where id = p_contacto) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  with borrados as (
    delete from accion_cambio where negocio_id = app_negocio()
      and (fila_id = p_contacto or antes->>'contacto_id' = p_contacto::text or despues->>'contacto_id' = p_contacto::text)
    returning accion_id)
  update accion set resumen = 'Cambio sobre un contacto que se borró' where negocio_id = app_negocio() and id in (select accion_id from borrados);
end $$;
revoke all on function olvidar_contacto(uuid) from public;
grant execute on function olvidar_contacto(uuid) to crm_app;
