/* Ágil Confere · biblioteca de leitura.
   Guarda o resumo conferido (valores certos) de uma invoice ou packing list e compara com uma leitura nova.
   Usado na tela Biblioteca de leitura e no teste feito antes de publicar mudança no leitor
   (testes/biblioteca.mjs). Roda também no Node. */
(function (raiz) {
  'use strict';
  const C = (typeof module === 'object' && module.exports) ? Object.assign(module.exports, require('./base.js')) : raiz.Confere;
  const U = C.util;

  const DOCS = ['invoice', 'packing'];
  const NOME_DOC = { invoice: 'Invoice', packing: 'Packing list' };
  // mesmos campos da conferência da leitura (CAMPOS_CAB, CAMPOS_TOT e CAMPOS_ITEM em app.js)
  const CAB = {
    invoice: ['numero', 'data', 'ipRef', 'poRef', 'incoterm', 'moeda', 'pagamento', 'paisOrigem', 'paisAquisicao', 'paisProcedencia', 'portoOrigem', 'portoDestino', 'exportador.nome', 'exportador.endereco', 'importador.nome', 'importador.cnpj', 'importador.endereco', 'frete.valor', 'seguro.valor', 'volumes.qtd', 'volumes.especie', 'marcas'],
    packing: ['numero', 'volumes.qtd', 'volumes.especie', 'cubagem', 'marcas', 'madeira', 'container', 'lacre']
  };
  const TOT = { invoice: ['qtd', 'total', 'pesoLiq', 'pesoBruto'], packing: ['qtd', 'pesoLiq', 'pesoBruto'] };
  const ITEM = {
    invoice: ['seq', 'ncm', 'codigo', 'descricao', 'qtd', 'unidade', 'preco', 'total', 'pesoLiq', 'pesoBruto', 'po'],
    packing: ['seq', 'ncm', 'codigo', 'descricao', 'qtd', 'pesoLiq', 'pesoBruto']
  };
  const NOME = {
    numero: 'número', data: 'data', ipRef: 'ref. IP', poRef: 'PO', incoterm: 'incoterm', moeda: 'moeda', pagamento: 'pagamento',
    paisOrigem: 'país de origem', paisAquisicao: 'país de aquisição', paisProcedencia: 'país de procedência', portoOrigem: 'porto de origem',
    portoDestino: 'porto de destino', 'exportador.nome': 'exportador', 'exportador.endereco': 'endereço do exportador', 'importador.nome': 'importador',
    'importador.cnpj': 'CNPJ do importador', 'importador.endereco': 'endereço do importador', 'frete.valor': 'frete', 'seguro.valor': 'seguro',
    'volumes.qtd': 'volumes', 'volumes.especie': 'espécie', marcas: 'marcas', cubagem: 'cubagem', madeira: 'embalagem de madeira',
    container: 'container', lacre: 'lacre', seq: 'nº', ncm: 'NCM', codigo: 'código', descricao: 'descrição', qtd: 'quantidade',
    unidade: 'unidade', preco: 'preço', total: 'valor total', pesoLiq: 'peso líquido', pesoBruto: 'peso bruto', po: 'PO'
  };
  const MAX_DIFS = 60;

  const pegar = (o, c) => c.split('.').reduce((a, k) => a == null ? null : a[k], o);
  // valor comparável: número fica número; texto perde espaços repetidos; vazio vira null
  function valor(v) {
    if (v == null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'boolean') return v ? 'sim' : 'não';
    if (typeof v === 'object') return null;
    const s = String(v).replace(/\s+/g, ' ').trim();
    return s === '' ? null : s;
  }
  function igual(a, b) {
    if (a == null || b == null) return a == null && b == null;
    if (typeof a === 'number' || typeof b === 'number') {
      const na = typeof a === 'number' ? a : U.num(a), nb = typeof b === 'number' ? b : U.num(b);
      return na != null && nb != null && Math.abs(na - nb) <= 1e-6 * Math.max(1, Math.abs(na));
    }
    return String(a) === String(b);
  }

  function resumoDoc(d, t) {
    if (!d || !d.itens) return null;
    const cab = {}, totais = {};
    CAB[t].forEach(c => { const v = valor(pegar(d.cab || {}, c)); if (v != null) cab[c] = v; });
    TOT[t].forEach(c => { const v = valor((d.totais || {})[c]); if (v != null) totais[c] = v; });
    const itens = d.itens.map(i => { const o = {}; ITEM[t].forEach(c => { const v = valor(i[c]); if (v != null) o[c] = v; }); return o; });
    return { cab, totais, itens };
  }
  // resumo da leitura de um arquivo (o objeto que o leitor devolve, com invoice e/ou packing)
  function resumo(x) {
    const out = {};
    DOCS.forEach(t => { const r = resumoDoc(x && x[t], t); if (r) out[t] = r; });
    return out;
  }
  const tipoDe = r => r.invoice && r.packing ? 'invoice_packing' : r.invoice ? 'invoice' : r.packing ? 'packing' : null;

  // pares de itens: pelo nº quando os dois lados numeram todos os itens sem repetir; senão, pela ordem
  function parear(a, b) {
    const comSeq = l => l.length && l.every(i => i.seq != null) && new Set(l.map(i => String(i.seq))).size === l.length;
    if (comSeq(a) && comSeq(b)) {
      const mb = new Map(b.map(i => [String(i.seq), i]));
      const pares = a.map(i => [i, mb.get(String(i.seq)) || null]);
      const usados = new Set(a.map(i => String(i.seq)));
      b.filter(i => !usados.has(String(i.seq))).forEach(i => pares.push([null, i]));
      return pares;
    }
    // sem nº: alinha pelo código e quantidade, para que um item a mais ou a menos não desloque todos os seguintes
    const chave = i => [i.codigo, i.qtd].map(v => v == null ? '' : String(v)).join('|');
    const n = a.length, m = b.length, pares = [];
    const juntaLacuna = (ga, gb) => { for (let k = 0; k < Math.max(ga.length, gb.length); k++) pares.push([ga[k] || null, gb[k] || null]); };
    if (!n || !m || n * m > 400000 || a.filter(i => i.codigo).length < n / 2) { juntaLacuna(a, b); return pares; }
    const T = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = chave(a[i]) === chave(b[j]) ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    let i = 0, j = 0, ga = [], gb = [];
    while (i < n && j < m) {
      if (chave(a[i]) === chave(b[j])) { juntaLacuna(ga, gb); ga = []; gb = []; pares.push([a[i++], b[j++]]); }
      else if (T[i + 1][j] >= T[i][j + 1]) ga.push(a[i++]);
      else gb.push(b[j++]);
    }
    juntaLacuna(ga.concat(a.slice(i)), gb.concat(b.slice(j)));
    return pares;
  }

  // compara o esperado (conferido) com uma leitura nova; devolve o total e as primeiras diferenças
  function comparar(esperado, lido) {
    const difs = [], contagem = { documento: 0, cabecalho: 0, totais: 0, itens: 0 };
    const itens = {};
    let total = 0;
    const add = (parte, d) => { contagem[parte]++; total++; if (difs.length < MAX_DIFS) difs.push(Object.assign({ parte }, d)); };
    DOCS.forEach(t => {
      const e = esperado && esperado[t], l = lido && lido[t];
      if (!e && !l) return;
      if (!e || !l) { add('documento', { doc: t, esperado: e ? 'lido' : 'não lido', lido: l ? 'lido' : 'não lido' }); return; }
      itens[t] = { esperado: e.itens.length, lido: l.itens.length };
      CAB[t].forEach(c => { if (!igual(e.cab[c], l.cab[c])) add('cabecalho', { doc: t, campo: c, esperado: e.cab[c] == null ? null : e.cab[c], lido: l.cab[c] == null ? null : l.cab[c] }); });
      TOT[t].forEach(c => { if (!igual(e.totais[c], l.totais[c])) add('totais', { doc: t, campo: c, esperado: e.totais[c] == null ? null : e.totais[c], lido: l.totais[c] == null ? null : l.totais[c] }); });
      parear(e.itens, l.itens).forEach(([ei, li], k) => {
        if (!ei || !li) { const i = ei || li; add('itens', { doc: t, item: i.seq != null ? i.seq : k + 1, campo: null, esperado: ei ? 'item' : null, lido: li ? 'item' : null, codigo: i.codigo || null }); return; }
        ITEM[t].forEach(c => { if (!igual(ei[c], li[c])) add('itens', { doc: t, item: ei.seq != null ? ei.seq : k + 1, campo: c, esperado: ei[c] == null ? null : ei[c], lido: li[c] == null ? null : li[c], codigo: ei.codigo || null }); });
      });
    });
    return { total, contagem, itens, difs };
  }

  const mostra = v => v == null ? '(vazio)' : typeof v === 'number' ? U.fmtAuto(v, 6) : String(v).length > 90 ? String(v).slice(0, 87) + '...' : String(v);
  // frase de uma diferença, para a tela e para o teste no Node
  function descrever(d) {
    const doc = NOME_DOC[d.doc] || d.doc;
    if (d.parte === 'documento') return `${doc}: ${d.esperado === 'lido' ? 'não foi reconhecido na leitura nova' : 'apareceu na leitura nova, mas não estava no conferido'}`;
    if (d.parte === 'itens' && !d.campo) return `${doc}, item ${d.item}${d.codigo ? ' (' + d.codigo + ')' : ''}: ${d.esperado ? 'ficou de fora da leitura nova' : 'item a mais na leitura nova'}`;
    const onde = d.parte === 'itens' ? `item ${d.item}` : d.parte === 'totais' ? 'total' : 'cabeçalho';
    return `${doc}, ${onde}, ${NOME[d.campo] || d.campo}: conferido ${mostra(d.esperado)}, lido ${mostra(d.lido)}`;
  }
  function resumoTeste(r) {
    if (!r) return 'ainda não testado';
    if (r.erro) return 'não foi possível reler: ' + r.erro;
    if (!r.total) return 'igual ao conferido';
    const c = r.contagem || {}, partes = [];
    if (c.documento) partes.push(`${c.documento} documento(s)`);
    if (c.itens) partes.push(`${c.itens} nos itens`);
    if (c.totais) partes.push(`${c.totais} nos totais`);
    if (c.cabecalho) partes.push(`${c.cabecalho} no cabeçalho`);
    return `${r.total} diferença(s): ${partes.join(', ')}`;
  }
  // situação do documento depois de um teste: piorou só quando a versão anterior do leitor estava melhor
  function situacao(r, anterior) {
    if (!r) return 'sem_teste';
    if (r.erro) return 'erro';
    if (!r.total) return anterior && anterior.total ? 'corrigido' : 'ok';
    if (anterior && !anterior.erro && anterior.total < r.total) return 'piorou';
    if (anterior && !anterior.erro && anterior.total > r.total) return 'melhorou';
    return 'diferente';
  }

  C.biblioteca = { resumo, resumoDoc, comparar, descrever, resumoTeste, situacao, tipoDe, valor, igual, DOCS, CAB, TOT, ITEM, NOME, NOME_DOC, MAX_DIFS };
})(typeof self !== 'undefined' ? self : this);
