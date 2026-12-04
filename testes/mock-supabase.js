/* Supabase falso, em memória, só para testar a tela no navegador (Playwright). */
(function () {
  const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });
  const agora = () => new Date().toISOString();
  const DB = window.__DB = { confere_acesso: [{ email: 'nortongualda@agiladuaneira.com.br', nome: 'Norton Gualda', papel: 'master', ativo: true, criado_em: agora() }], confere_importadores: [{ id: uuid(), nome: 'ELETRA INDUSTRIA E COMERCIO DE MEDIDORES ELETRICOS LTDA', cnpj: '12115480000115', criado_em: agora() }], confere_regras: [], confere_catalogo_versoes: [], confere_catalogo_produtos: [], confere_processos: [], confere_documentos: [], confere_analises: [], confere_analise_itens: [], confere_ocorrencias: [], confere_alertas: [] };
  const STORAGE = window.__STORAGE = {};
  let sessao = null;
  const EU = () => sessao ? sessao.user.email : '';
  const PADROES = {
    confere_catalogo_versoes: () => ({ id: uuid(), resumo: {}, carregado_por: EU(), carregado_em: agora() }),
    confere_processos: () => ({ id: uuid(), status: 'aberto', criado_por: EU(), criado_em: agora(), atualizado_em: agora() }),
    confere_documentos: () => ({ id: uuid(), enviado_por: EU(), enviado_em: agora() }),
    confere_analises: r => ({ id: uuid(), numero: DB.confere_analises.filter(a => a.processo_id === r.processo_id).length + 1, analista_email: EU(), analista_nome: (DB.confere_acesso.find(a => a.email === EU()) || {}).nome || EU(), criado_em: agora(), decisao: null }),
    confere_ocorrencias: () => ({ id: uuid(), status: 'aberta', criado_em: agora() }),
    confere_alertas: () => ({ id: uuid(), status: 'aberto', criado_em: agora() }),
    confere_cadastro_itens: () => ({ id: uuid(), situacao: 'pendente', origem: {}, criado_por: EU(), criado_em: agora(), atualizado_em: agora() }),
    confere_operadores_sigra: () => ({ id: uuid(), chaves: [], criado_por: EU(), criado_em: agora(), atualizado_em: agora() }),
    confere_biblioteca: () => ({ id: uuid(), ativo: true, criado_por: EU(), criado_em: agora(), atualizado_em: agora() }),
    confere_falhas_leitura: () => ({ id: uuid(), situacao: 'aberta', pontos: 0, pontos_lista: [], correcoes: [], criado_por: EU(), criado_em: agora() })
  };
  class Q {
    constructor(t) { this.t = t; this.f = []; this.ord = []; this.lim = null; this.rg = null; this.op = 'select'; this.headCount = false; this.count = false; }
    select(cols, o) { if (this.op === 'select') this.op = 'select'; this.ret = true; if (o && o.count) this.count = true; if (o && o.head) this.headCount = true; return this; }
    insert(rows) { this.op = 'insert'; this.rows = Array.isArray(rows) ? rows : [rows]; return this; }
    update(p) { this.op = 'update'; this.patch = p; return this; }
    delete() { this.op = 'delete'; return this; }
    upsert(rows) { this.op = 'upsert'; this.rows = Array.isArray(rows) ? rows : [rows]; return this; }
    eq(c, v) { this.f.push(r => r[c] === v); return this; }
    in(c, l) { this.f.push(r => l.includes(r[c])); return this; }
    gte(c, v) { this.f.push(r => r[c] >= v); return this; }
    ilike(c, v) { const re = new RegExp('^' + String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$', 'i'); this.f.push(r => re.test(String(r[c] || ''))); return this; }
    order(c, o) { this.ord.push([c, !o || o.ascending !== false]); return this; }
    limit(n) { this.lim = n; return this; }
    range(a, b) { this.rg = [a, b]; return this; }
    exec() {
      const T = DB[this.t] || (DB[this.t] = []);
      if (this.op === 'insert') {
        const novos = this.rows.map(r => {
          const base = (PADROES[this.t] || (() => ({})))(r);
          const n = JSON.parse(JSON.stringify(Object.assign(base, r)));
          if (this.t === 'confere_ocorrencias') DB.confere_ocorrencias.filter(o => o.processo_id === n.processo_id && o.status === 'aberta' && o.analise_id !== n.analise_id && (DB.confere_analises.find(a => a.id === o.analise_id) || {}).fase === (DB.confere_analises.find(a => a.id === n.analise_id) || {}).fase).forEach(o => { o.status = 'substituida'; });
          return n;
        });
        T.push(...novos);
        return { data: novos, error: null };
      }
      if (this.op === 'upsert') { this.rows.forEach(r => { const i = T.findIndex(x => x.email === r.email); if (i >= 0) Object.assign(T[i], r); else T.push(r); }); return { data: this.rows, error: null }; }
      let l = T.filter(r => this.f.every(fn => fn(r)));
      if (this.op === 'delete') { const fora = new Set(l); DB[this.t] = DB[this.t].filter(r => !fora.has(r)); if (this.t === 'confere_processos') { const ids = new Set(l.map(r => r.id)); ['confere_analises', 'confere_documentos', 'confere_ocorrencias', 'confere_alertas', 'confere_analise_itens'].forEach(k => { DB[k] = (DB[k] || []).filter(r => !ids.has(r.processo_id)); }); } return { data: l, error: null }; }
      if (this.op === 'update') { l.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(this.patch)))); return { data: l, error: null }; }
      this.ord.slice().reverse().forEach(([c, asc]) => { l = l.slice().sort((a, b) => { const x = a[c], y = b[c]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1); }); });
      const total = l.length;
      if (this.rg) l = l.slice(this.rg[0], this.rg[1] + 1);
      if (this.lim != null) l = l.slice(0, this.lim);
      return { data: this.headCount ? null : JSON.parse(JSON.stringify(l)), error: null, count: total };
    }
    then(ok, er) { try { return Promise.resolve(this.exec()).then(ok, er); } catch (e) { return Promise.reject(e).then(ok, er); } }
  }
  function processarCatalogo(id) {
    const v = DB.confere_catalogo_versoes.find(x => x.id === id);
    const outras = DB.confere_catalogo_versoes.filter(x => x.id !== id && (x.gerado_em || x.carregado_em) <= (v.gerado_em || v.carregado_em)).sort((a, b) => String(b.gerado_em).localeCompare(String(a.gerado_em)));
    const ant = outras[0];
    const sig = vid => { const m = new Map(); DB.confere_catalogo_produtos.filter(p => p.versao_id === vid).forEach(p => { if (!m.has(p.codigo_interno)) m.set(p.codigo_interno, { s: [], at: [] }); if (p.ativo) { m.get(p.codigo_interno).s.push(p.assinatura); m.get(p.codigo_interno).at.push({ codigo: p.codigo, versao: p.versao, ncm: p.ncm, situacao: p.situacao }); } }); m.forEach(x => { x.sig = x.s.sort().join(';'); }); return m; };
    const N = sig(id), A = ant ? sig(ant.id) : new Map();
    let alt = 0; N.forEach((x, k) => { if (A.has(k) && A.get(k).sig !== x.sig) alt++; });
    let alertas = 0;
    DB.confere_processos.filter(p => p.status === 'aberto').forEach(p => {
      const ult = DB.confere_analises.filter(a => a.processo_id === p.id).sort((a, b) => b.criado_em.localeCompare(a.criado_em))[0];
      if (!ult) return;
      DB.confere_analise_itens.filter(i => i.analise_id === ult.id).forEach(i => {
        const n = N.get(i.codigo_interno);
        if ((i.produto_assinatura || '') !== ((n && n.sig) || '')) {
          if (DB.confere_alertas.some(x => x.processo_id === p.id && x.codigo_interno === i.codigo_interno && x.catalogo_versao_id === id)) return;
          DB.confere_alertas.push(Object.assign(PADROES.confere_alertas(), { processo_id: p.id, analise_id: ult.id, catalogo_versao_id: id, tipo: 'catalogo', codigo_interno: i.codigo_interno, antes: { ncm_catalogo: i.ncm_catalogo, produto: i.produto_codigo, versao: i.produto_versao }, depois: n ? n.at : [], mensagem: n && n.at[0] && n.at[0].ncm !== i.ncm_catalogo ? `NCM do catálogo mudou de ${i.ncm_catalogo} para ${n.at[0].ncm}.` : 'Produto do catálogo mudou (código, versão ou descrição).' }));
          alertas++;
        }
      });
    });
    v.resumo = { anterior: ant ? ant.id : null, alterados: alt, novos: 0, removidos: 0, alertas };
    return v.resumo;
  }
  window.supabase = {
    createClient() {
      return {
        auth: {
          async getSession() { return { data: { session: sessao } }; },
          async signInWithPassword({ email, password }) { if (password !== 'teste1234') return { data: null, error: { message: 'Invalid login credentials' } }; sessao = { user: { email, user_metadata: {} } }; return { data: { session: sessao }, error: null }; },
          async signOut() { sessao = null; return { error: null }; },
          async updateUser() { return { data: {}, error: null }; }
        },
        from: t => new Q(t),
        async rpc(nome, args) { if (nome === 'confere_processar_catalogo') return { data: processarCatalogo(args.p_versao), error: null }; return { data: null, error: { message: 'rpc desconhecida' } }; },
        storage: { from: () => ({ async upload(p, blob) { STORAGE[p] = blob; return { data: { path: p }, error: null }; }, async download(p) { return { data: STORAGE[p] || new Blob(['x']), error: null }; }, async remove(l) { l.forEach(p => delete STORAGE[p]); return { data: l, error: null }; } }) },
        functions: { async invoke(n, { body }) { if (body.acao === 'criar') DB.confere_acesso.push({ email: body.email, nome: body.nome, papel: body.papel, ativo: true }); return { data: { ok: true }, error: null }; } }
      };
    }
  };
})();
