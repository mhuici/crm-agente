-- Avisos en el celular o la computadora. Una fila por aparato y negocio: cada persona elige de cuáles quiere que le avisen.
-- Atada a `miembro`: al sacar a alguien del negocio, deja de recibir.
create table suscripcion (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null,
  usuario_id text not null,
  direccion text not null check (char_length(direccion) <= 2000), -- a dónde se manda: la da el navegador
  clave text not null check (char_length(clave) <= 200),          -- con estas dos se cifra: solo ese aparato lo puede leer
  secreto text not null check (char_length(secreto) <= 100),
  creada_en timestamptz not null default now(),
  unique (negocio_id, direccion),
  foreign key (negocio_id, usuario_id) references miembro (negocio_id, usuario_id) on delete cascade
);
create index suscripcion_direccion on suscripcion (direccion);
create index suscripcion_miembro on suscripcion (negocio_id, usuario_id);
alter table suscripcion enable row level security;
create policy ver on suscripcion for select to crm_app using (negocio_id = app_negocio() and (usuario_id = app_usuario() or app_rol() = 'sistema'));
create policy borrar on suscripcion for delete to crm_app using (negocio_id = app_negocio() and (usuario_id = app_usuario() or app_rol() = 'sistema'));
grant select, delete on suscripcion to crm_app; -- se agregan solo por elegir_avisos

-- Deja al aparato avisando de esos negocios y de ningún otro. Lo que otra cuenta haya elegido en el mismo aparato se borra: ya no es quien lo usa.
create function elegir_avisos(p_usuario text, p_direccion text, p_clave text, p_secreto text, p_negocios uuid[]) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('avisos:' || p_direccion, 0));
  delete from suscripcion where direccion = p_direccion and not (usuario_id = p_usuario and negocio_id = any (p_negocios));
  insert into suscripcion (negocio_id, usuario_id, direccion, clave, secreto)
    select negocio_id, usuario_id, p_direccion, p_clave, p_secreto from miembro where usuario_id = p_usuario and negocio_id = any (p_negocios)
    on conflict (negocio_id, direccion) do update set clave = excluded.clave, secreto = excluded.secreto;
  -- Diez aparatos por persona alcanzan. De más, se van los más viejos.
  delete from suscripcion where id in (
    select id from (select id, row_number() over (partition by negocio_id order by creada_en desc, id) as n from suscripcion where usuario_id = p_usuario and negocio_id = any (p_negocios)) x where n > 10);
end $$;
create function mis_avisos(p_usuario text, p_direccion text) returns table (negocio_id uuid, clave text, secreto text) language sql stable security definer set search_path = public, pg_temp as $$
  select negocio_id, clave, secreto from suscripcion where usuario_id = p_usuario and direccion = p_direccion
$$;

-- Qué charlas esperan a una persona. Lo lleva la base, así vale para cualquier camino por el que el agente frene o entre un mensaje.
alter table conversacion add column espera_desde timestamptz; -- desde cuándo espera a una persona; null: nadie espera
alter table conversacion add column aviso text check (aviso in ('freno', 'escribio')); -- hay que avisar y todavía no salió
alter table conversacion add column aviso_en timestamptz;
alter table conversacion add column recordada_en timestamptz; -- una sola vez por espera
create index conversacion_espera on conversacion (negocio_id, espera_desde) where espera_desde is not null;
create index conversacion_aviso on conversacion (negocio_id) where aviso is not null;
-- Las que ya habían frenado antes de esto.
update conversacion set espera_desde = ultimo_en, recordada_en = now() where atiende = 'persona' and motivo_persona is not null;

create function anotar_espera() returns trigger language plpgsql set search_path = public, pg_temp as $$
declare v_persona boolean := new.atiende = 'persona' or not coalesce((select agente_activo from negocio where id = new.negocio_id), false);
begin
  if new.atiende = 'persona' and new.motivo_persona is not null and (old.atiende = 'agente' or old.motivo_persona is null) then
    new.espera_desde := now(); new.aviso := 'freno'; new.aviso_en := now();
  -- Avisa por el primero sin leer, no por cada mensaje.
  elsif v_persona and new.sin_leer > old.sin_leer and (old.sin_leer = 0 or old.espera_desde is null) then
    new.espera_desde := now(); new.aviso := coalesce(new.aviso, 'escribio'); new.aviso_en := now();
  -- Ya la leyó o la contestó alguien, o la volvió a tomar el agente.
  elsif new.espera_desde is not null and (not v_persona or (new.motivo_persona is null and new.sin_leer = 0)) then
    new.espera_desde := null; new.aviso := null;
  end if;
  return new;
end $$;
create trigger anotar_espera before update on conversacion for each row execute function anotar_espera();

create function negocios_por_avisar() returns table (negocio_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select distinct negocio_id from conversacion where aviso is not null
$$;
create function negocios_esperando(p_minutos int) returns table (negocio_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select distinct v.negocio_id from conversacion v
  where v.espera_desde < now() - make_interval(mins => p_minutos) and (v.recordada_en is null or v.recordada_en < v.espera_desde)
    and exists (select 1 from suscripcion s where s.negocio_id = v.negocio_id)
$$;

-- Textos cortos que el equipo inserta con un toque. Los escribe quien administra.
create table respuesta (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references negocio on delete cascade,
  titulo text not null check (char_length(titulo) between 1 and 40),
  texto text not null check (char_length(texto) between 1 and 1000),
  creada_en timestamptz not null default now(),
  unique (negocio_id, id)
);
alter table respuesta enable row level security;
create policy ver on respuesta for select to crm_app using (negocio_id = app_negocio());
create policy crear on respuesta for insert to crm_app with check (negocio_id = app_negocio() and app_administra());
create policy cambiar on respuesta for update to crm_app using (negocio_id = app_negocio() and app_administra()) with check (negocio_id = app_negocio());
create policy borrar on respuesta for delete to crm_app using (negocio_id = app_negocio() and app_administra());
grant select, insert, update, delete on respuesta to crm_app;

revoke all on function elegir_avisos(text, text, text, text, uuid[]), mis_avisos(text, text), anotar_espera(), negocios_por_avisar(), negocios_esperando(int) from public;
grant execute on function elegir_avisos(text, text, text, text, uuid[]), mis_avisos(text, text), negocios_por_avisar(), negocios_esperando(int) to crm_app;
