-- Lo que valía el servicio cuando se sacó el turno: si después cambia el precio, las semanas que ya pasaron no cambian de número.
alter table turno add column precio numeric(14,2) check (precio >= 0);
update turno t set precio = s.precio from servicio s where s.id = t.servicio_id;
create function poner_precio() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.precio is null and new.servicio_id is not null then select precio into new.precio from servicio where negocio_id = new.negocio_id and id = new.servicio_id; end if;
  return new;
end $$;
create trigger poner_precio before insert on turno for each row execute function poner_precio();

-- Contar por semana, y saber cuándo entró lo último.
create index mensaje_fecha on mensaje (negocio_id, creado_en);
create index mensaje_mal on mensaje (negocio_id, creado_en) where estado = 'fallido' or (estado = 'pendiente' and error is not null);

-- Desde cuándo consta quién hizo qué en el negocio abierto. Antes de la tabla evento no quedaba anotado.
create function historia_desde() returns timestamptz language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(n.creado_en, (select aplicada_en from migracion where nombre = '100_segunda_etapa.sql')) from negocio n where n.id = app_negocio()
$$;

-- Una charla que no va a contestar el agente: se la pasó a una persona, o tiene mensajes sin leer y la lleva el equipo.
create function espera_persona(v conversacion, p_agente_activo boolean) returns boolean language sql stable as $$
  select (v.atiende = 'persona' and v.motivo_persona is not null) or (v.sin_leer > 0 and (v.atiende = 'persona' or not p_agente_activo))
$$;

-- Última vuelta completa de cada tarea programada. Es de toda la instalación, no de un negocio: se escribe y se lee solo por estas funciones.
create table corrida (tarea text primary key check (tarea in ('pendientes')), en timestamptz not null, fallas int not null);
alter table corrida enable row level security;
create function anotar_corrida(p_tarea text, p_fallas int) returns void language sql security definer set search_path = public, pg_temp as $$
  insert into corrida (tarea, en, fallas) values (p_tarea, now(), p_fallas) on conflict (tarea) do update set en = excluded.en, fallas = excluded.fallas
$$;

-- Lo que cuesta la IA lo ve quien implementa, igual que el abono. Lo anota el sistema.
drop policy ver on uso_ia;
create policy ver on uso_ia for all to crm_app using (negocio_id = app_negocio() and app_rol() in ('implementador', 'sistema')) with check (negocio_id = app_negocio() and app_rol() in ('implementador', 'sistema'));

/*
  Portada de quien implementa. Estas tres cruzan negocios: cada una filtra por los negocios donde esa persona es implementador,
  y devuelve solo cantidades y fechas. Nada de nombres de contactos, teléfonos ni textos.
*/
create function salud_negocios(p_usuario text) returns table (
  negocio_id uuid, agente_activo boolean, tope int, respuestas int,
  conectado_desde timestamptz,                                    -- null: no hay un número conectado
  ultimo_entrante timestamptz, dias_con_mensajes int,             -- en cuántos de los 14 días anteriores a ese último mensaje entró algo
  sin_salir int, ultimo_fallo timestamptz, ultimo_salio timestamptz, -- lo que no salió en las últimas 24 horas
  esperando int, esperando_rato int, esperando_desde timestamptz  -- charlas que no va a contestar el agente; "rato" son más de 2 horas
) language sql stable security definer set search_path = public, pg_temp as $$
  select n.id, n.agente_activo, n.tope_respuestas,
    (select count(*) from mensaje m where m.negocio_id = n.id and m.autor = 'agente' and m.estado <> 'fallido' and m.creado_en >= date_trunc('month', now() at time zone n.zona) at time zone n.zona)::int,
    (select max(c.creado_en) from canal c where c.negocio_id = n.id and c.activo),
    u.en, (select count(distinct (m.creado_en at time zone n.zona)::date) from mensaje m where m.negocio_id = n.id and m.autor = 'cliente' and m.creado_en > u.en - interval '14 days' and m.creado_en <= u.en)::int,
    f.cuantos, f.ultimo,
    case when f.cuantos > 0 then (select max(m.creado_en) from mensaje m where m.negocio_id = n.id and m.estado in ('enviado', 'entregado', 'leido') and m.creado_en > now() - interval '24 hours') end,
    e.cuantas, e.rato, e.desde
  from miembro y join negocio n on n.id = y.negocio_id
  cross join lateral (select max(ultimo_cliente_en) as en from conversacion v where v.negocio_id = n.id) u
  cross join lateral (select count(*)::int as cuantos, max(creado_en) as ultimo from mensaje m where m.negocio_id = n.id and (m.estado = 'fallido' or (m.estado = 'pendiente' and m.error is not null)) and m.creado_en > now() - interval '24 hours') f
  cross join lateral (
    select count(*)::int as cuantas, (count(*) filter (where x.desde < now() - interval '2 hours'))::int as rato, min(x.desde) as desde
    from (select case when v.motivo_persona is null then v.ultimo_cliente_en else coalesce((select max(en) from evento h where h.negocio_id = n.id and h.contacto_id = v.contacto_id and h.tipo = 'freno'), v.ultimo_cliente_en, v.ultimo_en) end as desde
          from conversacion v where v.negocio_id = n.id and espera_persona(v, n.agente_activo)) x) e
  where y.usuario_id = p_usuario and y.rol = 'implementador'
$$;
create function uso_ia_del_mes(p_usuario text) returns table (negocio_id uuid, modelo text, pedidos bigint, entrada bigint, salida bigint, cache_lectura bigint, cache_escritura bigint) language sql stable security definer set search_path = public, pg_temp as $$
  select u.negocio_id, u.modelo, sum(u.pedidos)::bigint, sum(u.entrada)::bigint, sum(u.salida)::bigint, sum(u.cache_lectura)::bigint, sum(u.cache_escritura)::bigint
  from miembro y join uso_ia u on u.negocio_id = y.negocio_id
  -- El día de uso_ia se anota siempre en esta zona.
  where y.usuario_id = p_usuario and y.rol = 'implementador' and u.dia >= date_trunc('month', now() at time zone 'America/Argentina/Buenos_Aires')::date
  group by u.negocio_id, u.modelo
$$;
create function ultima_corrida(p_usuario text) returns table (en timestamptz, fallas int) language sql stable security definer set search_path = public, pg_temp as $$
  select c.en, c.fallas from corrida c where c.tarea = 'pendientes' and exists (select 1 from miembro y where y.usuario_id = p_usuario and y.rol = 'implementador')
$$;
revoke all on function poner_precio(), espera_persona(conversacion, boolean), historia_desde(), anotar_corrida(text, int), salud_negocios(text), uso_ia_del_mes(text), ultima_corrida(text) from public;
grant execute on function espera_persona(conversacion, boolean), historia_desde(), anotar_corrida(text, int), salud_negocios(text), uso_ia_del_mes(text), ultima_corrida(text) to crm_app;
