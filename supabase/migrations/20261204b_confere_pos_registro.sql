-- Fase 4 · Pós-registro: conferência da resolução de matéria-prima contra a DUIMP registrada,
-- o relatório de itens e a planilha de validação do ICMS. A NF de entrada passa a ser a Fase 5 (só o nome muda).
alter table public.confere_analises drop constraint if exists confere_analises_fase_check;
alter table public.confere_analises add constraint confere_analises_fase_check
  check (fase = any (array['pre_alerta','invoice_catalogo','pre_registro','flexus','pos_registro','nf_entrada']));
alter table public.confere_documentos drop constraint if exists confere_documentos_tipo_check;
alter table public.confere_documentos add constraint confere_documentos_tipo_check
  check (tipo = any (array['invoice','packing','invoice_packing','bl','txt','relatorio','diferimento','ce','outro','txt_nf','txt_nf_corrigido','duimp','espelho_nf','flexus','planilha_cliente','resolucao']));

-- modelo do cabeçalho da resolução de cada importador (texto e logo como o cliente usa hoje).
-- O conteúdo fica só no banco: o site é público e não leva dados de clientes.
alter table public.confere_importadores add column if not exists modelo_resolucao jsonb;

insert into public.confere_regras (codigo,titulo,documento,severidade,base_legal,fases,interna) values
('RES-01','Item de insumo fora da resolução','resolucao','bloqueante','Exigência da SEFAZ-CE na homologação da NF (insumos com diferimento do ICMS)',array['pos_registro'],true),
('RES-02','Item que não é insumo na resolução','resolucao','bloqueante','Exigência da SEFAZ-CE na homologação da NF (insumos com diferimento do ICMS)',array['pos_registro'],true),
('RES-03','Número do item diferente do da DUIMP','resolucao','bloqueante','Exigência da SEFAZ-CE: item numerado conforme a DUIMP',array['pos_registro'],true),
('RES-04','Número de item que não existe na DUIMP','resolucao','bloqueante','Exigência da SEFAZ-CE: item numerado conforme a DUIMP',array['pos_registro'],true),
('RES-05','Item repetido na resolução','resolucao','bloqueante','Exigência da SEFAZ-CE: item numerado conforme a DUIMP',array['pos_registro'],true),
('RES-06','NCM da resolução diferente da DUIMP','resolucao','bloqueante','DUIMP registrada',array['pos_registro'],true),
('RES-07','Número da DUIMP no cabeçalho diferente do extrato','resolucao','bloqueante','DUIMP registrada',array['pos_registro'],true),
('RES-08','Referência do processo no cabeçalho diferente','resolucao','alerta','Processo',array['pos_registro'],true),
('RES-09','Resolução fora da sequência do relatório de itens','resolucao','alerta','Relatório de itens',array['pos_registro'],true),
('RES-10','Finalidade divergente entre a DUIMP e a planilha de ICMS','resolucao','bloqueante','Aplicação na DUIMP x planilha de validação do ICMS',array['pos_registro'],true),
('RES-11','Item da DUIMP sem finalidade na planilha de ICMS','resolucao','alerta','Planilha de validação do ICMS',array['pos_registro'],true),
('RES-12','Relatório de itens diferente da DUIMP registrada','resolucao','alerta','DUIMP registrada',array['pos_registro'],true)
on conflict (codigo) do nothing;
