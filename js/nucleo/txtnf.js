/* Ágil Confere · validador do TXT da NF de entrada (retorno do despachante ao TOTVS).
   Layout: TDN TOTVS "EIC - Layout - Nota Fiscal", item II.4 (registro 1 = capa, registro 2 = itens),
   na variante que o TOTVS da Eletra aceita (arquivo 024C/2026): quantidade com 12 posições
   (os campos seguintes do item andam 1 posição), número e versão da DUIMP no fim da capa e
   percentual de diferimento do ICMS no fim do item. Capa com 399 posições, item com 697.
   Este módulo só lê, confere e monta o arquivo corrigido: não toca em rede nem em tela. */
(function (raiz) {
  'use strict';
  const C = (typeof module === 'object' && module.exports) ? Object.assign(module.exports, require('./base.js')) : raiz.Confere;
  const U = C.util;

  /* ---------------- layout ---------------- */
  // [chave, nome, início, fim, tipo, decimais, opções]   tipos: A alfa, N numérico, D data AAAAMMDD, F fixo
  const CAPA = [
    ['tipo', 'Tipo de registro', 1, 1, 'F', 0, { fixo: '1' }],
    ['empresa', 'Código da empresa', 2, 3, 'F', 0, { fixo: '01' }],
    ['filial', 'Código da filial', 4, 5, 'F', 0, { fixo: '01' }],
    ['nota', 'Número da nota', 6, 14, 'N', 0, { obrig: true }],
    ['f1', 'Filler', 15, 20, 'A'],
    ['aliqICMS', 'Alíquota do ICMS', 21, 27, 'N', 2],
    ['cfop', 'CFOP', 28, 33, 'N', 0, { obrig: true }],
    ['cfp', 'CFP', 34, 38, 'A'],
    ['cnpj', 'CNPJ do emitente', 39, 52, 'N', 0],
    ['codIPI', 'Código do IPI', 53, 55, 'A'],
    ['processo', 'Número do processo', 56, 72, 'A', 0, { obrig: true }],
    ['qtdItens', 'Quantidade de itens', 73, 74, 'N', 0],
    ['dataRef', 'Data de referência', 75, 80, 'A'],
    ['emissao', 'Data de emissão', 81, 88, 'D', 0, { obrig: true }],
    ['entrada', 'Data de entrada', 89, 96, 'D'],
    ['f2', 'Filler', 97, 102, 'A'],
    ['registroDI', 'Data de registro da DI/DUIMP', 103, 110, 'D'],
    ['f3', 'Filler', 111, 112, 'A'],
    ['es', 'Entrada/Saída', 113, 113, 'F', 0, { fixo: 'E' }],
    ['especie', 'Espécie', 114, 116, 'A', 0, { obrig: true, valores: ['NFE', 'NFC', 'NFM', 'NFF', 'NFU'] }],
    ['cancelada', 'Flag cancelada', 117, 117, 'A'],
    ['f4', 'Filler', 118, 118, 'A'],
    ['flagEntrada', 'Flag de entrada', 119, 119, 'F', 0, { fixo: 'I' }],
    ['nDI', 'Número da DI', 120, 129, 'A'],
    ['serie', 'Série', 130, 132, 'A', 0, { obrig: true }],
    ['cst', 'Código da situação tributária', 133, 134, 'A'],
    ['stE', 'Situação tributária E', 135, 139, 'A'],
    ['stF', 'Situação tributária F', 140, 144, 'A'],
    ['uf', 'UF do emitente', 145, 146, 'A'],
    ['via', 'Via de transporte', 147, 147, 'A'],
    ['frete', 'Valor do frete', 148, 162, 'N', 2],
    ['icms', 'Valor do ICMS', 163, 177, 'N', 2],
    ['baseICMS', 'Base do ICMS', 178, 192, 'N', 2],
    ['codImportador', 'Código do importador', 193, 196, 'A'],
    ['codTransp', 'Código do transportador', 197, 216, 'A'],
    ['seguro', 'Valor do seguro', 217, 231, 'N', 2],
    ['ipi', 'Valor do IPI', 232, 246, 'N', 2],
    ['totalMerc', 'Valor total da mercadoria', 247, 261, 'N', 2, { obrig: true }],
    ['totalNota', 'Valor total da nota', 262, 276, 'N', 2, { obrig: true }],
    ['baseIPI', 'Base do IPI', 277, 291, 'N', 2],
    ['f5', 'Filler', 292, 293, 'A'],
    ['codExportador', 'Código do exportador', 294, 297, 'A'],
    ['nomeExportador', 'Nome do exportador', 298, 357, 'A'],
    ['po', 'Número do PO', 358, 374, 'A'],
    ['redICMS', 'Redução da base do ICMS', 375, 380, 'N', 2],
    ['duimp', 'Número da DUIMP', 381, 395, 'A'],
    ['duimpVersao', 'Versão da DUIMP', 396, 399, 'A']
  ];
  // item em posições do TDN; a partir da unidade (66) o arquivo aceito anda +1 por causa da quantidade com 12 posições
  const ITEM_TDN = [
    ['tipo', 'Tipo de registro', 1, 1, 'F', 0, { fixo: '2' }],
    ['empresa', 'Código da empresa', 2, 3, 'F', 0, { fixo: '01' }],
    ['filial', 'Código da filial', 4, 5, 'F', 0, { fixo: '01' }],
    ['nota', 'Número da nota', 6, 14, 'N', 0, { obrig: true }],
    ['lancamento', 'Número do lançamento', 15, 20, 'A'],
    ['ncm', 'NCM', 21, 30, 'A', 0, { obrig: true }],
    ['codigo', 'Código do produto', 31, 50, 'A', 0, { obrig: true }],
    ['tribICMS', 'Código de tributação do ICMS', 51, 51, 'A'],
    ['tribIPI', 'Código de tributação do IPI', 52, 52, 'A'],
    ['nItem', 'Número do item', 53, 54, 'N', 0],
    ['qtd', 'Quantidade', 55, 66, 'N', 4, { obrig: true, real: true }],
    ['unidade', 'Unidade', 66, 68, 'A'],
    ['vIPI', 'Valor do IPI', 69, 83, 'N', 2],
    ['vMerc', 'Valor da mercadoria (valor aduaneiro + II)', 84, 98, 'N', 2, { obrig: true }],
    ['flagEntrada', 'Flag de entrada', 99, 99, 'F', 0, { fixo: 'I' }],
    ['qtdReceb', 'Quantidade do recebimento', 100, 110, 'A'],
    ['descricao', 'Descrição do produto', 111, 260, 'A', 0, { obrig: true }],
    ['va', 'Valor aduaneiro em R$ (campo FOB R$)', 261, 275, 'N', 2, { obrig: true }],
    ['frete', 'Valor do frete em R$', 276, 290, 'N', 2],
    ['seguro', 'Valor do seguro em R$', 291, 305, 'N', 2],
    ['ii', 'Valor do II em R$', 306, 320, 'N', 2],
    ['aIPI', 'Alíquota do IPI', 321, 325, 'N', 2],
    ['despesas', 'Valor das despesas (Siscomex + AFRMM)', 326, 340, 'N', 2],
    ['processo', 'Número do processo', 341, 357, 'A', 0, { obrig: true }],
    ['ex', 'EX da NCM', 358, 360, 'A'],
    ['invoice', 'Número da invoice', 361, 375, 'A'],
    ['icms', 'Valor do ICMS', 376, 390, 'N', 2],
    ['pesoLiq', 'Peso líquido do item', 391, 401, 'N', 4, { obrig: true }],
    ['itemPedido', 'Item do pedido de compra', 402, 405, 'A', 0, { obrig: true }],
    ['aII', 'Alíquota do II', 406, 410, 'N', 2],
    ['pedido', 'Número do pedido', 411, 427, 'A', 0, { obrig: true }],
    ['pli', 'Número da PLI', 428, 437, 'A', 0, { obrig: true }],
    ['serie', 'Série da nota', 438, 440, 'A', 0, { obrig: true }],
    ['baseICMS', 'Base do ICMS', 441, 455, 'N', 2],
    ['precoMoeda', 'Valor unitário na moeda de origem', 456, 470, 'N', 7],
    ['aPIS', 'Alíquota do PIS', 471, 476, 'N', 2],
    ['pisQtd', 'Valor por quantidade do PIS', 477, 485, 'N', 2],
    ['basePIS', 'Base do PIS', 486, 500, 'N', 2],
    ['vPIS', 'Valor do PIS', 501, 515, 'N', 2],
    ['aCOF', 'Alíquota da COFINS', 516, 521, 'N', 2],
    ['cofQtd', 'Valor por quantidade da COFINS', 522, 530, 'N', 2],
    ['baseCOF', 'Base da COFINS', 531, 545, 'N', 2],
    ['vCOF', 'Valor da COFINS', 546, 560, 'N', 2],
    ['adicao', 'Número da adição', 561, 563, 'A'],
    ['seqAdicao', 'Sequência do item na adição', 564, 566, 'A'],
    ['desconto', 'Valor do desconto', 567, 581, 'N', 2],
    ['iof', 'Valor do IOF', 582, 596, 'N', 2],
    ['despAduaneiras', 'Despesas aduaneiras', 597, 611, 'N', 2],
    ['aEspIPI', 'Alíquota específica do IPI', 612, 626, 'N', 4],
    ['qtdIPI', 'Quantidade total para o IPI', 627, 637, 'N', 4],
    ['qtdPIS', 'Quantidade total para o PIS', 638, 648, 'N', 4],
    ['qtdCOF', 'Quantidade total para a COFINS', 649, 659, 'N', 4],
    ['lote', 'Lote', 660, 669, 'A'],
    ['validade', 'Validade do lote', 670, 677, 'A'],
    ['aICMS', 'Alíquota do ICMS do item', 678, 682, 'N', 2],
    ['majCOF', 'Alíquota de majoração da COFINS', 683, 688, 'N', 2]
  ];
  const ITEM = ITEM_TDN.map(([k, n, a, b, t, d, o]) => k === 'qtd' ? [k, n, a, b, t, d, o] : a >= 66 ? [k, n, a + 1, b + 1, t, d, o] : [k, n, a, b, t, d, o]);
  ITEM.push(['pctDiferimento', 'Percentual de diferimento do ICMS', 690, 697, 'N', 4]);
  const TAM = { capa: 399, item: 697 };
  const DEF = { capa: CAPA, item: ITEM };
  const NOME = {};
  [...CAPA, ...ITEM].forEach(f => { NOME[f[0]] = f[1]; });
  const LAYOUT = { capa: CAPA, item: ITEM, tamanho: TAM, referencia: 'TDN TOTVS, EIC - Layout - Nota Fiscal, item II.4 (retorno do despachante), na variante aceita pelo TOTVS da Eletra (arquivo do processo 024C/2026)' };

  /* ---------------- formatos ---------------- */
  function fmtNum(v, tam, dec) {
    if (v == null || !isFinite(v)) return null;
    const s = Math.abs(v).toFixed(dec);
    if (s.length > tam) return null;
    return s.padStart(tam, '0');
  }
  function lerNum(s, dec) {
    const t = String(s || '');
    if (!t.trim()) return { valor: null, vazio: true, ok: true };
    if (dec > 0) {
      const m = /^[ 0-9]*\.\d+$/.exec(t);
      if (!m || /\d +\d/.test(t)) return { valor: null, ok: false };
      const casas = t.length - t.indexOf('.') - 1;
      return { valor: parseFloat(t.replace(/ /g, '') || '0'), ok: casas === dec, casas };
    }
    if (!/^ *\d+$/.test(t)) return { valor: null, ok: false };
    return { valor: parseInt(t, 10), ok: true };
  }
  const dataOk = s => { if (!/^\d{8}$/.test(s)) return false; const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8); const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; };
  const dataISO = s => /^\d{8}$/.test(s || '') ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
  const dataBR = s => { const i = dataISO(s) || s; return /^\d{4}-\d{2}-\d{2}/.test(i || '') ? `${i.slice(8, 10)}/${i.slice(5, 7)}/${i.slice(0, 4)}` : (s || ''); };
  const ascii = s => U.semAc(String(s || '')).replace(/[^\x20-\x7E]/g, ' ');
  const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;
  const brl = v => v == null ? '—' : 'R$ ' + U.fmt(v, 2);
  const n2 = v => v == null ? '—' : U.fmt(v, 2);
  const nq = (v, c) => v == null ? '—' : U.fmtAuto ? U.fmtAuto(v, c == null ? 5 : c) : String(v);
  const soma = (l, k) => r2(l.reduce((s, x) => s + (x.v[k] || 0), 0));
  const somaN = (l, k, c) => { const f = Math.pow(10, c); return Math.round(l.reduce((s, x) => s + (x.v[k] || 0), 0) * f) / f; };

  /* ---------------- leitura ---------------- */
  function lerTxtNF(texto, arquivo) {
    const bruto = String(texto == null ? '' : texto);
    const crlf = (bruto.match(/\r\n/g) || []).length, lf = (bruto.match(/\n/g) || []).length - crlf, cr = (bruto.match(/\r(?!\n)/g) || []).length;
    const r = { tipo: 'txt_nf', arquivo: arquivo || '', fimLinha: crlf && !lf && !cr ? 'CRLF' : lf && !crlf && !cr ? 'LF' : cr && !lf && !crlf ? 'CR' : (crlf || lf || cr) ? 'misto' : 'nenhum', finalComQuebra: /[\r\n]$/.test(bruto), capa: null, itens: [], estranhas: [], linhas: 0 };
    const linhas = bruto.split(/\r\n|\n|\r/);
    while (linhas.length && !linhas[linhas.length - 1].length) linhas.pop();
    r.linhas = linhas.length;
    linhas.forEach((l, i) => {
      const t = l.charAt(0);
      if (t === '1') { const reg = registro(l, 'capa', i + 1); if (!r.capa) r.capa = reg; else r.estranhas.push({ linha: i + 1, motivo: 'segunda capa (registro 1) no mesmo arquivo' }); }
      else if (t === '2') r.itens.push(registro(l, 'item', i + 1));
      else r.estranhas.push({ linha: i + 1, motivo: l.trim() ? `registro "${t}" não existe no layout` : 'linha em branco' });
    });
    r.itens.forEach((x, k) => { x.ordem = k + 1; });
    return r;
  }
  // um registro: lê cada campo e, no item, descobre se a quantidade veio com mais (ou menos) casas e deslocou o resto
  function registro(l, tipo, nLinha) {
    let desloc = 0, qtdCasas = 4;
    if (tipo === 'item') {
      const m = /^[ 0-9]*\.(\d+)/.exec(l.slice(54));
      if (m) { desloc = m[0].length - 12; qtdCasas = m[1].length; }
    }
    const v = {}, raw = {}, prob = [];
    for (const [k, nome, a0, b0, t, dec, o = {}] of DEF[tipo]) {
      const a = k === 'qtd' ? a0 : a0 + (a0 > 55 && tipo === 'item' ? desloc : 0), b = b0 + (tipo === 'item' && a0 >= 55 ? desloc : 0);
      const s = l.substring(a - 1, b);
      raw[k] = s;
      if (s.length < b - a + 1) { prob.push({ campo: k, tipo: 'curto' }); }
      if (t === 'N') {
        const n = lerNum(s, dec);
        v[k] = n.valor;
        if (!n.ok) prob.push({ campo: k, tipo: n.casas != null ? 'casas' : 'numero', casas: n.casas });
        if (o.obrig && (n.vazio || n.valor == null)) prob.push({ campo: k, tipo: 'vazio' });
      } else if (t === 'D') {
        v[k] = s.trim();
        if (s.trim() && !dataOk(s.trim())) prob.push({ campo: k, tipo: 'data' });
        if (o.obrig && !s.trim()) prob.push({ campo: k, tipo: 'vazio' });
      } else {
        v[k] = t === 'A' ? s.replace(/\s+$/, '') : s;
        if (t === 'F' && s !== o.fixo) prob.push({ campo: k, tipo: 'fixo', esperado: o.fixo });
        if (o.obrig && !s.trim()) prob.push({ campo: k, tipo: 'vazio' });
        if (o.valores && s.trim() && !o.valores.includes(s.trim())) prob.push({ campo: k, tipo: 'valor', esperado: o.valores.join(', ') });
      }
    }
    if (tipo === 'item') v.ncmDig = String(v.ncm || '').replace(/\D/g, '');
    const nao = [...l].map((ch, i) => ({ ch, i })).filter(({ ch }) => ch < ' ' || ch > '~');
    return { tipo, linha: nLinha, texto: l, tamanho: l.length, desloc, qtdCasas, v, raw, prob, naoAscii: nao.map(x => ({ pos: x.i + 1, ch: x.ch })) };
  }

  /* ---------------- montagem do arquivo ---------------- */
  // correções: [{ linha, campo, valor }] (valor já na unidade do campo). Tudo o que não é corrigido sai como veio.
  function montarLinha(reg, correcoes) {
    const def = DEF[reg.tipo];
    const corr = new Map((correcoes || []).filter(c => c.linha === reg.linha).map(c => [c.campo, c.valor]));
    let out = '';
    for (const [k, , a, b, t, dec] of def) {
      const tam = b - a + 1;
      let s;
      if (corr.has(k)) {
        const val = corr.get(k);
        if (t === 'N') s = fmtNum(val, tam, dec);
        else s = ascii(val).slice(0, tam).padEnd(tam, ' ');
        if (s == null) throw new Error(`Linha ${reg.linha}: o valor ${val} não cabe no campo ${NOME[k]} (${tam} posições).`);
      } else if (t === 'N' && reg.prob.some(p => p.campo === k && p.tipo === 'casas') && !reg.prob.some(p => p.campo === k && p.tipo === 'curto')) {
        s = fmtNum(reg.v[k] || 0, tam, dec);
      } else s = String(reg.raw[k] || '').slice(0, tam).padEnd(tam, ' ');
      out += s;
    }
    return out;
  }
  function gerarTxtNF(t, correcoes, opcoes) {
    const op = Object.assign({ fimLinha: '\n', quebraFinal: false }, opcoes);
    const regs = [t.capa, ...t.itens].filter(Boolean);
    const linhas = regs.map(r => ascii(montarLinha(r, correcoes)));
    return linhas.join(op.fimLinha) + (op.quebraFinal ? op.fimLinha : '');
  }

  /* ---------------- conferência ---------------- */
  const TOL = { centavo: 0.011, conta: 0.011, rateio: 0.05, peso: 1, pesoItem: 0.00011, qtd: 0.00005 };
  function validarTxtNF(t, ref) {
    ref = ref || {};
    const A = [];
    let seq = 0;
    const add = o => { const a = Object.assign({ id: 'A' + (++seq), sev: 'alerta', doc: 'TXT', corr: null, marcada: false }, o); A.push(a); return a; };
    const capa = t.capa, itens = t.itens;
    const rotItem = x => `item ${x.ordem} (${(x.v.codigo || '').trim() || 'sem código'})`;
    const corrCampo = (reg, campo, valor) => [{ linha: reg.linha, campo, valor }];

    /* 1. layout TOTVS */
    if (!capa) add({ grupo: 'layout', sev: 'erro', campo: 'Capa', msg: 'O arquivo não tem a capa da nota (registro 1 na primeira linha).', encontrado: 'sem registro 1', esperado: 'registro 1 na linha 1' });
    else if (capa.linha !== 1) add({ grupo: 'layout', sev: 'erro', campo: 'Capa', msg: `A capa (registro 1) está na linha ${capa.linha}; o layout pede a capa antes dos itens.`, encontrado: 'linha ' + capa.linha, esperado: 'linha 1' });
    if (!itens.length) add({ grupo: 'layout', sev: 'erro', campo: 'Itens', msg: 'O arquivo não tem itens (registro 2).', encontrado: '0 itens', esperado: 'ao menos 1 item' });
    t.estranhas.forEach(e => add({ grupo: 'layout', sev: 'erro', linha: e.linha, campo: 'Registro', msg: `Linha ${e.linha}: ${e.motivo}. O TOTVS rejeita o registro.`, encontrado: e.motivo, esperado: 'somente registros 1 e 2', corr: null }));
    if (t.fimLinha !== 'LF') add({ grupo: 'layout', sev: t.fimLinha === 'CRLF' ? 'info' : 'alerta', campo: 'Fim de linha', msg: `As linhas terminam com ${t.fimLinha}. O arquivo aceito pelo TOTVS (024C) usa LF; o arquivo corrigido sai com LF.`, encontrado: t.fimLinha, esperado: 'LF', corr: [{ linha: 0, campo: '__fimLinha', valor: 'LF' }], marcada: true, fixa: true });
    [capa, ...itens].filter(Boolean).forEach(reg => {
      const quem = reg.tipo === 'capa' ? 'Capa' : rotItem(reg);
      const tamEsp = TAM[reg.tipo];
      if (reg.tipo === 'item' && reg.desloc !== 0) {
        add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: 'Quantidade', msg: `${quem}: quantidade com ${reg.qtdCasas} casas decimais ("${reg.raw.qtd.trim()}"). O layout pede 4 casas em 12 posições (9999999.9999); a casa a mais empurra todos os campos seguintes ${Math.abs(reg.desloc)} posição(ões) e o TOTVS lê os valores errados.`, encontrado: reg.raw.qtd.trim(), esperado: fmtNum(reg.v.qtd, 12, 4) || '12 posições, 4 casas', corr: corrCampo(reg, 'qtd', reg.v.qtd), marcada: true, fixa: true });
        const f = Math.pow(10, 4);
        if (reg.v.qtd != null && Math.abs(Math.round(reg.v.qtd * f) / f - reg.v.qtd) > 1e-9) add({ grupo: 'layout', sev: 'alerta', linha: reg.linha, item: reg.v.codigo, campo: 'Quantidade', msg: `${quem}: a quantidade ${reg.raw.qtd.trim()} tem a 5ª casa diferente de zero; com 4 casas ela vira ${fmtNum(reg.v.qtd, 12, 4)}. Conferir com a DUIMP.`, encontrado: reg.raw.qtd.trim(), esperado: '4 casas' });
      }
      if (reg.tamanho !== tamEsp + (reg.desloc || 0)) { const longa = reg.tamanho > tamEsp + (reg.desloc || 0); add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: 'Tamanho da linha', msg: `${quem}: linha com ${reg.tamanho} posições; o layout aceito tem ${tamEsp}.${longa ? ' O que passar do fim do layout sai do arquivo corrigido.' : ' Faltam campos no fim da linha: gerar o TXT de novo no sistema (não dá para completar sem o dado).'}`, encontrado: reg.tamanho + ' posições', esperado: tamEsp + ' posições', corr: longa ? [{ linha: reg.linha, campo: '__tamanho', valor: tamEsp }] : null, marcada: longa, fixa: longa }); }
      reg.prob.forEach(p => {
        if (reg.tipo === 'item' && p.campo === 'qtd' && p.tipo === 'casas') return;
        if (p.tipo === 'curto') return;
        const nome = NOME[p.campo], esp = DEF[reg.tipo].find(f => f[0] === p.campo);
        const tam = esp[3] - esp[2] + 1;
        if (p.tipo === 'casas') add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: nome, msg: `${quem}: ${nome} com ${p.casas} casas decimais; o layout pede ${esp[5]} casas com o ponto sempre na mesma posição.`, encontrado: reg.raw[p.campo], esperado: fmtNum(reg.v[p.campo] || 0, tam, esp[5]), corr: corrCampo(reg, p.campo, reg.v[p.campo] || 0), marcada: true, fixa: true });
        else if (p.tipo === 'numero') add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: nome, msg: `${quem}: ${nome} não é um número no formato do layout ("${reg.raw[p.campo]}"). O TOTVS rejeita o registro inteiro.`, encontrado: reg.raw[p.campo], esperado: esp[5] ? `${tam} posições, ${esp[5]} casas` : `${tam} dígitos` });
        else if (p.tipo === 'data') add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: nome, msg: `${quem}: ${nome} inválida ("${reg.raw[p.campo]}"). O layout pede AAAAMMDD; data inválida rejeita o registro.`, encontrado: reg.raw[p.campo], esperado: 'AAAAMMDD' });
        else if (p.tipo === 'fixo') add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: nome, msg: `${quem}: ${nome} deve ser "${p.esperado}" e veio "${reg.raw[p.campo]}".`, encontrado: reg.raw[p.campo], esperado: p.esperado, corr: corrCampo(reg, p.campo, p.esperado), marcada: true });
        else if (p.tipo === 'valor') add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: nome, msg: `${quem}: ${nome} "${reg.raw[p.campo].trim()}" não é aceito (valores do layout: ${p.esperado}).${p.campo === 'especie' ? ' Nota de entrada única é NFE, como no 024C.' : ''}`, encontrado: reg.raw[p.campo], esperado: p.campo === 'especie' ? 'NFE' : p.esperado, corr: p.campo === 'especie' ? corrCampo(reg, 'especie', 'NFE') : null, marcada: false });
        else if (p.tipo === 'vazio') add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: nome, msg: `${quem}: ${nome} é obrigatório no layout e está em branco.`, encontrado: 'em branco', esperado: 'preenchido' });
      });
      if (reg.naoAscii.length) {
        const ex = [...new Set(reg.naoAscii.map(c => c.ch))].join(' ');
        add({ grupo: 'layout', sev: 'erro', linha: reg.linha, item: reg.v.codigo, campo: 'Caracteres', msg: `${quem}: ${reg.naoAscii.length} caractere(s) fora do padrão ASCII (${ex}). O layout pede texto ASCII; acentos e símbolos saem trocados por letras sem acento.`, encontrado: ex, esperado: 'somente ASCII', corr: [{ linha: reg.linha, campo: '__ascii', valor: true }], marcada: true, fixa: true });
      }
    });
    if (!capa || !itens.length) return fechar(A, t, ref);

    /* 2. capa x itens e coerência interna */
    const c = capa.v;
    if (c.qtdItens !== itens.length) {
      if (itens.length > 99) add({ grupo: 'layout', sev: 'info', campo: NOME.qtdItens, msg: `A capa informa ${c.qtdItens} na quantidade de itens; o arquivo tem ${itens.length}. O campo tem 2 posições (até 99 itens) e o TOTVS não grava esse valor; no 024C, com 124 itens, também saiu truncado e foi aceito.`, encontrado: String(c.qtdItens), esperado: String(itens.length) });
      else add({ grupo: 'layout', sev: 'alerta', campo: NOME.qtdItens, msg: `A capa informa ${c.qtdItens} item(ns); o arquivo tem ${itens.length}.`, encontrado: String(c.qtdItens), esperado: String(itens.length), corr: corrCampo(capa, 'qtdItens', itens.length), marcada: true });
    }
    const difCapa = (campo, nomeItem) => {
      const l = itens.filter(x => String(x.v[campo] || '').trim() !== String(c[campo] || '').trim());
      if (l.length) add({ grupo: 'layout', sev: 'erro', campo: NOME[campo], msg: `${l.length} item(ns) com ${nomeItem} diferente da capa ("${String(c[campo] || '').trim()}"), por exemplo ${l.slice(0, 3).map(rotItem).join(', ')}. O layout exige o mesmo valor em todos os registros.`, encontrado: [...new Set(l.map(x => String(x.v[campo] || '').trim()))].join(', '), esperado: String(c[campo] || '').trim(), corr: l.map(x => ({ linha: x.linha, campo, valor: c[campo] })), marcada: true });
    };
    difCapa('nota', 'número da nota'); difCapa('serie', 'série'); difCapa('processo', 'número do processo');
    const seqErr = itens.filter((x, k) => x.v.nItem !== ((k + 1) % 100) && !(k + 1 >= 100 && x.v.nItem === +String(k + 1).slice(0, 2)));
    if (seqErr.length) add({ grupo: 'layout', sev: 'info', campo: NOME.nItem, msg: `${seqErr.length} item(ns) fora da sequência no número do item (o TOTVS não grava este campo).`, encontrado: seqErr.slice(0, 3).map(x => x.v.nItem).join(', '), esperado: 'sequência 01, 02, 03...' });
    itens.forEach(x => {
      if (!/^\d{8}$/.test(x.v.ncmDig) || x.raw.ncm.trim() !== x.v.ncmDig) add({ grupo: 'layout', sev: 'erro', linha: x.linha, item: x.v.codigo, campo: 'NCM', msg: `${rotItem(x)}: NCM "${x.raw.ncm.trim()}" fora do padrão (8 dígitos, sem pontos, alinhada à esquerda).`, encontrado: x.raw.ncm, esperado: '8 dígitos', corr: /^\d{8}$/.test(x.v.ncmDig) ? corrCampo(x, 'ncm', x.v.ncmDig) : null, marcada: true });
      if (c.aliqICMS != null && x.v.aICMS != null && Math.abs(c.aliqICMS - x.v.aICMS) > 0.001) add({ grupo: 'contas', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Alíquota do ICMS', msg: `${rotItem(x)}: alíquota do ICMS ${n2(x.v.aICMS)}% diferente da capa (${n2(c.aliqICMS)}%).`, encontrado: n2(x.v.aICMS) + '%', esperado: n2(c.aliqICMS) + '%' });
      if (x.v.pctDiferimento != null && Math.abs(x.v.pctDiferimento - 100) > 0.0001) add({ grupo: 'contas', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Diferimento do ICMS', msg: `${rotItem(x)}: diferimento de ${U.fmt(x.v.pctDiferimento, 2)}% (diferente de 100%). Confirmar com a planilha de validação do diferimento.`, encontrado: U.fmt(x.v.pctDiferimento, 2) + '%', esperado: '100%' });
    });
    // contas de cada item (tolerância de meio centavo do rateio)
    const conta = (x, campo, esperado, como) => {
      if (esperado == null || x.v[campo] == null) return;
      const e = r2(esperado);
      x.ok = x.ok || {};
      x.ok[campo] = Math.abs(x.v[campo] - e) > TOL.conta ? e : x.v[campo];
      if (Math.abs(x.v[campo] - e) > TOL.conta) add({ grupo: 'contas', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: NOME[campo], msg: `${rotItem(x)}: ${NOME[campo]} ${brl(x.v[campo])} não fecha com a conta ${como} = ${brl(e)}.`, encontrado: brl(x.v[campo]), esperado: brl(e), corr: corrCampo(x, campo, e), marcada: false, conta: true });
    };
    itens.forEach(x => {
      const v0 = x.v, v = new Proxy(v0, { get: (o, k) => (x.ok && k in x.ok) ? x.ok[k] : o[k] });
      conta(x, 'vMerc', (v.va || 0) + (v.ii || 0), 'valor aduaneiro + II');
      if (v.aII != null) conta(x, 'ii', (v.va || 0) * v.aII / 100, `valor aduaneiro × ${n2(v.aII)}%`);
      if (v.aIPI != null) conta(x, 'vIPI', (v.vMerc || 0) * v.aIPI / 100, `(valor aduaneiro + II) × ${n2(v.aIPI)}%`);
      if (v.basePIS != null && v.va != null && Math.abs(v.basePIS - v.va) > TOL.centavo) add({ grupo: 'contas', sev: 'alerta', linha: x.linha, item: v.codigo, campo: NOME.basePIS, msg: `${rotItem(x)}: base do PIS ${brl(v.basePIS)} diferente do valor aduaneiro ${brl(v.va)}.`, encontrado: brl(v.basePIS), esperado: brl(v.va), corr: corrCampo(x, 'basePIS', v.va), conta: true });
      if (v.baseCOF != null && v.va != null && Math.abs(v.baseCOF - v.va) > TOL.centavo) add({ grupo: 'contas', sev: 'alerta', linha: x.linha, item: v.codigo, campo: NOME.baseCOF, msg: `${rotItem(x)}: base da COFINS ${brl(v.baseCOF)} diferente do valor aduaneiro ${brl(v.va)}.`, encontrado: brl(v.baseCOF), esperado: brl(v.va), corr: corrCampo(x, 'baseCOF', v.va), conta: true });
      if (v.aPIS != null) conta(x, 'vPIS', (v.basePIS != null ? v.basePIS : v.va || 0) * v.aPIS / 100, `base × ${n2(v.aPIS)}%`);
      if (v.aCOF != null) conta(x, 'vCOF', (v.baseCOF != null ? v.baseCOF : v.va || 0) * v.aCOF / 100, `base × ${n2(v.aCOF)}%`);
      if (v.aICMS != null && v.aICMS < 100) {
        conta(x, 'baseICMS', ((v.vMerc || 0) + (v.vIPI || 0) + (v.vPIS || 0) + (v.vCOF || 0) + (v.despesas || 0) + (v.despAduaneiras || 0)) / (1 - v.aICMS / 100), `(mercadoria + IPI + PIS + COFINS + despesas) ÷ (1 − ${n2(v.aICMS)}%)`);
        conta(x, 'icms', (v.baseICMS || 0) * v.aICMS / 100, `base × ${n2(v.aICMS)}%`);
      }
    });
    // capa = soma dos itens (no 024C todos os totais da capa batem exatamente com a soma)
    const totCapa = [['frete', 'frete'], ['seguro', 'seguro'], ['icms', 'icms'], ['baseICMS', 'baseICMS'], ['ipi', 'vIPI'], ['totalMerc', 'vMerc'], ['baseIPI', 'vMerc']];
    totCapa.forEach(([kc, ki]) => {
      const s = soma(itens, ki);
      if (c[kc] == null || Math.abs(c[kc] - s) > 0.005) add({ grupo: 'contas', sev: 'erro', capaSoma: true, campo: NOME[kc] + ' (capa)', msg: `Capa: ${NOME[kc]} ${brl(c[kc])} diferente da soma dos itens ${brl(s)}.`, encontrado: brl(c[kc]), esperado: brl(s), corr: corrCampo(capa, kc, s), marcada: true, fixa: true });
    });
    const icmsRecolher = r2(itens.reduce((s, x) => s + (x.v.icms || 0) * (1 - (x.v.pctDiferimento == null ? 100 : x.v.pctDiferimento) / 100), 0));
    const totNota = r2(soma(itens, 'vMerc') + soma(itens, 'vIPI') + soma(itens, 'despesas') + soma(itens, 'despAduaneiras') + soma(itens, 'vPIS') + soma(itens, 'vCOF') + icmsRecolher);
    if (c.totalNota == null || Math.abs(c.totalNota - totNota) > 0.005) add({ grupo: 'contas', sev: 'erro', capaSoma: true, campo: NOME.totalNota + ' (capa)', msg: `Capa: valor total da nota ${brl(c.totalNota)} diferente de mercadoria + IPI + despesas + PIS + COFINS${icmsRecolher ? ' + ICMS não diferido' : ''} = ${brl(totNota)}. Com diferimento de 100% o ICMS não entra no total (como no 024C).`, encontrado: brl(c.totalNota), esperado: brl(totNota), corr: corrCampo(capa, 'totalNota', totNota), marcada: true, fixa: true });

    const T = {
      va: soma(itens, 'va'), ii: soma(itens, 'ii'), vMerc: soma(itens, 'vMerc'), vIPI: soma(itens, 'vIPI'), vPIS: soma(itens, 'vPIS'), vCOF: soma(itens, 'vCOF'),
      icms: soma(itens, 'icms'), baseICMS: soma(itens, 'baseICMS'), despesas: r2(soma(itens, 'despesas') + soma(itens, 'despAduaneiras')), frete: soma(itens, 'frete'), seguro: soma(itens, 'seguro'),
      pesoLiq: somaN(itens, 'pesoLiq', 4), qtd: somaN(itens, 'qtd', 4), totalNota: totNota, icmsRecolher
    };

    /* 3. TXT x DUIMP */
    const du = ref.duimp;
    const pareia = (lista, codFn) => { // casa itens do TXT com outra lista pelo código, na ordem em que aparecem
      const filas = new Map();
      lista.forEach(o => { const k = U.normCod(codFn(o)); if (!filas.has(k)) filas.set(k, []); filas.get(k).push(o); });
      const par = new Map(), sobra = [];
      itens.forEach(x => { const f = filas.get(U.normCod(x.v.codigo)); if (f && f.length) par.set(x, f.shift()); });
      filas.forEach(f => sobra.push(...f));
      return { par, sobra };
    };
    if (du) {
      if (du.numero) {
        const num = String(du.numero).replace(/\W/g, '');
        if (String(c.duimp || '').trim() !== num) add({ grupo: 'duimp', sev: 'erro', campo: NOME.duimp, msg: `Número da DUIMP na capa "${(c.duimp || '').trim() || 'em branco'}" diferente do extrato (${num}).`, encontrado: (c.duimp || '').trim() || 'em branco', esperado: num, corr: corrCampo(capa, 'duimp', num), marcada: true });
        if (du.versao && String(c.duimpVersao || '').trim() !== du.versao) add({ grupo: 'duimp', sev: 'alerta', campo: NOME.duimpVersao, msg: `Versão da DUIMP na capa "${(c.duimpVersao || '').trim() || 'em branco'}" diferente do extrato (${du.versao}).`, encontrado: (c.duimpVersao || '').trim() || 'em branco', esperado: du.versao, corr: corrCampo(capa, 'duimpVersao', du.versao), marcada: true });
      }
      if (du.dataRegistro) {
        const d = du.dataRegistro.replace(/-/g, '');
        if (c.registroDI !== d) add({ grupo: 'duimp', sev: 'alerta', campo: NOME.registroDI, msg: `Data de registro na capa (${dataBR(c.registroDI) || 'em branco'}) diferente do registro da DUIMP (${dataBR(du.dataRegistro)}).`, encontrado: dataBR(c.registroDI) || 'em branco', esperado: dataBR(du.dataRegistro), corr: corrCampo(capa, 'registroDI', d), marcada: true });
      }
      const cmpTot = (nome, txt, dv, tol, sevMaior) => {
        if (dv == null || txt == null) return;
        const d = Math.abs(txt - dv);
        if (d > TOL.centavo && d <= tol) add({ grupo: 'duimp', sev: 'info', campo: nome, msg: `${nome}: TXT ${brl(txt)} x DUIMP ${brl(dv)} (diferença de ${brl(d)}, arredondamento do rateio por item).`, encontrado: brl(txt), esperado: brl(dv) });
        else if (d > tol) add({ grupo: 'duimp', sev: sevMaior || 'alerta', campo: nome, msg: `${nome}: TXT ${brl(txt)} x DUIMP ${brl(dv)} (diferença de ${brl(d)}). Conferir o cálculo antes de enviar ao cliente.`, encontrado: brl(txt), esperado: brl(dv) });
      };
      cmpTot('Frete (soma dos itens)', T.frete, du.frete, TOL.rateio);
      cmpTot('Seguro (soma dos itens)', T.seguro, du.seguro, TOL.rateio);
      cmpTot('Valor aduaneiro / CIF (soma dos itens)', T.va, du.cif, TOL.rateio, 'erro');
      if (du.siscomex != null || du.afrmm != null) cmpTot('Despesas: Siscomex + AFRMM (soma dos itens)', T.despesas, r2((du.siscomex || 0) + (du.afrmm || 0)), TOL.rateio);
      if (du.icmsExon != null || du.icms != null) {
        const icmsDu = r2((du.icmsExon || 0) + (du.icms || 0));
        cmpTot('ICMS (soma dos itens) x ICMS informado na DUIMP', T.icms, icmsDu, TOL.rateio);
      }
      if (du.pesoLiq != null && Math.abs(T.pesoLiq - du.pesoLiq) > TOL.peso) add({ grupo: 'duimp', sev: 'alerta', campo: 'Peso líquido total', msg: `Peso líquido: TXT ${U.fmt(T.pesoLiq, 4)} kg x DUIMP ${U.fmt(du.pesoLiq, 5)} kg.`, encontrado: U.fmt(T.pesoLiq, 4) + ' kg', esperado: U.fmt(du.pesoLiq, 5) + ' kg' });
      if (du.adicoes && du.adicoes.length === itens.length) {
        du.adicoes.forEach((ad, k) => { const x = itens[k]; if (ad.va != null && x.v.va != null && Math.abs(ad.va - x.v.va) > TOL.centavo) add({ grupo: 'duimp', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Valor aduaneiro', msg: `${rotItem(x)}: valor aduaneiro ${brl(x.v.va)} x adição ${ad.numero} da DUIMP ${brl(ad.va)}.`, encontrado: brl(x.v.va), esperado: brl(ad.va) }); });
      }
      if (du.itens && du.itens.length) {
        const { par, sobra } = pareia(du.itens, d => d.codigo);
        itens.forEach(x => {
          const d = par.get(x);
          if (!d) return add({ grupo: 'duimp', sev: 'erro', linha: x.linha, item: x.v.codigo, campo: 'Código do produto', msg: `${rotItem(x)}: código não encontrado nos itens da DUIMP.`, encontrado: x.v.codigo, esperado: 'item da DUIMP' });
          x.duimp = d;
          if (d.ncm && d.ncm !== x.v.ncmDig) add({ grupo: 'duimp', sev: 'erro', linha: x.linha, item: x.v.codigo, campo: 'NCM', msg: `${rotItem(x)}: NCM ${U.fmtNcm(x.v.ncmDig)} no TXT x ${U.fmtNcm(d.ncm)} na DUIMP (item ${d.seq}).`, encontrado: U.fmtNcm(x.v.ncmDig), esperado: U.fmtNcm(d.ncm), corr: corrCampo(x, 'ncm', d.ncm), marcada: true });
          if (d.qtd != null && Math.abs(d.qtd - x.v.qtd) > TOL.qtd) add({ grupo: 'duimp', sev: 'erro', linha: x.linha, item: x.v.codigo, campo: 'Quantidade', msg: `${rotItem(x)}: quantidade ${nq(x.v.qtd)} no TXT x ${nq(d.qtd)} na DUIMP (item ${d.seq}).`, encontrado: nq(x.v.qtd), esperado: nq(d.qtd), corr: corrCampo(x, 'qtd', d.qtd), marcada: true });
          if (d.pesoLiq != null && x.v.pesoLiq != null && Math.abs(Math.round(d.pesoLiq * 1e4) / 1e4 - x.v.pesoLiq) > TOL.pesoItem) add({ grupo: 'duimp', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Peso líquido', msg: `${rotItem(x)}: peso líquido ${U.fmt(x.v.pesoLiq, 4)} kg no TXT x ${U.fmt(d.pesoLiq, 5)} kg na DUIMP (item ${d.seq}).`, encontrado: U.fmt(x.v.pesoLiq, 4) + ' kg', esperado: U.fmt(d.pesoLiq, 5) + ' kg', corr: corrCampo(x, 'pesoLiq', Math.round(d.pesoLiq * 1e4) / 1e4), marcada: true });
          if (d.precoUnit != null && x.v.precoMoeda != null && Math.abs(d.precoUnit - x.v.precoMoeda) > 5e-8) add({ grupo: 'duimp', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Valor unitário na moeda', msg: `${rotItem(x)}: valor unitário ${U.fmt(x.v.precoMoeda, 7)} no TXT x ${U.fmt(d.precoUnit, 7)} ${d.moeda || ''} na DUIMP (item ${d.seq}).`, encontrado: U.fmt(x.v.precoMoeda, 7), esperado: U.fmt(d.precoUnit, 7), corr: corrCampo(x, 'precoMoeda', d.precoUnit), marcada: true });
        });
        sobra.forEach(d => add({ grupo: 'duimp', sev: 'erro', item: d.codigo, campo: 'Item', msg: `Item ${d.seq} da DUIMP (${d.codigo}) não está no TXT.`, encontrado: 'ausente no TXT', esperado: `item ${d.seq} da DUIMP` }));
      }
    }

    /* 4. TXT x invoice */
    const inv = ref.invoice;
    if (inv && inv.itens && inv.itens.length) {
      const cab = inv.cab || {};
      if (cab.numero) {
        const errados = itens.filter(x => U.alnum(x.v.invoice) !== U.alnum(cab.numero));
        if (errados.length) add({ grupo: 'invoice', sev: 'alerta', campo: NOME.invoice, msg: `${errados.length} item(ns) com número da invoice diferente de ${cab.numero} (ex.: "${errados[0].v.invoice.trim() || 'em branco'}").`, encontrado: [...new Set(errados.map(x => x.v.invoice.trim()))].join(', '), esperado: cab.numero, corr: errados.map(x => ({ linha: x.linha, campo: 'invoice', valor: cab.numero })), marcada: false });
      }
      const { par, sobra } = pareia(inv.itens, i => i.codigo || '');
      itens.forEach(x => {
        const i = par.get(x);
        if (!i) return add({ grupo: 'invoice', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Código do produto', msg: `${rotItem(x)}: código não encontrado na invoice.`, encontrado: x.v.codigo, esperado: 'item da invoice' });
        x.invoice = i;
        if (i.qtd != null && Math.abs(i.qtd - x.v.qtd) > TOL.qtd) add({ grupo: 'invoice', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Quantidade', msg: `${rotItem(x)}: quantidade ${nq(x.v.qtd)} no TXT x ${nq(i.qtd)} na invoice.`, encontrado: nq(x.v.qtd), esperado: nq(i.qtd) });
        const casas = i.preco != null ? Math.min(7, (String(i.preco).split('.')[1] || '').length) : 7;
        if (i.preco != null && x.v.precoMoeda != null && Math.abs(i.preco - x.v.precoMoeda) > Math.max(5e-8, 0.5 * Math.pow(10, -casas))) add({ grupo: 'invoice', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'Valor unitário na moeda', msg: `${rotItem(x)}: valor unitário ${U.fmt(x.v.precoMoeda, 7)} no TXT x ${U.fmt(i.preco, Math.max(2, casas))} ${cab.moeda || ''} na invoice.`, encontrado: U.fmt(x.v.precoMoeda, 7), esperado: U.fmt(i.preco, Math.max(2, casas)) });
      });
      sobra.forEach(i => add({ grupo: 'invoice', sev: 'alerta', item: i.codigo, campo: 'Item', msg: `Item da invoice ${i.codigo || ('nº ' + (i.seq || '?'))} não está no TXT.`, encontrado: 'ausente no TXT', esperado: 'item da invoice' }));
      const pInv = inv.itens.reduce((s, i) => s + (i.pesoLiq || 0), 0);
      if (inv.itens.every(i => i.pesoLiq != null) && Math.abs(pInv - T.pesoLiq) > TOL.peso) add({ grupo: 'invoice', sev: 'alerta', campo: 'Peso líquido total', msg: `Peso líquido: TXT ${U.fmt(T.pesoLiq, 4)} kg x invoice ${U.fmt(pInv, 4)} kg (diferença acima de 1 kg).`, encontrado: U.fmt(T.pesoLiq, 4) + ' kg', esperado: U.fmt(pInv, 4) + ' kg' });
      const vTxt = itens.reduce((s, x) => s + (x.v.qtd || 0) * (x.v.precoMoeda || 0), 0), vInv = inv.itens.reduce((s, i) => s + (i.total != null ? i.total : (i.qtd || 0) * (i.preco || 0)), 0);
      const lim = C.regras && C.regras.limValor ? C.regras.limValor(cab.moeda) : 1;
      if (Math.abs(vTxt - vInv) > lim) add({ grupo: 'invoice', sev: 'alerta', campo: 'Valor total na moeda', msg: `Valor na moeda: TXT (quantidade × unitário) ${cab.moeda || ''} ${U.fmt(vTxt, 2)} x invoice ${cab.moeda || ''} ${U.fmt(vInv, 2)} (acima do equivalente a US$ 1,00).`, encontrado: U.fmt(vTxt, 2), esperado: U.fmt(vInv, 2) });
    }

    /* 5. TXT x espelho da NF (o espelho tem de mostrar o que o TXT leva ao TOTVS) */
    const es = ref.espelho;
    if (es) {
      const addE = o => add(Object.assign({ grupo: 'espelho', doc: 'Espelho NF' }, o));
      if (es.nota != null && +es.nota !== c.nota) addE({ sev: 'erro', campo: 'Número da nota', msg: `Espelho com nota ${es.nota}; o TXT traz ${c.nota}.`, encontrado: String(es.nota), esperado: String(c.nota) });
      if (es.cfop && +es.cfop !== c.cfop) addE({ sev: 'erro', campo: 'CFOP', msg: `Espelho com CFOP ${es.cfop}; o TXT traz ${c.cfop}.`, encontrado: es.cfop, esperado: String(c.cfop) });
      if (es.emissao && es.emissao !== dataISO(c.emissao)) addE({ sev: 'alerta', campo: 'Data de emissão', msg: `Espelho com emissão ${dataBR(es.emissao)}; o TXT traz ${dataBR(c.emissao)}.`, encontrado: dataBR(es.emissao), esperado: dataBR(c.emissao) });
      if (es.itens && es.itens.length) {
        if (es.itens.length !== itens.length) addE({ sev: 'erro', campo: 'Itens', msg: `Espelho com ${es.itens.length} item(ns); o TXT tem ${itens.length}.`, encontrado: String(es.itens.length), esperado: String(itens.length) });
        const { par, sobra } = pareia(es.itens, e => e.codigo);
        itens.forEach(x => {
          const e = par.get(x);
          if (!e) return addE({ sev: 'erro', linha: x.linha, item: x.v.codigo, campo: 'Item', msg: `${rotItem(x)}: não aparece no espelho.`, encontrado: 'ausente', esperado: 'item no espelho' });
          x.espelho = e;
          const q = (campo, a, b, tol, f) => { if (a != null && b != null && Math.abs(a - b) > tol) addE({ sev: 'erro', linha: x.linha, item: x.v.codigo, campo, msg: `${rotItem(x)}: ${campo} ${f(a)} no espelho x ${f(b)} no TXT.`, encontrado: f(a), esperado: f(b) }); };
          if (e.ncm && e.ncm !== x.v.ncmDig) addE({ sev: 'erro', linha: x.linha, item: x.v.codigo, campo: 'NCM', msg: `${rotItem(x)}: NCM ${U.fmtNcm(e.ncm)} no espelho x ${U.fmtNcm(x.v.ncmDig)} no TXT.`, encontrado: U.fmtNcm(e.ncm), esperado: U.fmtNcm(x.v.ncmDig) });
          q('Quantidade', e.qtd, x.v.qtd, TOL.qtd, v => nq(v));
          q('Valor total do item', e.vTotal, x.v.vMerc, TOL.centavo, n2);
          q('Valor do IPI', e.vIPI, x.v.vIPI, TOL.centavo, n2);
          q('Alíquota do IPI', e.aIPI, x.v.aIPI, 0.001, n2);
          q('Alíquota do ICMS', e.aICMS, x.v.aICMS, 0.001, n2);
          if (e.vUnit != null && x.v.qtd) q('Valor unitário', e.vUnit, Math.round(x.v.vMerc / x.v.qtd * 1e4) / 1e4, 0.00011, v => U.fmt(v, 4));
        });
        sobra.forEach(e => addE({ sev: 'erro', item: e.codigo, campo: 'Item', msg: `Item ${e.codigo} do espelho não está no TXT.`, encontrado: e.codigo, esperado: 'ausente no espelho' }));
      }
      const t = es.totais || {};
      const tot = (nome, ve, vt, explica) => {
        if (vt == null) return;
        if (ve == null) { if (Math.abs(vt) > TOL.centavo) addE({ sev: 'erro', campo: nome, msg: `Espelho com o campo "${nome}" em branco; o TXT traz ${brl(vt)}.`, encontrado: 'em branco', esperado: brl(vt) }); return; }
        if (Math.abs(ve - vt) > TOL.centavo) addE({ sev: 'erro', campo: nome, msg: `Espelho, campo "${nome}": ${brl(ve)}; o TXT traz ${brl(vt)}.${explica ? ' ' + explica(ve, vt) : ''}`, encontrado: brl(ve), esperado: brl(vt) });
      };
      tot('Base de cálculo do ICMS', t.baseICMS, c.baseICMS);
      tot('Valor do ICMS', t.icms, c.icms, ve => { const um = itens.find(x => Math.abs((x.v.icms || 0) - ve) <= TOL.centavo); return um ? `O valor do espelho é o ICMS de um item só (${um.v.codigo}), não o total.` : `Base ${brl(c.baseICMS)} × ${n2(c.aliqICMS)}% = ${brl(r2((c.baseICMS || 0) * (c.aliqICMS || 0) / 100))}.`; });
      tot('Valor total dos produtos', t.totProdutos, c.totalMerc);
      tot('Valor do frete', t.frete, c.frete);
      tot('Valor do seguro', t.seguro, c.seguro);
      tot('Despesas acessórias', t.despesas, T.despesas);
      tot('Valor do IPI', t.ipi, c.ipi);
      tot('Valor total da nota', t.totalNota, c.totalNota, (ve) => { const comIcms = r2((c.totalNota || 0) + (t.icms || 0)); return Math.abs(comIcms - ve) <= TOL.centavo ? `O espelho somou ${brl(t.icms)} de ICMS ao total; com diferimento de 100% o total da nota é o do TXT.` : ''; });
      const ad = es.adicionais || {};
      tot('CIF', ad.cif, T.va); tot('II', ad.ii, T.ii); tot('PIS', ad.pis, T.vPIS); tot('COFINS', ad.cofins, T.vCOF);
      if (ad.tx != null || ad.afrmm != null) tot('Taxa Siscomex + AFRMM', r2((ad.tx || 0) + (ad.afrmm || 0)), T.despesas);
      if (es.pesoLiq != null && Math.abs(es.pesoLiq - T.pesoLiq) > 0.0051) addE({ sev: Math.abs(es.pesoLiq - T.pesoLiq) > TOL.peso ? 'erro' : 'alerta', campo: 'Peso líquido', msg: `Espelho com peso líquido ${U.fmt(es.pesoLiq, 2)} kg; soma do TXT ${U.fmt(T.pesoLiq, 4)} kg.`, encontrado: U.fmt(es.pesoLiq, 2) + ' kg', esperado: U.fmt(T.pesoLiq, 2) + ' kg' });
      if (es.pesoBruto != null && du && du.pesoBruto != null && Math.abs(es.pesoBruto - du.pesoBruto) > 0.0051) addE({ sev: Math.abs(es.pesoBruto - du.pesoBruto) > TOL.peso ? 'erro' : 'alerta', campo: 'Peso bruto', msg: `Espelho com peso bruto ${U.fmt(es.pesoBruto, 2)} kg; a DUIMP traz ${U.fmt(du.pesoBruto, 2)} kg.`, encontrado: U.fmt(es.pesoBruto, 2) + ' kg', esperado: U.fmt(du.pesoBruto, 2) + ' kg' });
      if (es.di && String(c.duimp || '').trim() && U.alnum(es.di) !== U.alnum(c.duimp)) addE({ sev: 'erro', campo: 'Número da DUIMP', msg: `Espelho com DUIMP ${es.di}; o TXT traz ${String(c.duimp).trim()}.`, encontrado: es.di, esperado: String(c.duimp).trim() });
      if (es.dataRegistro && c.registroDI && es.dataRegistro !== dataISO(c.registroDI)) addE({ sev: 'alerta', campo: 'Data de registro', msg: `Espelho com registro em ${dataBR(es.dataRegistro)}; o TXT traz ${dataBR(c.registroDI)}.`, encontrado: dataBR(es.dataRegistro), esperado: dataBR(c.registroDI) });
    }

    /* 6. catálogo (NCM soberana): só alerta, a NCM do TXT tem de ser a da DUIMP */
    const cat = ref.catalogo;
    if (cat && C.catalogo && C.catalogo.consultarCatalogo) itens.forEach(x => {
      const q = C.catalogo.consultarCatalogo(cat, x.v.codigo);
      if (q && q.produto && q.produto.ncm && U.ncmLimpa(q.produto.ncm) !== x.v.ncmDig) add({ grupo: 'duimp', sev: 'alerta', linha: x.linha, item: x.v.codigo, campo: 'NCM x catálogo', msg: `${rotItem(x)}: NCM ${U.fmtNcm(x.v.ncmDig)} no TXT x ${U.fmtNcm(U.ncmLimpa(q.produto.ncm))} no catálogo vigente (produto ${q.produto.codigo}).`, encontrado: U.fmtNcm(x.v.ncmDig), esperado: U.fmtNcm(U.ncmLimpa(q.produto.ncm)) });
    });

    return fechar(A, t, ref, T);
  }
  function fechar(A, t, ref, T) {
    const ORD = { erro: 0, alerta: 1, info: 2 }, GR = { layout: 0, contas: 1, duimp: 2, invoice: 3, espelho: 4 };
    A.sort((a, b) => (GR[a.grupo] - GR[b.grupo]) || (ORD[a.sev] - ORD[b.sev]) || ((a.linha || 0) - (b.linha || 0)));
    const cont = s => A.filter(a => a.sev === s).length;
    const txtErros = A.filter(a => a.doc === 'TXT' && a.sev === 'erro').length;
    const espelho = A.filter(a => a.doc === 'Espelho NF' && a.sev !== 'info').length;
    return {
      versao: '1.0 (26/11/2026)', layout: LAYOUT.referencia,
      achados: A, totais: T || null,
      resumo: { erros: cont('erro'), alertas: cont('alerta'), infos: cont('info'), txtErros, espelho, corrigiveis: A.filter(a => a.corr).length, itens: t.itens.length, nota: t.capa ? t.capa.v.nota : null, processo: t.capa ? String(t.capa.v.processo || '').trim() : null, fontes: Object.keys(ref).filter(k => ref[k] && k !== 'catalogo') },
      itens: t.itens.map(x => ({ ordem: x.ordem, linha: x.linha, codigo: String(x.v.codigo || '').trim(), ncm: x.v.ncmDig, qtd: x.v.qtd, precoMoeda: x.v.precoMoeda, va: x.v.va, ii: x.v.ii, vMerc: x.v.vMerc, vIPI: x.v.vIPI, vPIS: x.v.vPIS, vCOF: x.v.vCOF, baseICMS: x.v.baseICMS, icms: x.v.icms, pesoLiq: x.v.pesoLiq, pctDiferimento: x.v.pctDiferimento, duimp: x.duimp ? { seq: x.duimp.seq, ncm: x.duimp.ncm, qtd: x.duimp.qtd, pesoLiq: x.duimp.pesoLiq, precoUnit: x.duimp.precoUnit } : null, espelho: x.espelho ? { vTotal: x.espelho.vTotal, vIPI: x.espelho.vIPI } : null }))
    };
  }
  // aplica as correções escolhidas e devolve o texto final, já relido e conferido de novo (layout e contas)
  function corrigirTxtNF(t, achados, idsMarcados) {
    const ids = new Set([...(idsMarcados || achados.filter(a => a.corr && a.marcada).map(a => a.id)), ...achados.filter(a => a.fixa).map(a => a.id)]);
    const esc = achados.filter(a => a.corr && ids.has(a.id));
    const capaLinha = t.capa ? t.capa.linha : 1;
    let corr = esc.flatMap(a => a.corr).filter(c => !String(c.campo).startsWith('__') && !(c.linha === capaLinha && esc.some(a => a.capaSoma && a.corr.includes(c))));
    let texto = gerarTxtNF(t, corr, { fimLinha: '\n', quebraFinal: t.finalComQuebra });
    let relido = lerTxtNF(texto, t.arquivo), conf = validarTxtNF(relido, {});
    // totais da capa sempre iguais à soma dos itens do arquivo final
    for (let volta = 0; volta < 3; volta++) {
      const capaC = conf.achados.filter(a => a.capaSoma && a.corr);
      if (!capaC.length) break;
      texto = gerarTxtNF(relido, capaC.flatMap(a => a.corr), { fimLinha: '\n', quebraFinal: t.finalComQuebra });
      relido = lerTxtNF(texto, t.arquivo); conf = validarTxtNF(relido, {});
    }
    return { texto, aplicadas: esc.map(a => ({ id: a.id, campo: a.campo, item: a.item || null, de: a.encontrado, para: a.esperado, msg: a.msg })), relido, conferencia: conf };
  }
  /* ---------------- leitura do extrato da DUIMP e do espelho (texto com o layout da página) ---------------- */
  const br = s => { if (s == null) return null; const t = String(s).trim().replace(/^R\$\s*/, ''); if (!/^-?[\d.]*\d(,\d+)?$/.test(t)) return null; return parseFloat(t.replace(/\./g, '').replace(',', '.')); };
  const ponto = s => { if (s == null || !/^-?\d+(\.\d+)?$/.test(String(s).trim())) return null; return parseFloat(s); };
  const colunas = l => String(l || '').trim().split(/\s{2,}/).filter(Boolean);
  const linhasDe = t => Array.isArray(t) ? t : String(t || '').split(/\r?\n/);
  function depois(L, i0, re, max) { for (let i = i0; i < Math.min(L.length, i0 + (max || 40)); i++) if (re.test(L[i])) return i; return -1; }
  function proximaComTexto(L, i) { for (let k = i + 1; k < Math.min(L.length, i + 6); k++) if (L[k].trim() && !/^Extrato da DUIMP .*Data, hora/i.test(L[k])) return L[k]; return ''; }
  function lerDuimpTexto(texto) {
    const L = linhasDe(texto), tudo = L.join('\n');
    const d = { tipo: 'duimp', numero: null, versao: null, dataRegistro: null, itens: [], adicoes: [], avisos: [] };
    const m = /Extrato da Duimp\s+(\d{2}BR\d{10})-?(\d)\s*\/\s*Vers[ãa]o\s+(\d{4})/i.exec(tudo);
    if (!m) { d.avisos.push('Não encontrei o número da DUIMP no cabeçalho do extrato.'); return d; }
    d.numero = m[1] + m[2]; d.versao = m[3];
    const reg = /(\d{2}\/\d{2}\/\d{4}),?\s+Declara[çc][ãa]o registrada/i.exec(tudo);
    if (reg) d.dataRegistro = reg[1].split('/').reverse().join('-');
    const ultimoR = re => { const l = L.find(x => re.test(x)); if (!l) return null; const ns = l.match(/R\$\s*([\d.]+,\d+)/g); return ns ? br(ns[ns.length - 1].replace('R$', '')) : null; };
    const apos = re => { const l = L.find(x => re.test(x)); if (!l) return null; const q = l.replace(re, '').match(/-?[\d.]+,\d+/); return q ? br(q[0]) : null; };
    d.vmle = ultimoR(/^\s*VMLE\s*:/i); d.frete = ultimoR(/^\s*FRETE\s*:/i); d.seguro = ultimoR(/^\s*SEGURO\s*:/i);
    d.cif = apos(/^\s*VALOR CIF REAIS\s*:/i); d.siscomex = apos(/^\s*TAXA SISCOMEX\s*:/i); d.afrmm = apos(/^\s*VALOR AFRMM\s*:\s*(R\$)?/i);
    d.icms = apos(/^\s*\$ICMS\$/i); d.icmsExon = apos(/^\s*\$ICMSEXON\$/i);
    const tx = /TAXA CAMBIAL\s*:\s*([\d.,]+)/i.exec(tudo); d.taxaCambio = tx ? br(tx[1]) : null;
    L.forEach((l, i) => { const a = /^\s*ADICAO\s*:\s*(\d+)/i.exec(l); if (a) { const j = depois(L, i + 1, /VALOR ADUANEIRO\s*:/i, 8); d.adicoes.push({ numero: a[1], va: j >= 0 ? br((/VALOR ADUANEIRO\s*:\s*([\d.,]+)/i.exec(L[j]) || [])[1]) : null }); } });
    const ip = L.findIndex(l => /Peso Bruto \(kg\)/i.test(l) && /Peso L[ií]quido \(kg\)/i.test(l));
    if (ip >= 0) { const ns = proximaComTexto(L, ip).match(/[\d.]+,\d+/g) || []; if (ns.length >= 2) { d.pesoBruto = br(ns[ns.length - 2]); d.pesoLiq = br(ns[ns.length - 1]); } }
    // itens: cada bloco começa em "Extrato da Duimp ... : Item 00001"
    const inicios = []; L.forEach((l, i) => { const k = /Extrato da Duimp .*:\s*Item\s+(\d+)/i.exec(l); if (k) inicios.push([i, +k[1]]); });
    inicios.forEach(([i0, seq], k) => {
      const B = L.slice(i0, k + 1 < inicios.length ? inicios[k + 1][0] : L.length);
      const it = { seq, codigo: null, ncm: null, qtd: null, qtdEst: null, pesoLiq: null, moeda: null, precoUnit: null, total: null };
      const ic = B.findIndex(l => /C[óo]digo do produto\s*:/i.test(l));
      if (ic >= 0) { const v = proximaComTexto(B, ic).trim().split(/\s+-\s+/); it.codigo = v.length >= 2 ? v[1].trim() : null; it.descricao = v.slice(2).join(' - ').replace(/\s{2,}\d+\s*$/, '').trim(); }
      // código do produto no catálogo (o número antes do primeiro " - ") e a versão, no fim da linha
      if (ic >= 0) { const lp = proximaComTexto(B, ic).trim(); const mp = /^(\d+)\s+-\s+/.exec(lp); it.produto = mp ? mp[1] : null; const mv = /\s{2,}(\d+)\s*$/.exec(lp); it.produtoVersao = mv ? mv[1] : null; }
      // aplicação da mercadoria (Industrialização, Consumo, Revenda...) e detalhamento do produto
      const iap = B.findIndex(l => /Aplica[çc][ãa]o\s*:/i.test(l));
      if (iap >= 0) it.aplicacao = colunas(proximaComTexto(B, iap))[0] || null;
      const idt = B.findIndex(l => /Detalhamento do Produto\s*:/i.test(l));
      if (idt >= 0) {
        const fim = B.findIndex((l, j) => j > idt && /Descri[çc][ãa]o complementar da mercadoria\s*:|^\s*N[úu]mero de s[ée]rie|^\s*Tributos\s*$/i.test(l));
        it.detalhamento = B.slice(idt + 1, fim > idt ? fim : idt + 12).filter(l => l.trim() && !/^Extrato da DUIMP .*Data, hora/i.test(l) && !/^\s*\d+\s*\/\s*\d+\s*$/.test(l)).map(l => l.trim()).join(' ').trim() || null;
      }
      const inc = B.findIndex(l => /^\s*NCM\s*:/i.test(l));
      if (inc >= 0) { const v = /(\d{4})\.?(\d{2})\.?(\d{2})/.exec(proximaComTexto(B, inc)); if (v) it.ncm = v[1] + v[2] + v[3]; }
      const iu = B.findIndex(l => /Unidade estat[íi]stica\s*:/i.test(l));
      if (iu >= 0) { const c = colunas(proximaComTexto(B, iu)); it.unidadeEst = c[0] || null; it.qtdEst = br(c[c.length - 1]); }
      const iw = B.findIndex(l => /Peso l[íi]quido \(kg\)\s*:/i.test(l));
      if (iw >= 0) { const c = colunas(proximaComTexto(B, iw)); if (c.length >= 2) { it.pesoLiq = br(c[0]); it.qtd = br(c[c.length - 1]); } }
      const im = B.findIndex(l => /Moeda negociada\s*:/i.test(l));
      if (im >= 0) { const c = colunas(proximaComTexto(B, im)); if (c.length >= 2) { it.moeda = c[0]; it.precoUnit = br(c[c.length - 1]); } }
      const iv = B.findIndex(l => /Valor total na condi[çc][ãa]o de venda\s*:/i.test(l));
      if (iv >= 0) it.total = br(colunas(proximaComTexto(B, iv))[0]);
      if (!it.codigo || it.qtd == null) d.avisos.push(`Item ${seq} da DUIMP: não consegui ler ${!it.codigo ? 'o código' : 'a quantidade'}.`);
      d.itens.push(it);
    });
    if (!d.itens.length) d.avisos.push('Nenhum item encontrado no extrato da DUIMP.');
    return d;
  }
  // caixas do espelho: rótulos numa linha, valores na linha de baixo; cada número vai para a caixa onde começa
  function caixas(rotulos, linhaRot, linhaVal) {
    const pos = rotulos.map(r => ({ r, i: linhaRot.indexOf(r) })).filter(x => x.i >= 0).sort((a, b) => a.i - b.i);
    const out = {};
    const re = /\S+(?: \S+)*/g; let m;
    while ((m = re.exec(linhaVal))) {
      const ini = m.index, fim = ini + m[0].length;
      let cx = null;
      for (let k = 0; k < pos.length; k++) { const prox = k + 1 < pos.length ? pos[k + 1].i : Infinity; if (fim > pos[k].i && ini < prox - 1) { cx = pos[k].r; } }
      if (!cx) { for (let k = pos.length - 1; k >= 0; k--) if (ini >= pos[k].i - 2) { cx = pos[k].r; break; } }
      if (cx && out[cx] == null) out[cx] = m[0];
    }
    return out;
  }
  function lerEspelhoTexto(texto) {
    const L = linhasDe(texto), tudo = L.join('\n');
    const e = { tipo: 'espelho_nf', nota: null, itens: [], totais: {}, adicionais: {}, avisos: [] };
    if (!/Espelho de Nota Fiscal/i.test(tudo)) { e.avisos.push('Não reconheci o título "Espelho de Nota Fiscal".'); return e; }
    const iT = L.findIndex(l => /Espelho de Nota Fiscal/i.test(l));
    const nn = /Espelho de Nota Fiscal\s+(\d{3,9})\b/i.exec(L[iT]) || L.slice(Math.max(0, iT - 3), iT + 4).map(l => /\b(\d{6,9})\s*$/.exec(l)).find(Boolean);
    if (nn) e.nota = +nn[1];
    const iN = L.findIndex(l => /Natureza da Opera/i.test(l) && /CFOP/.test(l));
    if (iN >= 0) { const c = /\b([1-7]\d{3})\b/.exec(L.slice(iN + 1, iN + 4).join(' ')); if (c) e.cfop = c[1]; }
    const dt = /Dt Emiss[ãa]o[\s\S]{0,400}?(\d{2})\/(\d{2})\/(\d{2,4})/i.exec(tudo);
    if (dt) e.emissao = `${dt[3].length === 2 ? '20' + dt[3] : dt[3]}-${dt[2]}-${dt[1]}`;
    const reItem = /^\s*(\S+)\s+(.*?)\s+(\d{8})\s+(\d{3})?\s*([A-Z]{1,3})\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*$/;
    const iP = L.findIndex(l => /Cod\. Produto/i.test(l)), iC = L.findIndex(l => /CALCULO DOS IMPOSTOS/i.test(l));
    L.slice(iP + 1, iC > iP ? iC : L.length).forEach(l => { const m = reItem.exec(l); if (m) e.itens.push({ codigo: m[1], descricao: m[2], ncm: m[3], st: m[4] || null, unidade: m[5], qtd: ponto(m[6]), vUnit: ponto(m[7]), vTotal: ponto(m[8]), aICMS: ponto(m[9]), aIPI: ponto(m[10]), vIPI: ponto(m[11]) }); });
    if (!e.itens.length) e.avisos.push('Não encontrei os itens do espelho.');
    const bloco = (rots, chaves) => {
      const i = L.findIndex(l => rots.filter(r => l.includes(r)).length >= 2);
      if (i < 0) return;
      const v = caixas(rots, L[i], L[i + 1] && /\d/.test(L[i + 1]) ? L[i + 1] : (L[i + 2] || ''));
      rots.forEach((r, k) => { if (chaves[k]) e.totais[chaves[k]] = v[r] != null ? br(v[r]) : null; });
    };
    bloco(['Base de calculo ICMS', 'Valor ICMS', 'BCalc ICMS Subst', 'VL ICMS Subst', 'Vl Tot Produtos'], ['baseICMS', 'icms', null, null, 'totProdutos']);
    bloco(['Valor Frete', 'Valor Seguro', 'Desp Assessorias', 'Vl IPI', 'Vl Total Nota'], ['frete', 'seguro', 'despesas', 'ipi', 'totalNota']);
    const iV = L.findIndex(l => /Peso L[ií]quido/i.test(l) && /Peso Bruto/i.test(l));
    if (iV >= 0) {
      const lv = L[iV + 1] && /\d/.test(L[iV + 1]) ? L[iV + 1] : (L[iV + 2] || '');
      const ns = lv.match(/[\d.]+,\d+/g) || [];
      if (ns.length >= 2) { e.pesoLiq = br(ns[ns.length - 2]); e.pesoBruto = br(ns[ns.length - 1]); }
      const vol = /^\s*([\d.,]+)\s+([A-Z]+)/.exec(lv); if (vol) e.volumes = { qtd: ponto(vol[1]) != null ? ponto(vol[1]) : br(vol[1]), especie: vol[2] };
    }
    const di = /Nr\.?\s*DI\s+(\S+)/i.exec(tudo); if (di) e.di = di[1];
    const dr = /Data Registro\s+(\d{2})\/(\d{2})\/(\d{4})/i.exec(tudo); if (dr) e.dataRegistro = `${dr[3]}-${dr[2]}-${dr[1]}`;
    const nr = /N\/REF:\s*(\S+)/i.exec(tudo); if (nr) e.nRef = nr[1];
    const ad = (k, re) => { const l = L.find(x => re.test(x)); if (l) { const q = re.exec(l); e.adicionais[k] = br(q[1]); } };
    ad('cif', /^\s*CIF\s+([\d.]+,\d+)/); ad('ii', /^\s*II\s+([\d.]+,\d+)/); ad('pis', /^\s*PIS\s+([\d.]+,\d+)/); ad('cofins', /^\s*Cofins\s+([\d.]+,\d+)/i); ad('tx', /^\s*Tx\s+([\d.]+,\d+)/); ad('afrmm', /^\s*AFRMM\s+([\d.]+,\d+)/i);
    return e;
  }

  function nomeCorrigido(nome) { const b = String(nome || 'arquivo.txt').replace(/\.txt$/i, ''); return b.replace(/_CORRIGIDO.*$/i, '') + '_CORRIGIDO.txt'; }

  C.txtnf = { LAYOUT, lerTxtNF, validarTxtNF, gerarTxtNF, corrigirTxtNF, nomeCorrigido, lerDuimpTexto, lerEspelhoTexto, fmtNum, TOL, _r2: r2, dataBR };
})(typeof self !== 'undefined' ? self : this);
