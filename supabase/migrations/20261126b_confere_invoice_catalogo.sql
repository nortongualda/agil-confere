-- Fase 2 · Invoice x Catálogo: NCM, descrição e fabricante de cada item da invoice contra o Catálogo de Produtos.
-- Fabricantes: exportações do Portal Único (operadores estrangeiros e vínculos fabricante x produto).
alter table public.confere_analises drop constraint if exists confere_analises_fase_check;
alter table public.confere_analises add constraint confere_analises_fase_check
  check (fase = any (array['pre_alerta','invoice_catalogo','pre_registro','nf_entrada']));

create table if not exists public.confere_fabricantes (
  id uuid primary key default gen_random_uuid(),
  importador_id uuid not null references public.confere_importadores(id) on delete cascade,
  carregado_em timestamptz not null default now(),
  carregado_por text not null default public.confere_email(),
  arquivos jsonb not null default '[]'::jsonb,
  operadores jsonb not null default '[]'::jsonb,
  vinculos jsonb not null default '[]'::jsonb,
  resumo jsonb
);
create index if not exists confere_fabricantes_imp on public.confere_fabricantes (importador_id, carregado_em desc);
alter table public.confere_fabricantes enable row level security;
drop policy if exists confere_fabricantes_leitura on public.confere_fabricantes;
drop policy if exists confere_fabricantes_insercao on public.confere_fabricantes;
drop policy if exists confere_fabricantes_exclusao on public.confere_fabricantes;
create policy confere_fabricantes_leitura on public.confere_fabricantes for select to authenticated using (public.confere_usuario());
create policy confere_fabricantes_insercao on public.confere_fabricantes for insert to authenticated with check (public.confere_usuario());
create policy confere_fabricantes_exclusao on public.confere_fabricantes for delete to authenticated using (public.confere_master());

update public.confere_regras set fases = array['pre_alerta','invoice_catalogo','pre_registro'] where codigo in ('CAT-01','CAT-02','CAT-03');
insert into public.confere_regras (codigo,titulo,documento,severidade,base_legal,fases,interna) values
('ICA-00','Item da invoice com código interno','invoice','bloqueante','Procedimento Operacional Padrão utilizado para Análise de Processos de Importação',array['invoice_catalogo'],false),
('ICA-01','NCM da invoice igual à do catálogo','invoice','bloqueante','Classificação fiscal (NCM) do Catálogo de Produtos',array['invoice_catalogo'],false),
('ICA-02','Descrição da invoice igual à do catálogo','invoice','bloqueante','RA, art. 557, III, e Catálogo de Produtos (Portal Único)',array['invoice_catalogo'],false),
('ICA-03','Fabricante da invoice vinculado ao produto no catálogo','invoice','bloqueante','Catálogo de Produtos (Portal Único): fabricante/produtor vinculado ao produto',array['invoice_catalogo'],false),
('ICA-04','Fabricante vinculado ao produto no catálogo','catalogo','bloqueante','Catálogo de Produtos (Portal Único): fabricante/produtor vinculado ao produto',array['invoice_catalogo'],false)
on conflict (codigo) do update set titulo = excluded.titulo, documento = excluded.documento, base_legal = excluded.base_legal, fases = excluded.fases;

-- descrição do catálogo com caracteres corrompidos (ex.: "ELÃ‰TRICO")
insert into public.confere_regras (codigo,titulo,documento,severidade,base_legal,fases,interna) values
('ICA-05','Descrição do catálogo sem caracteres corrompidos','catalogo','alerta','Catálogo de Produtos (Portal Único)',array['invoice_catalogo'],false)
on conflict (codigo) do update set titulo = excluded.titulo, documento = excluded.documento, base_legal = excluded.base_legal, fases = excluded.fases;
