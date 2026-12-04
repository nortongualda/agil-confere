/* Ágil Confere · Fase 4 · Pós-registro: resolução de matéria-prima.
   Os itens que a planilha de validação do ICMS classifica como insumo (na DUIMP, aplicação "Industrialização")
   precisam constar na resolução que o cliente envia, cada um com o número do item da DUIMP registrada.
   Este módulo lê a resolução (PDF com texto ou Excel), cruza com o extrato da DUIMP, o relatório de itens e a
   planilha de ICMS e monta as linhas do draft da resolução. Roda também no Node (testes). */
(function (raiz) {
  'use strict';
  const C = (typeof module === 'object' && module.exports) ? Object.assign(module.exports, require('./regras.js')) : raiz.Confere;
  const U = C.util, R = C.regras, K = C.catalogo;
  const { normCod, ncmLimpa, fmtNcm, semAc } = U;

  const VERSAO = '1.0 (04/12/2026)';
  const COLUNAS = ['ITEM', 'NCM', 'DESCRIÇÃO DA MATÉRIA PRIMA', 'JUSTIFICATIVA DA UTILIZAÇÃO', 'PRODUTO FINAL', 'NCM PRODUTO FINAL'];
  const REGRAS = {
    'RES-01': ['resolucao', 'bloqueante', 'Item de insumo fora da resolução'],
    'RES-02': ['resolucao', 'bloqueante', 'Item que não é insumo na resolução'],
    'RES-03': ['resolucao', 'bloqueante', 'Número do item diferente do da DUIMP'],
    'RES-04': ['resolucao', 'bloqueante', 'Número de item que não existe na DUIMP'],
    'RES-05': ['resolucao', 'bloqueante', 'Item repetido na resolução'],
    'RES-06': ['resolucao', 'bloqueante', 'NCM da resolução diferente da DUIMP'],
    'RES-07': ['resolucao', 'bloqueante', 'Número da DUIMP no cabeçalho diferente do extrato'],
    'RES-08': ['resolucao', 'alerta', 'Referência do processo no cabeçalho diferente'],
    'RES-09': ['resolucao', 'alerta', 'Resolução fora da sequência do relatório de itens'],
    'RES-10': ['finalidade', 'bloqueante', 'Finalidade divergente entre a DUIMP e a planilha de ICMS'],
    'RES-11': ['finalidade', 'alerta', 'Item da DUIMP sem finalidade na planilha de ICMS'],
    'RES-12': ['documentos', 'alerta', 'Relatório de itens diferente da DUIMP registrada']
  };
  const SEV_ACHADO = { bloqueante: 'erro', alerta: 'alerta', info: 'info' };

  const espacos = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const maiusc = s => semAc(String(s == null ? '' : s)).toUpperCase();
  const numItem = v => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d ? String(Number(d)).padStart(4, '0') : ''; };
  const numDuimp = v => String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  const fmtDuimp = v => { const n = numDuimp(v); return n.length === 15 ? n.slice(0, 14) + '-' + n.slice(14) : n; };

  /* ---------------- finalidade ---------------- */
  // planilha de validação do ICMS: "Estoque Insumos (Componente)", "Estoque Insumos", "Estoque Consumo"...
  function classePlanilha(f) {
    const t = maiusc(f);
    if (!t.trim()) return '';
    if (/\bINSUMO/.test(t) || /MATERIA[\s-]*PRIMA/.test(t)) return 'insumo';
    if (/\bCONSUMO\b/.test(t)) return 'consumo';
    if (/REVENDA|COMERCIALIZ/.test(t)) return 'revenda';
    if (/ATIVO|IMOBILIZ/.test(t)) return 'ativo';
    return 'outra';
  }
  // aplicação da mercadoria na DUIMP: o insumo é registrado como "Industrialização"
  function classeDuimp(a) {
    const t = maiusc(a);
    if (!t.trim()) return '';
    if (/INDUSTRIALIZ/.test(t)) return 'industrializacao';
    if (/CONSUMO/.test(t)) return 'consumo';
    if (/REVENDA|COMERCIALIZ/.test(t)) return 'revenda';
    if (/ATIVO|IMOBILIZ/.test(t)) return 'ativo';
    return 'outra';
  }
  const NOME_CLASSE = { insumo: 'insumo', consumo: 'consumo', revenda: 'revenda', ativo: 'ativo fixo', outra: 'outra finalidade', industrializacao: 'Industrialização' };

  /* ---------------- leitura da resolução ---------------- */
  const RE_DUIMP = /\b(\d{2}BR\d{10})\s*-?\s*(\d)\b/i;
  const RE_ITEM = /^(\s*)(\d{1,4})(\s+)(\d{4}\.?\d{2}\.?\d{2})(?=\s|$)/;
  // começo de descrição com o código do item ("2150184130 - PLACA ..."): marca o início de uma linha da tabela
  const RE_PREFIXO = /^[A-Z0-9][A-Z0-9./-]{4,}\s+-\s+\S/i;
  const temDigito = s => /\d/.test(s);
  function trechos(l) { const out = []; const re = /\S+(?: \S+)*/g; let m; while ((m = re.exec(l))) out.push({ i: m.index, t: m[0] }); return out; }
  function cabecalho(texto, r) {
    const md = RE_DUIMP.exec(texto);
    if (md) r.duimp = md[1].toUpperCase() + md[2];
    const mr = /SEFAZ\s*:?\s*([^\n]*)/i.exec(texto);
    if (mr && espacos(mr[1])) r.refProcesso = espacos(mr[1]);
  }

  // PDF com texto, lido com a disposição da página (Confere.leitor textoLayout): uma página por bloco, separadas por linha vazia
  function lerResolucaoTexto(texto) {
    const r = { tipo: 'resolucao', origem: 'pdf', duimp: null, refProcesso: null, itens: [], avisos: [] };
    const L = String(texto || '').split(/\r?\n/);
    const ini = L.findIndex(l => /\bITEM\b/.test(maiusc(l)) && /\bNCM\b/.test(maiusc(l)));
    cabecalho(L.slice(0, ini > 0 ? ini : 40).join('\n'), r);
    const paginas = []; let cur = [];
    L.forEach(l => { if (!l.trim()) { if (cur.length) paginas.push(cur); cur = []; } else cur.push(l); });
    if (cur.length) paginas.push(cur);
    let desc0 = null;
    paginas.forEach(P => {
      const cab = P.findIndex(l => /\bITEM\b/.test(maiusc(l)) && /\bNCM\b/.test(maiusc(l)) && /DESCRI/.test(maiusc(l)));
      const T = P.map(trechos);
      const its = [];
      P.forEach((l, k) => { if (k <= cab) return; const m = RE_ITEM.exec(l); if (m) its.push({ k, item: numItem(m[2]), ncm: ncmLimpa(m[4]), fim: m[0].length }); });
      if (!its.length) return;
      // coluna da descrição: começo do trecho logo depois da NCM, nas linhas de item
      const ps = its.map(x => { const t = T[x.k].find(s => s.i >= x.fim); return t ? t.i : null; }).filter(v => v != null).sort((a, b) => a - b);
      if (ps.length) desc0 = ps[Math.floor(ps.length / 2)];
      if (desc0 == null) { r.avisos.push('Não consegui localizar a coluna da descrição na resolução.'); return; }
      const ncmFim = Math.max(...its.map(x => x.fim));
      const descDe = k => { if (k <= cab) return null; const s = T[k].find(x => Math.abs(x.i - desc0) <= 3 && x.i >= ncmFim - 1); return s ? s.t : null; };
      const D = P.map((l, k) => descDe(k));
      // cada linha de texto da descrição vai para o item da mesma linha da tabela: o meio entre dois itens,
      // ou a linha em que começa a descrição seguinte com o código do item
      const inicio = its.map((x, j) => {
        if (j === 0) return cab + 1;
        const a = its[j - 1].k;
        for (let k = a + 1; k <= x.k; k++) if (D[k] && RE_PREFIXO.test(D[k]) && temDigito(D[k].split(/\s+-\s+/)[0])) return k;
        return Math.floor((a + x.k) / 2) + 1;
      });
      its.forEach((x, j) => {
        const de = inicio[j], ate = j + 1 < its.length ? inicio[j + 1] - 1 : P.length - 1;
        const partes = [];
        for (let k = de; k <= ate; k++) if (D[k]) partes.push(D[k]);
        r.itens.push({ item: x.item, ncm: x.ncm, descricao: espacos(partes.join(' ')) });
      });
    });
    if (!r.itens.length) r.avisos.push('Nenhum item encontrado na resolução (procuro linhas com o número do item e a NCM).');
    return r;
  }

  // Excel (o draft devolvido preenchido ou a planilha do cliente)
  function lerResolucaoPlanilha(abas) {
    for (const a of abas || []) {
      const linhas = a.linhas || [];
      for (let h = 0; h < Math.min(linhas.length, 60); h++) {
        const row = (linhas[h] || []).map(v => maiusc(v).trim());
        const ci = row.findIndex(v => v === 'ITEM'), cn = row.findIndex(v => v === 'NCM'), cd = row.findIndex(v => /^DESCRI/.test(v));
        if (ci < 0 || cn < 0 || cd < 0) continue;
        const r = { tipo: 'resolucao', origem: 'planilha', aba: a.nome, duimp: null, refProcesso: null, itens: [], avisos: [] };
        cabecalho(linhas.slice(0, h).map(l => (l || []).map(v => v == null ? '' : String(v)).join('  ')).join('\n'), r);
        for (let k = h + 1; k < linhas.length; k++) {
          const l = linhas[k] || [];
          const it = numItem(l[ci]), ncm = ncmLimpa(l[cn]);
          if (!it || !/^\d{1,4}$/.test(String(l[ci] == null ? '' : l[ci]).trim().replace(/\.0+$/, ''))) continue;
          r.itens.push({ item: it, ncm, descricao: espacos(l[cd]) });
        }
        if (!r.itens.length) r.avisos.push('A planilha da resolução não tem linhas de item.');
        return r;
      }
    }
    return null;
  }

  /* ---------------- comparação de descrição ---------------- */
  const VAZIAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'PARA', 'COM', 'EM', 'POR', 'NO', 'NA', 'AO', 'OU', 'REF', 'SMD', 'PTH']);
  const fichas = s => new Set(maiusc(s).split(/[^A-Z0-9]+/).filter(w => w.length >= 2 && !VAZIAS.has(w)));
  function semelhanca(a, b) {
    const A = fichas(a), B = fichas(b);
    if (!A.size || !B.size) return 0;
    let n = 0; A.forEach(w => { if (B.has(w)) n++; });
    return n / Math.min(A.size, B.size);
  }
  const contemCodigo = (texto, cod) => {
    const c = String(cod || '').trim();
    if (!c || !temDigito(c)) return false;
    return new RegExp('(^|[^A-Z0-9])' + c.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^A-Z0-9])').test(maiusc(texto));
  };

  /* ---------------- itens da DUIMP ---------------- */
  // base: extrato da DUIMP (documento oficial) e relatório de itens (código interno e descrição completa, na sequência enviada ao cliente)
  function itensDuimp(duimp, relatorio, catalogo) {
    const porItem = new Map();
    const ordemRel = [];
    ((relatorio && relatorio.itens) || []).forEach((x, k) => {
      const n = numItem(x.item);
      if (!n) return;
      if (!porItem.has(n)) { porItem.set(n, { item: n }); ordemRel.push(n); }
      const o = porItem.get(n);
      o.rel = { codigo: espacos(x.codigo), ncm: ncmLimpa(x.ncm), descricao: espacos(x.descricao), finalidade: espacos(x.finalidade), adicao: x.adicao, linha: x.linha, ordem: k };
    });
    ((duimp && duimp.itens) || []).forEach(x => {
      const n = numItem(x.seq);
      if (!n) return;
      if (!porItem.has(n)) porItem.set(n, { item: n });
      const ehCodigo = c => c && !/\s/.test(c) && temDigito(c);
      let cod = ehCodigo(x.codigo) ? x.codigo : null;
      if (!cod && x.produto && catalogo && catalogo.produtos) {
        const p = catalogo.produtos.find(q => String(q.codigo) === String(x.produto) && (!x.produtoVersao || String(q.versao) === String(x.produtoVersao))) || catalogo.produtos.find(q => String(q.codigo) === String(x.produto));
        if (p && (p.codigosInterno || []).length) cod = p.codigosInterno[0];
      }
      porItem.get(n).ext = { codigo: cod, produto: x.produto || null, ncm: ncmLimpa(x.ncm), aplicacao: espacos(x.aplicacao), descricao: espacos(x.detalhamento || x.descricao) };
    });
    const extOrdem = [...porItem.keys()].filter(n => !ordemRel.includes(n)).sort();
    return [...ordemRel, ...extOrdem].map((n, ordem) => {
      const o = porItem.get(n), rel = o.rel || {}, ext = o.ext || {};
      return { item: n, ordem, noRelatorio: !!o.rel, noExtrato: !!o.ext, codigo: rel.codigo || ext.codigo || '', ncm: ext.ncm || rel.ncm || '', aplicacao: ext.aplicacao || rel.finalidade || '', descricao: rel.descricao || ext.descricao || '', rel: o.rel || null, ext: o.ext || null };
    });
  }

  /* ---------------- conferência ---------------- */
  // e = { duimp, relatorio, diferimento, resolucao, catalogo, processo: { refCliente }, regras: { desligadas: [], severidades: {} } }
  function conferir(e) {
    const regras = e.regras || {}, desl = new Set(regras.desligadas || []), sevs = regras.severidades || {};
    const achados = [];
    let nId = 0;
    const add = (regra, o) => {
      if (desl.has(regra)) return;
      const [grupo, sevPadrao, titulo] = REGRAS[regra];
      achados.push(Object.assign({ id: 'r' + (++nId), regra, grupo, titulo, sev: SEV_ACHADO[sevs[regra] || sevPadrao] || 'alerta', item: '', campo: titulo, msg: '', encontrado: null, esperado: null }, o));
    };
    const itens = itensDuimp(e.duimp, e.relatorio, e.catalogo);
    const porNum = new Map(itens.map(i => [i.item, i]));

    // relatório de itens x extrato da DUIMP
    if (e.duimp && e.relatorio) {
      itens.forEach(i => {
        if (!i.noExtrato) return add('RES-12', { item: i.item, campo: 'Item', msg: `Item ${i.item} está no relatório de itens, mas não existe na DUIMP registrada (${fmtDuimp(e.duimp.numero)}).`, encontrado: 'no relatório', esperado: 'não existe na DUIMP' });
        if (!i.noRelatorio) return add('RES-12', { item: i.item, campo: 'Item', msg: `Item ${i.item} da DUIMP não está no relatório de itens.`, encontrado: 'ausente no relatório', esperado: 'item da DUIMP' });
        if (i.rel.ncm && i.ext.ncm && i.rel.ncm !== i.ext.ncm) add('RES-12', { item: i.item, campo: 'NCM', msg: `Item ${i.item}: NCM ${fmtNcm(i.rel.ncm)} no relatório de itens e ${fmtNcm(i.ext.ncm)} na DUIMP.`, encontrado: fmtNcm(i.rel.ncm), esperado: fmtNcm(i.ext.ncm) });
        if (i.rel.codigo && i.ext.codigo && normCod(i.rel.codigo) !== normCod(i.ext.codigo)) add('RES-12', { item: i.item, campo: 'Código', msg: `Item ${i.item}: código ${i.rel.codigo} no relatório de itens e ${i.ext.codigo} na DUIMP.`, encontrado: i.rel.codigo, esperado: i.ext.codigo });
      });
    }

    // finalidade: planilha de ICMS (por código interno) x aplicação na DUIMP
    const fin = new Map();
    ((e.diferimento && e.diferimento.itens) || []).forEach(x => { const k = normCod(x.codigo); if (k && !fin.has(k)) fin.set(k, x); });
    itens.forEach(i => {
      const d = i.codigo ? fin.get(normCod(i.codigo)) : null;
      i.finalidade = d ? espacos(d.finalidade) : '';
      const fp = d ? classePlanilha(d.finalidade) : '', fd = classeDuimp(i.aplicacao);
      i.classePlanilha = fp; i.classeDuimp = fd;
      if (!d) {
        i.situacao = fd === 'industrializacao' ? 'sem_finalidade' : fd ? 'nao_insumo' : 'sem_finalidade';
        add('RES-11', { item: i.item, campo: 'Finalidade', msg: `Item ${i.item}${i.codigo ? ' (' + i.codigo + ')' : ''} não está na planilha de validação do ICMS${fd ? `; na DUIMP a aplicação é ${i.aplicacao}` : ''}.${fd === 'industrializacao' ? ' Entra no draft por segurança.' : ''}`, encontrado: 'sem linha na planilha', esperado: i.codigo || '' });
      } else if (!fd) i.situacao = fp === 'insumo' ? 'insumo' : 'nao_insumo';
      else if ((fp === 'insumo') === (fd === 'industrializacao')) i.situacao = fp === 'insumo' ? 'insumo' : 'nao_insumo';
      else {
        i.situacao = 'divergente';
        add('RES-10', { item: i.item, campo: 'Finalidade', msg: `Item ${i.item}${i.codigo ? ' (' + i.codigo + ')' : ''}: na planilha de ICMS a finalidade é "${i.finalidade}" e na DUIMP a aplicação é ${i.aplicacao}. Insumo é registrado como Industrialização. Entra no draft para não ficar de fora; confirme com o cliente.`, encontrado: `planilha: ${i.finalidade}`, esperado: `DUIMP: ${i.aplicacao}` });
      }
      i.noDraft = i.situacao === 'insumo' || i.situacao === 'divergente' || (i.situacao === 'sem_finalidade' && fd !== 'consumo' && fd !== 'revenda' && fd !== 'ativo');
    });

    // resolução
    const res = e.resolucao;
    if (res) {
      if (e.duimp && e.duimp.numero) {
        if (!res.duimp) add('RES-07', { campo: 'Cabeçalho', msg: `Não encontrei o número da DUIMP no cabeçalho da resolução. Deve constar ${fmtDuimp(e.duimp.numero)}.`, encontrado: 'não encontrado', esperado: fmtDuimp(e.duimp.numero) });
        else if (numDuimp(res.duimp) !== numDuimp(e.duimp.numero)) add('RES-07', { campo: 'Cabeçalho', msg: `O cabeçalho da resolução traz a DUIMP ${fmtDuimp(res.duimp)}, mas a DUIMP registrada é ${fmtDuimp(e.duimp.numero)}.`, encontrado: fmtDuimp(res.duimp), esperado: fmtDuimp(e.duimp.numero) });
      }
      const ref = e.processo && e.processo.refCliente;
      if (ref && res.refProcesso && U.alnum(res.refProcesso).indexOf(U.alnum(ref)) < 0 && U.alnum(ref).indexOf(U.alnum(res.refProcesso)) < 0) add('RES-08', { campo: 'Cabeçalho', msg: `O cabeçalho da resolução traz a referência ${res.refProcesso}, e o processo é ${ref}.`, encontrado: res.refProcesso, esperado: ref });

      const vistos = new Map();
      res.itens.forEach(l => { if (!vistos.has(l.item)) vistos.set(l.item, []); vistos.get(l.item).push(l); });
      vistos.forEach((ls, n) => { if (ls.length > 1) add('RES-05', { item: n, campo: 'Item', msg: `O item ${n} aparece ${ls.length} vezes na resolução.`, encontrado: ls.length + ' linhas', esperado: '1 linha' }); });

      const comCodigo = itens.filter(i => i.codigo && temDigito(i.codigo));
      res.itens.forEach(l => {
        const D = porNum.get(l.item);
        // quem é, pelo conteúdo da linha: código na descrição ou descrição parecida
        const pelosCodigos = comCodigo.filter(i => contemCodigo(l.descricao, i.codigo));
        const parecido = () => {
          let melhor = null, s = 0;
          itens.forEach(i => { const v = semelhanca(l.descricao, i.descricao) + (i.ncm === l.ncm ? 0.05 : 0); if (v > s) { s = v; melhor = i; } });
          return s >= 0.75 ? melhor : null;
        };
        const sugestao = cands => cands.length ? ` Pelo conteúdo, a linha corresponde ao item ${cands.map(i => i.item).join(' ou ')} da DUIMP.` : '';
        if (!D) {
          const c = pelosCodigos.length ? pelosCodigos : [parecido()].filter(Boolean);
          return add('RES-04', { item: l.item, campo: 'Item', msg: `A resolução traz o item ${l.item}, que não existe na DUIMP.${sugestao(c)}`, encontrado: l.item, esperado: c.length ? c.map(i => i.item).join(' ou ') : 'item da DUIMP' });
        }
        l.duimpItem = D.item;
        const simD = semelhanca(l.descricao, D.descricao);
        const temD = contemCodigo(l.descricao, D.codigo);
        let outro = null;
        if (!temD && simD < 0.5) {
          const c = pelosCodigos.filter(i => i.item !== D.item);
          if (c.length) outro = c;
          else { const p = parecido(); if (p && p.item !== D.item && semelhanca(l.descricao, p.descricao) - simD >= 0.25) outro = [p]; }
        }
        if (outro) {
          l.corresponde = outro.map(i => i.item);
          add('RES-03', { item: l.item, campo: 'Número do item', msg: `O item ${l.item} da resolução não corresponde ao item ${l.item} da DUIMP (${D.codigo || fmtNcm(D.ncm)}).${sugestao(outro)}`, encontrado: `${l.item}: ${(l.descricao || '').slice(0, 70)}`, esperado: outro.map(i => i.item).join(' ou ') });
          if (l.ncm && !outro.some(i => i.ncm === l.ncm)) add('RES-06', { item: l.item, campo: 'NCM', msg: `Item ${l.item} da resolução com NCM ${fmtNcm(l.ncm)}, diferente da DUIMP.`, encontrado: fmtNcm(l.ncm), esperado: outro.map(i => fmtNcm(i.ncm)).join(' ou ') });
          return;
        }
        if (l.ncm && D.ncm && l.ncm !== D.ncm) add('RES-06', { item: l.item, campo: 'NCM', msg: `Item ${l.item}: NCM ${fmtNcm(l.ncm)} na resolução e ${fmtNcm(D.ncm)} na DUIMP.`, encontrado: fmtNcm(l.ncm), esperado: fmtNcm(D.ncm) });
        if (D.situacao === 'nao_insumo') add('RES-02', { item: l.item, campo: 'Finalidade', msg: `O item ${l.item}${D.codigo ? ' (' + D.codigo + ')' : ''} está na resolução, mas não é insumo: ${D.finalidade ? 'na planilha de ICMS é "' + D.finalidade + '"' : ''}${D.finalidade && D.aplicacao ? ' e ' : ''}${D.aplicacao ? 'na DUIMP a aplicação é ' + D.aplicacao : ''}. Retirar da resolução.`, encontrado: 'na resolução', esperado: 'fora da resolução' });
      });
      itens.forEach(i => {
        i.naResolucao = vistos.has(i.item);
        if (i.situacao === 'insumo' && !i.naResolucao) add('RES-01', { item: i.item, campo: 'Item', msg: `O item ${i.item}${i.codigo ? ' (' + i.codigo + ')' : ''}, NCM ${fmtNcm(i.ncm)}, é insumo e não está na resolução.`, encontrado: 'ausente', esperado: 'na resolução' });
      });
      // sequência: a mesma do relatório de itens (a do draft)
      if (e.relatorio && e.relatorio.itens && e.relatorio.itens.length) {
        const pos = new Map(itens.filter(i => i.noRelatorio).map(i => [i.item, i.ordem]));
        let ant = null;
        for (const l of res.itens) {
          const p = pos.get(l.item);
          if (p == null) continue;
          if (ant && p < ant.p) { add('RES-09', { item: l.item, campo: 'Sequência', msg: `A resolução não segue a sequência do relatório de itens: o item ${l.item} vem depois do ${ant.item}. A numeração é o que a SEFAZ exige; a sequência ajuda a conferência.`, encontrado: `${ant.item} → ${l.item}`, esperado: 'sequência do relatório de itens' }); break; }
          ant = { p, item: l.item };
        }
      }
    }

    const draft = itens.filter(i => i.noDraft).map(i => ({ item: i.item, ncm: i.ncm, descricao: i.descricao }));
    const conta = s => achados.filter(a => a.sev === s).length;
    const resumo = {
      erros: conta('erro'), alertas: conta('alerta'), infos: conta('info'),
      itensDuimp: itens.length, insumos: itens.filter(i => i.situacao === 'insumo').length, naoInsumos: itens.filter(i => i.situacao === 'nao_insumo').length,
      divergentes: itens.filter(i => i.situacao === 'divergente').length, semFinalidade: itens.filter(i => i.situacao === 'sem_finalidade').length,
      noDraft: draft.length, itensResolucao: res ? res.itens.length : null,
      faltando: achados.filter(a => a.regra === 'RES-01').length, indevidos: achados.filter(a => a.regra === 'RES-02').length,
      numeracao: achados.filter(a => a.regra === 'RES-03' || a.regra === 'RES-04').length
    };
    return {
      versao: VERSAO, itens, draft, achados, resumo,
      duimp: e.duimp ? { numero: e.duimp.numero, versao: e.duimp.versao, dataRegistro: e.duimp.dataRegistro || null, itens: (e.duimp.itens || []).length } : null,
      relatorio: e.relatorio ? { itens: (e.relatorio.itens || []).length, refCliente: (e.relatorio.cab || {}).refCliente || null } : null,
      diferimento: e.diferimento ? { codigos: (e.diferimento.itens || []).length } : null,
      resolucao: res ? { itens: res.itens.length, duimp: res.duimp, refProcesso: res.refProcesso, origem: res.origem, linhas: res.itens } : null
    };
  }

  C.resolucao = { VERSAO, COLUNAS, REGRAS, lerResolucaoTexto, lerResolucaoPlanilha, itensDuimp, conferir, classePlanilha, classeDuimp, NOME_CLASSE, numItem, fmtDuimp, numDuimp, semelhanca, contemCodigo };
})(typeof self !== 'undefined' ? self : this);
