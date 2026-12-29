-- Señas: qué hay que mirar de un cobro, y qué negocios tienen lugares guardados que ya vencieron.

-- Algo del pago no cierra (entró otro monto, se devolvió una parte, hay un reclamo) y lo tiene que ver una persona. Vacío: está todo bien.
alter table cobro add column revisar text not null default '' check (char_length(revisar) <= 300);
create index cobro_pendiente on cobro (negocio_id, turno_id) where estado = 'pendiente';

-- Para la tarea programada: lugares guardados que vencieron, y señas pedidas cuyo turno ya se soltó sin preguntarle a Mercado Pago si se habían pagado.
-- Lo que espera a una persona no vuelve a aparecer.
create function negocios_con_senas_vencidas() returns table (negocio_id uuid) language sql stable security definer set search_path = public, pg_temp as $$
  select t.negocio_id from turno t where t.estado = 'retenido' and t.vence_en <= now()
    and not exists (select 1 from cobro b where b.negocio_id = t.negocio_id and b.turno_id = t.id and b.revisar <> '')
  union
  select b.negocio_id from cobro b join turno t on t.negocio_id = b.negocio_id and t.id = b.turno_id where b.estado = 'pendiente' and b.revisar = '' and t.estado = 'cancelado'
$$;
revoke all on function negocios_con_senas_vencidas() from public;
grant execute on function negocios_con_senas_vencidas() to crm_app;
