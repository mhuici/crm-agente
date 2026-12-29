-- Regla central: toda tabla de un negocio lleva negocio_id y solo se ve el negocio abierto en la transacción.
-- La aplicación entra con el rol crm_app, que no es dueño de las tablas y no puede saltear estas políticas.
create extension if not exists btree_gist;

create function app_negocio() returns uuid language sql stable as $$ select nullif(current_setting('app.negocio', true), '')::uuid $$;
create function app_usuario() returns text language sql stable as $$ select nullif(current_setting('app.usuario', true), '') $$;
create function app_rol() returns text language sql stable as $$ select nullif(current_setting('app.rol', true), '') $$;
create function app_administra() returns boolean language sql stable as $$ select coalesce(app_rol() in ('implementador', 'duenio'), false) $$;

create table implementador (usuario_id text primary key references "user" (id) on delete cascade, creado_en timestamptz not null default now());

create table negocio (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(nombre) between 1 and 80),
  rubro text not null default '',
  zona text not null default 'America/Argentina/Buenos_Aires',
  info text not null default '' check (char_length(info) <= 8000),
  agente_activo boolean not null default false,
  tope_respuestas int not null default 1000 check (tope_respuestas >= 0),
  paso_turnos_min int not null default 30 check (paso_turnos_min between 5 and 240),
  anticipacion_min int not null default 60 check (anticipacion_min between 0 and 43200),
  creado_en timestamptz not null default now()
);
create table miembro (
  negocio_id uuid not null references negocio on delete cascade,
  usuario_id text not null references "user" (id) on delete cascade,
  rol text not null check (rol in ('implementador', 'duenio', 'equipo')),
  creado_en timestamptz not null default now(),
  primary key (negocio_id, usuario_id)
);
create index miembro_usuario on miembro (usuario_id);
-- Lo que cobra quien implementa. No lo ve el cliente.
create table abono (negocio_id uuid primary key references negocio on delete cascade, monto numeric(14,2) not null check (monto >= 0), nota text not null default '');
create table invitacion (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  rol text not null check (rol in ('implementador', 'duenio', 'equipo')),
  huella text not null unique,
  creada_por text not null references "user" (id) on delete cascade,
  vence_en timestamptz not null default now() + interval '7 days',
  usada_en timestamptz
);

create table etapa (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 40),
  orden double precision not null,
  tipo text not null default 'abierta' check (tipo in ('abierta', 'ganada', 'perdida')),
  unique (negocio_id, id)
);
create unique index etapa_nombre on etapa (negocio_id, lower(nombre));
create table campo (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 40),
  orden double precision not null,
  unique (negocio_id, id)
);
create unique index campo_nombre on campo (negocio_id, lower(nombre));

create table contacto (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 120),
  telefono text check (telefono ~ '^[1-9][0-9]{6,14}$'),
  correo text check (char_length(correo) <= 200),
  valor numeric(14,2) check (valor >= 0),
  etapa_id uuid not null,
  etapa_desde timestamptz not null default now(),
  datos jsonb not null default '{}' check (jsonb_typeof(datos) = 'object'),
  acepta_mensajes boolean not null default true,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (negocio_id, id),
  unique (negocio_id, telefono),
  foreign key (negocio_id, etapa_id) references etapa (negocio_id, id)
);
create index contacto_etapa on contacto (negocio_id, etapa_id, actualizado_en desc);
create table nota (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  contacto_id uuid not null,
  texto text not null check (char_length(texto) between 1 and 4000),
  autor text not null check (autor in ('persona', 'interno', 'atencion')),
  usuario_id text references "user" (id) on delete set null,
  creada_en timestamptz not null default now(),
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id)
);
create index nota_contacto on nota (negocio_id, contacto_id, creada_en desc);

-- Agenda
create table recurso (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 80),
  activo boolean not null default true,
  unique (negocio_id, id)
);
create table servicio (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 80),
  duracion_min int not null check (duracion_min between 5 and 1440),
  precio numeric(14,2) check (precio >= 0),
  detalle text not null default '' check (char_length(detalle) <= 1000),
  activo boolean not null default true,
  unique (negocio_id, id)
);
-- Sin filas para un servicio: lo hace cualquier recurso.
create table servicio_recurso (
  negocio_id uuid not null references negocio on delete cascade,
  servicio_id uuid not null,
  recurso_id uuid not null,
  primary key (servicio_id, recurso_id),
  foreign key (negocio_id, servicio_id) references servicio (negocio_id, id) on delete cascade,
  foreign key (negocio_id, recurso_id) references recurso (negocio_id, id) on delete cascade
);
create table horario (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  recurso_id uuid not null,
  dia smallint not null check (dia between 0 and 6), -- 0 = domingo
  desde time not null,
  hasta time not null,
  check (hasta > desde),
  foreign key (negocio_id, recurso_id) references recurso (negocio_id, id) on delete cascade
);
create index horario_recurso on horario (negocio_id, recurso_id, dia);
create table bloqueo (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  recurso_id uuid, -- null: todo el negocio
  inicio timestamptz not null,
  fin timestamptz not null,
  motivo text not null default '',
  check (fin > inicio),
  foreign key (negocio_id, recurso_id) references recurso (negocio_id, id) on delete cascade
);
create index bloqueo_fechas on bloqueo (negocio_id, inicio);
create table turno (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  recurso_id uuid not null,
  contacto_id uuid not null,
  servicio_id uuid,
  titulo text not null check (char_length(titulo) between 1 and 120),
  inicio timestamptz not null,
  fin timestamptz not null,
  estado text not null default 'reservado' check (estado in ('reservado', 'cumplido', 'ausente', 'cancelado')),
  origen text not null default 'persona' check (origen in ('persona', 'interno', 'atencion')),
  creado_en timestamptz not null default now(),
  check (fin > inicio),
  foreign key (negocio_id, recurso_id) references recurso (negocio_id, id),
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id),
  foreign key (negocio_id, servicio_id) references servicio (negocio_id, id),
  -- El mismo recurso no puede tener dos turnos encimados: lo rechaza la base, no la pantalla ni el agente.
  constraint turno_sin_encimar exclude using gist (recurso_id with =, tstzrange(inicio, fin) with &&) where (estado <> 'cancelado')
);
create index turno_fechas on turno (negocio_id, inicio);
create index turno_contacto on turno (negocio_id, contacto_id);
create table tarea (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  contacto_id uuid,
  texto text not null check (char_length(texto) between 1 and 1000),
  vence_en timestamptz not null,
  hecha_en timestamptz,
  origen text not null default 'persona' check (origen in ('persona', 'interno', 'atencion', 'seguimiento')),
  creada_en timestamptz not null default now(),
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id)
);
create index tarea_pendiente on tarea (negocio_id, vence_en) where hecha_en is null;

-- Seguimientos: "si pasa N días en tal etapa, hacer esto".
create table seguimiento (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  etapa_id uuid not null,
  dias int not null check (dias between 1 and 365),
  accion text not null default 'tarea' check (accion in ('tarea', 'mensaje')),
  texto text not null check (char_length(texto) between 1 and 1000),
  plantilla text, -- plantilla aprobada por Meta; hace falta pasadas 24 horas del último mensaje del cliente
  activo boolean not null default true,
  unique (negocio_id, id),
  foreign key (negocio_id, etapa_id) references etapa (negocio_id, id)
);
create table seguimiento_hecho (
  negocio_id uuid not null references negocio on delete cascade,
  seguimiento_id uuid not null,
  contacto_id uuid not null,
  etapa_desde timestamptz not null, -- una sola vez por cada paso por la etapa
  hecho_en timestamptz not null default now(),
  primary key (seguimiento_id, contacto_id, etapa_desde),
  foreign key (negocio_id, seguimiento_id) references seguimiento (negocio_id, id) on delete cascade,
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id)
);

-- WhatsApp
create table canal (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  numero_id text not null unique, -- phone_number_id de Meta
  cuenta_id text not null,        -- WhatsApp Business Account
  numero text not null,
  token_cifrado text not null,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  unique (negocio_id, id)
);
create table conversacion (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  contacto_id uuid not null,
  canal_id uuid,
  atiende text not null default 'agente' check (atiende in ('agente', 'persona')),
  motivo_persona text, -- por qué frenó el agente
  sin_leer int not null default 0,
  ultimo_cliente_en timestamptz,
  ultimo_en timestamptz not null default now(),
  responder_desde timestamptz, -- hay algo sin contestar por el agente
  tomada_hasta timestamptz,    -- quién la está procesando, para no contestar dos veces
  intentos int not null default 0,
  unique (negocio_id, id),
  unique (negocio_id, contacto_id),
  foreign key (negocio_id, contacto_id) references contacto (negocio_id, id),
  foreign key (negocio_id, canal_id) references canal (negocio_id, id)
);
create index conversacion_reciente on conversacion (negocio_id, ultimo_en desc);
create index conversacion_pendiente on conversacion (responder_desde) where responder_desde is not null;
create table mensaje (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  conversacion_id uuid not null,
  autor text not null check (autor in ('cliente', 'agente', 'persona', 'sistema')),
  usuario_id text references "user" (id) on delete set null,
  tipo text not null default 'texto',
  texto text not null check (char_length(texto) <= 5000),
  externo_id text, -- id de WhatsApp: el mismo aviso puede llegar dos veces
  estado text not null default 'recibido' check (estado in ('recibido', 'pendiente', 'enviado', 'entregado', 'leido', 'fallido')),
  error text,
  creado_en timestamptz not null default now(),
  unique (negocio_id, externo_id),
  foreign key (negocio_id, conversacion_id) references conversacion (negocio_id, id)
);
create index mensaje_charla on mensaje (negocio_id, conversacion_id, creado_en);

create table uso_ia (
  negocio_id uuid not null references negocio on delete cascade,
  dia date not null, agente text not null check (agente in ('interno', 'atencion')), modelo text not null,
  pedidos int not null default 0, entrada bigint not null default 0, salida bigint not null default 0,
  cache_lectura bigint not null default 0, cache_escritura bigint not null default 0,
  primary key (negocio_id, dia, agente, modelo)
);

-- Registro de lo que hacen los agentes, con lo necesario para deshacerlo.
create table accion (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  pedido_id uuid not null, -- todo lo que salió de un mismo pedido se deshace junto
  agente text not null check (agente in ('interno', 'atencion')),
  usuario_id text references "user" (id) on delete set null,
  herramienta text not null,
  resumen text not null default '',
  creada_en timestamptz not null default now(),
  deshecha_en timestamptz,
  unique (negocio_id, id)
);
create index accion_pedido on accion (negocio_id, pedido_id);
create index accion_reciente on accion (negocio_id, creada_en desc);
create table accion_cambio (
  id bigint generated always as identity primary key,
  negocio_id uuid not null, accion_id uuid not null, tabla text not null, fila_id uuid not null, antes jsonb, despues jsonb,
  foreign key (negocio_id, accion_id) references accion (negocio_id, id) on delete cascade
);
create index accion_cambio_accion on accion_cambio (negocio_id, accion_id);
