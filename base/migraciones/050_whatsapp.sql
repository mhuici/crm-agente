-- Con quién es la charla según WhatsApp. El teléfono puede faltar: quien usa un nombre de usuario llega solo con su id.
alter table conversacion add column wa_numero text check (wa_numero ~ '^[0-9]{6,20}$'); -- tal cual lo manda WhatsApp, sin normalizar
alter table conversacion add column wa_usuario text check (char_length(wa_usuario) <= 200);
create unique index conversacion_wa_usuario on conversacion (negocio_id, wa_usuario);
create index mensaje_pendiente on mensaje (creado_en) where estado = 'pendiente';

-- Sin mirar los intentos: la que ya falló demasiado no se vuelve a pensar, pero hay que retomarla para pasarla a una persona.
create or replace function conversaciones_pendientes(p_limite int) returns table (negocio_id uuid, conversacion_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select negocio_id, id from conversacion
  where responder_desde < now() - interval '20 seconds' and (tomada_hasta is null or tomada_hasta < now())
  order by responder_desde limit least(p_limite, 200)
$$;
-- Quedaron a medio mandar (se cortó el proceso o la conexión): no se sabe si salieron, así que no se reenvían y los mira una persona.
create function mensajes_sin_confirmar(p_limite int) returns table (negocio_id uuid, mensaje_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select negocio_id, id from mensaje where estado = 'pendiente' and error is null and creado_en < now() - interval '10 minutes' order by creado_en limit least(p_limite, 200)
$$;
revoke all on function mensajes_sin_confirmar(int) from public;
grant execute on function mensajes_sin_confirmar(int) to crm_app;
