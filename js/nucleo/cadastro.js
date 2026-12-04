/* Ágil Confere · itens não publicados no Catálogo de Produtos.
   Junta o que as análises do processo já leram (TXT, invoice, planilha de diferimento) para cada item
   cujo código interno não existe no catálogo e sugere o cadastro no modelo de planilha do Sigra.
   Roda também no Node (testes). */
(function (raiz) {
  'use strict';
  const C = (typeof module === 'object' && module.exports) ? Object.assign(module.exports, require('./regras.js')) : raiz.Confere;
  const U = C.util, K = C.catalogo, R = C.regras;
  const { normCod, semAc, ncmLimpa, fmtNcm } = U;

  const MAX_DENOMINACAO = 120;
  const COLUNAS_ITENS = ['Identificadores', 'Cód. Registro', 'Denominação', 'Descrição', 'NCM', 'Modalidade Siscomex', 'Data de Referência (Retroativo)', 'Operadores'];
  const COLUNAS_OPERADORES = ['ID', 'Nome', 'Cidade', 'Estado', 'País', 'CNPJ'];
  const MODALIDADE = 'IMPORTACAO';
  // nome do país como o Sigra usa (tabela de países do Siscomex, sem acento); conferir na primeira vez
  const PAIS_SIGRA = {
    '160': 'China, Republica Popular', '161': 'Formosa (Taiwan)', '351': 'Hong Kong', '249': 'Estados Unidos', '023': 'Alemanha',
    '399': 'Japao', '190': 'Coreia (do Sul), Republica da', '361': 'India', '386': 'Italia', '275': 'Franca', '245': 'Espanha',
    '628': 'Reino Unido', '493': 'Mexico', '858': 'Vietna', '105': 'Brasil', '767': 'Suica'
  };
  const FONTE = { txt: 'TXT', dif: 'planilha de diferimento', invExtra: 'invoice da Fase Extra', invF2: 'invoice da Fase 2', invF1: 'invoice da Fase 1' };

  const espacos = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const temAcento = s => /[À-ÿ]/.test(String(s || ''));
  // letras trocadas pela exportação de algum sistema ("medicAo", "tensAo", "ELeTRICA"): não serve de texto-modelo
  const letrasTrocadas = s => /[a-zà-ÿ]{2,}[AEIOU][a-zà-ÿ]|[A-Z]{2,}[aeiouc][A-Z]{2}/.test(String(s || ''));
  const titulo = s => espacos(s).toLowerCase().replace(/(^|[\s,(/-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());

  function paisSigra(v) {
    if (!v) return '';
    const c = U.paisCodigo(v);
    return (c && PAIS_SIGRA[c]) || titulo(semAc(String(v)));
  }

  // português, inglês ou sem como saber (texto curto, só siglas e números)
  const PT = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'PARA', 'COM', 'EM', 'SEM', 'POR', 'NO', 'NA', 'NOS', 'NAS', 'AO', 'UM', 'UMA', 'TIPO', 'PARTE', 'PARTES', 'ACO', 'PLASTICO', 'ELETRICO', 'ELETRICA', 'ELETRONICO', 'TENSAO', 'CORRENTE', 'MONTAGEM', 'MEDIDOR', 'APLICACAO', 'FABRICADO', 'UTILIZADO', 'DESTINADO']);
  const EN = new Set(['OF', 'FOR', 'WITH', 'AND', 'THE', 'IN', 'TO', 'ON', 'BY', 'FROM', 'MAIN', 'BOARD', 'RELAY', 'CABLE', 'SCREW', 'STEEL', 'COVER', 'ASSEMBLY', 'HOUSING', 'SWITCH', 'NEGATIVE', 'POSITIVE', 'METER', 'PLASTIC', 'POWER', 'SUPPLY', 'WIRE', 'SPRING', 'NUT', 'WASHER', 'BRACKET']);
  function idioma(t) {
    if (!espacos(t)) return '';
    const tok = semAc(String(t)).toUpperCase().split(/[^A-Z]+/).filter(w => w.length >= 2);
    const pt = tok.filter(w => PT.has(w)).length, en = tok.filter(w => EN.has(w)).length;
    if (temAcento(t) && pt >= en) return 'pt';
    if (pt > en) return 'pt';
    if (en > pt) return 'en';
    return '';
  }

  // tira só o código do item no começo do texto ("1234567890 - CAPACITOR ..."); no meio ou no fim ele fica
  function semPrefixo(texto, codigo) {
    const t = espacos(texto);
    if (!codigo) return t;
    const re = new RegExp('^\\s*' + String(codigo).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[-–:]\\s*', 'i');
    return t.replace(re, '').trim();
  }
  // o TXT perdeu os acentos na exportação ("TENS O" no lugar de "TENSÃO") e o outro texto é o mesmo com acento
  const semAcentoPerdido = s => espacos(String(s || '').replace(/[^\x00-\x7F]/g, ' ')).toUpperCase();
  const simples = s => espacos(String(s || '').replace(/�/g, ' ')).toUpperCase();
  function mesmoTexto(a, b, codigo) {
    if (!espacos(a) || !espacos(b)) return false;
    if (codigo) { a = R.semCodigoItem(a, [codigo]); b = R.semCodigoItem(b, [codigo]); }
    if (simples(a) === semAcentoPerdido(b) || simples(b) === semAcentoPerdido(a)) return true;
    return R.compararTexto(a, b, false).nivel !== 'diferente';
  }
  const acentoPerdido = (txt, outros) => /�/.test(txt || '') || outros.some(o => temAcento(o) && simples(txt) === semAcentoPerdido(o) && simples(txt) !== simples(o));

  // denominação: o começo da descrição, até a primeira vírgula (ou a segunda, se a primeira parte for curta), no máximo 120 caracteres
  function denominacao(texto, prefixo) {
    const t = espacos(texto).replace(/[.;,\s]+$/, '');
    const cabe = MAX_DENOMINACAO - (prefixo || '').length;
    const partes = t.split(/(?<=[,;])\s+/);
    let d = '';
    for (const p of partes) {
      const prox = d ? d + ' ' + p : p;
      if (d.replace(/[,;]$/, '').length >= 25 || prox.replace(/[,;]$/, '').length > cabe) break;
      d = prox;
    }
    d = d.replace(/[,;\s]+$/, '');
    if (!d || d.length > cabe) {
      d = t.slice(0, cabe);
      if (t.length > cabe) { const k = d.lastIndexOf(' '); if (k > cabe * 0.6) d = d.slice(0, k); }
      d = d.replace(/[,;:\-–\s]+$/, '');
    }
    return (prefixo || '') + d;
  }

  // o catálogo do importador põe o código no começo da descrição ("1234567890 - ...")?
  function usaPrefixo(cat) {
    if (!cat || !cat.produtos || !cat.produtos.length) return true;
    let n = 0, com = 0;
    cat.produtos.forEach(p => { const ci = (p.codigosInterno || [])[0]; if (!ci) return; n++; if (new RegExp('^\\s*' + ci.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[-–]').test(p.descricao || '')) com++; });
    return !n || com / n >= 0.5;
  }

  const chaveNome = nome => 'nome:' + semAc(String(nome || '')).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(CO|LTD|LIMITED|COMPANY|CORP|CORPORATION|INC|INDUSTRIAL|INDUSTRY|TECHNOLOGY|TECH|ELECTRONIC|ELECTRONICS|ELECTRIC|TRADING|GROUP|THE)\b/g, ' ').replace(/\s+/g, '').trim();
  const chaveTotvs = c => 'totvs:' + String(c).trim().replace(/^0+(?=\d)/, '');
  function chavesFabricante(f) {
    const l = [];
    if (f && f.nome && chaveNome(f.nome) !== 'nome:') l.push(chaveNome(f.nome));
    ((f && f.totvs) || []).filter(Boolean).forEach(c => l.push(chaveTotvs(c)));
    return l;
  }
  // operadores do Sigra que casam com o fabricante (pelo nome visto na invoice ou pelo código do TOTVS)
  function operadoresDoFabricante(f, opsSigra) {
    const ch = new Set(chavesFabricante(f));
    if (!ch.size) return [];
    return (opsSigra || []).filter(o => (o.chaves || []).some(k => ch.has(k)) || (o.nome && ch.has(chaveNome(o.nome))));
  }
  const listaIds = s => [...new Set(String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean))];

  /* analises: última análise de cada fase, cada uma { fase, numero, itens }
     devolve { itens: [...], desativados: [...] } */
  function montar(analises, cat, opsSigra) {
    const prefixo = usaPrefixo(cat);
    const porCod = new Map(), desativados = new Map();
    const ordem = ['pre_registro', 'invoice_catalogo', 'pre_alerta'];
    const ultimas = ordem.map(fz => (analises || []).find(a => a.fase === fz)).filter(Boolean);
    ultimas.forEach(a => (a.itens || []).forEach(i => {
      const cod = espacos(i.codigo || i.ref);
      const k = normCod(cod);
      if (!k) return;
      const q = cat ? K.consultarCatalogo(cat, cod) : { status: 'nao_encontrado' };
      if (q.status === 'desativado') { if (!desativados.has(k)) desativados.set(k, { codigo: cod, produtos: q.inativos.map(p => p.codigo) }); return; }
      if (q.status !== 'nao_encontrado') return;
      if (!porCod.has(k)) porCod.set(k, { codigo: cod, chave: k, fontes: {}, analises: [] });
      const o = porCod.get(k);
      o.analises.push({ fase: a.fase, numero: a.numero });
      const inv = i.invoice;
      if (a.fase === 'pre_registro') {
        if (i.txt && !o.fontes.txt) o.fontes.txt = { descricao: i.txt.descricao, ncm: (i.txt.ncms || [])[0], totvs: (i.txt.fabricantes || []).filter(Boolean), origem: (i.txt.origens || [])[0] };
        if (i.diferimento && !o.fontes.dif) o.fontes.dif = { descricao: i.diferimento.descricao, ncm: (i.diferimento.ncms || [])[0] };
        if (inv && !o.fontes.invF2) o.fontes.invF2 = { descricao: inv.descricao, ncm: (inv.ncms || [])[0], fabricante: inv.fabricante, pais: inv.fabPais };
      } else if (a.fase === 'invoice_catalogo') {
        if (inv && !o.fontes.invExtra) o.fontes.invExtra = { descricao: inv.descricao, ncm: inv.ncm || (inv.ncms || [])[0], fabricante: inv.fabricante, pais: inv.fabPais };
      } else if (a.fase === 'pre_alerta') {
        if (inv && !o.fontes.invF1) o.fontes.invF1 = { descricao: inv.descricao, ncm: (inv.ncms || [])[0], fabricante: inv.fabricante, pais: inv.fabPais };
        if (i.diferimento && !o.fontes.dif) o.fontes.dif = { descricao: i.diferimento.descricao, ncm: (i.diferimento.ncms || [])[0] };
      }
    }));
    const itens = [...porCod.values()].map(o => sugerir(o, prefixo, opsSigra));
    return { itens, desativados: [...desativados.values()], prefixo };
  }

  function sugerir(o, prefixo, opsSigra) {
    const F = o.fontes, avisos = [];
    const txt = F.txt && espacos(semPrefixo(F.txt.descricao, o.codigo));
    // textos em português com acento, na ordem de preferência
    const alternativas = ['invExtra', 'invF2', 'dif', 'invF1'].filter(f => F[f] && espacos(F[f].descricao)).map(f => ({ fonte: f, texto: espacos(semPrefixo(F[f].descricao, o.codigo)) }));
    const pt = alternativas.filter(a => idioma(a.texto) === 'pt' && !letrasTrocadas(a.texto));
    let escolha = null;
    const perdido = txt ? acentoPerdido(txt, alternativas.map(a => a.texto)) : false;
    if (txt) {
      // o catálogo precisa ficar igual ao TXT da DUIMP; se a invoice diz o mesmo com acentos, fica a da invoice
      const igual = pt.find(a => temAcento(a.texto) && mesmoTexto(txt, a.texto, o.codigo));
      if (igual) escolha = igual;
      else if (!perdido) {
        escolha = { fonte: 'txt', texto: txt };
        // a planilha de diferimento costuma trazer um resumo; o aviso é só quando a invoice diz outra coisa
        const dif = pt.find(a => a.fonte !== 'dif' && !mesmoTexto(txt, a.texto, o.codigo));
        if (dif) avisos.push({ tipo: 'descricao', texto: `A descrição do TXT é diferente da ${FONTE[dif.fonte]}. Foi usada a do TXT, porque a DUIMP é comparada com o catálogo.` });
      } else {
        escolha = pt[0] || { fonte: 'txt', texto: txt };
        avisos.push({ tipo: 'descricao', texto: pt[0] ? `O TXT perdeu acentos; foi usada a descrição da ${FONTE[pt[0].fonte]}. Confira se é o mesmo texto do TXT.` : 'O TXT perdeu acentos e não há outro documento em português: corrigir os acentos na descrição.' });
      }
    } else escolha = pt[0] || alternativas[0] || null;
    const texto = escolha ? escolha.texto : '';
    const lingua = idioma(texto);
    if (texto && lingua === 'en') avisos.push({ tipo: 'idioma', texto: 'Descrição em inglês: escrever em português antes de validar.', bloqueia: true });
    else if (texto && lingua === '') avisos.push({ tipo: 'idioma', texto: 'Não deu para confirmar se a descrição está em português. Confira.' });
    const pre = prefixo ? o.codigo + ' - ' : '';
    const descricao = texto ? pre + texto : '';
    // NCM: o TXT manda (registro da DUIMP); diferença entre documentos vira aviso
    const ncms = ['txt', 'invExtra', 'invF2', 'dif', 'invF1'].filter(f => F[f] && ncmLimpa(F[f].ncm)).map(f => ({ fonte: f, ncm: ncmLimpa(F[f].ncm) }));
    const ncm = ncms.length ? ncms[0].ncm : '';
    const distintas = [...new Set(ncms.map(n => n.ncm))];
    if (distintas.length > 1) avisos.push({ tipo: 'ncm', texto: 'NCM diferente entre documentos: ' + distintas.map(n => fmtNcm(n) + ' (' + ncms.filter(x => x.ncm === n).map(x => FONTE[x.fonte]).join(', ') + ')').join('; ') + '. A decisão da NCM é do cliente.' });
    const fi = F.invExtra || F.invF2 || F.invF1 || {};
    const fabricante = { nome: espacos(fi.fabricante), pais: espacos(fi.pais), totvs: (F.txt && F.txt.totvs) || [] };
    const ops = operadoresDoFabricante(fabricante, opsSigra);
    return {
      codigo: o.codigo, chave: o.chave, analises: o.analises,
      sugestao: { denominacao: texto ? denominacao(texto, pre) : '', descricao, ncm, operadores: ops.map(x => x.sigra_id).join(', '), fabricante: fabricante.nome, fabricantePais: fabricante.pais },
      fabricante, fontes: { descricao: escolha ? FONTE[escolha.fonte] : '', ncm: ncms.length ? FONTE[ncms[0].fonte] : '' },
      descricoes: [...(txt ? [{ fonte: FONTE.txt, texto: txt }] : []), ...alternativas.map(a => ({ fonte: FONTE[a.fonte], texto: a.texto }))],
      avisos
    };
  }

  // o que impede de validar a linha (valores já revisados pelo analista)
  function pendencias(l) {
    const p = [];
    if (!espacos(l.descricao)) p.push('sem descrição');
    if (!espacos(l.denominacao)) p.push('sem denominação');
    else if (espacos(l.denominacao).length > MAX_DENOMINACAO) p.push(`denominação com mais de ${MAX_DENOMINACAO} caracteres`);
    if (!/^\d{8}$/.test(ncmLimpa(l.ncm) || '')) p.push('NCM sem 8 dígitos');
    if (!listaIds(l.operadores).length) p.push('sem operador (ID do fabricante no Sigra)');
    else if (listaIds(l.operadores).some(x => !/^\d+$/.test(x))) p.push('ID de operador com letras (use o ID numérico do Sigra)');
    if (espacos(l.descricao) && idioma(l.descricao.replace(/^\S+\s+-\s+/, '')) === 'en') p.push('descrição em inglês');
    return p;
  }

  // linhas das duas abas do modelo do Sigra
  function linhasPlanilha(itens, opsSigra) {
    const porId = new Map((opsSigra || []).map(o => [String(o.sigra_id), o]));
    const usados = [];
    const linhasItens = itens.map(l => {
      const ids = listaIds(l.operadores);
      ids.forEach(id => { if (!usados.includes(id)) usados.push(id); });
      return [espacos(l.codigo), '', espacos(l.denominacao), espacos(l.descricao), ncmLimpa(l.ncm) || '', MODALIDADE, '', ids.join(', ')];
    });
    const semCadastro = [];
    const linhasOps = usados.map(id => {
      const o = porId.get(id);
      if (!o) semCadastro.push(id);
      return [/^\d+$/.test(id) ? Number(id) : id, o ? espacos(o.nome) : '', o ? espacos(o.cidade) : '', o ? espacos(o.estado) : '', o ? espacos(o.pais) : '', o ? espacos(o.cnpj) : ''];
    });
    // fabricante de item sem operador: entra com nome e país da invoice e o ID em branco, para completar com o ID do Sigra
    const semId = [], vistos = new Set();
    itens.filter(l => !listaIds(l.operadores).length && espacos(l.fabricante)).forEach(l => {
      const k = chaveNome(l.fabricante);
      if (vistos.has(k)) return;
      vistos.add(k);
      semId.push(espacos(l.fabricante));
      linhasOps.push(['', espacos(l.fabricante).toUpperCase(), '', '', paisSigra(l.fabricantePais), '']);
    });
    return { itens: linhasItens, operadores: linhasOps, semCadastro, semId };
  }

  C.cadastro = { montar, sugerir, pendencias, linhasPlanilha, denominacao, idioma, paisSigra, chaveNome, chaveTotvs, chavesFabricante, operadoresDoFabricante, listaIds, usaPrefixo, mesmoTexto, MAX_DENOMINACAO, COLUNAS_ITENS, COLUNAS_OPERADORES, MODALIDADE, PAIS_SIGRA };
})(typeof self !== 'undefined' ? self : this);
