-- Fase 4 · NF de entrada: validador do TXT que o sistema da Ágil gera para o TOTVS da Eletra
alter table public.confere_analises drop constraint if exists confere_analises_fase_check;
alter table public.confere_analises add constraint confere_analises_fase_check
  check (fase = any (array['pre_alerta','pre_registro','nf_entrada']));
alter table public.confere_documentos drop constraint if exists confere_documentos_tipo_check;
alter table public.confere_documentos add constraint confere_documentos_tipo_check
  check (tipo = any (array['invoice','packing','invoice_packing','bl','txt','relatorio','diferimento','ce','outro','txt_nf','txt_nf_corrigido','duimp','espelho_nf']));
