-- Itens não publicados: itens do processo que ainda não estão no Catálogo de Produtos.
-- O Confere monta a planilha de cadastro (modelo do Sigra) com o que já leu nos documentos;
-- o analista revisa, valida e baixa uma planilha por processo para subir no Sigra.

create table if not exists public.confere_cadastro_itens (
  id uuid primary key default gen_random_uuid(),
  processo_id uuid not null references public.confere_processos (id) on delete cascade,
  codigo text not null,
  denominacao text,
  descricao text,
  ncm text,
  operadores text,
  fabricante text,
  fabricante_pais text,
  origem jsonb not null default '{}'::jsonb,
  situacao text not null default 'pendente' check (situacao in ('pendente', 'validado', 'na_planilha', 'cadastrado')),
  validado_por text,
  validado_em timestamptz,
  planilha_por text,
  planilha_em timestamptz,
  cadastrado_em timestamptz,
  criado_por text not null default public.confere_email(),
  criado_em timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz not null default now(),
  unique (processo_id, codigo)
);
create index if not exists confere_cadastro_itens_proc on public.confere_cadastro_itens (processo_id, situacao);
alter table public.confere_cadastro_itens enable row level security;
revoke all on table public.confere_cadastro_itens from anon;
drop policy if exists confere_cadastro_itens_leitura on public.confere_cadastro_itens;
drop policy if exists confere_cadastro_itens_insercao on public.confere_cadastro_itens;
drop policy if exists confere_cadastro_itens_alteracao on public.confere_cadastro_itens;
drop policy if exists confere_cadastro_itens_exclusao on public.confere_cadastro_itens;
create policy confere_cadastro_itens_leitura on public.confere_cadastro_itens for select to authenticated using (public.confere_usuario());
create policy confere_cadastro_itens_insercao on public.confere_cadastro_itens for insert to authenticated with check (public.confere_usuario());
create policy confere_cadastro_itens_alteracao on public.confere_cadastro_itens for update to authenticated using (public.confere_usuario()) with check (public.confere_usuario());
create policy confere_cadastro_itens_exclusao on public.confere_cadastro_itens for delete to authenticated using (public.confere_master());

-- Operadores estrangeiros (fabricantes) como estão no Sigra. O ID é gerado pelo próprio Sigra
-- quando o operador é criado; o Confere guarda para sugerir nas próximas planilhas.
-- "chaves" guarda os nomes já vistos nas invoices e os códigos de fabricante do TOTVS (ex.: "totvs:1721").
create table if not exists public.confere_operadores_sigra (
  id uuid primary key default gen_random_uuid(),
  importador_id uuid not null references public.confere_importadores (id) on delete cascade,
  sigra_id text not null,
  nome text not null,
  cidade text,
  estado text,
  pais text,
  cnpj text,
  chaves text[] not null default '{}',
  criado_por text not null default public.confere_email(),
  criado_em timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz not null default now(),
  unique (importador_id, sigra_id)
);
create index if not exists confere_operadores_sigra_chaves on public.confere_operadores_sigra using gin (chaves);
alter table public.confere_operadores_sigra enable row level security;
revoke all on table public.confere_operadores_sigra from anon;
drop policy if exists confere_operadores_sigra_leitura on public.confere_operadores_sigra;
drop policy if exists confere_operadores_sigra_insercao on public.confere_operadores_sigra;
drop policy if exists confere_operadores_sigra_alteracao on public.confere_operadores_sigra;
drop policy if exists confere_operadores_sigra_exclusao on public.confere_operadores_sigra;
create policy confere_operadores_sigra_leitura on public.confere_operadores_sigra for select to authenticated using (public.confere_usuario());
create policy confere_operadores_sigra_insercao on public.confere_operadores_sigra for insert to authenticated with check (public.confere_usuario());
create policy confere_operadores_sigra_alteracao on public.confere_operadores_sigra for update to authenticated using (public.confere_usuario()) with check (public.confere_usuario());
create policy confere_operadores_sigra_exclusao on public.confere_operadores_sigra for delete to authenticated using (public.confere_master());
