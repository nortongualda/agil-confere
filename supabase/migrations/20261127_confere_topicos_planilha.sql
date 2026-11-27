-- Ágil Confere · 27/11/2026
-- 1) Ocorrência agrupada por tópico: a lista dos itens fica em "detalhes".
-- 2) Planilha do cliente: resposta por ocorrência, observação por item e registro da importação.
-- 3) Regras de descrição: TXT x catálogo, especificações técnicas e máquinas/equipamentos.

alter table public.confere_ocorrencias add column if not exists detalhes jsonb;
alter table public.confere_ocorrencias add column if not exists resposta_cliente text;
alter table public.confere_analise_itens add column if not exists obs_cliente text;
alter table public.confere_analises add column if not exists retorno_cliente jsonb;

alter table public.confere_documentos drop constraint if exists confere_documentos_tipo_check;
alter table public.confere_documentos add constraint confere_documentos_tipo_check check (tipo in (
  'invoice', 'packing', 'invoice_packing', 'bl', 'txt', 'relatorio', 'diferimento', 'ce', 'outro',
  'txt_nf', 'txt_nf_corrigido', 'duimp', 'espelho_nf', 'flexus', 'planilha_cliente'));

insert into public.confere_regras (codigo,titulo,documento,severidade,base_legal,fases,interna) values
('DSC-01','Descrição do TXT igual à do catálogo','txt','bloqueante','Descrição da mercadoria (DUIMP) e Catálogo de Produtos (Portal Único)',array['pre_registro'],false),
('DSC-02','Especificações técnicas iguais às do catálogo','invoice','bloqueante','RA, art. 557, III',array['pre_alerta','pre_registro'],false),
('DSC-03','Máquinas e equipamentos: marca, modelo, ano de fabricação e número de série na invoice','invoice','bloqueante','RA, art. 557, III',array['pre_alerta','pre_registro'],false)
on conflict (codigo) do update set titulo = excluded.titulo, documento = excluded.documento, base_legal = excluded.base_legal, fases = excluded.fases;
