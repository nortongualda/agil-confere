-- Double Check Flexus: o sistema de elaboração da DUIMP está usando o produto e a versão mais nova do catálogo?
alter table public.confere_analises drop constraint if exists confere_analises_fase_check;
alter table public.confere_analises add constraint confere_analises_fase_check
  check (fase = any (array['pre_alerta','invoice_catalogo','pre_registro','flexus','nf_entrada']));
alter table public.confere_documentos drop constraint if exists confere_documentos_tipo_check;
alter table public.confere_documentos add constraint confere_documentos_tipo_check
  check (tipo = any (array['invoice','packing','invoice_packing','bl','txt','relatorio','diferimento','ce','outro','txt_nf','txt_nf_corrigido','duimp','espelho_nf','flexus']));
insert into public.confere_regras (codigo,titulo,documento,severidade,base_legal,fases,interna) values
('FLX-01','Código interno com produto ativo no catálogo','flexus','bloqueante','Catálogo de Produtos (Portal Único)',array['flexus'],true),
('FLX-02','Produto usado no Flexus igual ao produto ativo do catálogo','flexus','bloqueante','Catálogo de Produtos (Portal Único)',array['flexus'],true),
('FLX-03','Versão do produto igual à mais nova do catálogo','flexus','bloqueante','Catálogo de Produtos (Portal Único)',array['flexus'],true),
('FLX-04','NCM do produto e do item iguais à do catálogo','flexus','bloqueante','Classificação fiscal (NCM) do Catálogo de Produtos',array['flexus'],true),
('FLX-05','Um único produto ativo por código interno','flexus','alerta','Catálogo de Produtos (Portal Único)',array['flexus'],true)
on conflict (codigo) do update set titulo = excluded.titulo, documento = excluded.documento, base_legal = excluded.base_legal, fases = excluded.fases, interna = excluded.interna;
