-- Historia de lo que pasa en un negocio, lo haga quien lo haga. Solo se agrega, la escriben los disparadores y no guarda datos personales:
-- si se borra a la persona, queda el hecho sin decir de quién era.
create table evento (
  id bigint generated always as identity primary key,
  negocio_id uuid not null references negocio on delete cascade,
  contacto_id uuid,
  tipo text not null check (tipo in ('contacto_creado', 'etapa', 'turno_creado', 'turno_estado', 'turno_movido', 'freno', 'cobro')),
  actor text not null check (actor in ('persona', 'interno', 'atencion', 'sistema')),
  usuario_id text references "user" (id) on delete set null,
  datos jsonb not null default '{}',
  en timestamptz not null default now(),
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id) on delete set null (contacto_id)
);
create index evento_reciente on evento (negocio_id, en desc);
create index evento_contacto on evento (negocio_id, contacto_id) where contacto_id is not null;

-- Señas. Cada negocio cobra en su propia cuenta: la plata nunca pasa por el CRM.
alter table servicio add column sena numeric(14,2) check (sena > 0); -- null: se reserva sin seña
alter table turno add constraint turno_negocio_id_id_key unique (negocio_id, id);
alter table turno add column vence_en timestamptz; -- hasta cuándo se guarda el lugar esperando la seña
alter table turno drop constraint turno_estado_check;
alter table turno add constraint turno_estado_check check (estado in ('retenido', 'reservado', 'cumplido', 'ausente', 'cancelado'));
alter table turno add constraint turno_vence_check check ((estado = 'retenido') = (vence_en is not null));
create index turno_retenido on turno (vence_en) where estado = 'retenido';
create table cuenta_cobro (
  negocio_id uuid primary key references negocio on delete cascade,
  proveedor text not null default 'mercadopago' check (proveedor = 'mercadopago'),
  externo_id text not null,        -- id de la cuenta en Mercado Pago
  nombre text not null default '',
  token_cifrado text not null,
  firma_cifrada text not null,     -- clave con la que Mercado Pago firma sus avisos
  minutos_espera int not null default 60 check (minutos_espera between 15 and 1440),
  creado_en timestamptz not null default now()
);
create table cobro (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  turno_id uuid,
  contacto_id uuid,
  monto numeric(14,2) not null check (monto > 0),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagado', 'vencido', 'anulado', 'devuelto')),
  medio text not null default 'mercadopago' check (medio in ('mercadopago', 'manual')),
  preferencia_id text,
  enlace text check (char_length(enlace) <= 2000),
  pago_id text,                    -- id del pago en Mercado Pago: un mismo pago no se cuenta dos veces
  creado_en timestamptz not null default now(),
  pagado_en timestamptz,
  unique (negocio_id, id),
  unique (negocio_id, pago_id),
  check (estado not in ('pagado', 'devuelto') or pagado_en is not null),
  foreign key (negocio_id, turno_id) references turno (negocio_id, id),
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id)
);
create index cobro_turno on cobro (negocio_id, turno_id);
create index cobro_contacto on cobro (negocio_id, contacto_id);
create index cobro_fecha on cobro (negocio_id, pagado_en) where pagado_en is not null;

-- Lo que el agente fue aprendiendo: preguntas que no supo y lo que respondió quien administra.
create table saber (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  pregunta text not null check (char_length(pregunta) between 1 and 300),
  respuesta text not null check (char_length(respuesta) between 1 and 1000),
  activo boolean not null default true,
  usuario_id text references "user" (id) on delete set null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (negocio_id, id)
);
create table duda (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  conversacion_id uuid not null,
  contacto_id uuid not null,
  pregunta text not null check (char_length(pregunta) between 1 and 1000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'respondida', 'descartada')),
  saber_id uuid,
  creada_en timestamptz not null default now(),
  resuelta_en timestamptz,
  foreign key (negocio_id, conversacion_id) references conversacion (negocio_id, id) on delete cascade,
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id),
  foreign key (negocio_id, saber_id) references saber (negocio_id, id) on delete set null (saber_id)
);
create index duda_pendiente on duda (negocio_id, creada_en desc) where estado = 'pendiente';
-- Examen del agente: charlas de prueba contra lo que está cargado. No lleva datos de clientes.
create table examen (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  usuario_id text references "user" (id) on delete set null,
  huella text not null,            -- de lo cargado al rendirlo: si cambia, el examen quedó viejo
  modelo text not null,
  total int not null, bien int not null check (bien between 0 and total),
  resultado jsonb not null,
  creado_en timestamptz not null default now()
);
create index examen_reciente on examen (negocio_id, creado_en desc);

-- Lo que mandó el cliente que no es texto: {id, mime, nombre}. El archivo queda en WhatsApp; acá solo cómo pedirlo.
alter table mensaje add column adjunto jsonb;

do $$
declare t text;
begin
  foreach t in array array['evento', 'cuenta_cobro', 'cobro', 'saber', 'duda', 'examen'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy ver on %I for select to crm_app using (negocio_id = app_negocio())', t);
    execute format('grant select on %I to crm_app', t);
  end loop;
  foreach t in array array['cuenta_cobro', 'saber', 'examen'] loop -- configurar es de quien administra
    execute format('create policy crear on %I for insert to crm_app with check (negocio_id = app_negocio() and app_administra())', t);
    execute format('create policy cambiar on %I for update to crm_app using (negocio_id = app_negocio() and app_administra()) with check (negocio_id = app_negocio())', t);
    execute format('create policy borrar on %I for delete to crm_app using (negocio_id = app_negocio() and app_administra())', t);
    execute format('grant insert, update, delete on %I to crm_app', t);
  end loop;
  foreach t in array array['cobro', 'duda'] loop
    execute format('create policy crear on %I for insert to crm_app with check (negocio_id = app_negocio())', t);
    execute format('create policy cambiar on %I for update to crm_app using (negocio_id = app_negocio()) with check (negocio_id = app_negocio())', t);
    execute format('grant insert, update on %I to crm_app', t);
  end loop;
end $$;
create policy borrar on duda for delete to crm_app using (negocio_id = app_negocio());
grant delete on duda to crm_app; -- un cobro no se borra: se anula

-- Con permisos del dueño: así la aplicación no puede escribir ni cambiar la historia por su cuenta.
create function anotar_evento() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tipo text; v_datos jsonb := '{}'; v_contacto uuid; v_actor text;
begin
  if tg_table_name = 'contacto' then
    v_contacto := new.id;
    if tg_op = 'INSERT' then v_tipo := 'contacto_creado'; v_datos := jsonb_build_object('etapa', new.etapa_id);
    elsif new.etapa_id <> old.etapa_id then v_tipo := 'etapa'; v_datos := jsonb_build_object('de', old.etapa_id, 'a', new.etapa_id); end if;
  elsif tg_table_name = 'turno' then
    v_contacto := new.contacto_id;
    v_datos := jsonb_build_object('turno', new.id, 'servicio', new.servicio_id);
    if tg_op = 'INSERT' then v_tipo := 'turno_creado'; v_datos := v_datos || jsonb_build_object('estado', new.estado);
    elsif new.estado <> old.estado then v_tipo := 'turno_estado'; v_datos := v_datos || jsonb_build_object('de', old.estado, 'a', new.estado);
    elsif new.inicio <> old.inicio then v_tipo := 'turno_movido'; v_datos := v_datos || jsonb_build_object('de', old.inicio, 'a', new.inicio); end if;
  elsif tg_table_name = 'conversacion' then
    if new.atiende = 'persona' and new.motivo_persona is not null and (old.atiende = 'agente' or old.motivo_persona is null) then v_tipo := 'freno'; v_contacto := new.contacto_id; end if;
  elsif tg_table_name = 'cobro' then
    if new.estado <> 'pendiente' and (tg_op = 'INSERT' or new.estado <> old.estado) then
      v_tipo := 'cobro'; v_contacto := new.contacto_id; v_datos := jsonb_build_object('cobro', new.id, 'estado', new.estado, 'monto', new.monto, 'medio', new.medio);
    end if;
  end if;
  if v_tipo is not null then
    v_actor := coalesce((select agente from accion where id = nullif(current_setting('app.accion', true), '')::uuid), case when app_rol() = 'sistema' then 'sistema' else 'persona' end);
    insert into evento (negocio_id, contacto_id, tipo, actor, usuario_id, datos) values (new.negocio_id, v_contacto, v_tipo, v_actor, app_usuario(), v_datos);
  end if;
  return null;
end $$;
create trigger anotar_evento after insert or update on contacto for each row execute function anotar_evento();
create trigger anotar_evento after insert or update on turno for each row execute function anotar_evento();
create trigger anotar_evento after update on conversacion for each row execute function anotar_evento();
create trigger anotar_evento after insert or update on cobro for each row execute function anotar_evento();

-- Deshacer sirve por 90 días. Después se borran las copias que lo permitían y los pedidos escritos: tienen datos de personas.
create function limpiar_registros() returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from accion_cambio k using accion a where a.id = k.accion_id and a.creada_en < now() - interval '91 days';
  delete from pedido where creado_en < now() - interval '180 days';
  delete from invitacion where vence_en < now() - interval '30 days';
end $$;
revoke all on function anotar_evento(), limpiar_registros() from public;
grant execute on function limpiar_registros() to crm_app;
