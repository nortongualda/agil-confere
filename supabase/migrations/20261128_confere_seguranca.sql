-- Ágil Confere · reforço de segurança (28/11/2026)
-- 1) Quem não fez login (papel anon) não tem nenhum privilégio nas tabelas do Confere.
--    As regras de acesso (RLS) já bloqueavam; agora o bloqueio vem também das permissões.
-- 2) O gasto mensal da leitura por IA só é consultado pela função do servidor (service_role).

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'confere\_%'
  loop
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end $$;

revoke execute on function public.confere_ia_gasto_mes() from authenticated, anon, public;
grant execute on function public.confere_ia_gasto_mes() to service_role;
