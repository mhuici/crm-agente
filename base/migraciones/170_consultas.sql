-- Postgres compila las consultas que cree largas, y en las del CRM tarda más en compilarlas (medio segundo o más) que en contestarlas.
-- Solo lo puede cambiar quien es dueño de la base. Si no lo es, anda igual, más lento.
do $$ begin
  execute format('alter database %I set jit = off', current_database());
exception when insufficient_privilege then raise notice 'No se pudo apagar jit: quien migra no es dueño de la base.';
end $$;
