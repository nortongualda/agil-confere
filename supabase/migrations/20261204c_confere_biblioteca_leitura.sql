-- Confiabilidade da leitura de documentos.
-- Biblioteca de leitura: documentos reais (invoice e packing list) com os valores certos, conferidos
-- por um master. A cada versão nova do leitor o Confere relê todos e compara com esses valores.
-- Leituras com falha: quando a conferência da leitura aponta muitos pontos, ou o analista corrige
-- valores de um PDF com texto, ou reporta o erro, o Confere guarda o arquivo e avisa o master.
-- Os arquivos ficam no bucket confere (biblioteca/... e falhas/...), que não é público.

create table if not exists public.confere_biblioteca (
  id uuid primary key default gen_random_uuid(),
  importador_id uuid references public.confere_importadores (id) on delete cascade,
  arquivo_nome text not null,
  storage_path text not null,
  arquivo_hash text not null,
  tamanho bigint,
  tipo text not null check (tipo in ('invoice', 'packing', 'invoice_packing')),
  origem text not null default 'pdf' check (origem in ('pdf', 'planilha')),
  esperado jsonb not null,
  nota text,
  processo_ref text,
  ativo boolean not null default true,
  ultimo_teste jsonb,
  ultimo_teste_em timestamptz,
  ultimo_teste_versao text,
  teste_anterior jsonb,
  criado_por text not null default public.confere_email(),
  criado_em timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz not null default now(),
  unique (importador_id, arquivo_hash)
);
alter table public.confere_biblioteca enable row level security;
revoke all on table public.confere_biblioteca from anon;
drop policy if exists confere_biblioteca_leitura on public.confere_biblioteca;
drop policy if exists confere_biblioteca_insercao on public.confere_biblioteca;
drop policy if exists confere_biblioteca_alteracao on public.confere_biblioteca;
drop policy if exists confere_biblioteca_exclusao on public.confere_biblioteca;
create policy confere_biblioteca_leitura on public.confere_biblioteca for select to authenticated using (public.confere_usuario());
create policy confere_biblioteca_insercao on public.confere_biblioteca for insert to authenticated with check (public.confere_master());
create policy confere_biblioteca_alteracao on public.confere_biblioteca for update to authenticated using (public.confere_master()) with check (public.confere_master());
create policy confere_biblioteca_exclusao on public.confere_biblioteca for delete to authenticated using (public.confere_master());

create table if not exists public.confere_falhas_leitura (
  id uuid primary key default gen_random_uuid(),
  importador_id uuid references public.confere_importadores (id) on delete cascade,
  processo_id uuid references public.confere_processos (id) on delete set null,
  processo_ref text,
  fase text,
  arquivo_nome text not null,
  storage_path text not null,
  arquivo_hash text not null,
  tamanho bigint,
  origem text,
  motivo text not null check (motivo in ('automatico', 'reportado')),
  relato text,
  pontos integer not null default 0,
  pontos_lista jsonb not null default '[]'::jsonb,
  correcoes jsonb not null default '[]'::jsonb,
  conferido jsonb,
  versao_leitor text,
  situacao text not null default 'aberta' check (situacao in ('aberta', 'na_biblioteca', 'descartada')),
  biblioteca_id uuid references public.confere_biblioteca (id) on delete set null,
  nota text,
  tratado_por text,
  tratado_em timestamptz,
  criado_por text not null default public.confere_email(),
  criado_em timestamptz not null default now()
);
create index if not exists confere_falhas_leitura_sit on public.confere_falhas_leitura (situacao, criado_em desc);
create index if not exists confere_falhas_leitura_hash on public.confere_falhas_leitura (arquivo_hash);
alter table public.confere_falhas_leitura enable row level security;
revoke all on table public.confere_falhas_leitura from anon;
drop policy if exists confere_falhas_leitura_leitura on public.confere_falhas_leitura;
drop policy if exists confere_falhas_leitura_insercao on public.confere_falhas_leitura;
drop policy if exists confere_falhas_leitura_alteracao on public.confere_falhas_leitura;
drop policy if exists confere_falhas_leitura_exclusao on public.confere_falhas_leitura;
create policy confere_falhas_leitura_leitura on public.confere_falhas_leitura for select to authenticated using (public.confere_usuario());
create policy confere_falhas_leitura_insercao on public.confere_falhas_leitura for insert to authenticated with check (public.confere_usuario());
create policy confere_falhas_leitura_alteracao on public.confere_falhas_leitura for update to authenticated using (public.confere_usuario()) with check (public.confere_usuario());
create policy confere_falhas_leitura_exclusao on public.confere_falhas_leitura for delete to authenticated using (public.confere_master());
