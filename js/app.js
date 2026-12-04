/* Ágil Confere · aplicação (tela, Supabase, fluxo de análise).
   Dados: Supabase (projeto agil-desk, tabelas confere_*). Leitura e regras: js/nucleo. */
(function () {
  'use strict';
  const CFG = window.AGIL_CONFIG;
  const C = window.Confere, U = C.util, R = C.regras, K = C.catalogo, D = C.descricao;
  const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'agil-confere-auth' } });
  window.AGIL_SB = sb;
  const SEM_CI = '(sem código interno)';
  const FASES = { pre_alerta: 'Pré-alerta', pre_registro: 'Pré-registro', flexus: 'Double Check Flexus', pos_registro: 'Pós-registro', nf_entrada: 'NF de entrada', invoice_catalogo: 'Extra · Descrições' };
  // número de cada fase (a de descrições, invoice x catálogo, é extra) e nome curto para as abas
  const FASE_NUM = { pre_alerta: 'Fase 1', pre_registro: 'Fase 2', flexus: 'Fase 3', pos_registro: 'Fase 4', nf_entrada: 'Fase 5', invoice_catalogo: 'Fase Extra' };
  const FASE_CURTA = Object.assign({}, FASES, { invoice_catalogo: 'Descrições' });
  const FASE_TITULO = Object.fromEntries(Object.keys(FASES).map(k => [k, FASE_NUM[k] + ' · ' + FASE_CURTA[k]]));
  const TIPOS = { invoice_packing: 'Invoice + Packing List', invoice: 'Invoice', packing: 'Packing List', bl: 'Draft HBL', txt: 'TXT (TOTVS)', relatorio: 'Relatório de itens', diferimento: 'Planilha de diferimento de ICMS', ce: 'CE Mercante', outro: 'Outro', txt_nf: 'TXT da NF de entrada', txt_nf_corrigido: 'TXT da NF corrigido', duimp: 'Extrato da DUIMP', espelho_nf: 'Espelho da NF', flexus: 'Itens da DUIMP (Flexus)', resolucao: 'Resolução de matéria-prima' };
  const SEV_NOME = { bloqueante: 'Bloqueante', alerta: 'Alerta', info: 'Informativo' };
  const DOCS_ACAO = ['Invoice', 'Packing List', 'HBL', 'CE Mercante', 'TXT', 'Relatório de itens', 'Catálogo de Produtos', 'Outro'];
  let EU = null, IMP = null, CAT = null, FAB = null, REGRAS_DB = null, ACESSO = [];

  /* ---------------- utilidades de tela ---------------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dataHora = iso => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const dataCurta = iso => iso ? new Date(iso).toLocaleDateString('pt-BR') : '—';
  const sev = s => `<span class="badge sev-${s}">${esc(SEV_NOME[s] || s)}</span>`;
  const chipsResumo = r => r ? `<span class="chips">${r.bloqueantes ? `<span class="badge sev-bloqueante">${r.bloqueantes} bloq.</span>` : ''}${r.alertas ? `<span class="badge sev-alerta">${r.alertas} alertas</span>` : ''}${r.infos ? `<span class="badge sev-info">${r.infos} info</span>` : ''}${!r.bloqueantes && !r.alertas ? '<span class="badge sev-ok">sem pendências</span>' : ''}</span>` : '—';
  const view = () => $('#view');
  function toast(msg, erro) {
    let pilha = $('#toasts');
    if (!pilha) { pilha = document.createElement('div'); pilha.id = 'toasts'; pilha.style.cssText = 'position:fixed;right:22px;bottom:22px;display:flex;flex-direction:column;gap:8px;align-items:flex-end;z-index:400'; document.body.appendChild(pilha); }
    const t = document.createElement('div');
    t.className = 'toast' + (erro ? ' er' : '');
    t.style.position = 'static';
    t.textContent = msg;
    pilha.appendChild(t);
    setTimeout(() => t.remove(), erro ? 6500 : 3200);
  }
  function erroMsg(e) { return (e && (e.message || e.error_description || e.erro)) || String(e); }
  function modal({ titulo, corpo, botoes = [], largo }) {
    const f = document.createElement('div');
    f.className = 'mdl-f';
    f.innerHTML = `<div class="mdl ${largo ? 'lg' : ''}"><div class="mh"><b>${esc(titulo)}</b><button class="x" data-x>&times;</button></div><div class="mb">${corpo}</div><div class="mf"></div></div>`;
    const fechar = () => f.remove();
    f.querySelector('[data-x]').onclick = fechar;
    const mf = f.querySelector('.mf');
    botoes.forEach(b => {
      const el = document.createElement('button');
      el.className = b.cls || 'bt2';
      el.textContent = b.txt;
      el.onclick = async () => {
        if (!b.acao) return fechar();
        el.disabled = true;
        try { const r = await b.acao(f); if (r !== false) fechar(); } catch (e) { toast(erroMsg(e), true); } finally { el.disabled = false; }
      };
      mf.appendChild(el);
    });
    document.body.appendChild(f);
    return { el: f, fechar };
  }
  async function dados(q) { const r = await q; if (r.error) throw r.error; return r.data; }
  async function todos(fabrica) {
    const out = [];
    for (let de = 0; ; de += 1000) {
      const lote = await dados(fabrica().range(de, de + 999));
      out.push(...lote);
      if (lote.length < 1000) break;
    }
    return out;
  }
  async function hashArquivo(buf) {
    const h = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const nomeSeguro = n => U.semAc(n).replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);
  function baixar(blob, nome) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  async function baixarArquivo(caminho, nome) {
    try { const { data, error } = await sb.storage.from('confere').download(caminho); if (error) throw error; baixar(data, nome); } catch (e) { toast('Não foi possível baixar: ' + erroMsg(e), true); }
  }
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); toast('Texto copiado. Cole no e-mail.'); } catch (e) { modal({ titulo: 'Copie o texto', corpo: `<textarea class="in" style="min-height:360px">${esc(texto)}</textarea>`, botoes: [{ txt: 'Fechar' }] }); }
  }

  /* ---------------- login ---------------- */
  const cssLogin = `#login{position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#0C2B44,#0b4f8a)}
  #login .bx{background:#fff;border-radius:16px;padding:34px 34px 28px;width:min(400px,92vw);box-shadow:0 20px 60px rgba(0,0,0,.3)}
  #login img{height:40px;display:block;margin-bottom:18px}#login h1{font-size:20px;color:#0C2B44;margin:0 0 4px}#login p{color:#6a7886;font-size:13px;margin:0 0 18px}
  #login label{display:block;font-size:11px;font-weight:700;color:#6a7886;text-transform:uppercase;letter-spacing:.05em;margin:12px 0 5px}
  #login input{width:100%;border:1px solid #dde3ea;border-radius:8px;padding:11px 12px;font-size:14px}
  #login button{width:100%;margin-top:18px;border:0;border-radius:8px;padding:12px;background:#F28C28;color:#fff;font-weight:700;font-size:14px}
  #login .msg{margin-top:12px;font-size:12.5px;color:#c0392b;min-height:16px}`;
  function telaLogin(modo, aviso) {
    let el = $('#login');
    if (!el) { const st = document.createElement('style'); st.textContent = cssLogin; document.head.appendChild(st); el = document.createElement('div'); el.id = 'login'; document.body.appendChild(el); }
    if (modo === 'senha') {
      el.innerHTML = `<form class="bx"><img src="assets/logo-colorida.png" alt="Ágil Aduaneira"><h1>Crie sua senha</h1><p>Primeiro acesso: escolha uma senha com pelo menos 8 caracteres.</p>
      <label for="ns1">Nova senha</label><input type="password" id="ns1" minlength="8" required autocomplete="new-password"><label for="ns2">Repita a senha</label><input type="password" id="ns2" minlength="8" required autocomplete="new-password">
      <button type="submit">Salvar senha e entrar</button><div class="msg" id="lmsg"></div></form>`;
      el.querySelector('form').onsubmit = async e => {
        e.preventDefault();
        const a = $('#ns1').value, b = $('#ns2').value, m = $('#lmsg');
        if (a.length < 8) { m.textContent = 'A senha precisa ter pelo menos 8 caracteres.'; return; }
        if (a !== b) { m.textContent = 'As senhas não conferem.'; return; }
        const { error } = await sb.auth.updateUser({ password: a, data: { trocar_senha: false } });
        if (error) { m.textContent = 'Não foi possível salvar: ' + error.message; return; }
        const { data } = await sb.auth.getSession();
        entrar(data.session, true);
      };
      return;
    }
    el.innerHTML = `<form class="bx"><img src="assets/logo-colorida.png" alt="Ágil Aduaneira"><h1>Ágil Confere</h1><p>Verificação e análise documental da Ágil Aduaneira</p>
    <label for="lem">E-mail</label><input type="email" id="lem" required autocomplete="username" placeholder="seu.nome@agiladuaneira.com.br">
    <label for="lpw">Senha</label><input type="password" id="lpw" required autocomplete="current-password">
    <button type="submit">Entrar</button><div class="msg" id="lmsg"></div></form>`;
    if (aviso) $('#lmsg').textContent = aviso;
    el.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const m = $('#lmsg'); m.textContent = 'Entrando…';
      const { data, error } = await sb.auth.signInWithPassword({ email: $('#lem').value.trim(), password: $('#lpw').value });
      if (error) { m.textContent = /invalid/i.test(error.message) ? 'E-mail ou senha incorretos.' : error.message; return; }
      entrar(data.session);
    };
  }
  let iniciado = false;
  async function entrar(session, aposTroca) {
    if (!session) return telaLogin();
    const email = String(session.user.email || '').toLowerCase();
    let lista = [];
    try { lista = await dados(sb.from('confere_acesso').select('email,nome,papel,ativo')); } catch (e) { lista = []; }
    const meu = lista.find(x => String(x.email).toLowerCase() === email && x.ativo);
    if (!meu) { await sb.auth.signOut(); return telaLogin(null, 'Este e-mail não tem acesso ao Ágil Confere. Fale com um usuário master.'); }
    if (!aposTroca && session.user.user_metadata && session.user.user_metadata.trocar_senha) return telaLogin('senha');
    ACESSO = lista;
    EU = { email, nome: meu.nome || email, papel: meu.papel };
    const el = $('#login'); if (el) el.remove();
    $('#usr').innerHTML = `<b>${esc(EU.nome)}</b>${EU.papel === 'master' ? 'Master' : 'Analista'}<br><a href="#" id="trocarSenha">Alterar senha</a><a href="#" id="sair">Sair</a>`;
    $('#sair').onclick = async ev => { ev.preventDefault(); await sb.auth.signOut(); location.hash = ''; location.reload(); };
    $('#trocarSenha').onclick = ev => { ev.preventDefault(); telaLogin('senha'); };
    $$('.so-master').forEach(b => b.classList.toggle('hide', EU.papel !== 'master'));
    if (!iniciado) {
      iniciado = true;
      try {
        const imps = await dados(sb.from('confere_importadores').select('*').eq('cnpj', CFG.importadorCnpj));
        IMP = imps[0];
        if (!IMP) throw new Error('Importador não cadastrado.');
      } catch (e) { view().innerHTML = `<div class="card empty">Não foi possível carregar o cadastro do importador: ${esc(erroMsg(e))}</div>`; return; }
      window.addEventListener('hashchange', rota);
      $('#menu').addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) location.hash = b.dataset.v; });
      rota();
      contadores();
      setInterval(contadores, 60000);
      setTimeout(verificarBiblioteca, 5000);
    }
  }

  /* ---------------- dados de apoio ---------------- */
  async function contadores() {
    try {
      const [oc, al] = await Promise.all([
        sb.from('confere_ocorrencias').select('id', { count: 'exact', head: true }).eq('status', 'aberta').in('severidade', ['bloqueante', 'alerta']),
        sb.from('confere_alertas').select('id', { count: 'exact', head: true }).eq('status', 'aberto')
      ]);
      const put = (id, n) => { const e = $(id); if (!e) return; e.textContent = n || 0; e.classList.toggle('z', !n); };
      put('#cntOc', oc.count); put('#cntAl', al.count);
      if (EU && EU.papel === 'master') {
        const [fa, bi] = await Promise.all([
          sb.from('confere_falhas_leitura').select('id', { count: 'exact', head: true }).eq('situacao', 'aberta'),
          sb.from('confere_biblioteca').select('ultimo_teste,teste_anterior').eq('ativo', true)
        ]);
        const piorou = (bi.data || []).filter(b => ['piorou', 'erro'].includes(C.biblioteca.situacao(b.ultimo_teste, b.teste_anterior))).length;
        put('#cntBib', (fa.count || 0) + piorou);
      }
    } catch (e) { /* silencioso */ }
  }
  async function carregarFabricantes(forcar) {
    if (FAB !== null && !forcar) return FAB;
    try {
      const [f] = await dados(sb.from('confere_fabricantes').select('*').eq('importador_id', IMP.id).order('carregado_em', { ascending: false }).limit(1));
      FAB = f ? { arquivos: f.arquivos || [], operadores: f.operadores || [], vinculos: f.vinculos || [], carregadoEm: f.carregado_em, carregadoPor: f.carregado_por, id: f.id } : undefined;
    } catch (e) { console.warn('fabricantes', e); FAB = undefined; }
    return FAB;
  }
  async function carregarCatalogo(forcar) {
    if (CAT !== null && !forcar) return CAT;
    const vs = await dados(sb.from('confere_catalogo_versoes').select('*').eq('importador_id', IMP.id).order('gerado_em', { ascending: false, nullsFirst: false }).order('carregado_em', { ascending: false }).limit(1));
    if (!vs.length) { CAT = undefined; return undefined; }
    const v = vs[0];
    const linhas = await todos(() => sb.from('confere_catalogo_produtos').select('codigo,codigo_interno,situacao,ncm,versao,denominacao,descricao,assinatura,seq').eq('versao_id', v.id).order('codigo').order('codigo_interno'));
    const porCod = new Map();
    linhas.forEach(r => {
      let p = porCod.get(r.codigo);
      if (!p) { p = { seq: r.seq, codigo: r.codigo, descricao: r.descricao || '', denominacao: r.denominacao || '', situacao: r.situacao || '', ncm: r.ncm || '', versao: r.versao || '', codigosInterno: [], assinatura: r.assinatura }; porCod.set(r.codigo, p); }
      if (r.codigo_interno && r.codigo_interno !== SEM_CI) p.codigosInterno.push(r.codigo_interno);
    });
    CAT = { meta: { arquivo: v.arquivo_nome, geradoEm: v.gerado_em, total: v.total, ativos: v.ativos, desativados: v.desativados, versaoId: v.id, carregadoEm: v.carregado_em, carregadoPor: v.carregado_por }, produtos: [...porCod.values()], versao: v };
    return CAT;
  }
  async function carregarRegras(forcar) {
    if (REGRAS_DB && !forcar) return REGRAS_DB;
    REGRAS_DB = await dados(sb.from('confere_regras').select('*').order('codigo'));
    return REGRAS_DB;
  }
  const nomeUsuario = email => { const a = ACESSO.find(x => String(x.email).toLowerCase() === String(email || '').toLowerCase()); return a ? (a.nome || a.email) : (email || '—'); };
  const listaDocs = l => l.length <= 1 ? (l[0] || '') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1];
  const ncmTexto = t => String(t || '').replace(/\b(\d{8})\b/g, m => U.fmtNcm(m));
  const refProc = p => p ? `IP ${p.ref_cliente}${p.ref_agil ? ' · ' + p.ref_agil : ''}` : '—';

  /* ---------------- rotas ---------------- */
  // pilha de telas visitadas: o botão Voltar volta para a tela anterior (sem passar de novo por formulário de envio)
  const PILHA = [];
  const ehFormulario = h => /^(nova|nf-)/.test(h);
  function empilhar(h) {
    const base = h.replace(/-(nova|pdf)$/, '');
    if (PILHA.length >= 2 && PILHA[PILHA.length - 2] === base) { PILHA.pop(); return; }
    if (PILHA[PILHA.length - 1] !== base) PILHA.push(base);
    if (PILHA.length > 60) PILHA.shift();
  }
  function voltar(reserva) {
    const atual = PILHA[PILHA.length - 1] || '';
    for (let k = PILHA.length - 2; k >= 0; k--) {
      const h = PILHA[k];
      if (h === atual || (ehFormulario(h) && !ehFormulario(atual))) continue;
      PILHA.splice(k + 1);
      location.hash = h;
      return;
    }
    PILHA.length = 0;
    location.hash = reserva || 'painel';
  }
  const voltarBtn = reserva => `<button class="voltar" data-voltar="${esc(reserva || 'painel')}">← Voltar</button>`;
  document.addEventListener('click', e => { const b = e.target.closest('[data-voltar]'); if (b) { e.preventDefault(); voltar(b.dataset.voltar); } });
  async function rota() {
    const h = decodeURIComponent(location.hash.replace(/^#/, '')) || 'painel';
    empilhar(h);
    $$('#menu button[data-v]').forEach(b => b.classList.toggle('on', h === b.dataset.v || (h.startsWith('nova') && b.dataset.v === 'nova')));
    view().innerHTML = '<div class="empty">Carregando…</div>';
    view().onclick = null; view().onchange = null;
    try {
      if (h === 'painel') await vPainel();
      else if (h.startsWith('p-')) await vProcesso(h.slice(2, 38), (/~([a-z_]+)/.exec(h) || [])[1]);
      else if (h.startsWith('a-')) await vAnalise(h.slice(2));
      else if (h.startsWith('nf-')) await vNF(h.slice(3, 39));
      else if (h.startsWith('pos-')) await vPos(h.slice(4, 40));
      else if (h.startsWith('nova')) await vNova(h.includes('-') ? h.split('-').slice(1).join('-') : null);
      else if (h === 'ocorrencias') await vOcorrencias();
      else if (h === 'alertas') await vAlertas();
      else if (h === 'catalogo') await vCatalogo();
      else if (h === 'historico') await vHistorico();
      else if (h === 'regras') await vRegras();
      else if (h === 'usuarios') await vUsuarios();
      else if (h === 'biblioteca') await vBiblioteca();
      else await vPainel();
    } catch (e) {
      console.error(e);
      view().innerHTML = `<div class="card empty">Algo deu errado ao abrir esta tela: ${esc(erroMsg(e))}</div>`;
    }
    window.scrollTo(0, 0);
  }

  /* ---------------- painel de processos ---------------- */
  async function vPainel() {
    const [procs, anals, ocs, als] = await Promise.all([
      dados(sb.from('confere_processos').select('*').eq('importador_id', IMP.id).order('atualizado_em', { ascending: false }).limit(1000)),
      dados(sb.from('confere_analises').select('id,processo_id,numero,fase,resumo,decisao,analista_nome,criado_em,pdf_path').order('criado_em', { ascending: false }).limit(3000)),
      todos(() => sb.from('confere_ocorrencias').select('processo_id,severidade').eq('status', 'aberta').in('severidade', ['bloqueante', 'alerta'])),
      dados(sb.from('confere_alertas').select('processo_id').eq('status', 'aberto'))
    ]);
    const ultima = new Map();
    anals.forEach(a => { if (!ultima.has(a.processo_id)) ultima.set(a.processo_id, a); });
    const pend = new Map(), nal = new Map();
    ocs.forEach(o => { const p = pend.get(o.processo_id) || { b: 0, a: 0 }; o.severidade === 'bloqueante' ? p.b++ : p.a++; pend.set(o.processo_id, p); });
    als.forEach(a => nal.set(a.processo_id, (nal.get(a.processo_id) || 0) + 1));
    const mes = new Date(); mes.setDate(1); mes.setHours(0, 0, 0, 0);
    const abertos = procs.filter(p => p.status === 'aberto');
    view().innerHTML = `<div class="top"><div><div class="eb">Ágil Confere</div><h1 class="tt">Processos <span>Eletra</span></h1><div class="sub">Verificação documental dos embarques, do pré-alerta à NF de entrada.</div></div>
      <div class="acts"><button class="bt" id="bNova">+ Nova análise</button></div></div>
      <div class="kpis"><div class="kpi"><b>${abertos.length}</b><span>Processos em aberto</span></div><div class="kpi"><b>${anals.filter(a => new Date(a.criado_em) >= mes).length}</b><span>Análises no mês</span></div>
      <div class="kpi"><b>${ocs.filter(o => o.severidade === 'bloqueante').length}</b><span>Ocorrências bloqueantes em aberto</span></div><div class="kpi"><b>${als.length}</b><span>Alertas de catálogo em aberto</span></div></div>
      <div class="card"><div class="acts" style="margin-bottom:12px"><input class="in" id="fBusca" placeholder="Buscar por IP, referência Ágil ou invoice" style="max-width:360px">
      <select class="in" id="fStatus" style="max-width:200px"><option value="aberto">Em aberto</option><option value="registrado">Registrados</option><option value="cancelado">Cancelados</option><option value="">Todos</option></select></div>
      <div class="tbw"><table class="tb"><thead><tr><th>Processo</th><th>Invoice</th><th>Status</th><th>Última análise</th><th>Resultado</th><th>Pendências</th><th>Alertas</th></tr></thead><tbody id="tProc"></tbody></table></div></div>`;
    $('#bNova').onclick = () => { location.hash = 'nova'; };
    const desenha = () => {
      const q = U.norm($('#fBusca').value), st = $('#fStatus').value;
      const l = procs.filter(p => (!st || p.status === st) && (!q || U.norm([p.ref_cliente, p.ref_agil, p.invoice, p.exportador].join(' ')).includes(q)));
      $('#tProc').innerHTML = l.length ? l.map(p => {
        const a = ultima.get(p.id), pe = pend.get(p.id), n = nal.get(p.id);
        return `<tr class="cl" data-id="${p.id}"><td><b>IP ${esc(p.ref_cliente)}</b><div class="sm mut">${esc(p.ref_agil || 'sem ref. Ágil')}</div></td><td>${esc(p.invoice || '—')}<div class="sm mut">${esc(p.exportador || '')}</div></td>
        <td><span class="badge st-${p.status}">${p.status === 'aberto' ? 'Em aberto' : p.status === 'registrado' ? 'Registrado' : 'Cancelado'}</span>${p.duimp ? `<div class="sm mut">${esc(p.duimp)}</div>` : ''}</td>
        <td>${a ? `${FASES[a.fase]} nº ${a.numero}<div class="sm mut">${dataHora(a.criado_em)} · ${esc(a.analista_nome || '')}</div>` : '<span class="mut">sem análise</span>'}</td>
        <td>${a ? chipsResumo(a.resumo) : '—'}${a && a.decisao ? `<div class="sm mut">${a.decisao === 'seguir' ? 'Decisão: seguir' : 'Decisão: não seguir'}</div>` : ''}</td>
        <td>${pe ? `<span class="chips">${pe.b ? `<span class="badge sev-bloqueante">${pe.b}</span>` : ''}${pe.a ? `<span class="badge sev-alerta">${pe.a}</span>` : ''}</span>` : '<span class="mut">—</span>'}</td><td>${n ? `<span class="badge sev-alerta">${n}</span>` : '<span class="mut">—</span>'}</td></tr>`;
      }).join('') : `<tr><td colspan="7"><div class="empty">Nenhum processo. Comece por “Nova análise”.</div></td></tr>`;
    };
    $('#fBusca').oninput = desenha; $('#fStatus').onchange = desenha;
    $('#tProc').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = 'p-' + tr.dataset.id; };
    desenha();
  }

  /* ---------------- processo ---------------- */
  async function vProcesso(id, faseQ) {
    const [p] = await dados(sb.from('confere_processos').select('*').eq('id', id));
    if (!p) { view().innerHTML = '<div class="card empty">Processo não encontrado.</div>'; return; }
    const [anals, docs, als, ocs] = await Promise.all([
      dados(sb.from('confere_analises').select('id,numero,fase,resumo,decisao,decisao_nota,analista_nome,criado_em,pdf_path,pdf_emitido_em,documentos').eq('processo_id', id).order('criado_em', { ascending: false })),
      dados(sb.from('confere_documentos').select('id,tipo,arquivo_nome,storage_path,enviado_por,enviado_em,tamanho,extraido').eq('processo_id', id).order('enviado_em', { ascending: false })),
      dados(sb.from('confere_alertas').select('*').eq('processo_id', id).order('criado_em', { ascending: false })),
      dados(sb.from('confere_ocorrencias').select('severidade').eq('processo_id', id).eq('status', 'aberta'))
    ]);
    const ult3 = anals.find(a => a.fase === 'pre_registro');
    const pronto = ult3 && ult3.decisao === 'seguir' && !ocs.some(o => o.severidade === 'bloqueante');
    const ORDEM = ['pre_alerta', 'pre_registro', 'flexus', 'pos_registro', 'nf_entrada', 'invoice_catalogo'];
    const DESC = { pre_alerta: 'Invoice, packing list e BL recebidos do cliente.', invoice_catalogo: 'Invoice contra o Catálogo de Produtos: NCM, descrição e fabricante de cada item.', pre_registro: 'TXT do TOTVS, invoice e/ou packing list finais e planilha de validação do diferimento de ICMS.', flexus: 'Itens da DUIMP no Flexus contra o Catálogo de Produtos vigente: produto e versão mais nova e NCM. Conferência interna.', pos_registro: 'Resolução de matéria-prima contra a DUIMP registrada, o relatório de itens e a planilha de validação do ICMS. Gera o draft da resolução para o cliente. Conferência interna.', nf_entrada: 'TXT da NF de entrada gerado pelo nosso sistema, contra a DUIMP, a invoice e o espelho da NF. Gera o TXT corrigido.' };
    const ANEXOS = { pre_alerta: 'invoice, packing list e BL', invoice_catalogo: 'a invoice (em português)', pre_registro: 'TXT do TOTVS, invoice e/ou packing list finais e planilha de diferimento', flexus: 'o arquivo de itens da DUIMP exportado do Flexus (CSV ou Excel)', pos_registro: 'relatório de itens, extrato da DUIMP, planilha de validação do ICMS e a resolução do cliente', nf_entrada: 'TXT da NF, extrato da DUIMP, espelho da NF e invoice' };
    const porFase = Object.fromEntries(ORDEM.map(fz => [fz, anals.filter(a => a.fase === fz)]));
    let fase = ORDEM.includes(faseQ) || faseQ === 'cadastro' ? faseQ : (anals[0] ? anals[0].fase : 'pre_alerta');
    let cadN = null; // itens não publicados: contagem para a aba (null enquanto calcula)
    const decisaoTxt = a => a.fase === 'nf_entrada' || a.fase === 'pos_registro' ? '<span class="sm mut">interno</span>' : a.decisao ? (a.decisao === 'seguir' ? '<span class="badge sev-ok">Seguir</span>' : '<span class="badge sev-bloqueante">Não seguir</span>') : '<span class="sm mut">pendente</span>';
    const docsDaFase = fz => {
      const ids = new Map();
      porFase[fz].forEach(a => (a.documentos || []).forEach(d => { if (!ids.has(d.id)) ids.set(d.id, []); ids.get(d.id).push(a.numero); }));
      const l = docs.filter(d => ids.has(d.id)).map(d => Object.assign({ usadoEm: ids.get(d.id) }, d));
      if (fz === 'nf_entrada') { const an = new Set(porFase[fz].map(a => a.id)); docs.filter(d => d.tipo === 'txt_nf_corrigido' && d.extraido && d.extraido.txt_nf && an.has(d.extraido.txt_nf.analise)).forEach(d => l.push(Object.assign({ usadoEm: [], gerado: true }, d))); }
      return l.sort((a, b) => String(b.enviado_em).localeCompare(String(a.enviado_em)));
    };
    const linhaDoc = d => `<tr><td>${esc(TIPOS[d.tipo] || d.tipo)}</td><td>${esc(d.arquivo_nome)}</td><td>${esc(nomeUsuario(d.enviado_por))}</td><td>${dataHora(d.enviado_em)}</td>${d.usadoEm ? `<td class="sm">${d.gerado ? 'gerado pelo validador' : d.usadoEm.length ? 'análise' + (d.usadoEm.length > 1 ? 's' : '') + ' nº ' + d.usadoEm.sort((a, b) => a - b).join(', ') : ''}</td>` : ''}<td style="white-space:nowrap">${d.storage_path ? `<button class="bt3" data-doc="${esc(d.storage_path)}" data-nome="${esc(d.arquivo_nome)}">baixar</button>` : ''}${d.storage_path && /\.(pdf|jpe?g|png)$/i.test(d.arquivo_nome) && ['invoice', 'packing', 'invoice_packing', 'bl'].includes(d.tipo) ? ` <button class="bt3" data-reler="${d.id}" title="Lê de novo o arquivo já enviado, com o leitor atual">ler novamente</button>` : ''}${EU.papel === 'master' && d.storage_path && /\.(pdf|xlsx|xlsm|xls)$/i.test(d.arquivo_nome) && ['invoice', 'packing', 'invoice_packing'].includes(d.tipo) ? ` <button class="bt3" data-pbib="${d.id}" title="Guarda este arquivo com os valores certos, para testar o leitor a cada versão nova">pôr na biblioteca</button>` : ''}</td></tr>`;
    const painel = fz => {
      if (fz === 'cadastro') return '<div id="cadPainel"></div>';
      const l = porFase[fz], u = l[0], dl = docsDaFase(fz), nf = fz === 'nf_entrada';
      const novos = `<button class="bt${u ? '2' : ''}" data-novos="${fz}">${u ? 'Anexar novos documentos e rodar' : 'Anexar documentos e rodar'}</button>`;
      return `<div class="card"><h2>${FASE_TITULO[fz]}</h2><p class="cs">${DESC[fz]}</p>
        ${u ? `<div class="ultima"><div><div class="sm mut">Última ${nf ? 'validação' : 'análise'}</div><div><a href="#a-${u.id}"><b>nº ${u.numero}</b></a> · ${dataHora(u.criado_em)} · ${esc(u.analista_nome)}</div><div style="margin-top:6px">${chipsResumo(u.resumo)} ${decisaoTxt(u)}</div></div><div class="acts"><button class="bt2" data-abrir="${u.id}">Abrir ${nf ? 'validação' : 'análise'}</button></div></div>` : `<div class="sm mut" style="margin:6px 0 12px">${nf ? 'TXT ainda não validado.' : 'Fase ainda não analisada.'}</div>`}
        <div class="acts" style="margin-top:12px">${u ? `<button class="bt" data-rean="${fz}" title="Usa os documentos da última ${nf ? 'validação' : 'análise'}, com o catálogo e as regras de hoje">Rodar de novo com os mesmos documentos</button>` : ''}${novos}</div>
        <p class="sm mut" style="margin-top:8px">${u ? 'Em "Anexar novos documentos e rodar" você decide, quadro a quadro, se reaproveita o documento anterior ou envia outro.' : `Documentos desta fase: ${ANEXOS[fz]}.`}</p></div>
        <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Documentos desta fase</h2><button class="bt2" data-novos="${fz}">+ Anexar documentos</button></div><div style="height:12px"></div>${dl.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Tipo</th><th>Arquivo</th><th>Enviado por</th><th>Data</th><th>Usado em</th><th></th></tr></thead><tbody>${dl.map(linhaDoc).join('')}</tbody></table></div>` : `<div class="empty">Nenhum documento nesta fase. Use "+ Anexar documentos" para enviar ${ANEXOS[fz]}.</div>`}</div>
        <div class="card"><h2>Histórico de ${nf ? 'validações' : 'análises'} desta fase</h2>${l.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Nº</th><th>Data</th><th>Analista</th><th>Resultado</th><th>Decisão</th><th>${nf || fz === 'flexus' || fz === 'pos_registro' ? '' : 'PDF para o cliente'}</th></tr></thead><tbody>${l.map(a => `<tr class="cl" data-a="${a.id}"><td><b>${a.numero}</b></td><td>${dataHora(a.criado_em)}</td><td>${esc(a.analista_nome)}</td><td>${chipsResumo(a.resumo)}</td><td>${decisaoTxt(a)}</td><td style="white-space:nowrap">${nf || fz === 'flexus' || fz === 'pos_registro' ? (fz !== 'nf_entrada' ? '<span class="sm mut">interno</span>' : '') : `<button class="bt3" data-gpdf="${a.id}" title="Montar o PDF para o cliente">${a.pdf_path ? 'refazer' : 'gerar'}</button>${a.pdf_path ? ` <button class="bt3" data-pdf="${esc(a.pdf_path)}">baixar</button>` : ''}`}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">Nenhuma ${nf ? 'validação' : 'análise'} nesta fase.</div>`}</div>`;
    };
    const cadAba = () => `<button class="fz cad${fase === 'cadastro' ? ' on' : ''}" data-fase="cadastro"><span class="fzn">Catálogo</span><b>Itens não publicados</b><span class="fzs">${cadN == null ? '<span class="sm mut">verificando…</span>' : cadN.erro || cadN.semCatalogo ? '<span class="sm mut">—</span>' : cadN.ativos ? `<span class="badge sev-alerta">${cadN.ativos} item(ns)</span>` : '<span class="badge sev-ok">nenhum</span>'}</span><span class="sm mut">${cadN && cadN.validados ? cadN.validados + ' validado(s)' : ''}</span></button>`;
    const contarCad = n => { if (!location.hash.includes(p.id)) return; cadN = n; const b = $('#fases [data-fase="cadastro"]'); if (b) b.outerHTML = cadAba(); };
    const abrirCad = () => painelCadastro(p, $('#cadPainel'), contarCad);
    const abas = () => ORDEM.map((fz, n) => { const u = porFase[fz][0]; return `<button class="fz${fz === fase ? ' on' : ''}" data-fase="${fz}"><span class="fzn">${FASE_NUM[fz]}</span><b>${FASE_CURTA[fz]}</b><span class="fzs">${u ? chipsResumo(u.resumo) : '<span class="sm mut">não analisada</span>'}</span><span class="sm mut">${porFase[fz].length ? porFase[fz].length + (fz === 'nf_entrada' ? ' validação(ões)' : ' análise(s)') : ''}</span></button>`; }).join('') + cadAba();
    view().innerHTML = `${voltarBtn('painel')}<div class="top"><div><div class="eb">Processo</div><h1 class="tt">IP ${esc(p.ref_cliente)} <span>${esc(p.ref_agil || '')}</span></h1>
      <div class="sub">${esc(p.invoice ? 'Invoice ' + p.invoice : 'Invoice ainda não lida')} · ${esc(p.exportador || IMP.nome)} · <span class="badge st-${p.status}">${p.status === 'aberto' ? 'Em aberto' : p.status === 'registrado' ? 'Registrado' + (p.duimp ? ' · ' + p.duimp : '') : 'Cancelado'}</span> ${pronto ? '<span class="badge sev-ok">Pronto para registro</span>' : ''}</div></div>
      <div class="acts"><button class="bt2" id="bEdit">Editar referências</button>${p.status === 'aberto' ? '<button class="bt2" id="bReg">Marcar como registrado</button>' : '<button class="bt2" id="bReab">Reabrir</button>'}${EU.papel === 'master' ? '<button class="bt2" id="bExcl" style="color:var(--err)">Excluir processo</button>' : ''}</div></div>
      ${als.filter(a => a.status === 'aberto').length ? `<div class="banner al"><div><div class="t">${als.filter(a => a.status === 'aberto').length} alerta(s) de mudança no catálogo</div><div class="d">Itens deste processo mudaram no catálogo depois da última análise. Revise numerário, BL/CE, planilha de diferimento de ICMS e rode a fase de novo. Os alertas estão no fim desta página.</div></div><button class="bt2" onclick="document.getElementById('cAlertas').scrollIntoView({behavior:'smooth'})">Ver alertas</button></div>` : ''}
      <div class="fases" id="fases">${abas()}</div>
      <div id="painelFase">${painel(fase)}</div>
      <details class="card"><summary><b>Todos os documentos do processo</b> <span class="sm mut">(${docs.length})</span></summary>${docs.length ? `<div class="tbw" style="margin-top:12px"><table class="tb"><thead><tr><th>Tipo</th><th>Arquivo</th><th>Enviado por</th><th>Data</th><th></th></tr></thead><tbody>${docs.map(d => linhaDoc(Object.assign({}, d, { usadoEm: undefined }))).join('')}</tbody></table></div>` : '<div class="empty">Nenhum documento.</div>'}</details>
      ${als.length ? `<div class="card" id="cAlertas"><h2>Alertas de mudança no catálogo</h2><p class="sm mut">Gerados quando uma nova versão do catálogo altera item deste processo. Revise o que foi afetado, rode a fase de novo e marque como resolvido.</p>${als.filter(a => a.status === 'aberto').length > 1 ? `<div class="acts" style="margin-bottom:8px"><button class="bt2" data-res-todos="1">Resolver todos (${als.filter(a => a.status === 'aberto').length})</button></div>` : ''}<div class="tbw"><table class="tb"><thead><tr><th>Data</th><th>Código interno</th><th>Mudança</th><th>Status</th></tr></thead><tbody>${als.map(a => { const antes = a.antes || {}, depois = (a.depois || [])[0] || {}; return `<tr><td>${dataHora(a.criado_em)}</td><td class="mono">${esc(a.codigo_interno)}</td><td>${esc(ncmTexto(a.mensagem))}<div class="sm mut">Antes: produto ${esc(antes.produto || '—')} v${esc(antes.versao || '—')} · NCM ${U.fmtNcm(antes.ncm_catalogo)} → agora: ${depois.codigo ? `produto ${esc(depois.codigo)} v${esc(depois.versao || '—')} · NCM ${U.fmtNcm(depois.ncm)}` : 'sem produto ativo'}</div></td><td>${a.status === 'aberto' ? `<button class="bt2" data-res="${a.id}">Resolver</button>` : `<span class="badge sev-ok">resolvido</span><div class="sm mut">${esc(nomeUsuario(a.resolvido_por))}${a.nota ? ' · ' + esc(a.nota) : ''}</div>`}</td></tr>`; }).join('')}</tbody></table></div></div>` : ''}`;
    const trocarFase = fz => { fase = fz; history.replaceState(null, '', '#p-' + p.id + '~' + fz); PILHA[PILHA.length - 1] = 'p-' + p.id + '~' + fz; $('#fases').innerHTML = abas(); $('#painelFase').innerHTML = painel(fz); if (fz === 'cadastro') abrirCad(); };
    if (!faseQ) { history.replaceState(null, '', '#p-' + p.id + '~' + fase); PILHA[PILHA.length - 1] = 'p-' + p.id + '~' + fase; }
    if (fase === 'cadastro') abrirCad();
    else dadosCadastro(p).then(S => contarCad(contagemCadastro(S))).catch(e => { console.warn('cadastro', e); contarCad({ erro: true }); });
    const rean = async fases => {
      const m = modal({ titulo: 'Reanalisando', corpo: '<p class="sm" id="rePr">Preparando…</p>', botoes: [] });
      try {
        let an = null;
        for (const fz of fases) an = fz === 'nf_entrada' ? await reanalisarNF(p, t => { const e = $('#rePr', m.el); if (e && t) e.textContent = t; }) : fz === 'pos_registro' ? await reanalisarPos(p, t => { const e = $('#rePr', m.el); if (e && t) e.textContent = t; }) : await reanalisar(p, fz, t => { const e = $('#rePr', m.el); if (e && t) e.textContent = `${FASES[fz]}: ${t}`; });
        m.fechar(); toast(fases.length > 1 ? 'As duas fases foram reanalisadas.' : 'Reanálise concluída.'); contadores();
        location.hash = fases.length > 1 ? 'p-' + p.id + '-' + Date.now() : 'a-' + an.id;
      } catch (e) { m.fechar(); toast(erroMsg(e), true); }
    };
    const bX = $('#bExcl');
    if (bX) bX.onclick = () => modal({
      titulo: 'Excluir processo', corpo: `<p>Isto apaga o processo <b>IP ${esc(p.ref_cliente)}</b>, com ${anals.length} análise(s), ${docs.length} documento(s), ocorrências, alertas e PDFs. Não tem como desfazer.</p><label class="f">Para confirmar, digite a referência do cliente (${esc(p.ref_cliente)})</label><input class="in" id="xRef">`,
      botoes: [{ txt: 'Cancelar' }, { txt: 'Excluir definitivamente', cls: 'bt er', acao: async f => {
        if ($('#xRef', f).value.trim() !== p.ref_cliente) { toast('A referência digitada não confere.', true); return false; }
        const arqs = docs.map(d => d.storage_path).concat(anals.map(a => a.pdf_path)).filter(Boolean);
        for (let k = 0; k < arqs.length; k += 100) await sb.storage.from('confere').remove(arqs.slice(k, k + 100));
        await dados(sb.from('confere_processos').delete().eq('id', p.id));
        toast('Processo excluído.'); contadores(); location.hash = 'painel';
      } }]
    });
    // alertas de catálogo: resolvidos aqui mesmo, um a um ou todos de uma vez
    const resolverAlertas = ids => modal({ titulo: ids.length > 1 ? `Resolver ${ids.length} alertas` : 'Resolver alerta', corpo: `<label class="f">O que foi feito</label><textarea class="in" id="aNota" placeholder="Ex.: numerário reemitido, CE retificado, fase 3 rodada de novo (análise nº 4)"></textarea>`, botoes: [{ txt: 'Cancelar' }, { txt: 'Marcar como resolvido', cls: 'bt ok', acao: async f => { await dados(sb.from('confere_alertas').update({ status: 'resolvido', nota: $('#aNota', f).value.trim() || null, resolvido_por: EU.email, resolvido_em: new Date().toISOString() }).in('id', ids)); toast(ids.length > 1 ? `${ids.length} alertas resolvidos.` : 'Alerta resolvido.'); contadores(); rota(); } }] });
    view().onclick = e => {
      const rs1 = e.target.closest('[data-res]'); if (rs1) return resolverAlertas([rs1.dataset.res]);
      if (e.target.closest('[data-res-todos]')) return resolverAlertas(als.filter(a => a.status === 'aberto').map(a => a.id));
      const fb = e.target.closest('[data-fase]'); if (fb) return trocarFase(fb.dataset.fase);
      const nv = e.target.closest('[data-novos]'); if (nv) { location.hash = nv.dataset.novos === 'nf_entrada' ? 'nf-' + p.id : nv.dataset.novos === 'pos_registro' ? 'pos-' + p.id : 'nova-' + p.id + '~' + nv.dataset.novos; return; }
      const ab = e.target.closest('[data-abrir]'); if (ab) { location.hash = 'a-' + ab.dataset.abrir; return; }
      const ra = e.target.closest('[data-rean]'); if (ra) return rean([ra.dataset.rean]);
      const pdf = e.target.closest('[data-pdf]'); if (pdf) { e.stopPropagation(); return baixarArquivo(pdf.dataset.pdf, pdf.dataset.pdf.split('/').pop()); }
      const gp = e.target.closest('[data-gpdf]'); if (gp) { e.stopPropagation(); location.hash = 'a-' + gp.dataset.gpdf + '-pdf'; return; }
      const d = e.target.closest('[data-doc]'); if (d) return baixarArquivo(d.dataset.doc, d.dataset.nome);
      const rl = e.target.closest('[data-reler]'); if (rl) return lerNovamente(p, docs.find(x => x.id === rl.dataset.reler));
      const pb = e.target.closest('[data-pbib]'); if (pb) { const d = docs.find(x => x.id === pb.dataset.pbib); return porNaBiblioteca({ arquivo_nome: d.arquivo_nome, storage_path: d.storage_path, tipo: d.tipo === 'packing' ? 'packing' : 'invoice', processo_ref: p.ref_cliente }); }
      const tr = e.target.closest('tr[data-a]'); if (tr) location.hash = 'a-' + tr.dataset.a;
    };
    $('#bEdit').onclick = () => modal({
      titulo: 'Referências do processo', corpo: `<div class="row r2"><div><label class="f">Ref. cliente (IP)</label><input class="in" id="eRc" value="${esc(p.ref_cliente)}"></div><div><label class="f">Ref. Ágil</label><input class="in" id="eRa" value="${esc(p.ref_agil || '')}"></div></div><label class="f">Observações</label><textarea class="in" id="eOb">${esc(p.observacoes || '')}</textarea>`,
      botoes: [{ txt: 'Cancelar' }, { txt: 'Salvar', cls: 'bt', acao: async f => { await dados(sb.from('confere_processos').update({ ref_cliente: $('#eRc', f).value.trim() || p.ref_cliente, ref_agil: $('#eRa', f).value.trim() || null, observacoes: $('#eOb', f).value, atualizado_em: new Date().toISOString() }).eq('id', p.id)); toast('Processo atualizado.'); rota(); } }]
    });
    const bReg = $('#bReg');
    if (bReg) bReg.onclick = () => modal({
      titulo: 'Marcar como registrado', corpo: `<p class="sm mut">Processos registrados deixam de receber alertas de mudança no catálogo.</p><label class="f">Número da DUIMP</label><input class="in" id="rDu" placeholder="26BR0000000000-0">`,
      botoes: [{ txt: 'Cancelar' }, { txt: 'Confirmar registro', cls: 'bt ok', acao: async f => { await dados(sb.from('confere_processos').update({ status: 'registrado', duimp: $('#rDu', f).value.trim() || null, registrado_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }).eq('id', p.id)); toast('Processo marcado como registrado.'); rota(); } }]
    });
    const bReab = $('#bReab');
    if (bReab) bReab.onclick = async () => { await dados(sb.from('confere_processos').update({ status: 'aberto', atualizado_em: new Date().toISOString() }).eq('id', p.id)); toast('Processo reaberto.'); rota(); };
  }

  /* ---------------- itens não publicados no catálogo: planilha de cadastro do Sigra ---------------- */
  // Itens do processo cujo código interno não existe no catálogo vigente. O Confere sugere denominação,
  // descrição, NCM e operadores com o que leu nos documentos; o analista revisa, valida e baixa a planilha.
  const SIT_CAD = { pendente: ['Pendente', 'sev-alerta'], validado: ['Validado', 'sev-ok'], na_planilha: ['Na planilha', 'sev-info'], cadastrado: ['No catálogo', 'sev-ok'] };
  async function dadosCadastro(p) {
    await carregarCatalogo();
    const imp = p.importador_id || IMP.id;
    const ult = fz => dados(sb.from('confere_analises').select('id,numero,fase,criado_em,itens:resultado->itens').eq('processo_id', p.id).eq('fase', fz).order('criado_em', { ascending: false }).limit(1));
    const [a1, a2, a3, salvos, ops] = await Promise.all([ult('pre_registro'), ult('invoice_catalogo'), ult('pre_alerta'),
      dados(sb.from('confere_cadastro_itens').select('*').eq('processo_id', p.id)),
      dados(sb.from('confere_operadores_sigra').select('*').eq('importador_id', imp))]);
    const analises = [...a1, ...a2, ...a3].map(a => ({ fase: a.fase, numero: a.numero, itens: a.itens || (a.resultado && a.resultado.itens) || [] }));
    const S = { p, imp, ops, analises, semCatalogo: !CAT, linhas: [], desativados: [] };
    if (!CAT) return S;
    const m = C.cadastro.montar(analises, CAT, ops);
    S.desativados = m.desativados;
    S.linhas = m.itens.map(i => ({ codigo: i.codigo, chave: i.chave, info: i, row: null }));
    salvos.forEach(r => {
      const k = U.normCod(r.codigo), l = S.linhas.find(x => x.chave === k);
      if (l) l.row = r; else S.linhas.push({ codigo: r.codigo, chave: k, info: null, row: r });
    });
    S.linhas.forEach(l => { const q = K.consultarCatalogo(CAT, l.codigo); l.noCatalogo = q.status === 'nao_encontrado' ? null : q; });
    // item que já entrou no catálogo: fica registrado como cadastrado
    const novos = S.linhas.filter(l => l.noCatalogo && l.row && l.row.situacao !== 'cadastrado');
    if (novos.length) {
      const agora = new Date().toISOString();
      try { await dados(sb.from('confere_cadastro_itens').update({ situacao: 'cadastrado', cadastrado_em: agora }).in('id', novos.map(l => l.row.id))); novos.forEach(l => Object.assign(l.row, { situacao: 'cadastrado', cadastrado_em: agora })); } catch (e) { console.warn('cadastro', e); }
    }
    return S;
  }
  const sitCad = l => l.noCatalogo ? 'cadastrado' : (l.row && l.row.situacao !== 'cadastrado' ? l.row.situacao : 'pendente');
  const validadoCad = l => sitCad(l) !== 'pendente' && !!(l.row && l.row.validado_em);
  const contagemCadastro = S => {
    const at = S.linhas.filter(l => sitCad(l) !== 'cadastrado');
    return { ativos: at.length, validados: at.filter(validadoCad).length, semCatalogo: S.semCatalogo };
  };
  function sugeridoCad(S, l, campo) {
    if (!l.info) return '';
    if (campo === 'operadores') return C.cadastro.operadoresDoFabricante(l.info.fabricante, S.ops).map(o => o.sigra_id).join(', ');
    return l.info.sugestao[campo] || '';
  }
  function valorCad(S, l, campo) {
    const r = l.row;
    if (r && r[campo] != null && !(campo === 'operadores' && !String(r[campo]).trim())) return r[campo];
    return sugeridoCad(S, l, campo);
  }
  const valoresCad = (S, l) => ({ codigo: l.codigo, denominacao: valorCad(S, l, 'denominacao'), descricao: valorCad(S, l, 'descricao'), ncm: valorCad(S, l, 'ncm'), operadores: valorCad(S, l, 'operadores'), fabricante: (l.info && l.info.fabricante.nome) || (l.row && l.row.fabricante) || '', fabricantePais: (l.info && l.info.fabricante.pais) || (l.row && l.row.fabricante_pais) || '' });
  // linha nova para o banco: todas com as mesmas chaves (insert em lote)
  function linhaCadNova(S, l, extra) {
    const f = (l.info && l.info.fabricante) || {}, agora = new Date().toISOString();
    return Object.assign({
      processo_id: S.p.id, codigo: l.codigo, denominacao: valorCad(S, l, 'denominacao'), descricao: valorCad(S, l, 'descricao'), ncm: valorCad(S, l, 'ncm'),
      operadores: null, fabricante: f.nome || null, fabricante_pais: f.pais || null,
      origem: l.info ? { analises: l.info.analises, fontes: l.info.fontes, sugestao: l.info.sugestao, totvs: f.totvs || [] } : {},
      situacao: 'pendente', validado_por: null, validado_em: null, planilha_por: null, planilha_em: null, atualizado_por: EU.email, atualizado_em: agora
    }, extra || {});
  }
  async function gravarCad(S, l, patch) {
    const agora = new Date().toISOString();
    if (l.row) {
      const [r] = await dados(sb.from('confere_cadastro_itens').update(Object.assign({ atualizado_por: EU.email, atualizado_em: agora }, patch)).eq('id', l.row.id).select());
      l.row = r || Object.assign(l.row, patch);
    } else {
      const [r] = await dados(sb.from('confere_cadastro_itens').insert(linhaCadNova(S, l, patch)).select());
      l.row = r;
    }
  }
  // fabricantes dos itens pendentes, agrupados (o mesmo fabricante pode vir pelo nome da invoice ou pelo código do TOTVS)
  function fabricantesCad(S) {
    const grupos = [];
    S.linhas.filter(l => sitCad(l) !== 'cadastrado' && l.info).forEach(l => {
      const f = l.info.fabricante, ch = C.cadastro.chavesFabricante(f);
      if (!ch.length) return;
      let g = grupos.find(x => ch.some(c => x.chaves.has(c)));
      if (!g) { g = { nome: f.nome, pais: f.pais, totvs: new Set(), chaves: new Set(), itens: [] }; grupos.push(g); }
      if (!g.nome && f.nome) g.nome = f.nome;
      if (!g.pais && f.pais) g.pais = f.pais;
      ch.forEach(c => g.chaves.add(c)); (f.totvs || []).forEach(c => g.totvs.add(c)); g.itens.push(l.codigo);
    });
    grupos.forEach(g => { g.ops = S.ops.filter(o => (o.chaves || []).some(c => g.chaves.has(c)) || (o.nome && g.chaves.has(C.cadastro.chaveNome(o.nome)))); });
    return grupos;
  }
  function htmlStatusCad(S, l) {
    const s = sitCad(l), [nome, cls] = SIT_CAD[s];
    const v = valoresCad(S, l), pend = s === 'pendente' || s === 'na_planilha' ? C.cadastro.pendencias(v) : [];
    const quando = s === 'validado' && l.row ? ` <span class="sm mut">${esc(nomeUsuario(l.row.validado_por))} · ${dataCurta(l.row.validado_em)}</span>` : s === 'na_planilha' && l.row ? ` <span class="sm mut">${dataCurta(l.row.planilha_em)}${l.row.validado_em ? ' · validado' : ''}</span>` : '';
    // aviso sobre o texto sugerido some quando o analista já reescreveu a descrição
    const reescrita = l.info && String(v.descricao || '') !== String(l.info.sugestao.descricao || '');
    const av = l.info ? l.info.avisos.filter(a => !(a.bloqueia && pend.length) && !(reescrita && (a.tipo === 'idioma' || a.tipo === 'descricao'))) : [];
    const mudou = l.info && l.row && ['denominacao', 'descricao', 'ncm'].some(c => l.row[c] != null && String(l.row[c]) !== String(l.info.sugestao[c] || ''));
    return `<span class="badge ${cls}">${nome}</span>${quando}
      ${pend.length ? `<div class="sm" style="color:var(--err);margin-top:4px">${s === 'na_planilha' ? 'Pendência na planilha' : 'Pendência'}: ${esc(pend.join('; '))}.</div>` : ''}
      ${av.map(a => `<div class="sm" style="color:#b8620e;margin-top:4px">${esc(a.texto)}</div>`).join('')}
      ${!l.info ? '<div class="sm mut" style="margin-top:4px">Não aparece mais na última análise das fases.</div>' : ''}
      ${l.info ? `<div class="sm mut" style="margin-top:4px">Descrição: ${esc(l.info.fontes.descricao || '—')} · NCM: ${esc(l.info.fontes.ncm || '—')}</div>` : ''}
      ${l.info && l.info.descricoes.length > 1 ? `<details style="margin-top:4px"><summary class="sm" style="cursor:pointer;color:var(--blue)">Textos dos documentos (${l.info.descricoes.length})</summary>${l.info.descricoes.map((d, k) => `<div class="sm" style="margin-top:6px"><b>${esc(d.fonte)}:</b> ${esc(d.texto)} <button class="bt3" data-cad-usar="${k}">usar este</button></div>`).join('')}</details>` : ''}
      ${mudou ? '<div style="margin-top:2px"><button class="bt3" data-cad-sug="1" title="Volta denominação, descrição e NCM para o que o Confere sugeriu">voltar à sugestão</button></div>' : ''}`;
  }
  // altura da caixa de texto conforme o tamanho do texto (caracteres por linha aproximados)
  const altura = (t, porLinha, max) => Math.min(max, 26 + 18 * Math.max(2, Math.ceil(String(t || '').length / porLinha)));
  function htmlLinhaCad(S, l) {
    const s = sitCad(l), v = valoresCad(S, l), trava = s === 'cadastrado';
    const f = (l.info && l.info.fabricante) || { nome: l.row && l.row.fabricante };
    const den = String(v.denominacao || '');
    return `<tr data-cad="${esc(l.chave)}">
      <td style="text-align:center"><input type="checkbox" data-cad-val ${validadoCad(l) ? 'checked' : ''} ${trava ? 'disabled' : ''} title="Validar o item"></td>
      <td><b class="mono">${esc(l.codigo)}</b>${f.nome ? `<div class="sm mut">${esc(f.nome)}</div>` : ''}</td>
      <td><textarea class="in" data-campo="denominacao" ${trava ? 'disabled' : ''} style="min-height:${altura(den, 18, 170)}px">${esc(den)}</textarea><div class="sm ${den.length > C.cadastro.MAX_DENOMINACAO ? '' : 'mut'}" data-cnt style="${den.length > C.cadastro.MAX_DENOMINACAO ? 'color:var(--err)' : ''}">${den.length}/${C.cadastro.MAX_DENOMINACAO}</div></td>
      <td><textarea class="in" data-campo="descricao" ${trava ? 'disabled' : ''} style="min-height:${altura(v.descricao, 27, 320)}px">${esc(v.descricao)}</textarea></td>
      <td><input class="in" data-campo="ncm" ${trava ? 'disabled' : ''} value="${esc(U.fmtNcm(v.ncm) || v.ncm || '')}" style="min-width:108px"></td>
      <td><input class="in" data-campo="operadores" ${trava ? 'disabled' : ''} value="${esc(v.operadores)}" placeholder="ID no Sigra" style="min-width:100px"></td>
      <td data-st>${htmlStatusCad(S, l)}</td></tr>`;
  }
  function htmlCadastro(S) {
    if (S.semCatalogo) return '<div class="card empty">Carregue o Catálogo de Produtos (menu Catálogo) para o Confere saber quais itens ainda não estão publicados.</div>';
    const temItens = S.analises.some(a => (a.itens || []).length);
    const ativos = S.linhas.filter(l => sitCad(l) !== 'cadastrado'), feitos = S.linhas.filter(l => sitCad(l) === 'cadastrado');
    const n = s => ativos.filter(l => sitCad(l) === s).length;
    const prontos = ativos.filter(validadoCad).length;
    const semPend = ativos.filter(l => !validadoCad(l) && !C.cadastro.pendencias(valoresCad(S, l)).length).length;
    const faltando = ativos.filter(l => C.cadastro.pendencias(valoresCad(S, l)).length).length;
    const grupos = fabricantesCad(S);
    const cab = `<div class="card"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start"><div><h2 style="margin:0 0 4px">Itens não publicados no Catálogo de Produtos</h2>
      <p class="cs" style="margin:0">Itens deste processo cujo código interno não existe no catálogo vigente${CAT && CAT.meta.geradoEm ? ' (gerado em ' + dataCurta(CAT.meta.geradoEm) + ')' : ''}. O Confere preenche a planilha de cadastro do Sigra com o que já leu nos documentos. Revise os itens e extraia a planilha para subir no Sigra. Validar item por item é opcional e marca o que já foi revisado.</p></div>
      <div class="acts"><button class="bt2" id="cadAtualizar" title="Lê de novo as análises e o catálogo">Atualizar</button></div></div>
      ${ativos.length ? `<div class="chips" style="margin:12px 0 4px"><span class="badge sev-alerta">${n('pendente')} pendente(s)</span><span class="badge sev-ok">${n('validado')} validado(s)</span>${n('na_planilha') ? `<span class="badge sev-info">${n('na_planilha')} na planilha</span>` : ''}${feitos.length ? `<span class="badge sev-ok">${feitos.length} já no catálogo</span>` : ''}</div>
      <div class="acts" style="margin-top:12px"><button class="bt" id="cadBaixar">Extrair planilha de cadastro (${ativos.length} ${ativos.length === 1 ? 'item' : 'itens'})</button>${prontos && prontos < ativos.length ? `<button class="bt2" id="cadBaixarVal">Extrair só os validados (${prontos})</button>` : ''}${semPend ? `<button class="bt2" id="cadValTodos">${semPend === 1 ? 'Validar 1 item sem pendência' : `Validar os ${semPend} itens sem pendência`}</button>` : ''}</div>
      <p class="sm mut" style="margin-top:8px">A planilha sai no modelo do Sigra (abas Itens e Operadores), com tudo o que o Confere conseguiu preencher a partir dos documentos do processo. Cód. Registro fica em branco: quem atribui é o Portal Único depois do registro.${faltando ? ` <b style="color:#b8620e">${faltando} ${faltando === 1 ? 'item ainda tem' : 'itens ainda têm'} informação faltando (veja a coluna Situação): completar aqui ou na planilha antes de subir no Sigra.</b>` : ''}</p>` : ''}</div>`;
    if (!temItens && !S.linhas.length) return cab + '<div class="card empty">Rode a Fase 1, a Fase 2 ou a Fase Extra para o Confere identificar os itens do processo.</div>';
    if (!ativos.length) return cab + `<div class="card empty">${feitos.length ? 'Todos os itens já estão no catálogo.' : 'Todos os itens das análises deste processo já estão no catálogo.'}</div>${S.desativados.length ? htmlDesativados(S) : ''}${feitos.length ? htmlFeitos(S, feitos) : ''}`;
    const ops = `<div class="card"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">Operadores (fabricantes)</h2>
      <div class="acts"><label class="bt2" style="cursor:pointer">Carregar operadores de uma planilha do Sigra<input type="file" id="cadOpsArq" accept=".xlsx,.xls,.csv" class="hide"></label></div></div>
      <p class="sm mut" style="margin:6px 0 10px">O ID do operador é gerado pelo Sigra quando o fabricante é criado lá. Informe uma vez e o Confere sugere nas próximas planilhas. Se o fabricante ainda não existe no Sigra, crie primeiro e traga o ID. A planilha carregada precisa ter a aba Operadores (ID, Nome, Cidade, Estado, País, CNPJ) deste cliente.</p>
      ${grupos.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Fabricante (invoice)</th><th>País</th><th>Cód. TOTVS</th><th>Itens</th><th>Operador no Sigra</th><th></th></tr></thead><tbody>${grupos.map((g, k) => `<tr><td><b>${esc(g.nome || '—')}</b></td><td>${esc(g.pais || '—')}</td><td class="mono">${esc([...g.totvs].join(', ') || '—')}</td><td title="${esc(g.itens.join(', '))}">${g.itens.length}</td>
        <td>${g.ops.length ? g.ops.map(o => `<div><b>ID ${esc(o.sigra_id)}</b> · ${esc(o.nome)}${o.cidade ? ' · ' + esc(o.cidade) : ''}${o.pais ? ' · ' + esc(o.pais) : ''}</div>`).join('') : '<span class="badge sev-alerta">não informado</span>'}</td>
        <td><button class="bt3" data-cad-op="${k}">${g.ops.length ? 'editar' : 'informar ID do Sigra'}</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum fabricante identificado nos itens. Informe o ID do operador direto na coluna Operadores.</div>'}</div>`;
    const tab = `<div class="card"><h2>Itens para cadastro</h2><p class="sm mut" style="margin:0 0 10px">As alterações são gravadas ao sair do campo. Alterar um item validado faz ele voltar para pendente.</p>
      <div class="tbw"><table class="tb" id="cadTab"><thead><tr><th title="Validar">OK</th><th>Código (Identificador)</th><th style="width:22%">Denominação</th><th style="width:34%">Descrição</th><th>NCM</th><th>Operadores</th><th style="width:22%">Situação</th></tr></thead><tbody>${ativos.map(l => htmlLinhaCad(S, l)).join('')}</tbody></table></div></div>`;
    return cab + ops + tab + (S.desativados.length ? htmlDesativados(S) : '') + (feitos.length ? htmlFeitos(S, feitos) : '');
  }
  const htmlDesativados = S => `<div class="card"><h2>Itens com produto desativado no catálogo</h2><p class="sm mut">Estes códigos existem no catálogo, mas sem produto ativo. Não entram na planilha de cadastro: o caminho é reativar ou criar nova versão no Portal Único.</p><div class="sm">${S.desativados.map(d => `<span class="mono">${esc(d.codigo)}</span> (produto ${esc(d.produtos.join(', '))})`).join(' · ')}</div></div>`;
  const htmlFeitos = (S, l) => `<details class="card"><summary><b>Já publicados no catálogo</b> <span class="sm mut">(${l.length})</span></summary><div class="tbw" style="margin-top:12px"><table class="tb"><thead><tr><th>Código</th><th>Produto no catálogo</th><th>Na planilha em</th></tr></thead><tbody>${l.map(x => `<tr><td class="mono">${esc(x.codigo)}</td><td>${x.noCatalogo && x.noCatalogo.produto ? esc(x.noCatalogo.produto.codigo + ' v' + x.noCatalogo.produto.versao) : '—'}</td><td>${x.row && x.row.planilha_em ? dataCurta(x.row.planilha_em) : '—'}</td></tr>`).join('')}</tbody></table></div></details>`;

  function modalOperador(S, g, aoSalvar) {
    const o = g.ops[0] || null;
    const ini = o || { sigra_id: '', nome: String(g.nome || '').toUpperCase(), cidade: '', estado: '', pais: C.cadastro.paisSigra(g.pais), cnpj: '' };
    modal({
      titulo: 'Operador no Sigra · ' + (g.nome || 'fabricante'),
      corpo: `<p class="sm mut" style="margin-top:0">Fabricante na invoice: <b>${esc(g.nome || '—')}</b>${g.pais ? ' (' + esc(g.pais) + ')' : ''}${g.totvs.size ? ' · código TOTVS ' + esc([...g.totvs].join(', ')) : ''}. Copie os dados do operador como estão no Sigra.</p>
        <div class="row r2"><div><label class="f">ID no Sigra</label><input class="in" id="opId" value="${esc(ini.sigra_id)}" placeholder="só números"></div><div><label class="f">País</label><input class="in" id="opPais" value="${esc(ini.pais || '')}" placeholder="ex.: China, Republica Popular"></div></div>
        <label class="f">Nome</label><input class="in" id="opNome" value="${esc(ini.nome || '')}">
        <div class="row r2"><div><label class="f">Cidade</label><input class="in" id="opCid" value="${esc(ini.cidade || '')}"></div><div><label class="f">Estado</label><input class="in" id="opUf" value="${esc(ini.estado || '')}"></div></div>
        <label class="f">CNPJ</label><input class="in" id="opCnpj" value="${esc(ini.cnpj || '')}" placeholder="em branco para fabricante estrangeiro">`,
      botoes: [{ txt: 'Cancelar' }, { txt: 'Salvar', cls: 'bt', acao: async f => {
        const id = $('#opId', f).value.trim(), nome = $('#opNome', f).value.trim();
        if (!/^\d+$/.test(id)) { toast('Informe o ID numérico do operador no Sigra.', true); return false; }
        if (!nome) { toast('Informe o nome do operador.', true); return false; }
        const campos = { nome, cidade: $('#opCid', f).value.trim() || null, estado: $('#opUf', f).value.trim() || null, pais: $('#opPais', f).value.trim() || null, cnpj: $('#opCnpj', f).value.trim() || null, atualizado_por: EU.email, atualizado_em: new Date().toISOString() };
        const chaves = [...g.chaves];
        const mesmo = S.ops.find(x => String(x.sigra_id) === id);
        // o ID mudou: as chaves deste fabricante saem do operador antigo
        for (const ant of g.ops.filter(x => String(x.sigra_id) !== id)) await dados(sb.from('confere_operadores_sigra').update({ chaves: (ant.chaves || []).filter(c => !g.chaves.has(c)), atualizado_por: EU.email, atualizado_em: new Date().toISOString() }).eq('id', ant.id));
        if (mesmo) await dados(sb.from('confere_operadores_sigra').update(Object.assign(campos, { chaves: [...new Set([...(mesmo.chaves || []), ...chaves])] })).eq('id', mesmo.id));
        else await dados(sb.from('confere_operadores_sigra').insert(Object.assign(campos, { importador_id: S.imp, sigra_id: id, chaves })));
        toast('Operador salvo.');
        await aoSalvar();
      } }]
    });
  }
  // aba Operadores de uma planilha do Sigra (o mesmo modelo usado na subida)
  async function carregarOperadoresSigra(S, file) {
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const nome = wb.SheetNames.find(n => /operador/i.test(n)) || wb.SheetNames[0];
    const l = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, defval: '' });
    const iH = l.findIndex(r => r.some(v => /^id$/i.test(String(v).trim())) && r.some(v => /^nome$/i.test(String(v).trim())));
    if (iH < 0) throw new Error('Não achei a aba Operadores com as colunas ID e Nome.');
    const cab = l[iH].map(v => U.semAc(String(v)).trim().toLowerCase());
    const col = n => cab.indexOf(n);
    const lidos = l.slice(iH + 1).map(r => ({ sigra_id: String(r[col('id')] == null ? '' : r[col('id')]).trim().replace(/\.0+$/, ''), nome: String(r[col('nome')] || '').trim(), cidade: col('cidade') >= 0 ? String(r[col('cidade')] || '').trim() : '', estado: col('estado') >= 0 ? String(r[col('estado')] || '').trim() : '', pais: col('pais') >= 0 ? String(r[col('pais')] || '').trim() : '', cnpj: col('cnpj') >= 0 ? String(r[col('cnpj')] || '').trim() : '' })).filter(o => /^\d+$/.test(o.sigra_id) && o.nome);
    if (!lidos.length) throw new Error('A aba Operadores não tem linhas com ID numérico e nome.');
    const agora = new Date().toISOString(), novos = [];
    let atualizados = 0;
    for (const o of lidos) {
      const ex = S.ops.find(x => String(x.sigra_id) === o.sigra_id);
      const campos = { nome: o.nome, cidade: o.cidade || null, estado: o.estado || null, pais: o.pais || null, cnpj: o.cnpj || null, atualizado_por: EU.email, atualizado_em: agora };
      if (ex) { await dados(sb.from('confere_operadores_sigra').update(Object.assign(campos, { chaves: [...new Set([...(ex.chaves || []), C.cadastro.chaveNome(o.nome)])] })).eq('id', ex.id)); atualizados++; }
      else if (!novos.some(x => x.sigra_id === o.sigra_id)) novos.push(Object.assign(campos, { importador_id: S.imp, sigra_id: o.sigra_id, chaves: [C.cadastro.chaveNome(o.nome)] }));
    }
    for (let k = 0; k < novos.length; k += 200) await dados(sb.from('confere_operadores_sigra').insert(novos.slice(k, k + 200)));
    return { novos: novos.length, atualizados };
  }
  async function baixarPlanilhaCadastro(S, linhas) {
    const pl = C.cadastro.linhasPlanilha(linhas.map(l => valoresCad(S, l)), S.ops);
    const blob = await ConferePlanilha.gerarCadastro({ abas: [
      { nome: 'Itens', colunas: C.cadastro.COLUNAS_ITENS, larguras: [29.88, 29.88, 29.88, 99.61, 29.88, 29.88, 29.88, 29.88], linhas: pl.itens },
      { nome: 'Operadores', colunas: C.cadastro.COLUNAS_OPERADORES, larguras: [12, 59.77, 20, 12, 28, 20], linhas: pl.operadores }
    ] });
    baixar(blob, `Cadastro_itens_IP_${nomeSeguro(S.p.ref_cliente)}.xlsx`);
    return pl;
  }

  async function painelCadastro(p, el, aoContar) {
    let S;
    const carregar = async () => {
      el.innerHTML = '<div class="card"><p class="sm mut">Lendo as análises do processo e o catálogo…</p></div>';
      S = await dadosCadastro(p);
      aoContar(contagemCadastro(S));
      el.innerHTML = htmlCadastro(S);
    };
    const redesenhar = () => { const y = window.scrollY; el.innerHTML = htmlCadastro(S); aoContar(contagemCadastro(S)); window.scrollTo(0, y); };
    const linhaDe = e => { const tr = e.target.closest('tr[data-cad]'); return tr ? [tr, S.linhas.find(l => l.chave === tr.dataset.cad)] : [null, null]; };
    const atualizarLinha = (tr, l) => { tr.querySelector('[data-st]').innerHTML = htmlStatusCad(S, l); const cb = tr.querySelector('[data-cad-val]'); if (cb) cb.checked = validadoCad(l); };
    try { await carregar(); } catch (e) { el.innerHTML = `<div class="card empty">Não foi possível montar a lista: ${esc(erroMsg(e))}</div>`; aoContar({ erro: true }); return; }
    el.oninput = e => {
      const t = e.target;
      if (t.dataset && t.dataset.campo === 'denominacao') { const c = t.closest('td').querySelector('[data-cnt]'); const n = t.value.trim().length; c.textContent = n + '/' + C.cadastro.MAX_DENOMINACAO; c.style.color = n > C.cadastro.MAX_DENOMINACAO ? 'var(--err)' : ''; }
    };
    el.onchange = async e => {
      const t = e.target;
      if (t.id === 'cadOpsArq') {
        const f = t.files[0]; t.value = '';
        if (!f) return;
        try { const r = await carregarOperadoresSigra(S, f); toast(`Operadores carregados: ${r.novos} novo(s), ${r.atualizados} atualizado(s).`); await carregar(); } catch (er) { toast(erroMsg(er), true); }
        return;
      }
      const [tr, l] = linhaDe(e);
      if (!l) return;
      try {
        if (t.matches('[data-cad-val]')) {
          const naPlanilha = sitCad(l) === 'na_planilha';
          if (t.checked) {
            const v = valoresCad(S, l), pend = C.cadastro.pendencias(v);
            if (pend.length) { t.checked = false; toast('Não dá para validar: ' + pend.join('; ') + '.', true); return; }
            await gravarCad(S, l, { denominacao: v.denominacao, descricao: v.descricao, ncm: U.ncmLimpa(v.ncm) || v.ncm, operadores: C.cadastro.listaIds(v.operadores).join(', '), situacao: naPlanilha ? 'na_planilha' : 'validado', validado_por: EU.email, validado_em: new Date().toISOString() });
          } else await gravarCad(S, l, { situacao: naPlanilha ? 'na_planilha' : 'pendente', validado_por: null, validado_em: null });
          redesenhar();
          return;
        }
        const campo = t.dataset.campo;
        if (!campo) return;
        let v = t.value.trim().replace(/\s+/g, ' ');
        if (campo === 'ncm') { v = (v.match(/\d/g) || []).join(''); t.value = U.fmtNcm(v) || v; }
        if (campo === 'operadores') { v = C.cadastro.listaIds(v).join(', '); t.value = v; }
        if (String(valorCad(S, l, campo)) === v) return;
        const volta = ['validado', 'na_planilha'].includes(sitCad(l));
        await gravarCad(S, l, Object.assign({ [campo]: v }, volta ? { situacao: 'pendente', validado_por: null, validado_em: null } : {}));
        if (volta) { toast('Item alterado: voltou para pendente. Valide de novo.'); redesenhar(); } else atualizarLinha(tr, l);
      } catch (er) { toast(erroMsg(er), true); }
    };
    el.onclick = async e => {
      const t = e.target;
      if (t.closest('#cadAtualizar')) { try { await carregar(); } catch (er) { toast(erroMsg(er), true); } return; }
      const op = t.closest('[data-cad-op]');
      if (op) { const g = fabricantesCad(S)[Number(op.dataset.cadOp)]; if (g) modalOperador(S, g, async () => { S.ops = await dados(sb.from('confere_operadores_sigra').select('*').eq('importador_id', S.imp)); redesenhar(); }); return; }
      const usar = t.closest('[data-cad-usar]'), sug = t.closest('[data-cad-sug]');
      if (usar || sug) {
        const [, l] = linhaDe(e);
        if (!l || !l.info) return;
        let patch;
        if (usar) {
          const d = l.info.descricoes[Number(usar.dataset.cadUsar)], pre = l.info.sugestao.descricao.startsWith(l.codigo + ' - ') ? l.codigo + ' - ' : '';
          patch = { descricao: pre + d.texto, denominacao: C.cadastro.denominacao(d.texto, pre) };
        } else patch = { denominacao: l.info.sugestao.denominacao, descricao: l.info.sugestao.descricao, ncm: l.info.sugestao.ncm };
        try { await gravarCad(S, l, Object.assign(patch, { situacao: 'pendente', validado_por: null, validado_em: null })); redesenhar(); } catch (er) { toast(erroMsg(er), true); }
        return;
      }
      const bt = t.closest('#cadValTodos, #cadBaixar, #cadBaixarVal');
      if (!bt) return;
      bt.disabled = true;
      try {
        const ativos = S.linhas.filter(l => sitCad(l) !== 'cadastrado'), agora = new Date().toISOString();
        if (bt.id === 'cadValTodos') {
          const alvo = ativos.filter(l => !validadoCad(l) && !C.cadastro.pendencias(valoresCad(S, l)).length);
          const extra = l => { const v = valoresCad(S, l); return { denominacao: v.denominacao, descricao: v.descricao, ncm: U.ncmLimpa(v.ncm) || v.ncm, operadores: C.cadastro.listaIds(v.operadores).join(', '), situacao: sitCad(l) === 'na_planilha' ? 'na_planilha' : 'validado', validado_por: EU.email, validado_em: agora }; };
          const novos = alvo.filter(l => !l.row);
          if (novos.length) {
            const rs = await dados(sb.from('confere_cadastro_itens').insert(novos.map(l => linhaCadNova(S, l, extra(l)))).select());
            rs.forEach(r => { const l = novos.find(x => x.codigo === r.codigo); if (l) l.row = r; });
          }
          for (const l of alvo.filter(x => x.row && !novos.includes(x))) await gravarCad(S, l, extra(l));
          toast(`${alvo.length} item(ns) validado(s).`);
          redesenhar();
          return;
        }
        // planilha completa (todos os itens fora do catálogo) ou só os validados
        const lin = bt.id === 'cadBaixarVal' ? ativos.filter(validadoCad) : ativos;
        if (!lin.length) { toast('Nenhum item para a planilha.', true); return; }
        const faltam = lin.filter(l => C.cadastro.pendencias(valoresCad(S, l)).length);
        const pl = await baixarPlanilhaCadastro(S, lin);
        const marca = { situacao: 'na_planilha', planilha_por: EU.email, planilha_em: agora };
        const novos = lin.filter(l => !l.row);
        if (novos.length) {
          const rs = await dados(sb.from('confere_cadastro_itens').insert(novos.map(l => linhaCadNova(S, l, marca))).select());
          rs.forEach(r => { const l = novos.find(x => x.codigo === r.codigo); if (l) l.row = r; });
        }
        const ids = lin.filter(l => l.row && !novos.includes(l)).map(l => l.row.id);
        if (ids.length) {
          const rs = await dados(sb.from('confere_cadastro_itens').update(marca).in('id', ids).select());
          lin.filter(l => ids.includes(l.row.id)).forEach(l => Object.assign(l.row, marca, (rs || []).find(r => r.id === l.row.id) || {}));
        }
        const fora = ativos.length - lin.length;
        toast(`Planilha gerada com ${lin.length} ${lin.length === 1 ? 'item' : 'itens'}.${fora ? ` ${fora} não validado(s) ficaram fora.` : ''}${faltam.length ? ` ${faltam.length} com informação faltando: completar antes de subir no Sigra.` : ''}${pl.semId.length ? ` ${pl.semId.length} fabricante(s) sem ID do Sigra foram para a aba Operadores só com nome e país.` : ''}${pl.semCadastro.length ? ` Operador(es) ${pl.semCadastro.join(', ')} sem nome no Confere: a aba Operadores saiu só com o ID.` : ''}`, !!(faltam.length || pl.semCadastro.length));
        redesenhar();
      } catch (er) { toast(erroMsg(er), true); } finally { bt.disabled = false; }
    };
  }

  // relê um documento já enviado (sem subir de novo); a leitura anterior fica guardada no histórico do documento
  async function lerNovamente(p, d) {
    if (!d) return;
    const m = modal({ titulo: 'Ler novamente · ' + d.arquivo_nome, corpo: '<p class="sm" id="rlPr">Baixando o arquivo…</p>', botoes: [] });
    const pr = t => { const e = $('#rlPr', m.el); if (e) e.textContent = t; };
    try {
      const { data: blob, error } = await sb.storage.from('confere').download(d.storage_path);
      if (error) throw error;
      const tipoMime = /\.pdf$/i.test(d.arquivo_nome) ? 'application/pdf' : /\.png$/i.test(d.arquivo_nome) ? 'image/png' : 'image/jpeg';
      const file = new File([blob], d.arquivo_nome, { type: tipoMime });
      const slot = d.tipo === 'invoice_packing' ? 'invoice' : d.tipo;
      const x = await lerArquivo(file, pr, slot);
      m.fechar();
      if (x.tipo === 'erro' || x.tipo === 'outro') throw new Error(x.erro || x.aviso || 'Não foi possível ler o documento.');
      // contagem de itens: compara com o outro documento comercial mais recente do processo
      const outros = await dados(sb.from('confere_documentos').select('id,tipo,extraido').eq('processo_id', p.id).neq('id', d.id).in('tipo', ['invoice', 'packing', 'invoice_packing']).order('enviado_em', { ascending: false }));
      const ref = {};
      outros.forEach(o => { const e = o.extraido || {}; if (e.invoice && !ref.invoice) ref.invoice = e.invoice; if (e.packing && !ref.packing) ref.packing = e.packing; });
      SLOTS_VIVOS = { ref, atual: x };
      const salvar = async () => {
        const [atual] = await dados(sb.from('confere_documentos').select('extraido').eq('id', d.id));
        const ant = (atual && atual.extraido) || {};
        const historico = (ant.historico || []).concat(ant.leitura ? [{ leitura: ant.leitura, substituidaEm: new Date().toISOString(), por: EU.email }] : []);
        const extraido = { invoice: x.invoice || null, packing: x.packing || null, bl: x.bl || x.blJunto || null, txt: null, relatorio: null, diferimento: null, leitura: Object.assign({}, x.leitura, { revisado: x.revisado || null, relidaEm: new Date().toISOString(), relidaPor: EU.email }), historico };
        await dados(sb.from('confere_documentos').update({ extraido }).eq('id', d.id));
        SLOTS_VIVOS = null;
        toast('Leitura atualizada. Agora use "Reanalisar" na fase deste documento.');
        rota();
      };
      const ctx = { fase: null, processoId: p.id, processoRef: p.ref_cliente };
      if (leituraPendente(x)) telaConferencia(slot, x, salvar, ctx);
      else modal({ titulo: 'Leitura concluída', corpo: `<p>${resumoDoc(slot, x)}</p><p class="sm mut">Nada a conferir: itens, totais e numeração fecham. Quer substituir a leitura anterior por esta?</p>`, botoes: [{ txt: 'Cancelar' }, { txt: 'Conferir mesmo assim', cls: 'bt2', acao: () => { telaConferencia(slot, x, salvar, ctx); } }, { txt: 'Usar esta leitura', cls: 'bt', acao: salvar }] });
    } catch (e) { m.fechar(); SLOTS_VIVOS = null; toast(erroMsg(e), true); }
  }

  /* ---------------- nova análise ---------------- */
  const SLOTS = {
    flexus: [['flexus', 'Itens da DUIMP (Flexus)', 'Arquivo CSV ou Excel exportado do Flexus com os itens da DUIMP (itensDuimp).']],
    invoice_catalogo: [['invoice', 'Invoice', 'PDF (com texto ou escaneado), imagem ou planilha, em português. Cada item precisa do código interno, NCM, descrição e fabricante.']],
    pre_alerta: [['invoice', 'Invoice', 'PDF (com texto ou escaneado), imagem ou planilha. Se o packing list (ou o BL) vier no mesmo arquivo ou em outra aba, é lido junto.'], ['packing', 'Packing list', 'Envie aqui se vier em arquivo separado.'], ['bl', 'BL (draft ou original)', 'PDF, imagem ou planilha.']],
    pre_registro: [['txt', 'TXT do TOTVS', 'Arquivo .txt gerado no ERP da Eletra (layout SIGAEIC).'], ['invoice', 'Invoice final', 'PDF, imagem ou planilha. Packing list no mesmo arquivo é lido junto.'], ['packing', 'Packing list final', 'Envie aqui se vier em arquivo separado.'], ['diferimento', 'Validação do diferimento de ICMS', 'Planilha de validação do diferimento (.xlsx).']]
  };
  // invoice em PDF: assinatura ou carimbo aparecem como imagem fora do topo da página (o topo costuma ter o logo)
  function assinaturaNoPdf(L) {
    if (L.ocr || L.ia) return 'escaneado';
    const seg = (L.segmentos || []).find(sg => sg.titulo === 'invoice');
    const pgs = seg && seg.paginas && seg.paginas.length ? seg.paginas : (L.imagens || []).map(p => p.numero);
    const caixas = (L.imagens || []).filter(p => pgs.includes(p.numero)).flatMap(p => p.caixas || []);
    return caixas.some(b => b.y0 > 0.2 && (b.x1 - b.x0) * (b.y1 - b.y0) < 0.5) ? 'imagem' : 'sem_imagem';
  }
  // opc.semIA: releitura da biblioteca (nunca chama a leitura por IA, que tem custo)
  async function lerArquivo(file, progresso, alvo, opc) {
    const buf = await file.arrayBuffer();
    const hash = await hashArquivo(buf);
    const nome = file.name;
    if (/\.(pdf|jpe?g|png)$/i.test(nome)) {
      const ehPdf = /\.pdf$/i.test(nome);
      const ia = opc && opc.semIA ? null : window.ConfereIA ? await window.ConfereIA.status() : null;
      const L = ehPdf ? await window.ConfereLeitor.lerPDF(buf, { nome, progresso, ia }) : await window.ConfereLeitor.lerImagem(file, { nome, progresso, ia });
      const leitura = { origem: L.ia && !L.ocr ? 'ia' : L.ocr ? 'ocr' : 'pdf', paginas: L.paginas, confianca: L.confianca, duvidosas: L.palavrasDuvidosas, tempo: L.tempo, segmentos: L.segmentos, ia: L.ia || null, avisos: L.avisos || [] };
      if (L.ia && window.ConfereIA) window.ConfereIA.status(true);
      const base = { file, buf, hash, nome, leitura, abasPdf: L.abas };
      const rel = C.lerRelatorio(L.abas);
      if (rel.itens.length) return Object.assign(base, { tipo: 'relatorio', relatorio: rel });
      // BL: título reconhecido, texto "BILL OF LADING" na página ou arquivo posto no quadro do BL
      L.abas.forEach(a => { if (!a.titulo && (alvo === 'bl' || /\bBILL\s+OF\s+LADING\b/.test(U.norm(a.texto || '')))) a.titulo = 'bl'; });
      const abasBl = L.abas.filter(a => a.titulo === 'bl');
      const bl = abasBl.length ? C.lerBL(abasBl) : null;
      // BL lido pela IA: o que o leitor não achou no layout vem direto dos campos transcritos
      const cIA = (abasBl.find(a => a.ia) || {}).campos;
      if (bl && cIA) {
        const nb = x => { const m = /(\d[\d.,]*)/.exec(String(x || '')); return m ? U.num(C.pdfgrade.normalizarNumero(m[1], abasBl[0].formatoNumerico)) : null; };
        if (bl.cab.container == null && cIA.container) bl.cab.container = String(cIA.container).replace(/\s/g, '');
        if (bl.cab.lacre == null && cIA.lacre) bl.cab.lacre = cIA.lacre;
        if (bl.cab.madeira == null && cIA.madeira) bl.cab.madeira = cIA.madeira;
        if (bl.cab.freteModalidade == null && /PREPAID|COLLECT/i.test(cIA.freteModalidade || '')) bl.cab.freteModalidade = /PREPAID/i.test(cIA.freteModalidade) ? 'PREPAID' : 'COLLECT';
        if (bl.cab.freeTime == null && cIA.freeTime && nb(cIA.freeTime) != null) bl.cab.freeTime = nb(cIA.freeTime);
        if (bl.cab.pesoBruto == null && cIA.pesoBruto) bl.cab.pesoBruto = nb(cIA.pesoBruto);
      }
      const com = C.lerDocumentosComerciais(L.abas.filter(a => a.titulo !== 'bl'));
      if (com.invoice) com.invoice.cab.assinatura = ehPdf ? assinaturaNoPdf(L) : 'escaneado';
      if (com.invoice || com.packing) return Object.assign(base, { tipo: com.invoice && com.packing ? 'invoice_packing' : com.invoice ? 'invoice' : 'packing', invoice: com.invoice, packing: com.packing, blJunto: bl, abas: com.abas });
      if (bl) return Object.assign(base, { tipo: 'bl', bl });
      return Object.assign(base, { tipo: 'outro', aviso: `${nome}: anexado ao processo, mas não reconheci nele invoice, packing list, BL ou relatório de itens.` });
    }
    if (/\.txt$/i.test(nome)) {
      const txt = C.lerTotvs(U.decodificar(buf), nome);
      return { file, buf, hash, nome, tipo: 'txt', txt };
    }
    if (/\.json$/i.test(nome)) return { file, buf, hash, nome, tipo: 'erro', erro: 'Para o catálogo, use a tela Catálogo de produtos.' };
    if (!/\.(xlsx|xlsm|xls|csv)$/i.test(nome)) return { file, buf, hash, nome, tipo: 'erro', erro: 'Formato não suportado. Envie PDF, imagem (JPG/PNG), planilha (.xlsx) ou .txt.' };
    if (/\.csv$/i.test(nome)) {
      const linhas = C.flexus.csvParaLinhas(U.decodificar(buf));
      if (C.flexus.ehFlexus(linhas)) return { file, buf, hash, nome, tipo: 'flexus', flexus: Object.assign(C.flexus.lerFlexus(linhas), { arquivo: nome }) };
    }
    const abas = C.lerPastaTrabalho(XLSX, buf);
    for (const a of abas) { const linhas = (a.linhas || []).map(l => (l || []).map(v => v == null ? '' : String(v))); if (C.flexus.ehFlexus(linhas)) return { file, buf, hash, nome, tipo: 'flexus', flexus: Object.assign(C.flexus.lerFlexus(linhas), { arquivo: nome }) }; }
    const dif = C.lerDiferimento(abas);
    if (dif && dif.itens.length) return { file, buf, hash, nome, tipo: 'diferimento', diferimento: dif };
    const rel = C.lerRelatorio(abas);
    if (rel.itens.length) return { file, buf, hash, nome, tipo: 'relatorio', relatorio: rel };
    const ehBL = abas.some(a => (a.linhas.slice(0, 4).flat().some(v => /^BILL OF LADING$|^(HOUSE )?B\/L$/.test(U.norm(v)))));
    if (ehBL) return { file, buf, hash, nome, tipo: 'bl', bl: C.lerBL(abas) };
    const com = C.lerDocumentosComerciais(abas);
    if (com.invoice) com.invoice.cab.assinatura = 'planilha';
    if (com.invoice || com.packing) return { file, buf, hash, nome, tipo: com.invoice && com.packing ? 'invoice_packing' : com.invoice ? 'invoice' : 'packing', invoice: com.invoice, packing: com.packing, abas: com.abas };
    return { file, buf, hash, nome, tipo: 'erro', erro: 'Não reconheci esta planilha como invoice, packing list, BL ou relatório de itens.' };
  }
  window.ConfereApp = Object.assign(window.ConfereApp || {}, { lerArquivo });
  function resumoDoc(slot, x) {
    const L = [];
    if (slot === 'flexus' && x.flexus) { const f = x.flexus; return `<b>${f.itens.length} itens da DUIMP</b>${f.processos.length ? ' · ' + esc(f.processos.join(', ')) : ''}${f.avisos.length ? `<div class="warn">${esc(f.avisos.join(' '))}</div>` : ''}`; }
    if (slot === 'invoice' && x.invoice) {
      const i = x.invoice, c = i.cab, t = i.totais || {};
      L.push(`<b>Invoice ${esc(c.numero || '(sem número)')}</b> · ${U.fmtData(c.data)} · ${i.itens.length} itens · ${esc(c.incoterm || 'incoterm?')} · ${esc(c.moeda || '')} ${U.fmt(t.total)}`);
      L.push(`Peso líq. ${U.fmt(t.pesoLiq)} kg · bruto ${U.fmt(t.pesoBruto)} kg${x.packing ? ` · <b>packing list na mesma planilha</b> (${x.packing.itens.length} itens${x.packing.cab.volumes ? `, ${x.packing.cab.volumes.qtd} ${esc(x.packing.cab.volumes.especie || '')}` : ''})` : ''}`);
      if (c.assinatura === 'imagem' || c.assinatura === 'sem_imagem') L.push(`<span class="sm">${c.assinatura === 'imagem' ? 'Assinatura ou carimbo do exportador encontrado no PDF' : 'Não encontrei assinatura ou carimbo do exportador no PDF'}</span>`);
    } else if (slot === 'packing' && x.packing) {
      const p = x.packing;
      L.push(`<b>Packing list ${esc(p.cab.numero || '')}</b> · ${p.itens.length} itens${p.cab.volumes ? ` · ${p.cab.volumes.qtd} ${esc(p.cab.volumes.especie || '')}` : ''}${p.cab.cubagem != null ? ` · ${U.fmt(p.cab.cubagem)} m³` : ''}`);
    } else if (slot === 'bl' && x.bl) {
      const c = x.bl.cab;
      L.push(`<b>BL ${esc(c.numero || '(draft sem número)')}</b> · ${esc(c.portoEmbarque || '?')} → ${esc(c.portoDescarga || '?')}`);
      L.push(`${c.volumes ? `${c.volumes.qtd} ${esc(c.volumes.especie || '')} · ` : ''}${U.fmt(c.pesoBruto)} kg · ${U.fmt(c.cubagem)} m³ · NCM ${esc((c.ncms || []).join(', ') || '—')}`);
    } else if (slot === 'txt' && x.txt) {
      const t = x.txt, p = t.processos[0];
      L.push(`<b>TXT de ${U.fmtData(t.itdi && t.itdi.data)}</b>${t.itdi && t.itdi.usuario ? ` (${esc(t.itdi.usuario)})` : ''} · ref. ${esc(p && p.capi ? p.capi.refCliente : '?')}`);
      if (p) L.push(`${p.itens.length} linhas de item (${new Set(p.itens.map(i => U.normCod(i.codigo))).size} códigos) · frete ${esc(U.moedaISO(p.cap2 && p.cap2.moedaFrete) || '')} ${U.fmt(p.cap2 ? (p.cap2.fretePrepaid || 0) + (p.cap2.freteCollect || 0) : null)}`);
      if (x.corrigidoDe) L.push(`<span class="sm" style="color:var(--ok)">TXT corrigido pelo Confere a partir de ${esc(x.corrigidoDe)}: ${x.correcoesLayout.length} correção(ões) de layout. Uma cópia foi baixada para o seu computador.</span>`);
      else if (t.layout && t.layout.corrigivel) L.push(`<button class="bt2" data-corrtxt="txt" style="margin-top:4px">Corrigir o TXT</button> <span class="sm">o Confere corrige o layout deste arquivo (detalhe abaixo)</span>`);
    } else if (slot === 'diferimento' && x.diferimento) {
      L.push(`<b>Planilha de diferimento</b> · ${x.diferimento.itens.length} códigos (aba ${esc(x.diferimento.aba)})`);
    } else if (slot === 'relatorio' && x.relatorio) {
      const r = x.relatorio;
      L.push(`<b>Relatório ${esc(r.cab.refAgil || '')}</b> · ref. ${esc(r.cab.refCliente || '?')} · ${r.itens.length} linhas · ${esc(r.cab.moeda || '')} (taxa ${U.fmtAuto(r.cab.taxaMoeda, 4)})`);
    }
    const av = [].concat((x.txt && x.txt.avisos) || [], (x.invoice && x.invoice.avisos) || [], (x.bl && x.bl.avisos) || [], (x.relatorio && x.relatorio.avisos) || []);
    if (x.leitura && x.file) {
      const lt = x.leitura, pend = leituraPendente(x);
      L.push(`<span class="sm">${lt.origem === 'ia' ? `Documento escaneado lido por IA${lt.ia.relidos ? ` (${lt.ia.relidos} item(ns) relido(s) e corrigido(s))` : ''} · custo US$ ${lt.ia.custo.toFixed(2)}` : lt.origem === 'ocr' ? `PDF escaneado lido por reconhecimento de texto (confiança média ${lt.confianca}%)` : 'Lido do PDF'} · ${lt.paginas} pág.</span>`);
      (lt.avisos || []).forEach(a => L.push(`<div class="warn">⚠ ${esc(a)}</div>`));
      L.push(x.revisado ? `<span class="sm" style="color:var(--ok)">✓ Leitura conferida por ${esc(nomeUsuario(x.revisado.por))}${x.revisado.alteracoes.length ? ` (${x.revisado.alteracoes.length} correção(ões))` : ''}</span> <button class="bt3" data-rev="${slot}">ver</button>`
        : `<button class="bt2" data-rev="${slot}" style="margin-top:4px">${pend ? '⚠ Conferir leitura (obrigatório)' : 'Conferir leitura'}</button>`);
    }
    return L.join('<br>') + av.slice(0, 4).map(a => `<div class="warn">⚠ ${esc(a)}</div>`).join('');
  }
  /* ---------------- conferência da leitura de PDF ---------------- */
  const CAMPOS_CAB = {
    invoice: [['numero', 'Nº invoice'], ['data', 'Data (AAAA-MM-DD)'], ['ipRef', 'Ref. IP'], ['poRef', 'PO'], ['incoterm', 'Incoterm'], ['moeda', 'Moeda'], ['pagamento', 'Pagamento'], ['paisOrigem', 'País de origem'], ['paisAquisicao', 'País de aquisição'], ['paisProcedencia', 'País de procedência'], ['portoOrigem', 'Porto de origem'], ['portoDestino', 'Porto de destino'], ['exportador.nome', 'Exportador'], ['exportador.endereco', 'Endereço do exportador'], ['importador.nome', 'Importador'], ['importador.cnpj', 'CNPJ do importador'], ['importador.endereco', 'Endereço do importador'], ['frete.valor', 'Frete', 'n'], ['seguro.valor', 'Seguro', 'n'], ['volumes.qtd', 'Volumes', 'n'], ['volumes.especie', 'Espécie'], ['marcas', 'Marcas']],
    packing: [['numero', 'Nº invoice'], ['volumes.qtd', 'Volumes', 'n'], ['volumes.especie', 'Espécie'], ['cubagem', 'Cubagem (m³)', 'n'], ['marcas', 'Marcas'], ['madeira', 'Embalagem de madeira'], ['container', 'Container'], ['lacre', 'Lacre']],
    bl: [['numero', 'Nº BL'], ['shipper.nome', 'Shipper'], ['consignee.nome', 'Consignee'], ['consignee.cnpj', 'CNPJ consignee'], ['notify.nome', 'Notify'], ['portoEmbarque', 'Porto de embarque'], ['portoDescarga', 'Porto de descarga'], ['destinoFinal', 'Destino final'], ['navio', 'Navio'], ['pesoBruto', 'Peso bruto', 'n'], ['cubagem', 'Cubagem', 'n'], ['volumes.qtd', 'Volumes', 'n'], ['volumes.especie', 'Espécie'], ['marcas', 'Marcas'], ['ipRef', 'Ref. IP'], ['incoterm', 'Incoterm'], ['freteModalidade', 'Frete (prepaid/collect)'], ['freteTexto', 'Frete (texto)'], ['madeira', 'Embalagem de madeira'], ['container', 'Container'], ['lacre', 'Lacre'], ['freeTime', 'Free time (dias)', 'n']]
  };
  const CAMPOS_TOT = [['totais.qtd', 'Qtd total'], ['totais.total', 'Valor total'], ['totais.pesoLiq', 'Peso líq. total'], ['totais.pesoBruto', 'Peso bruto total']];
  const CAMPOS_ITEM = { invoice: [['seq', 'Nº', 'n'], ['ncm', 'NCM'], ['codigo', 'Código'], ['descricao', 'Descrição'], ['qtd', 'Qtd', 'n'], ['unidade', 'Un.'], ['preco', 'Preço', 'n'], ['total', 'Total', 'n'], ['pesoLiq', 'Peso líq.', 'n'], ['pesoBruto', 'Peso bruto', 'n'], ['po', 'PO']], packing: [['seq', 'Nº', 'n'], ['ncm', 'NCM'], ['codigo', 'Código'], ['descricao', 'Descrição'], ['qtd', 'Qtd', 'n'], ['pesoLiq', 'Peso líq.', 'n'], ['pesoBruto', 'Peso bruto', 'n']] };
  const OBRIG = {
    invoice: ['numero', 'data', 'incoterm', 'moeda', 'pagamento', 'paisOrigem', 'paisAquisicao', 'paisProcedencia', 'exportador.nome', 'exportador.endereco', 'importador.nome', 'importador.cnpj', 'importador.endereco'],
    packing: ['volumes.qtd', 'volumes.especie', 'marcas'],
    bl: ['shipper.nome', 'consignee.nome', 'consignee.cnpj', 'notify.nome', 'portoEmbarque', 'portoDescarga', 'pesoBruto', 'volumes.qtd', 'marcas']
  };
  const pegar = (o, c) => c.split('.').reduce((a, k) => a == null ? null : a[k], o);
  function pôr(o, c, v) { const ks = c.split('.'); let a = o; ks.slice(0, -1).forEach(k => { if (a[k] == null || typeof a[k] !== 'object') a[k] = {}; a = a[k]; }); a[ks[ks.length - 1]] = v; }
  // conferência automática: o que não fecha pode ser erro de leitura ou do próprio documento
  // conferência automática da leitura: o que não fecha pode ser erro de leitura ou do próprio documento
  let SLOTS_VIVOS = null;
  const casasDe = v => { const t = String(v == null ? '' : v); const m = /[.,](\d+)$/.exec(t); return m ? m[1].length : (Number.isInteger(Number(v)) ? 0 : (String(Number(v)).split('.')[1] || '').length); };
  function outroDoc(tipo, x) {
    const alvo = tipo === 'invoice' ? 'packing' : tipo === 'packing' ? 'invoice' : null;
    if (!alvo) return null;
    if (x && x[alvo]) return x[alvo];
    const sl = SLOTS_VIVOS && Object.values(SLOTS_VIVOS).find(y => y && y !== x && y[alvo]);
    return sl ? sl[alvo] : null;
  }
  function checagens(doc, tipo, x) {
    const out = [];
    if (!doc || !doc.itens) return out;
    const soma = k => doc.itens.reduce((a, i) => a + (i[k] || 0), 0);
    const cols = (doc.cab && doc.cab.colIdx) || {};
    const temCol = c => cols[c] != null || doc.itens.some(i => i[c] != null);
    const nome = c => ({ qtd: 'quantidade', preco: 'preço', total: 'valor total', pesoLiq: 'peso líquido', pesoBruto: 'peso bruto' })[c];
    const ref = (i, k) => i.seq != null ? i.seq : k + 1;
    doc.itens.forEach((i, k) => {
      if (tipo === 'invoice' && i.qtd != null && i.preco != null && i.total != null) {
        // diferença explicável pelo arredondamento do preço unitário impresso não é ponto de conferência
        const tol = Math.abs(i.qtd) * 0.5 * Math.pow(10, -Math.max(casasDe(i.preco), 2)) + 0.005;
        if (Math.abs(i.qtd * i.preco - i.total) > tol) out.push({ id: `conta|${ref(i, k)}`, k, campos: ['qtd', 'preco', 'total'], msg: `Item ${ref(i, k)}: ${U.fmtAuto(i.qtd, 5)} × ${U.fmtAuto(i.preco)} = ${U.fmt(i.qtd * i.preco)}, mas o total lido é ${U.fmt(i.total)}` });
      }
      ['qtd', 'pesoLiq', 'pesoBruto'].concat(tipo === 'invoice' ? ['preco', 'total'] : []).filter(temCol).forEach(c => { if (i[c] == null) out.push({ id: `vazio|${ref(i, k)}|${c}`, k, campos: [c], msg: `Item ${ref(i, k)}: ${nome(c)} não lido` }); });
      if (i.pesoLiq != null && i.pesoBruto != null && i.pesoLiq > i.pesoBruto) out.push({ id: `peso|${ref(i, k)}`, k, campos: ['pesoLiq', 'pesoBruto'], msg: `Item ${ref(i, k)}: peso líquido maior que o bruto` });
    });
    const T = doc.totais || {};
    [['qtd', 'quantidade', 5], ['total', 'valor', 2], ['pesoLiq', 'peso líquido', 2], ['pesoBruto', 'peso bruto', 2]].forEach(([c, n, d]) => {
      if ((tipo !== 'invoice' && c === 'total') || !temCol(c)) return;
      if (T[c] == null) out.push({ id: `tot|${c}|vazio`, tot: c, msg: `Total de ${n} não lido` });
      else if (!U.iguais(T[c], soma(c), d)) out.push({ id: `tot|${c}`, tot: c, msg: `Soma dos itens (${n}): ${U.fmtAuto(soma(c), d)}, total impresso ${U.fmtAuto(T[c], d)}` });
    });
    // numeração 1, 2, 3...: buraco é item pulado na leitura ou numeração do próprio documento
    const ns = doc.itens.map(i => Number(i.seq)).filter(n => Number.isInteger(n) && n > 0);
    if (ns.length > 3) {
      const faltam = [];
      for (let k = 1; k < ns.length; k++) if (ns[k] - ns[k - 1] > 1 && ns[k] - ns[k - 1] < 500) for (let f = ns[k - 1] + 1; f < ns[k]; f++) faltam.push(f);
      if (faltam.length) out.push({ id: `num|${faltam.join(',')}`, msg: `Numeração dos itens: não foram lidos os nº ${faltam.length > 2 && faltam[faltam.length - 1] - faltam[0] === faltam.length - 1 ? faltam[0] + ' a ' + faltam[faltam.length - 1] : faltam.slice(0, 20).join(', ')}. Confira no PDF se o documento pula esses números.` });
    }
    const o = outroDoc(tipo, x);
    if (o && o.itens && o.itens.length !== doc.itens.length) out.push({ id: `cont|${doc.itens.length}|${o.itens.length}`, msg: `${tipo === 'invoice' ? 'A invoice' : 'O packing list'} tem ${doc.itens.length} itens e ${tipo === 'invoice' ? 'o packing list' : 'a invoice'} tem ${o.itens.length}. Confira se algum item ficou de fora da leitura.` });
    return out;
  }
  function docsDoSlot(x) { return [['invoice', x.invoice], ['packing', x.packing], ['bl', x.bl || x.blJunto]].filter(([, d]) => d); }
  function leituraPendente(x) {
    if (!x || !x.leitura || x.revisado || !docsDoSlot(x).length) return false;
    if (x.leitura.origem === 'ocr') return true;
    if (x.leitura.origem === 'ia' && (x.abasPdf || []).some(a => (a.confs || []).some(r => (r || []).some(v => v != null && v < 80)))) return true;
    return docsDoSlot(x).some(([t, d]) => (t !== 'bl' && checagens(d, t, x).length) || OBRIG[t].some(c => { const v = pegar(d.cab, c); return v == null || v === ''; }));
  }
  /* ---------------- leituras com falha: o arquivo fica guardado para melhorar o leitor ---------------- */
  // guarda quando a conferência abre com muitos pontos, quando o analista corrige item ou total de um PDF com texto
  // (nesse caso a leitura deveria sair certa) ou quando ele reporta o erro. Escaneado só pelos pontos: dígito trocado no OCR é esperado.
  const LIMITE_PONTOS_FALHA = 10;
  const VERSAO_LEITOR = (() => { const sc = document.querySelector('script[src*="pdfgrade.js"]'); const m = sc && /[?&]v=([^&]+)/.exec(sc.getAttribute('src')); return m ? m[1] : 'sem versão'; })();
  const pontosDaLeitura = x => docsDoSlot(x).filter(([t]) => t !== 'bl').flatMap(([t, d]) => checagens(d, t, x).map(c => ({ documento: t, ponto: c.msg })));
  async function guardarArquivo(pasta, x) {
    const caminho = `${pasta}/${x.hash.slice(0, 20)}/${nomeSeguro(x.nome)}`;
    const up = await sb.storage.from('confere').upload(caminho, x.file, { upsert: false, contentType: x.file.type || 'application/octet-stream' });
    if (up.error && !/exist|duplicate/i.test(up.error.message || '') && String(up.error.statusCode) !== '409') throw up.error;
    return caminho;
  }
  async function registrarFalha(x, ctx, motivo, relato) {
    if (!x || !x.file || !x.hash) return null;
    const c = ctx || {}, pts = x.pontosIniciais || pontosDaLeitura(x), rv = x.revisado;
    const caminho = await guardarArquivo('falhas', x);
    const [r] = await dados(sb.from('confere_falhas_leitura').insert({
      importador_id: IMP.id, processo_id: c.processoId || null, processo_ref: c.processoRef || (x.invoice && x.invoice.cab && x.invoice.cab.ipRef) || null, fase: c.fase || null,
      arquivo_nome: x.nome, storage_path: caminho, arquivo_hash: x.hash, tamanho: x.file.size, origem: x.leitura ? x.leitura.origem : 'planilha',
      motivo, relato: relato || null, pontos: pts.length, pontos_lista: pts.slice(0, 80), correcoes: rv ? rv.alteracoes.slice(0, 300) : [],
      conferido: rv ? C.biblioteca.resumo(x) : null, versao_leitor: VERSAO_LEITOR
    }).select('id'));
    x.falhaId = r.id;
    contadores();
    return r.id;
  }
  function avaliarFalha(x, ctx) {
    if (!x || !x.file || (ctx && ctx.biblioteca)) return;
    const alt = (x.revisado && x.revisado.alteracoes) || [];
    if (x.falhaId) { // já reportada: completa com o que o analista corrigiu na conferência
      sb.from('confere_falhas_leitura').update({ correcoes: alt.slice(0, 300), conferido: C.biblioteca.resumo(x) }).eq('id', x.falhaId).then(r => { if (r.error) console.warn('falha de leitura', r.error); });
      return;
    }
    const n = (x.pontosIniciais || []).length;
    const corrigiu = x.leitura && x.leitura.origem === 'pdf' && alt.some(a => a.item != null || /^totais\./.test(a.campo));
    if ((n < LIMITE_PONTOS_FALHA && !corrigiu) || x.registrandoFalha) return;
    x.registrandoFalha = true;
    registrarFalha(x, ctx, 'automatico')
      .then(() => toast(`${n >= LIMITE_PONTOS_FALHA ? `A leitura deste arquivo abriu com ${n} pontos para conferir` : 'A leitura deste PDF precisou de correção'}: o arquivo foi guardado para melhorar o leitor.`))
      .catch(e => { x.registrandoFalha = false; console.warn('falha de leitura', e); });
  }
  function reportarFalha(x, ctx) {
    modal({
      titulo: 'Reportar erro de leitura',
      corpo: `<p class="sm">O arquivo fica guardado no Confere (fora do site público) com a sua descrição, para corrigir o leitor. A conferência continua aberta.</p><label class="f">O que saiu errado na leitura</label><textarea class="in" id="fRel" placeholder="Ex.: a partir do item 12 o peso líquido saiu na coluna do bruto; a descrição do item 5 juntou com a do 6"></textarea>`,
      botoes: [{ txt: 'Cancelar' }, { txt: 'Enviar', cls: 'bt', acao: async f => {
        const rel = $('#fRel', f).value.trim();
        if (!rel) { toast('Descreva em poucas palavras o que saiu errado.', true); return false; }
        if (x.falhaId) await dados(sb.from('confere_falhas_leitura').update({ motivo: 'reportado', relato: rel }).eq('id', x.falhaId));
        else await registrarFalha(x, ctx, 'reportado', rel);
        toast('Erro de leitura reportado. O arquivo ficou guardado para o master.');
      } }]
    });
  }
  function telaConferencia(slot, x, aoConfirmar, ctx) {
    const docs = docsDoSlot(x);
    const bib = !!(ctx && ctx.biblioteca);
    if (!x.pontosIniciais && !x.revisado && !bib) x.pontosIniciais = pontosDaLeitura(x);
    const confDe = (doc, i, campo) => {
      const aba = (x.abasPdf || []).find(a => a.nome === doc.aba);
      const ci = doc.cab && doc.cab.colIdx ? doc.cab.colIdx[campo] : null;
      if (!aba || !aba.confs || ci == null || !i.linha) return null;
      const r = aba.confs[i.linha - 1];
      return r ? r[ci] : null;
    };
    const inp = (v, attrs, cls) => `<input class="in ${cls || ''}" ${attrs} value="${esc(v == null ? '' : v)}">`;
    const html = docs.map(([t, d]) => {
      const cab = t === 'bl' ? d.cab : d.cab;
      const campos = CAMPOS_CAB[t].map(([c, n, tp]) => { const v = pegar(cab, c), ob = OBRIG[t].includes(c); return `<div><label>${esc(n)}${ob ? ' *' : ''}</label>${inp(v, `data-d="${t}" data-c="cab.${c}" data-t="${tp || ''}" ${ob ? 'data-ob="1"' : ''}`, ob && (v == null || v === '') ? 'vaz' : '')}</div>`; }).join('');
      const tots = t === 'bl' ? '' : CAMPOS_TOT.filter(([c]) => t === 'invoice' || c !== 'totais.total').map(([c, n]) => `<div><label>${esc(n)}</label>${inp(pegar(d, c), `data-d="${t}" data-c="${c}" data-t="n"`)}</div>`).join('');
      const itens = t === 'bl' ? `<label class="f">Descrição da carga</label><textarea class="in" data-d="bl" data-c="cab.descricaoCompleta" style="min-height:120px">${esc(d.cab.descricaoCompleta || '')}</textarea>` :
        `<div class="tbw"><table class="tb"><thead><tr>${CAMPOS_ITEM[t].map(([, n]) => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${d.itens.map((i, k) => `<tr>${CAMPOS_ITEM[t].map(([c, , tp]) => { const cf = confDe(d, i, c); return `<td>${inp(i[c], `data-d="${t}" data-k="${k}" data-c="${c}" data-t="${tp || ''}" title="${cf != null ? 'confiança da leitura: ' + cf + '%' : ''}"`, (c === 'descricao' ? 'dsc ' : '') + (cf != null && cf < 80 ? 'duv' : ''))}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
      return `<div class="card"><h2>${esc(R.DOCS[t] || t)}${d.aba ? ` <span class="sm mut">(${esc(d.aba)})</span>` : ''}</h2><div class="ck" data-ck="${t}"></div><div class="kvr">${campos}${tots}</div>${itens}</div>`;
    }).join('');
    const url = URL.createObjectURL(x.file);
    const confirmados = new Set((x.revisado && x.revisado.confirmados) || []);
    const ckAtual = {};
    const m = modal({
      titulo: 'Conferir leitura · ' + x.nome, largo: true,
      corpo: `<div class="rv">${ctx && ctx.aviso ? `<div class="aviso">${ctx.aviso}</div>` : ''}<p class="sm">${x.leitura.origem === 'ia' ? 'Documento <b>escaneado lido por IA</b>: os números foram copiados como estão impressos. Campos em amarelo são trechos que a IA não conseguiu ler com segurança.' : x.leitura.origem === 'ocr' ? 'Documento <b>escaneado</b>: o texto foi reconhecido da imagem e pode ter dígitos trocados. Campos em amarelo foram lidos com pouca confiança.' : x.leitura.origem === 'planilha' ? 'Documento lido da planilha.' : 'Documento lido do texto do PDF.'} Confira com o original e corrija o que estiver diferente. ${bib ? '' : 'As correções ficam registradas no histórico. '}<a href="${url}" target="_blank" rel="noopener">Abrir o ${x.leitura.origem === 'planilha' ? 'arquivo' : 'PDF'} original</a></p>${html}</div>`,
      botoes: [{ txt: 'Cancelar' }].concat(bib ? [] : [{ txt: 'Reportar erro de leitura', cls: 'bt3', acao: () => { reportarFalha(x, ctx); return false; } }]).concat([{ txt: bib ? 'Confirmar valores' : 'Confirmar leitura', cls: 'bt', acao: f => {
        atualizar();
        const semDecisao = Object.entries(ckAtual).flatMap(([t, l]) => l.filter(c => !confirmados.has(t + '|' + c.id)));
        if (semDecisao.length) { toast(`Faltam ${semDecisao.length} ponto(s) sem decisão: corrija o valor ou marque que o documento está assim.`, true); const el = $('.ckbox', f); if (el) el.scrollIntoView({ block: 'center' }); return false; }
        const alt = [];
        $$('[data-c]', f).forEach(el => {
          const d = docs.find(([t]) => t === el.dataset.d)[1];
          const alvo = el.dataset.k != null ? d.itens[+el.dataset.k] : d;
          const c = el.dataset.c, antes = pegar(alvo, c);
          let v = el.value.trim();
          v = el.dataset.t === 'n' ? (v === '' ? null : U.num(v)) : (v || null);
          if (c === 'ncm' && v) v = U.ncmLimpa(v);
          const igual = (antes == null || antes === '') && v == null || String(antes) === String(v) || (el.dataset.t === 'n' && antes != null && v != null && Number(antes) === Number(v));
          if (!igual) { alt.push({ documento: el.dataset.d, item: el.dataset.k != null ? (alvo.codigo || alvo.seq || +el.dataset.k + 1) : null, campo: c, antes: antes == null ? null : String(antes), depois: v == null ? null : String(v) }); pôr(alvo, c, v); }
        });
        docs.forEach(([t, d]) => { if (t === 'bl') { const D = d.cab.descricaoCompleta || ''; d.cab.descricao = (D.split(/\r?\n/).find(z => z.trim()) || '').trim(); } else if (d.cab.importador && d.cab.importador.cnpj) d.cab.importador.cnpj = String(d.cab.importador.cnpj).replace(/\D/g, ''); });
        const conf = Object.entries(ckAtual).flatMap(([t, l]) => l.filter(c => confirmados.has(t + '|' + c.id)).map(c => ({ documento: t, id: c.id, ponto: c.msg })));
        x.revisado = { por: EU.email, em: new Date().toISOString(), alteracoes: alt, confirmados: [...confirmados], pontosConfirmados: conf };
        URL.revokeObjectURL(url);
        if (!bib) toast(alt.length ? `Leitura conferida com ${alt.length} correção(ões).` : 'Leitura conferida.');
        avaliarFalha(x, ctx);
        if (aoConfirmar) aoConfirmar();
      } }])
    });
    const atualizar = () => {
      docs.forEach(([t, d]) => {
        if (t === 'bl') { const vz = $$(`[data-d="bl"][data-ob]`, m.el).filter(el => { const v = !el.value.trim(); el.classList.toggle('vaz', v); return v; }).length; $('[data-ck="bl"]', m.el).innerHTML = vz ? `<b>${vz} campo(s) obrigatório(s) em branco</b> (em laranja): se a informação aparece no documento, preencha; se não aparece, deixe em branco que vira ocorrência.` : '<span class="okk">✓ Campos principais preenchidos.</span>'; return; }
        const tmp = { itens: d.itens.map((i, k) => { const o = Object.assign({}, i); $$(`[data-d="${t}"][data-k="${k}"]`, m.el).forEach(el => { if (el.dataset.t === 'n') o[el.dataset.c] = el.value.trim() === '' ? null : U.num(el.value); }); return o; }), totais: {} };
        $$(`[data-d="${t}"][data-c^="totais."]`, m.el).forEach(el => { tmp.totais[el.dataset.c.slice(7)] = el.value.trim() === '' ? null : U.num(el.value); });
        tmp.cab = d.cab;
        const ck = checagens(tmp, t, x);
        ckAtual[t] = ck;
        $$(`[data-d="${t}"]`, m.el).forEach(el => el.classList.remove('err'));
        ck.forEach(c => { if (c.tot) { const el = $(`[data-d="${t}"][data-c="totais.${c.tot}"]`, m.el); if (el) el.classList.add('err'); } else (c.campos || []).forEach(cp => { const el = $(`[data-d="${t}"][data-k="${c.k}"][data-c="${cp}"]`, m.el); if (el) el.classList.add('err'); }); });
        const vazios = $$(`[data-d="${t}"][data-ob]`, m.el).filter(el => { const v = !el.value.trim(); el.classList.toggle('vaz', v); return v; }).length;
        const pend = ck.filter(c => !confirmados.has(t + '|' + c.id)).length;
        $(`[data-ck="${t}"]`, m.el).innerHTML = (vazios ? `<b>${vazios} campo(s) obrigatório(s) em branco</b> (em laranja): se a informação aparece no documento, preencha; se não aparece, deixe em branco que vira ocorrência.<br>` : '') + (ck.length ? `<div class="ckbox"><b>${ck.length} ponto(s) para conferir</b>${pend ? ` · <span style="color:var(--err)">${pend} sem decisão</span>` : ' · <span style="color:var(--ok)">todos decididos</span>'}<div class="sm">Para cada ponto: se for erro de leitura, corrija o valor na tabela abaixo; se o documento estiver assim, marque a caixa (o ponto vira ocorrência na análise).</div>${ck.map(c => `<label class="ckl"><input type="checkbox" data-conf="${esc(t + '|' + c.id)}" ${confirmados.has(t + '|' + c.id) ? 'checked' : ''}> ${esc(c.msg)} <span class="mut">· conferi no PDF: o documento está assim</span></label>`).join('')}${ck.length > 1 ? `<button class="bt3" type="button" data-conf-todos="${t}">Marcar todos como conferidos no PDF</button>` : ''}</div>` : '<span class="okk">✓ Itens, totais e numeração fecham.</span>');
      });
    };
    m.el.addEventListener('input', e => { const c = e.target.closest && e.target.closest('[data-conf]'); if (c) { if (c.checked) confirmados.add(c.dataset.conf); else confirmados.delete(c.dataset.conf); } atualizar(); });
    m.el.addEventListener('click', e => { const b = e.target.closest('[data-conf-todos]'); if (!b) return; (ckAtual[b.dataset.confTodos] || []).forEach(c => confirmados.add(b.dataset.confTodos + '|' + c.id)); atualizar(); });
    atualizar();
  }

  // processo e fase do envio, para registrar a leitura com falha
  const ctxDoEnvio = (S, procs) => { const p = (procs || []).find(q => q.id === S.proc); const rc = $('#nRc'); return { fase: S.fase, processoId: p ? p.id : null, processoRef: p ? p.ref_cliente : (rc && rc.value.trim()) || null }; };
  async function vNova(arg) {
    const [procId, faseQ] = String(arg || '').split('~');
    const procs = await dados(sb.from('confere_processos').select('id,ref_cliente,ref_agil,invoice,status').eq('importador_id', IMP.id).order('atualizado_em', { ascending: false }).limit(500));
    await carregarCatalogo();
    await carregarFabricantes();
    await carregarRegras();
    const S = { proc: procId || '', fase: ['pre_registro', 'invoice_catalogo', 'flexus'].includes(faseQ) ? faseQ : 'pre_alerta', slots: {}, anteriores: {} };
    SLOTS_VIVOS = S.slots;
    view().innerHTML = `${procId ? voltarBtn('p-' + procId + '~' + (faseQ || 'pre_alerta')) : voltarBtn('painel')}<div class="top"><div><div class="eb">Nova análise</div><h1 class="tt">Conferência <span>documental</span></h1><div class="sub">Envie os documentos, rode a análise e trate as ocorrências. Sem tolerância: qualquer divergência vira ocorrência.</div></div></div>
      <div class="card"><h2><span class="n">1</span>Processo</h2><p class="cs">Escolha um processo em aberto ou crie um novo pela referência do cliente (IP).</p>
      <div class="row r3"><div><label class="f">Processo existente</label><select class="in" id="nProc"><option value="">+ Novo processo</option>${procs.map(p => `<option value="${p.id}" ${p.id === procId ? 'selected' : ''}>IP ${esc(p.ref_cliente)}${p.ref_agil ? ' · ' + esc(p.ref_agil) : ''}${p.status !== 'aberto' ? ' (' + p.status + ')' : ''}</option>`).join('')}</select></div>
      <div class="novo"><label class="f">Ref. cliente (IP) *</label><input class="in" id="nRc" placeholder="026B/2026"></div><div class="novo"><label class="f">Ref. Ágil</label><input class="in" id="nRa" placeholder="AGIM4407-26"></div></div></div>
      <div class="card"><h2><span class="n">2</span>Fase</h2><div class="fase">
      <label class="on"><input type="radio" name="fase" value="pre_alerta" checked><b>Fase 1 · Pré-alerta</b><small>Invoice, packing list e BL recebidos do cliente: exigências do Regulamento Aduaneiro, conferência entre os documentos e situação de cada item no catálogo.</small></label>
      <label><input type="radio" name="fase" value="pre_registro"><b>Fase 2 · Pré-registro</b><small>TXT do TOTVS, invoice e/ou packing list finais e validação do diferimento de ICMS: conciliação item a item (NCM, quantidades, valores, pesos, descrições) contra o catálogo vigente.</small></label>
      <label><input type="radio" name="fase" value="flexus"><b>Fase 3 · Double Check Flexus</b><small>Itens da DUIMP exportados do Flexus contra o Catálogo de Produtos vigente: produto e versão mais nova do catálogo e NCM. Conferência interna, sem PDF para o cliente.</small></label>
      <label><input type="radio" name="fase" value="invoice_catalogo"><b>Fase Extra · Descrições</b><small>Só a invoice: cada item contra o Catálogo de Produtos vigente (NCM, descrição e fabricante vinculado). Aponta qualquer diferença, inclusive de acento, pontuação ou maiúsculas.</small></label></div></div>
      <div class="card"><h2><span class="n">3</span>Documentos</h2><p class="cs">Arraste os arquivos em qualquer quadro; o sistema reconhece o tipo pelo conteúdo.</p><div class="drops" id="drops"></div>
      <div class="prog" id="catInfo"></div></div>
      <div class="acts"><button class="bt" id="bRodar">Rodar análise</button><span class="prog" id="prog"></span></div>`;
    const desenharSlots = () => {
      $('#drops').innerHTML = SLOTS[S.fase].map(([k, t, h]) => {
        const x = S.slots[k], ant = S.anteriores[k];
        let corpo = '';
        if (x && x.erro) corpo = `<div class="file err">${esc(x.nome)}: ${esc(x.erro)}</div>`;
        else if (x) corpo = `<div class="file">${esc(x.nome)}<br>${resumoDoc(k, x)}${x.aviso ? `<div class="warn">${esc(x.aviso)}</div>` : ''}<div><button class="bt3" data-limpa="${k}">remover</button></div></div>`;
        else if (k === 'packing' && S.slots.invoice && S.slots.invoice.packing) { const p = S.slots.invoice.packing; corpo = `<div class="file" style="border-color:var(--ok)">✓ <b>Lido do mesmo arquivo da invoice</b> (${esc(S.slots.invoice.nome)}): ${p.itens.length} itens${p.cab.volumes ? `, ${p.cab.volumes.qtd} ${esc(p.cab.volumes.especie || '')}` : ''}. Não precisa enviar de novo.</div>`; }
        else if (ant) corpo = `<div class="file"><label><input type="checkbox" data-ant="${k}" ${ant.usar ? 'checked' : ''}> Reaproveitar <b>${esc(ant.arquivo_nome)}</b></label><div class="sm mut">enviado em ${dataHora(ant.enviado_em)} por ${esc(nomeUsuario(ant.enviado_por))}</div></div>`;
        return `<div class="drop" data-slot="${k}"><h3>${esc(t)}</h3><div class="hint">${esc(h)}</div>${corpo}<div><label class="bt2" style="cursor:pointer">Escolher arquivo<input type="file" hidden data-in="${k}" accept=".pdf,.xlsx,.xls,.xlsm,.txt,.csv,.jpg,.jpeg,.png"></label></div></div>`;
      }).join('');
      $('#catInfo').innerHTML = CAT ? `Catálogo vigente: <b>${esc(CAT.meta.arquivo)}</b> (gerado em ${dataHora(CAT.meta.geradoEm)}, ${CAT.meta.total} produtos). <a href="#catalogo">Atualizar catálogo</a>` : `<span style="color:var(--err);font-weight:700">Nenhum catálogo carregado: a análise só roda depois de carregar o JSON do catálogo. <a href="#catalogo">Carregar catálogo</a></span>`;
      if (S.fase === 'invoice_catalogo') $('#catInfo').innerHTML += `<br>${FAB ? `Fabricantes do catálogo: <b>${FAB.vinculos.length} vínculos</b> e ${FAB.operadores.length} operadores estrangeiros (carregados em ${dataHora(FAB.carregadoEm)}).` : '<span style="color:var(--err);font-weight:700">Arquivo de fabricantes do catálogo não carregado: o fabricante dos itens não será conferido. <a href="#catalogo">Carregar na tela do catálogo</a></span>'}`;
    };
    const atribuir = async (files, alvo) => {
      for (const f of files) {
        const prog = $('#prog'); prog.textContent = 'Lendo ' + f.name + '…';
        let x;
        try { x = await lerArquivo(f, t => { prog.textContent = t; }, alvo); } catch (e) { x = { nome: f.name, erro: 'Falha ao ler: ' + erroMsg(e) }; }
        prog.textContent = '';
        if (x.erro) { console.error('leitura', f.name, x.erro); toast(`${f.name}: ${x.erro}`, true); if (alvo) S.slots[alvo] = x; continue; }
        if (x.tipo === 'outro' && alvo) { S.slots[alvo] = Object.assign(x, { erro: 'Não reconheci este arquivo como ' + ({ invoice: 'invoice', packing: 'packing list', bl: 'BL', txt: 'TXT', relatorio: 'relatório de itens' }[alvo] || 'documento') + '. Ele não será conferido. Envie o arquivo para o suporte (Norton) analisar o layout.' }); continue; }
        if (x.tipo === 'txt') { if (S.fase !== 'pre_registro') { S.fase = 'pre_registro'; marcarFase(); } S.slots.txt = x; }
        else if (x.tipo === 'relatorio') { toast(`${x.nome}: relatório de itens não faz parte da conferência; arquivo ignorado.`, true); continue; }
        else if (x.tipo === 'bl') S.slots.bl = x;
        else if (x.tipo === 'diferimento') { if (S.fase !== 'pre_registro') { S.fase = 'pre_registro'; marcarFase(); } S.slots.diferimento = x; }
        else if (x.tipo === 'flexus') { if (S.fase !== 'flexus') { S.fase = 'flexus'; marcarFase(); } S.slots.flexus = x; }
        else if (x.tipo === 'invoice_packing' || x.tipo === 'invoice') { S.slots.invoice = x; if (x.packing) delete S.slots.packing; if (x.blJunto && S.fase === 'pre_alerta') S.slots.bl = { nome: x.nome + ' (BL no mesmo PDF)', tipo: 'bl', bl: x.blJunto, deArquivo: 'invoice' }; }
        else if (x.tipo === 'packing') S.slots.packing = x;
        else if (x.tipo === 'outro') { S.slots['outro_' + x.hash.slice(0, 6)] = x; toast(x.aviso); }
        if (!$('#nProc').value && !$('#nRc').value) {
          const ref = (x.invoice && x.invoice.cab.ipRef) || (x.txt && x.txt.processos[0] && x.txt.processos[0].capi && x.txt.processos[0].capi.refCliente) || (x.relatorio && x.relatorio.cab.refCliente) || (x.bl && x.bl.cab.ipRef) || '';
          if (ref) $('#nRc').value = String(ref).replace(/^IPH?\s*/i, '').replace(/-(\d{4})$/, '/$1');
          if (x.relatorio && x.relatorio.cab.refAgil && !$('#nRa').value) $('#nRa').value = x.relatorio.cab.refAgil;
        }
      }
      desenharSlots();
    };
    // corrige o layout do TXT enviado (linha partida, linha curta) e passa a usar o corrigido nesta análise
    const corrigirTxtDoEnvio = async () => {
      const x = S.slots.txt;
      if (!x || !x.buf) return;
      const k = C.layoutTotvs.corrigir(new Uint8Array(x.buf));
      if (!k.mudou) return toast('O Confere não encontrou neste TXT problema de layout que consiga corrigir.', true);
      const nome = C.layoutTotvs.nomeCorrigido(x.nome);
      const file = new File([k.bytes], nome, { type: 'text/plain' });
      const novo = await lerArquivo(file);
      novo.corrigidoDe = x.nome; novo.correcoesLayout = k.correcoes;
      S.slots.txt = novo;
      baixar(new Blob([k.bytes], { type: 'text/plain' }), nome);
      desenharSlots();
      modal({ titulo: 'TXT corrigido', largo: true, corpo: `<p><b>${esc(nome)}</b> vai ser usado nesta análise e uma cópia foi baixada para o seu computador. Só as quebras de linha e os espaços do layout mudaram; o conteúdo dos campos ficou igual.</p><ul class="sm">${k.correcoes.map(c => `<li>${esc(c.texto)}</li>`).join('')}</ul>${k.pendencias.length ? `<p class="sm" style="color:var(--err)"><b>Continua pendente (o Confere não corrige):</b></p><ul class="sm">${k.pendencias.slice(0, 10).map(c => `<li>${esc(c.texto)}</li>`).join('')}</ul>` : ''}`, botoes: [{ txt: 'Ok', cls: 'bt' }] });
    };
    const marcarFase = () => { $$('input[name=fase]').forEach(i => { i.checked = i.value === S.fase; i.closest('label').classList.toggle('on', i.checked); }); desenharSlots(); };
    const carregarAnteriores = async () => {
      S.anteriores = {};
      $$('.novo').forEach(e => e.classList.toggle('hide', !!S.proc));
      if (!S.proc) return desenharSlots();
      const [docsTodos, ans] = await Promise.all([
        dados(sb.from('confere_documentos').select('id,tipo,arquivo_nome,enviado_por,enviado_em,storage_path,arquivo_hash').eq('processo_id', S.proc).order('enviado_em', { ascending: false })),
        dados(sb.from('confere_analises').select('fase,documentos').eq('processo_id', S.proc))
      ]);
      // invoice e packing da fase 1 podem mudar até o registro: só reaproveita o que já foi usado nesta mesma fase
      const daFase = new Set(ans.filter(a => a.fase === S.fase).flatMap(a => (a.documentos || []).map(d => d.id)));
      const docs = docsTodos.filter(d => daFase.has(d.id));
      for (const d of docs) {
        const alvo = d.tipo === 'invoice_packing' ? ['invoice'] : [d.tipo];
        alvo.forEach(k => { if (!S.anteriores[k]) S.anteriores[k] = Object.assign({ usar: true }, d); });
        if (d.tipo === 'invoice_packing' && !S.anteriores.packing) S.anteriores.packing = Object.assign({ usar: true, deInvoicePacking: true }, d);
      }
      desenharSlots();
    };
    $('#nProc').onchange = () => { S.proc = $('#nProc').value; carregarAnteriores(); };
    $$('input[name=fase]').forEach(i => i.onchange = () => { S.fase = i.value; marcarFase(); carregarAnteriores(); });
    const drops = $('#drops');
    drops.addEventListener('dragover', e => { e.preventDefault(); const d = e.target.closest('.drop'); $$('.drop').forEach(x => x.classList.toggle('on', x === d)); });
    drops.addEventListener('dragleave', e => { if (!drops.contains(e.relatedTarget)) $$('.drop').forEach(x => x.classList.remove('on')); });
    drops.addEventListener('drop', e => { e.preventDefault(); $$('.drop').forEach(x => x.classList.remove('on')); const alvo = e.target.closest('.drop'); atribuir([...e.dataTransfer.files], alvo && alvo.dataset.slot); });
    drops.addEventListener('change', e => { const i = e.target.closest('input[data-in]'); if (i && i.files.length) { atribuir([...i.files], i.dataset.in); i.value = ''; } const a = e.target.closest('input[data-ant]'); if (a) S.anteriores[a.dataset.ant].usar = a.checked; });
    drops.addEventListener('redesenhar', () => desenharSlots());
    drops.addEventListener('click', e => { const ct = e.target.closest('[data-corrtxt]'); if (ct) return corrigirTxtDoEnvio(); const l = e.target.closest('[data-limpa]'); if (l) { delete S.slots[l.dataset.limpa]; desenharSlots(); } const r = e.target.closest('[data-rev]'); if (r) { const x = S.slots[r.dataset.rev]; if (x) telaConferencia(r.dataset.rev, x, desenharSlots, ctxDoEnvio(S, procs)); } });
    $('#bRodar').onclick = () => rodar(S, procs);
    if (procId) { S.proc = procId; if (['pre_alerta', 'pre_registro', 'invoice_catalogo', 'flexus'].includes(faseQ)) S.fase = faseQ; else { const an = await dados(sb.from('confere_analises').select('fase').eq('processo_id', procId).order('criado_em', { ascending: false }).limit(1)); if (an[0] && an[0].fase === 'pre_alerta') S.fase = 'pre_registro'; } marcarFase(); }
    await carregarAnteriores();
  }

  // roda as regras e grava análise, itens e ocorrências (usado por "Rodar análise" e por "Reanalisar")
  // leitura de PDF com ponto sem decisão: ocorrências de conta, soma e itens daquele documento ficam como dúvida de leitura (internas, fora do PDF do cliente)
  const SENSIVEIS_LEITURA = new Set(['INV-07', 'INV-09', 'INV-14', 'PKL-02', 'PKL-03', 'TOT-01', 'ITM-01', 'ITM-03']);
  function pendenciasLeitura(docs, leituras) {
    const out = {};
    ['invoice', 'packing'].forEach(t => {
      const l = leituras && leituras[t];
      if (!docs[t] || !l || !l.origem || l.origem === 'planilha') return;
      const conf = new Set(l.confirmados || []);
      const p = checagens(docs[t], t, { invoice: docs.invoice, packing: docs.packing }).filter(c => !conf.has(t + '|' + c.id));
      if (p.length) out[t] = p.map(c => c.msg);
    });
    return out;
  }
  // assinatura de cada divergência de uma ocorrência (do tópico, uma por item), para herdar a decisão na reanálise
  const assinaturas = o => {
    const v = x => x == null ? '' : String(x);
    if (o.detalhes && o.detalhes.itens && o.detalhes.itens.length) return o.detalhes.itens.map(d => [o.regra, v(d.documento), v(d.campo), v(d.item), v(d.encontrado), v(d.esperado)].join('\u0001'));
    return [[o.regra, v(o.documento), v(o.campo), v(o.item), v(o.encontrado), v(o.esperado)].join('\u0001')];
  };
  async function gravarAnalise(proc, fase, docs, usados, passo, leituras) {
    passo('Conferindo documentos…');
    await carregarRegras();
    const desl = (REGRAS_DB || []).filter(r => !r.ativa).map(r => r.codigo);
    if (fase === 'invoice_catalogo') await carregarFabricantes();
    const resultado = C.analisar({ fase, processo: { refCliente: proc.ref_cliente, refAgil: proc.ref_agil, cnpj: IMP.cnpj }, docs, catalogo: CAT || null, fabricantes: FAB || null, regrasDesligadas: desl, severidades: Object.fromEntries((REGRAS_DB || []).map(r => [r.codigo, r.severidade])) });
      const pl = pendenciasLeitura(docs, leituras);
      if (Object.keys(pl).length) {
        resultado.leituraPendente = pl;
        resultado.achados.forEach(a => {
          if (!SENSIVEIS_LEITURA.has(a.regra)) return;
          const alvo = a.documento === 'packing' || /^PKL/.test(a.regra) ? 'packing' : (a.documento === 'invoice' || a.regra === 'ITM-01' || a.regra === 'ITM-03') ? 'invoice' : null;
          if (!alvo || !pl[alvo]) return;
          a.interna = true; a.incluirPdf = false; a.duvidaLeitura = true;
          a.mensagem = 'Possível erro de leitura (conferência da leitura com pontos sem decisão): ' + a.mensagem;
        });
        resultado.resumo.leituraPendente = Object.fromEntries(Object.entries(pl).map(([k, v]) => [k, v.length]));
      }
      passo('Gravando a análise…');
      const [an] = await dados(sb.from('confere_analises').insert({ processo_id: proc.id, fase: fase, catalogo_versao_id: CAT ? CAT.meta.versaoId : null, documentos: usados, resultado, resumo: resultado.resumo }).select('id,numero'));
      const itens = resultado.itens.filter(o => !o.codigo.startsWith('#')).map(o => {
        const q = CAT ? K.consultarCatalogo(CAT, o.codigo) : null;
        const ciCat = q && q.produto ? (q.produto.codigosInterno.find(c => U.normCod(c) === U.normCod(o.codigo)) || o.codigo) : o.codigo;
        return { analise_id: an.id, processo_id: proc.id, codigo_interno: ciCat, ncm_documento: (o.txt && o.txt.ncms && o.txt.ncms[0]) || (o.invoice && o.invoice.ncms && o.invoice.ncms[0]) || null, ncm_catalogo: q && q.produto ? q.produto.ncm : null, produto_codigo: q && q.produto ? q.produto.codigo : null, produto_versao: q && q.produto ? q.produto.versao : null, produto_assinatura: q ? q.ativos.map(p => p.assinatura).sort().join(';') : null, status: o.status };
      });
      const unicos = [...new Map(itens.map(x => [U.normCod(x.codigo_interno), Object.assign(x, { obs_cliente: null })])).values()];
      // observação do cliente (planilha devolvida) acompanha o item na reanálise da mesma fase
      const antA = (await dados(sb.from('confere_analises').select('id,criado_em').eq('processo_id', proc.id).eq('fase', fase))).filter(x => x.id !== an.id).sort((x, y) => new Date(y.criado_em) - new Date(x.criado_em));
      if (antA.length) {
        const ordA = new Map(antA.map((x, i) => [x.id, i])), mObs = new Map();
        (await todos(() => sb.from('confere_analise_itens').select('analise_id,codigo_interno,obs_cliente').in('analise_id', antA.map(x => x.id)))).filter(x => x.obs_cliente)
          .sort((x, y) => ordA.get(x.analise_id) - ordA.get(y.analise_id)).forEach(x => { const k = U.normCod(x.codigo_interno); if (!mObs.has(k)) mObs.set(k, x.obs_cliente); });
        unicos.forEach(x => { const o = mObs.get(U.normCod(x.codigo_interno)); if (o) x.obs_cliente = o; });
      }
      for (let k = 0; k < unicos.length; k += 500) await dados(sb.from('confere_analise_itens').insert(unicos.slice(k, k + 500)));
      const ocs = resultado.achados.map(a => ({ analise_id: an.id, processo_id: proc.id, chave: a.chave, regra: a.regra, titulo: a.titulo, severidade: a.severidade, documento: a.documento, campo: a.campo, item: a.item, encontrado: a.encontrado == null ? null : String(a.encontrado), esperado: a.esperado == null ? null : String(a.esperado), mensagem: a.mensagem, sugestao: a.sugestao, texto_pdf: a.sugestao, base_legal: a.base, interna: !!a.interna, incluir_pdf: !!a.incluirPdf, acao: null, acao_documento: a.acaoDocumento || null, status: 'aberta', decisao: null, nota: null, tratado_por: null, tratado_em: null, detalhes: a.detalhes || null, resposta_cliente: null }));
      // a decisão tomada numa análise anterior da mesma fase acompanha a divergência enquanto ela for a mesma
      // (mesma regra, documento, item, campo, valor encontrado e valor esperado). Num tópico com vários itens, vale
      // quando todos os itens de hoje já tinham a mesma decisão antes (item corrigido sai do tópico, item novo pede nova decisão)
      const antIds = (await dados(sb.from('confere_analises').select('id').eq('processo_id', proc.id).eq('fase', fase))).map(x => x.id).filter(x => x !== an.id);
      if (antIds.length && ocs.length) {
        const todas = await todos(() => sb.from('confere_ocorrencias').select('regra,documento,campo,item,encontrado,esperado,detalhes,decisao,acao,acao_documento,nota,tratado_por,tratado_em,resposta_cliente,criado_em').in('analise_id', antIds));
        const ants = todas.filter(o => o.decisao).sort((x, y) => new Date(y.tratado_em || 0) - new Date(x.tratado_em || 0));
        const mapa = new Map(), mResp = new Map();
        ants.forEach(o => assinaturas(o).forEach(k => { if (!mapa.has(k)) mapa.set(k, o); }));
        todas.filter(o => o.resposta_cliente).sort((x, y) => new Date(y.criado_em || 0) - new Date(x.criado_em || 0)).forEach(o => assinaturas(o).forEach(k => { if (!mResp.has(k)) mResp.set(k, o.resposta_cliente); }));
        ocs.forEach(o => {
          const sig = assinaturas(o);
          const rs = sig.map(k => mResp.get(k));
          if (rs.length && rs.every(x => x && x === rs[0])) o.resposta_cliente = rs[0];
          const ds = sig.map(k => mapa.get(k));
          if (!ds.length || ds.some(d => !d) || ds.some(d => d.decisao !== ds[0].decisao)) return;
          const d = ds[0];
          Object.assign(o, { decisao: d.decisao, status: 'tratada', acao: d.acao || null, acao_documento: d.acao_documento || o.acao_documento, nota: d.nota || null, tratado_por: d.tratado_por, tratado_em: d.tratado_em });
        });
      }
      for (let k = 0; k < ocs.length; k += 500) await dados(sb.from('confere_ocorrencias').insert(ocs.slice(k, k + 500)));
      const inv = docs.invoice;
      if (inv) await dados(sb.from('confere_processos').update({ invoice: inv.cab.numero || null, exportador: inv.cab.exportador ? inv.cab.exportador.nome : null, atualizado_em: new Date().toISOString() }).eq('id', proc.id));
    return an;
  }
  async function reanalisar(proc, fase, passo) {
    await carregarCatalogo();
    if (!CAT) throw new Error('Carregue o catálogo de produtos antes de reanalisar.');
    const [ult] = await dados(sb.from('confere_analises').select('id,documentos').eq('processo_id', proc.id).eq('fase', fase).order('criado_em', { ascending: false }).limit(1));
    if (!ult) throw new Error(`Ainda não há análise de ${FASES[fase]} neste processo: use "Rodar" e envie os documentos.`);
    const ids = (ult.documentos || []).map(d => d.id);
    const ds = ids.length ? await dados(sb.from('confere_documentos').select('id,tipo,arquivo_nome,arquivo_hash,extraido').in('id', ids)) : [];
    const docs = {}, usados = [];
    ds.forEach(d => {
      const e = d.extraido || {};
      ['invoice', 'packing', 'bl', 'txt', 'diferimento', 'flexus'].forEach(k => { if (e[k] && !docs[k]) docs[k] = e[k]; });
      usados.push({ id: d.id, tipo: d.tipo, arquivo_nome: d.arquivo_nome, hash: d.arquivo_hash, reaproveitado: true });
    });
    const leituras = {};
    ds.forEach(d => { const e = d.extraido || {}; const l = e.leitura; if (!l) return; ['invoice', 'packing'].forEach(k => { if (e[k] && !leituras[k]) leituras[k] = { origem: l.origem, confirmados: (l.revisado && l.revisado.confirmados) || [] }; }); });
    return gravarAnalise(proc, fase, docs, usados, passo, leituras);
  }

  async function rodar(S, procs) {
    const bt = $('#bRodar'), prog = $('#prog');
    const passo = t => { prog.textContent = t; };
    try {
      bt.disabled = true;
      let proc = procs.find(p => p.id === S.proc);
      const refCliente = proc ? proc.ref_cliente : $('#nRc').value.trim();
      if (!refCliente) throw new Error('Informe a referência do cliente (IP) ou escolha um processo.');
      const pend = Object.entries(S.slots).find(([, x]) => x && !x.erro && x.file && leituraPendente(x));
      if (pend) { telaConferencia(pend[0], pend[1], () => { $('#drops') && $('#drops').dispatchEvent(new Event('redesenhar')); }, ctxDoEnvio(S, procs)); throw new Error(`Confira a leitura de "${pend[1].nome}" antes de rodar a análise.`); }
      // documentos: novos ou reaproveitados
      const docs = {}, usados = [];
      const pegarAnterior = async k => {
        const a = S.anteriores[k];
        if (!a || !a.usar) return null;
        const [d] = await dados(sb.from('confere_documentos').select('id,tipo,arquivo_nome,arquivo_hash,extraido').eq('id', a.id));
        return d;
      };
      for (const [k] of SLOTS[S.fase]) {
        const x = S.slots[k];
        if (x && !x.erro) {
          if (k === 'invoice') { if (x.invoice) docs.invoice = x.invoice; if (x.packing && !S.slots.packing) docs.packing = x.packing; }
          else if (k === 'packing') { if (x.packing) docs.packing = x.packing; }
          else if (k === 'bl') docs.bl = x.bl;
          else if (k === 'txt') docs.txt = x.txt;
          else if (k === 'relatorio') docs.relatorio = x.relatorio;
          else if (k === 'diferimento') docs.diferimento = x.diferimento;
          else if (k === 'flexus') docs.flexus = x.flexus;
        } else {
          const d = await pegarAnterior(k);
          if (d && d.extraido) {
            const e = d.extraido;
            if (k === 'invoice' && !docs.invoice) docs.invoice = e.invoice || null;
            if (k === 'packing' && !docs.packing) docs.packing = e.packing || null;
            if (k === 'bl' && !docs.bl) docs.bl = e.bl || null;
            if (k === 'txt' && !docs.txt) docs.txt = e.txt || null;
            if (k === 'relatorio' && !docs.relatorio) docs.relatorio = e.relatorio || null;
            if (k === 'diferimento' && !docs.diferimento) docs.diferimento = e.diferimento || null;
            if (k === 'flexus' && !docs.flexus) docs.flexus = e.flexus || null;
            if (!usados.some(u => u.id === d.id)) usados.push({ id: d.id, tipo: d.tipo, arquivo_nome: d.arquivo_nome, hash: d.arquivo_hash, reaproveitado: true });
          }
        }
      }
      if (S.fase === 'pre_alerta' && !docs.invoice && !docs.packing && !docs.bl) throw new Error('Envie ao menos a invoice, o packing list ou o draft do HBL.');
      if (S.fase === 'pre_registro' && !docs.txt) throw new Error('Na fase de pré-registro o TXT do TOTVS é obrigatório.');
      if (S.fase === 'invoice_catalogo' && !docs.invoice) throw new Error('Na Fase Extra · Descrições a invoice é obrigatória.');
      if (S.fase === 'flexus' && !docs.flexus) throw new Error('Na fase Double Check Flexus envie o arquivo de itens da DUIMP exportado do Flexus (CSV ou Excel).');
      if (S.fase === 'flexus' && docs.flexus.processos && docs.flexus.processos.length && !docs.flexus.processos.some(r => U.alnum(r) === U.alnum(refCliente))) throw new Error(`O arquivo do Flexus é do processo ${docs.flexus.processos.join(', ')} e você está no processo IP ${refCliente}.`);
      if (!CAT) throw new Error('Carregue o catálogo de produtos (JSON do Portal Único) antes de rodar: sem ele os itens não são confrontados com o catálogo. Menu Catálogo de produtos.');
      // processo
      passo('Preparando o processo…');
      if (!proc) {
        const ex = await dados(sb.from('confere_processos').select('id,ref_cliente,ref_agil,invoice,status').eq('importador_id', IMP.id).ilike('ref_cliente', refCliente));
        proc = ex[0] || (await dados(sb.from('confere_processos').insert({ importador_id: IMP.id, ref_cliente: refCliente, ref_agil: $('#nRa').value.trim() || null }).select()))[0];
      }
      // arquivos novos
      const novos = Object.entries(S.slots).filter(([, x]) => x && !x.erro && x.file);
      let i = 0;
      for (const [, x] of novos) {
        passo(`Enviando arquivos (${++i}/${novos.length})…`);
        const caminho = `processos/${proc.id}/${Date.now()}-${nomeSeguro(x.nome)}`;
        const up = await sb.storage.from('confere').upload(caminho, x.file, { upsert: false, contentType: x.file.type || 'application/octet-stream' });
        if (up.error) throw up.error;
        const extraido = { invoice: x.invoice || null, packing: x.packing || null, bl: x.bl || x.blJunto || null, txt: x.txt || null, flexus: x.flexus || null, relatorio: x.relatorio || null, diferimento: x.diferimento || null, leitura: x.leitura ? Object.assign({}, x.leitura, { revisado: x.revisado || null }) : null };
        const [d] = await dados(sb.from('confere_documentos').insert({ processo_id: proc.id, tipo: x.tipo === 'erro' ? 'outro' : x.tipo, arquivo_nome: x.nome, arquivo_hash: x.hash, tamanho: x.file.size, storage_path: caminho, extraido }).select('id,tipo,arquivo_nome,arquivo_hash'));
        usados.push({ id: d.id, tipo: d.tipo, arquivo_nome: d.arquivo_nome, hash: d.arquivo_hash });
      }
      const leituras = {};
      Object.values(S.slots).forEach(x => { if (!x || x.erro || !x.leitura) return; ['invoice', 'packing'].forEach(k => { if (x[k] && !leituras[k]) leituras[k] = { origem: x.leitura.origem, confirmados: (x.revisado && x.revisado.confirmados) || [] }; }); });
      for (const k of ['invoice', 'packing']) { const a = S.anteriores[k]; if (!leituras[k] && a && a.usar) { const [d] = await dados(sb.from('confere_documentos').select('extraido').eq('id', a.id)); const l = d && d.extraido && d.extraido.leitura; if (l) leituras[k] = { origem: l.origem, confirmados: (l.revisado && l.revisado.confirmados) || [] }; } }
      const an = await gravarAnalise(proc, S.fase, docs, usados, passo, leituras);
      passo('');
      location.hash = 'a-' + an.id + '-nova';
      contadores();
    } catch (e) {
      console.error(e);
      passo('');
      toast(erroMsg(e), true);
    } finally { bt.disabled = false; }
  }

  /* ---------------- análise ---------------- */
  function controlesOcorrencia(o) {
    return `<div class="ctl" data-oc="${o.id}">
      <select class="in" data-k="acao"><option value="">Ação…</option>${Object.entries(R.ACOES).map(([k, v]) => `<option value="${k}" ${o.acao === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select class="in ${o.acao === 'ajuste_documento' ? '' : 'hide'}" data-k="acao_documento"><option value="">Qual documento?</option>${DOCS_ACAO.map(d => `<option ${o.acao_documento === d ? 'selected' : ''}>${d}</option>`).join('')}</select>
      <span class="seg"><button class="s ${o.decisao === 'seguir' ? 'on' : ''}" data-dec="seguir" title="Aceitar e seguir">Seguir</button><button class="n ${o.decisao === 'nao_seguir' ? 'on' : ''}" data-dec="nao_seguir" title="Não seguir até ajustar">Não seguir</button></span>
      <input class="in" data-k="nota" placeholder="Nota (opcional)" value="${esc(o.nota || '')}"></div>`;
  }
  // na fase 2 o "encontrado" é sempre o que está na invoice e o "esperado" o que está no catálogo
  const rotulosOc = fase => fase === 'invoice_catalogo' ? ['Na invoice', 'No catálogo'] : fase === 'flexus' ? ['No Flexus', 'No catálogo'] : ['Encontrado', 'Esperado'];
  const TIPO_F2 = { 'ICA-00': 'Código interno', 'ICA-01': 'NCM', 'ICA-02': 'Descrição', 'ICA-03': 'Fabricante', 'ICA-04': 'Vínculo de fabricante no catálogo', 'ICA-05': 'Catálogo com caracteres corrompidos', 'CAT-01': 'Cadastro no catálogo', 'CAT-02': 'Cadastro no catálogo', 'CAT-03': 'Cadastro no catálogo', 'FLX-01': 'Cadastro no catálogo', 'FLX-02': 'Produto do catálogo', 'FLX-03': 'Versão do produto', 'FLX-04': 'NCM', 'FLX-05': 'Mais de um produto ativo' };
  // tipo de verificação de uma ocorrência (para o filtro): na fase 2 nomes curtos; nas demais, o título da regra
  const tipoOc = (o, fase) => o.regra === 'ICA-03' && /pa[ií]s/i.test(o.campo || '') ? ['F2:pais', 'País do fabricante'] : (fase === 'invoice_catalogo' || /^(ICA|FLX)-/.test(o.regra)) && TIPO_F2[o.regra] ? ['F2:' + TIPO_F2[o.regra], TIPO_F2[o.regra]] : [o.regra, o.titulo || o.regra];

  // tópico (a mesma verificação em vários itens): a lista dos itens fica recolhida dentro da ocorrência
  const refItem = v => { const t = String(v || ''); return t.startsWith('nº ') ? '#' + t.slice(3) : t; };
  function tabelaTopico(o, fase, ctx) {
    const l = (o.detalhes && o.detalhes.itens) || [];
    if (!l.length) return '';
    const [rE, rS] = rotulosOc(fase);
    const corta = (v, n) => { const t = v == null ? '' : String(v); return t.length > n ? `<span title="${esc(t)}">${esc(t.slice(0, n))}…</span>` : esc(t); };
    const obs = ctx && ctx.obs ? ctx.obs : null;
    const temObs = obs && l.some(d => obs.get(U.normCod(refItem(d.item))));
    const colObs = d => temObs ? `<td class="sm">${esc(obs.get(U.normCod(refItem(d.item))) || '')}</td>` : '';
    let cab, corpo;
    const itens = ctx && ctx.itens ? new Map(ctx.itens.map(i => [U.normCod(i.codigo), i])) : null;
    if (o.regra === 'ITM-02' && itens) {
      // NCM: o comparativo de cada documento com o catálogo, como na aba Itens
      const docs = [['invoice', 'Invoice'], ['packing', 'Packing list'], ['txt', 'TXT'], ['diferimento', 'Planilha ICMS']].filter(([k]) => l.some(d => { const it = itens.get(U.normCod(refItem(d.item))); return it && it[k] && it[k].ncms && it[k].ncms.length; }));
      cab = `<th>Item</th><th>NCM catálogo</th>${docs.map(([, t]) => `<th>NCM ${t}</th>`).join('')}`;
      corpo = l.map(d => { const it = itens.get(U.normCod(refItem(d.item))) || {}; const nc = it.ncmCatalogo || (it.catalogo && it.catalogo.produto && it.catalogo.produto.ncm) || null; return `<tr class="cl" data-item="${esc(d.item)}"><td class="mono"><b>${esc(d.item)}</b></td><td class="mono">${nc ? U.fmtNcm(nc) : '—'}</td>${docs.map(([k]) => { const ns = (it[k] && it[k].ncms) || []; return `<td class="mono ${nc && ns.some(n => n !== nc) ? 'cel-blq' : ''}">${ns.length ? esc(ns.map(U.fmtNcm).join(' / ')) : '—'}</td>`; }).join('')}${colObs(d)}</tr>`; }).join('');
    } else {
      const variosDocs = new Set(l.map(d => d.documento)).size > 1;
      const soMsg = /^(ICA-02|DSC-01|ITM-01|CAT-01|CAT-02|DSC-03)$/.test(o.regra);
      cab = `<th>Item</th>${variosDocs ? '<th>Documento</th>' : ''}${soMsg ? '' : `<th>${rE}</th><th>${rS}</th>`}<th>Detalhe</th>`;
      corpo = l.map(d => `<tr class="cl" data-item="${esc(d.item)}"><td class="mono"><b>${esc(d.item)}</b></td>${variosDocs ? `<td class="sm">${esc(R.DOCS[d.documento] || d.documento || '')}</td>` : ''}${soMsg ? '' : `<td class="sm">${corta(d.encontrado, 70)}</td><td class="sm">${corta(d.esperado, 70)}</td>`}<td class="sm">${corta(String(d.mensagem || '').replace(/^Item [^:]+:\s*/, ''), soMsg ? 260 : 160)}</td>${colObs(d)}</tr>`).join('');
    }
    return `<details class="topico"><summary>Ver os ${l.length} itens</summary><div class="tbw"><table class="tb"><thead><tr>${cab}${temObs ? '<th>Obs. do cliente</th>' : ''}</tr></thead><tbody>${corpo}</tbody></table></div><div class="sm mut" style="margin-top:4px">Clique num item para ver os detalhes.</div></details>`;
  }
  function cartaoOcorrencia(o, extra, fase, ctx) {
    const [rE, rS] = rotulosOc(fase);
    const topico = o.detalhes && o.detalhes.itens && o.detalhes.itens.length;
    const vv = [o.campo ? `<span>Campo: <b>${esc(o.campo)}</b></span>` : '', topico ? `<span>Itens: <b>${o.detalhes.itens.length}</b></span>` : o.item ? `<span>Item: <b class="mono">${esc(o.item)}</b></span>` : '', !topico && o.encontrado ? `<span>${rE}: <b>${esc(o.encontrado)}</b></span>` : '', !topico && o.esperado ? `<span>${rS}: <b>${esc(o.esperado)}</b></span>` : ''].join('');
    return `<div class="oc ${o.severidade} ${o.status === 'tratada' ? 'tratada' : ''}" data-id="${o.id}">
      <div class="h">${sev(o.severidade)}<b>${esc(o.titulo || o.regra)}</b><span class="mut">${esc(o.regra)} · ${esc(o.base_legal || '')}</span>${o.interna ? '<span class="badge sev-info">interna</span>' : ''}${extra || ''}${o.tratado_por ? `<span class="mut sm" style="margin-left:auto">${o.decisao === 'seguir' ? 'Seguir' : 'Não seguir'} · ${esc(nomeUsuario(o.tratado_por))} · ${dataHora(o.tratado_em)}${o.tratado_em && o.criado_em && new Date(o.tratado_em) < new Date(o.criado_em) ? ' · <b>mantida da análise anterior</b>' : ''}</span>` : ''}</div>
      <div class="m">${esc(o.mensagem)}</div><div class="vv">${vv}</div>${topico ? tabelaTopico(o, fase, ctx) : ''}${o.resposta_cliente ? `<div class="resp"><b>Resposta do cliente:</b> ${esc(o.resposta_cliente)}</div>` : ''}${controlesOcorrencia(o)}</div>`;
  }
  function ligarControles(raiz, lista, aoMudar) {
    const salvar = async (id, campos) => {
      const o = lista.find(x => x.id === id);
      Object.assign(o, campos);
      const patch = Object.assign({}, campos);
      if ('decisao' in campos) { patch.status = campos.decisao ? 'tratada' : 'aberta'; patch.tratado_por = campos.decisao ? EU.email : null; patch.tratado_em = campos.decisao ? new Date().toISOString() : null; Object.assign(o, patch); }
      try { await dados(sb.from('confere_ocorrencias').update(patch).eq('id', id)); if (aoMudar) aoMudar(o); contadores(); } catch (e) { toast('Não foi possível salvar: ' + erroMsg(e), true); }
    };
    raiz.addEventListener('change', e => {
      const ctl = e.target.closest('[data-oc]'); if (!ctl) return;
      const k = e.target.dataset.k; if (!k) return;
      const v = e.target.value || null;
      if (k === 'acao') { $('[data-k=acao_documento]', ctl).classList.toggle('hide', v !== 'ajuste_documento'); const c = { acao: v }; if (v === 'ciente_ok') c.decisao = 'seguir'; salvar(ctl.dataset.oc, c); if (v === 'ciente_ok') { $$('[data-dec]', ctl).forEach(b => b.classList.toggle('on', b.dataset.dec === 'seguir')); } }
      else salvar(ctl.dataset.oc, { [k]: v });
    });
    raiz.addEventListener('click', e => {
      const b = e.target.closest('[data-dec]'); if (!b) return;
      const ctl = b.closest('[data-oc]');
      const atual = (lista.find(x => x.id === ctl.dataset.oc) || {}).decisao;
      const nova = atual === b.dataset.dec ? null : b.dataset.dec;
      $$('[data-dec]', ctl).forEach(x => x.classList.toggle('on', x.dataset.dec === nova));
      salvar(ctl.dataset.oc, { decisao: nova });
    });
  }
  /* ---------------- Fase 5 · NF de entrada: validador do TXT para o TOTVS ---------------- */
  const NF = () => C.txtnf;
  // documentos anteriores da fase 4 (última validação) e invoice já lida no processo, para reaproveitar
  async function anterioresNF(p) {
    const [ult] = await dados(sb.from('confere_analises').select('id,documentos').eq('processo_id', p.id).eq('fase', 'nf_entrada').order('criado_em', { ascending: false }).limit(1));
    const ids = ult ? (ult.documentos || []).map(d => d.id) : [];
    const usados = ids.length ? await dados(sb.from('confere_documentos').select('id,tipo,arquivo_nome,arquivo_hash,enviado_em,enviado_por,storage_path,extraido').in('id', ids)) : [];
    const ant = { txt: usados.find(d => d.tipo === 'txt_nf') || null, duimp: usados.find(d => d.tipo === 'duimp') || null, espelho: usados.find(d => d.tipo === 'espelho_nf') || null, invoice: usados.find(d => ['invoice', 'invoice_packing'].includes(d.tipo)) || null };
    if (!ant.invoice) {
      const invDocs = await dados(sb.from('confere_documentos').select('id,tipo,arquivo_nome,arquivo_hash,enviado_em,enviado_por,storage_path,extraido').eq('processo_id', p.id).in('tipo', ['invoice', 'invoice_packing']).order('enviado_em', { ascending: false }).limit(5));
      ant.invoice = invDocs.find(d => d.extraido && d.extraido.invoice && d.extraido.invoice.itens && d.extraido.invoice.itens.length) || null;
    }
    if (ant.invoice && !(ant.invoice.extraido && ant.invoice.extraido.invoice)) ant.invoice = null;
    return ant;
  }
  // grava a validação: S tem, por quadro, um arquivo novo (file) ou um documento anterior (doc)
  async function gravarNF(p, S, prog) {
    const t = S.txt.t, capa = t.capa;
    if (capa && U.alnum(capa.v.processo) && U.alnum(p.ref_cliente) && U.alnum(capa.v.processo) !== U.alnum(p.ref_cliente)) throw new Error(`Este TXT é do processo ${String(capa.v.processo).trim()} e você está no processo IP ${p.ref_cliente}.`);
    await carregarCatalogo();
    const invoice = S.invoice ? (S.invoice.invoice || (S.invoice.doc && S.invoice.doc.extraido.invoice)) : null;
    const ref = { duimp: S.duimp ? S.duimp.d : null, espelho: S.espelho ? S.espelho.e : null, invoice, catalogo: CAT || null };
    prog('Conferindo…');
    const resultado = NF().validarTxtNF(t, ref);
    resultado.duimp = ref.duimp; resultado.espelho = ref.espelho;
    resultado.invoice = invoice ? { numero: invoice.cab.numero, moeda: invoice.cab.moeda, itens: invoice.itens.length } : null;
    resultado.catalogo = CAT ? { arquivo: CAT.meta.arquivo, geradoEm: CAT.meta.geradoEm } : null;
    resultado.correcoes = [];
    const usados = [];
    const quadros = ['txt', 'duimp', 'espelho', 'invoice'].map(k => [k, S[k]]).filter(([, x]) => x);
    let n = 0;
    for (const [k, x] of quadros) {
      if (x.doc) { usados.push({ id: x.doc.id, tipo: x.doc.tipo, arquivo_nome: x.doc.arquivo_nome, hash: x.doc.arquivo_hash, storage_path: x.doc.storage_path, reaproveitado: true }); continue; }
      prog(`Enviando arquivos (${++n})…`);
      const caminho = `processos/${p.id}/${Date.now()}-${nomeSeguro(x.nome)}`;
      const up = await sb.storage.from('confere').upload(caminho, x.file, { upsert: false, contentType: x.file.type || 'application/octet-stream' });
      if (up.error) throw up.error;
      const tipo = k === 'txt' ? 'txt_nf' : k === 'duimp' ? 'duimp' : k === 'espelho' ? 'espelho_nf' : x.tipo;
      const extraido = k === 'invoice' ? { invoice: x.invoice || null, packing: x.packing || null, leitura: x.leitura ? Object.assign({}, x.leitura, { revisado: x.revisado || null }) : null } : k === 'duimp' ? { duimp: x.d } : k === 'espelho' ? { espelho: x.e } : { txt_nf: { nota: capa ? capa.v.nota : null, itens: t.itens.length, fimLinha: t.fimLinha } };
      const [d] = await dados(sb.from('confere_documentos').insert({ processo_id: p.id, tipo, arquivo_nome: x.nome, arquivo_hash: x.hash, tamanho: x.file.size, storage_path: caminho, extraido }).select('id,tipo,arquivo_nome,arquivo_hash,storage_path'));
      usados.push({ id: d.id, tipo: d.tipo, arquivo_nome: d.arquivo_nome, hash: d.arquivo_hash, storage_path: d.storage_path });
    }
    prog('Gravando…');
    const rs = resultado.resumo;
    const [an] = await dados(sb.from('confere_analises').insert({ processo_id: p.id, fase: 'nf_entrada', catalogo_versao_id: CAT ? CAT.meta.versaoId : null, documentos: usados, resultado, resumo: Object.assign({ bloqueantes: rs.erros, alertas: rs.alertas, infos: rs.infos }, rs) }).select('id'));
    await dados(sb.from('confere_processos').update({ atualizado_em: new Date().toISOString() }).eq('id', p.id));
    prog('');
    return an;
  }
  async function txtDoDocumento(doc) {
    const { data, error } = await sb.storage.from('confere').download(doc.storage_path);
    if (error) throw error;
    return NF().lerTxtNF(U.decodificar(await data.arrayBuffer()), doc.arquivo_nome);
  }
  // fase 4 de novo com os documentos da última validação (catálogo e validador atuais)
  async function reanalisarNF(p, passo) {
    const ant = await anterioresNF(p);
    if (!ant.txt) throw new Error('Ainda não há validação do TXT da NF neste processo: use "Anexar documentos e rodar".');
    passo('Lendo o TXT guardado…');
    const S = { txt: { doc: ant.txt, t: await txtDoDocumento(ant.txt) } };
    if (ant.duimp && ant.duimp.extraido && ant.duimp.extraido.duimp) S.duimp = { doc: ant.duimp, d: ant.duimp.extraido.duimp };
    if (ant.espelho && ant.espelho.extraido && ant.espelho.extraido.espelho) S.espelho = { doc: ant.espelho, e: ant.espelho.extraido.espelho };
    if (ant.invoice) S.invoice = { doc: ant.invoice };
    return gravarNF(p, S, passo);
  }
  async function vNF(procId) {
    const [p] = await dados(sb.from('confere_processos').select('*').eq('id', procId));
    if (!p) { view().innerHTML = '<div class="card empty">Processo não encontrado.</div>'; return; }
    await carregarCatalogo();
    const ant = await anterioresNF(p);
    const S = { txt: null, duimp: null, espelho: null, invoice: null };
    const usar = { txt: !!ant.txt, duimp: !!ant.duimp, espelho: !!ant.espelho, invoice: !!ant.invoice };
    const SL = [
      ['txt', 'TXT da NF de entrada', 'Arquivo .txt gerado pelo nosso sistema para o TOTVS (ESPELHO NF). Obrigatório.', '.txt'],
      ['duimp', 'Extrato da DUIMP', 'PDF do extrato baixado do Portal Único (com texto, não escaneado).', '.pdf'],
      ['espelho', 'Espelho da NF', 'PDF do espelho de nota fiscal gerado pelo nosso sistema.', '.pdf'],
      ['invoice', 'Invoice', 'PDF, imagem ou planilha. Se já foi lida neste processo, pode reaproveitar.', '.pdf,.xlsx,.xls,.xlsm,.jpg,.jpeg,.png']
    ];
    view().innerHTML = `${voltarBtn('p-' + p.id + '~nf_entrada')}<div class="top"><div><div class="eb">${FASE_TITULO.nf_entrada}</div><h1 class="tt">IP ${esc(p.ref_cliente)} <span>${esc(p.ref_agil || '')}</span></h1>
      <div class="sub">Validação do TXT da nota de entrada no layout do TOTVS (TDN: EIC, Layout Nota Fiscal, retorno do despachante) e conferência contra a DUIMP, a invoice e o espelho da NF.</div></div></div>
      <div class="card"><h2>Documentos</h2><p class="cs">Em cada quadro, reaproveite o documento anterior ou envie outro (arraste ou use "Escolher arquivo"). Só o TXT é obrigatório; quanto mais documentos, mais completa a conferência.</p><div class="drops" id="nfDrops"></div>
      <div class="acts" style="margin-top:14px"><button class="bt" id="bNFval">Validar TXT</button><span class="sm mut" id="nfProg"></span></div></div>`;
    const resumo = k => {
      const x = S[k];
      if (k === 'txt' && x.t) { const c = x.t.capa ? x.t.capa.v : {}; return `<b>Nota ${esc(c.nota)}</b> · processo ${esc(String(c.processo || '').trim())} · ${x.t.itens.length} item(ns) · fim de linha ${esc(x.t.fimLinha)}`; }
      if (k === 'duimp' && x.d) return `<b>DUIMP ${esc(x.d.numero)}</b> versão ${esc(x.d.versao)} · registro ${esc(NF().dataBR(x.d.dataRegistro))} · ${x.d.itens.length} item(ns)`;
      if (k === 'espelho' && x.e) return `<b>Espelho da nota ${esc(x.e.nota)}</b> · ${x.e.itens.length} item(ns) · total ${U.fmt(x.e.totais.totalNota, 2)}`;
      if (k === 'invoice' && x.invoice) return resumoDoc('invoice', x);
      return '';
    };
    const desenhar = () => {
      $('#nfDrops').innerHTML = SL.map(([k, t, h, ac]) => {
        const x = S[k], a = ant[k];
        let corpo = '';
        if (x && x.erro) corpo = `<div class="file err">${esc(x.nome)}: ${esc(x.erro)}</div>`;
        else if (x) corpo = `<div class="file">${esc(x.nome)}<br>${resumo(k)}${(x.avisos || []).map(a => `<div class="warn">${esc(a)}</div>`).join('')}${k === 'invoice' && leituraPendente(x) ? `<div class="warn">Leitura de PDF escaneado: confira a leitura antes de validar.</div><button class="bt3" data-nfrev="1">conferir leitura</button> ` : ''}<div><button class="bt3" data-nflimpa="${k}">remover</button></div></div>`;
        else if (a) corpo = `<div class="file"><label><input type="checkbox" data-nfant="${k}" ${usar[k] ? 'checked' : ''}> Reaproveitar <b>${esc(a.arquivo_nome)}</b></label><div class="sm mut">${k === 'invoice' ? esc(a.extraido.invoice.cab.numero || '') + ' · ' + a.extraido.invoice.itens.length + ' itens · ' : ''}enviado em ${dataHora(a.enviado_em)} por ${esc(nomeUsuario(a.enviado_por))}</div></div>`;
        return `<div class="drop" data-nfslot="${k}"><h3>${esc(t)}</h3><div class="hint">${esc(h)}</div>${corpo}<div><label class="bt2" style="cursor:pointer">${a && !x ? 'Enviar outro arquivo' : 'Escolher arquivo'}<input type="file" hidden data-nfin="${k}" accept="${ac}"></label></div></div>`;
      }).join('');
    };
    const prog = t => { const e = $('#nfProg'); if (e) e.textContent = t || ''; };
    const ler = async (k, f) => {
      const buf = await f.arrayBuffer(), hash = await hashArquivo(buf), base = { file: f, buf, hash, nome: f.name };
      if (k === 'txt') {
        if (!/\.txt$/i.test(f.name)) return Object.assign(base, { erro: 'Envie o arquivo .txt.' });
        const t = NF().lerTxtNF(U.decodificar(buf), f.name);
        if (!t.capa && !t.itens.length) return Object.assign(base, { erro: 'Não reconheci este arquivo como o TXT da NF de entrada (registros 1 e 2).' });
        return Object.assign(base, { t, tipo: 'txt_nf' });
      }
      if (k === 'duimp' || k === 'espelho') {
        if (!/\.pdf$/i.test(f.name)) return Object.assign(base, { erro: 'Envie o PDF.' });
        const L = await window.ConfereLeitor.textoLayout(buf);
        if (L.caracteres < 50) return Object.assign(base, { erro: 'PDF sem texto (escaneado). Baixe o arquivo original no sistema, sem imprimir e escanear.' });
        if (k === 'duimp') { const d = NF().lerDuimpTexto(L.texto); if (!d.numero) return Object.assign(base, { erro: 'Não reconheci este PDF como extrato da DUIMP.' }); return Object.assign(base, { d, avisos: d.avisos, tipo: 'duimp' }); }
        const e = NF().lerEspelhoTexto(L.texto); if (!e.itens.length && e.nota == null) return Object.assign(base, { erro: 'Não reconheci este PDF como espelho de nota fiscal.' }); return Object.assign(base, { e, avisos: e.avisos, tipo: 'espelho_nf' });
      }
      const x = await lerArquivo(f, prog, 'invoice');
      if (x.erro) return x;
      if (!x.invoice) return Object.assign(x, { erro: 'Não encontrei a invoice neste arquivo.' });
      return x;
    };
    const atribuir = async (k, f) => {
      prog('Lendo ' + f.name + '…');
      try { S[k] = await ler(k, f); } catch (e) { S[k] = { nome: f.name, erro: 'Falha ao ler: ' + erroMsg(e) }; }
      prog('');
      desenhar();
    };
    const dr = $('#nfDrops');
    dr.addEventListener('dragover', e => { e.preventDefault(); const d = e.target.closest('.drop'); $$('.drop').forEach(x => x.classList.toggle('on', x === d)); });
    dr.addEventListener('drop', e => { e.preventDefault(); $$('.drop').forEach(x => x.classList.remove('on')); const d = e.target.closest('.drop'); const f = e.dataTransfer.files[0]; if (d && f) atribuir(d.dataset.nfslot, f); });
    dr.addEventListener('change', e => { const i = e.target.closest('input[data-nfin]'); if (i && i.files.length) { atribuir(i.dataset.nfin, i.files[0]); i.value = ''; } const a = e.target.closest('input[data-nfant]'); if (a) usar[a.dataset.nfant] = a.checked; });
    dr.addEventListener('click', e => { const l = e.target.closest('[data-nflimpa]'); if (l) { S[l.dataset.nflimpa] = null; desenhar(); } if (e.target.closest('[data-nfrev]')) telaConferencia('invoice', S.invoice, desenhar, { fase: 'nf_entrada', processoId: p.id, processoRef: p.ref_cliente }); });
    desenhar();
    $('#bNFval').onclick = async () => {
      const bt = $('#bNFval');
      try {
        bt.disabled = true;
        const E = {};
        for (const k of ['txt', 'duimp', 'espelho', 'invoice']) {
          const x = S[k];
          if (x && !x.erro) E[k] = x;
          else if (!x && ant[k] && usar[k]) {
            if (k === 'txt') { prog('Lendo o TXT anterior…'); E.txt = { doc: ant.txt, t: await txtDoDocumento(ant.txt) }; }
            else if (k === 'duimp' && ant.duimp.extraido && ant.duimp.extraido.duimp) E.duimp = { doc: ant.duimp, d: ant.duimp.extraido.duimp };
            else if (k === 'espelho' && ant.espelho.extraido && ant.espelho.extraido.espelho) E.espelho = { doc: ant.espelho, e: ant.espelho.extraido.espelho };
            else if (k === 'invoice') E.invoice = { doc: ant.invoice };
          }
        }
        if (!E.txt) throw new Error('Envie o TXT da NF de entrada (ou marque para reaproveitar o anterior).');
        if (E.invoice && E.invoice.file && leituraPendente(E.invoice)) { telaConferencia('invoice', E.invoice, desenhar, { fase: 'nf_entrada', processoId: p.id, processoRef: p.ref_cliente }); throw new Error('Confira a leitura da invoice antes de validar.'); }
        const an = await gravarNF(p, E, prog);
        location.hash = 'a-' + an.id + '-nova';
      } catch (e) { prog(''); toast(erroMsg(e), true); }
      finally { bt.disabled = false; }
    };
  }

  /* ---------------- Fase 4 · Pós-registro: resolução de matéria-prima ---------------- */
  // Depois do registro: o cliente monta a resolução de matéria-prima a partir do relatório de itens e a Ágil anexa
  // na homologação da NF. O Confere gera o draft (itens de insumo da DUIMP) e confere a resolução devolvida.
  const RSL = () => C.resolucao;
  const COLS_DOC = 'id,tipo,arquivo_nome,arquivo_hash,enviado_em,enviado_por,storage_path,extraido';
  const SL_POS = [
    ['relatorio', 'Relatório de itens', 'Planilha do Sigraweb depois do registro: item da DUIMP, NCM, código e descrição. Define a sequência do draft.', '.xlsx,.xls,.xlsm'],
    ['duimp', 'Extrato da DUIMP', 'PDF do extrato baixado do Portal Único (com texto, não escaneado). É a referência oficial da numeração e da aplicação de cada item.', '.pdf'],
    ['diferimento', 'Planilha de validação do ICMS', 'A mesma da Fase 2, com a finalidade de cada item. Reaproveite a do processo ou envie a versão nova do cliente.', '.xlsx,.xls,.xlsm'],
    ['resolucao', 'Resolução de matéria-prima', 'PDF (com texto) ou Excel devolvido pelo cliente. Sem a resolução, o Confere gera só o draft para enviar ao cliente.', '.pdf,.xlsx,.xls,.xlsm']
  ];
  const extraidoDe = (k, doc) => doc && doc.extraido ? doc.extraido[k] || null : null;
  // documentos da última conferência; extrato e planilha de ICMS também de outras fases do processo
  async function anterioresPos(p, soDaFase) {
    const [ult] = await dados(sb.from('confere_analises').select('id,documentos').eq('processo_id', p.id).eq('fase', 'pos_registro').order('criado_em', { ascending: false }).limit(1));
    const ids = ult ? (ult.documentos || []).map(d => d.id) : [];
    const usados = ids.length ? await dados(sb.from('confere_documentos').select(COLS_DOC).in('id', ids)) : [];
    const ant = {};
    SL_POS.forEach(([k]) => { ant[k] = usados.find(d => d.tipo === k && extraidoDe(k, d)) || null; });
    if (!soDaFase) {
      for (const k of ['duimp', 'diferimento']) {
        if (ant[k]) continue;
        const l = await dados(sb.from('confere_documentos').select(COLS_DOC).eq('processo_id', p.id).eq('tipo', k).order('enviado_em', { ascending: false }).limit(3));
        ant[k] = l.find(d => extraidoDe(k, d)) || null;
      }
    }
    return ant;
  }
  // extrato guardado antes desta fase (sem a aplicação de cada item): lido de novo do arquivo
  async function duimpCompleta(doc) {
    const d = extraidoDe('duimp', doc);
    if (d && d.itens && d.itens.length && d.itens.every(i => 'aplicacao' in i)) return d;
    const { data, error } = await sb.storage.from('confere').download(doc.storage_path);
    if (error) throw error;
    const L = await window.ConfereLeitor.textoLayout(await data.arrayBuffer());
    return NF().lerDuimpTexto(L.texto);
  }
  async function lerDocPos(k, f) {
    const buf = await f.arrayBuffer(), hash = await hashArquivo(buf), base = { file: f, buf, hash, nome: f.name };
    const pdf = /\.pdf$/i.test(f.name), xls = /\.(xlsx|xlsm|xls)$/i.test(f.name);
    if (k === 'duimp') {
      if (!pdf) return Object.assign(base, { erro: 'Envie o PDF do extrato da DUIMP.' });
      const L = await window.ConfereLeitor.textoLayout(buf);
      if (L.caracteres < 50) return Object.assign(base, { erro: 'PDF sem texto (escaneado). Baixe o extrato no Portal Único, sem imprimir e escanear.' });
      const d = NF().lerDuimpTexto(L.texto);
      if (!d.numero) return Object.assign(base, { erro: 'Não reconheci este PDF como extrato da DUIMP.' });
      return Object.assign(base, { tipo: 'duimp', v: d, avisos: d.avisos });
    }
    if (k === 'resolucao' && pdf) {
      const L = await window.ConfereLeitor.textoLayout(buf);
      if (L.caracteres < 50) return Object.assign(base, { erro: 'PDF sem texto (escaneado). Peça ao cliente o PDF gerado direto do Excel, ou a própria planilha.' });
      const r = RSL().lerResolucaoTexto(L.texto);
      if (!r.itens.length) return Object.assign(base, { erro: 'Não reconheci a tabela de itens da resolução (procuro o número do item e a NCM em cada linha).' });
      return Object.assign(base, { tipo: 'resolucao', v: r, avisos: r.avisos });
    }
    if (!xls) return Object.assign(base, { erro: k === 'resolucao' ? 'Envie o PDF ou a planilha da resolução.' : 'Envie a planilha (.xlsx).' });
    const abas = C.lerPastaTrabalho(XLSX, buf);
    if (k === 'relatorio') { const r = C.lerRelatorio(abas); if (!r.itens.length) return Object.assign(base, { erro: 'Não reconheci esta planilha como relatório de itens (procuro as colunas ITEM, NCM, CÓD. PRINCIPAL e QUANTIDADE).' }); if (r.colunas && r.colunas.item == null) return Object.assign(base, { erro: 'O relatório de itens não tem a coluna ITEM (número do item da DUIMP).' }); return Object.assign(base, { tipo: 'relatorio', v: r, avisos: r.avisos }); }
    if (k === 'diferimento') { const d = C.lerDiferimento(abas); if (!d || !d.itens.length) return Object.assign(base, { erro: 'Não reconheci esta planilha como validação do ICMS (procuro as colunas CÓDIGO, NCM e DIFERIMENTO).' }); return Object.assign(base, { tipo: 'diferimento', v: d }); }
    const r = RSL().lerResolucaoPlanilha(abas);
    if (!r || !r.itens.length) return Object.assign(base, { erro: 'Não reconheci a tabela da resolução nesta planilha (procuro as colunas ITEM, NCM e DESCRIÇÃO).' });
    return Object.assign(base, { tipo: 'resolucao', v: r, avisos: r.avisos });
  }
  // grava a conferência: E tem, por quadro, um arquivo novo (file + v) ou um documento anterior (doc)
  async function gravarPos(p, E, prog) {
    prog('Preparando…');
    await Promise.all([carregarCatalogo(), carregarRegras()]);
    const val = {};
    for (const k of ['relatorio', 'diferimento', 'resolucao']) val[k] = E[k] ? (E[k].v || extraidoDe(k, E[k].doc)) : null;
    if (E.duimp) { if (E.duimp.v) val.duimp = E.duimp.v; else { prog('Lendo o extrato da DUIMP guardado…'); val.duimp = await duimpCompleta(E.duimp.doc); } }
    if (!val.duimp && !val.relatorio) throw new Error('Envie o extrato da DUIMP ou o relatório de itens: é deles que vem a numeração dos itens.');
    if (!val.diferimento) throw new Error('Envie a planilha de validação do ICMS (ou rode a Fase 2): é ela que diz quais itens são insumo.');
    const refRel = val.relatorio && val.relatorio.cab && val.relatorio.cab.refCliente;
    if (refRel && U.alnum(refRel) && U.alnum(p.ref_cliente) && U.alnum(refRel) !== U.alnum(p.ref_cliente)) throw new Error(`Este relatório de itens é do processo ${refRel} e você está no processo IP ${p.ref_cliente}.`);
    prog('Conferindo…');
    const regs = REGRAS_DB || [];
    const resultado = RSL().conferir({ duimp: val.duimp, relatorio: val.relatorio, diferimento: val.diferimento, resolucao: val.resolucao, catalogo: CAT || null, processo: { refCliente: p.ref_cliente }, regras: { desligadas: regs.filter(r => !r.ativa).map(r => r.codigo), severidades: Object.fromEntries(regs.map(r => [r.codigo, r.severidade])) } });
    // guarda o essencial de cada item (a descrição fica para o draft)
    resultado.itens = resultado.itens.map(i => ({ item: i.item, ordem: i.ordem, codigo: i.codigo, ncm: i.ncm, aplicacao: i.aplicacao, finalidade: i.finalidade, situacao: i.situacao, noDraft: i.noDraft, naResolucao: i.naResolucao == null ? null : i.naResolucao, noRelatorio: i.noRelatorio, noExtrato: i.noExtrato, descricao: i.descricao }));
    delete resultado.draft;
    if (resultado.resolucao) resultado.resolucao.linhas = resultado.resolucao.linhas.map(l => ({ item: l.item, ncm: l.ncm, descricao: String(l.descricao || '').slice(0, 160), corresponde: l.corresponde || null }));
    const usados = [];
    let n = 0;
    for (const [k] of SL_POS) {
      const x = E[k];
      if (!x) continue;
      if (x.doc) { usados.push({ id: x.doc.id, tipo: x.doc.tipo, arquivo_nome: x.doc.arquivo_nome, hash: x.doc.arquivo_hash, storage_path: x.doc.storage_path, reaproveitado: true }); continue; }
      prog(`Enviando arquivos (${++n})…`);
      const caminho = `processos/${p.id}/${Date.now()}-${nomeSeguro(x.nome)}`;
      const up = await sb.storage.from('confere').upload(caminho, x.file, { upsert: false, contentType: x.file.type || 'application/octet-stream' });
      if (up.error) throw up.error;
      const [d] = await dados(sb.from('confere_documentos').insert({ processo_id: p.id, tipo: k, arquivo_nome: x.nome, arquivo_hash: x.hash, tamanho: x.file.size, storage_path: caminho, extraido: { [k]: x.v } }).select('id,tipo,arquivo_nome,arquivo_hash,storage_path'));
      usados.push({ id: d.id, tipo: d.tipo, arquivo_nome: d.arquivo_nome, hash: d.arquivo_hash, storage_path: d.storage_path });
    }
    prog('Gravando…');
    const rs = resultado.resumo;
    const [an] = await dados(sb.from('confere_analises').insert({ processo_id: p.id, fase: 'pos_registro', catalogo_versao_id: CAT ? CAT.meta.versaoId : null, documentos: usados, resultado, resumo: Object.assign({ bloqueantes: rs.erros, alertas: rs.alertas, infos: rs.infos }, rs) }).select('id'));
    await dados(sb.from('confere_processos').update({ atualizado_em: new Date().toISOString() }).eq('id', p.id));
    prog('');
    return an;
  }
  // fase 4 de novo com os documentos da última conferência (regras de hoje)
  async function reanalisarPos(p, passo) {
    const ant = await anterioresPos(p, true);
    if (!ant.duimp && !ant.relatorio) throw new Error('Ainda não há conferência da Fase 4 neste processo: use "Anexar documentos e rodar".');
    const E = {};
    SL_POS.forEach(([k]) => { if (ant[k]) E[k] = { doc: ant[k] }; });
    return gravarPos(p, E, passo);
  }
  async function vPos(procId) {
    const [p] = await dados(sb.from('confere_processos').select('*').eq('id', procId));
    if (!p) { view().innerHTML = '<div class="card empty">Processo não encontrado.</div>'; return; }
    const ant = await anterioresPos(p);
    const S = {};
    const usar = Object.fromEntries(SL_POS.map(([k]) => [k, !!ant[k]]));
    view().innerHTML = `${voltarBtn('p-' + p.id + '~pos_registro')}<div class="top"><div><div class="eb">${FASE_TITULO.pos_registro}</div><h1 class="tt">IP ${esc(p.ref_cliente)} <span>${esc(p.ref_agil || '')}</span></h1>
      <div class="sub">Resolução de matéria-prima: todo item de insumo da DUIMP (Industrialização, e insumo na planilha de validação do ICMS) precisa constar na resolução, com o número do item da DUIMP. Sem a resolução, o Confere gera o draft para enviar ao cliente.</div></div></div>
      <div class="card"><h2>Documentos</h2><p class="cs">Em cada quadro, reaproveite o documento anterior ou envie outro (arraste ou use "Escolher arquivo"). Obrigatórios: o extrato da DUIMP ou o relatório de itens, e a planilha de validação do ICMS.</p><div class="drops" id="posDrops"></div>
      <div class="acts" style="margin-top:14px"><button class="bt" id="bPosRun">Conferir</button><span class="sm mut" id="posProg"></span></div></div>`;
    const resumo = k => {
      const x = S[k], v = x.v;
      if (k === 'duimp') { const ap = {}; v.itens.forEach(i => { if (i.aplicacao) ap[i.aplicacao] = (ap[i.aplicacao] || 0) + 1; }); return `<b>DUIMP ${esc(RSL().fmtDuimp(v.numero))}</b> versão ${esc(v.versao)} · ${v.itens.length} item(ns)${Object.keys(ap).length ? ' · ' + Object.entries(ap).map(([a, n]) => `${n} ${esc(a)}`).join(', ') : ''}`; }
      if (k === 'relatorio') return `<b>Relatório ${esc(v.cab.refAgil || '')}</b> · ref. ${esc(v.cab.refCliente || '?')} · ${v.itens.length} linhas`;
      if (k === 'diferimento') { const f = {}; v.itens.forEach(i => { const c = RSL().classePlanilha(i.finalidade) || 'sem finalidade'; f[c] = (f[c] || 0) + 1; }); return `<b>Planilha de validação do ICMS</b> · ${v.itens.length} códigos · ${Object.entries(f).map(([c, n]) => `${n} ${esc(RSL().NOME_CLASSE[c] || c)}`).join(', ')}`; }
      if (k === 'resolucao') return `<b>Resolução</b> · ${v.itens.length} item(ns)${v.duimp ? ' · DUIMP ' + esc(RSL().fmtDuimp(v.duimp)) : ''}${v.refProcesso ? ' · ' + esc(v.refProcesso) : ''}`;
      return '';
    };
    const desenhar = () => {
      $('#posDrops').innerHTML = SL_POS.map(([k, t, h, ac]) => {
        const x = S[k], a = ant[k];
        let corpo = '';
        if (x && x.erro) corpo = `<div class="file err">${esc(x.nome)}: ${esc(x.erro)}</div>`;
        else if (x) corpo = `<div class="file">${esc(x.nome)}<br>${resumo(k)}${(x.avisos || []).slice(0, 3).map(a => `<div class="warn">${esc(a)}</div>`).join('')}<div><button class="bt3" data-poslimpa="${k}">remover</button></div></div>`;
        else if (a) corpo = `<div class="file"><label><input type="checkbox" data-posant="${k}" ${usar[k] ? 'checked' : ''}> Reaproveitar <b>${esc(a.arquivo_nome)}</b></label><div class="sm mut">enviado em ${dataHora(a.enviado_em)} por ${esc(nomeUsuario(a.enviado_por))}</div></div>`;
        return `<div class="drop" data-posslot="${k}"><h3>${esc(t)}</h3><div class="hint">${esc(h)}</div>${corpo}<div><label class="bt2" style="cursor:pointer">${a && !x ? 'Enviar outro arquivo' : 'Escolher arquivo'}<input type="file" hidden data-posin="${k}" accept="${ac}"></label></div></div>`;
      }).join('');
    };
    const prog = t => { const e = $('#posProg'); if (e) e.textContent = t || ''; };
    const atribuir = async (k, f) => {
      prog('Lendo ' + f.name + '…');
      try { S[k] = await lerDocPos(k, f); } catch (e) { S[k] = { nome: f.name, erro: 'Falha ao ler: ' + erroMsg(e) }; }
      prog('');
      desenhar();
    };
    const dr = $('#posDrops');
    dr.addEventListener('dragover', e => { e.preventDefault(); const d = e.target.closest('.drop'); $$('.drop').forEach(x => x.classList.toggle('on', x === d)); });
    dr.addEventListener('drop', e => { e.preventDefault(); $$('.drop').forEach(x => x.classList.remove('on')); const d = e.target.closest('.drop'); const f = e.dataTransfer.files[0]; if (d && f) atribuir(d.dataset.posslot, f); });
    dr.addEventListener('change', e => { const i = e.target.closest('input[data-posin]'); if (i && i.files.length) { atribuir(i.dataset.posin, i.files[0]); i.value = ''; } const a = e.target.closest('input[data-posant]'); if (a) usar[a.dataset.posant] = a.checked; });
    dr.addEventListener('click', e => { const l = e.target.closest('[data-poslimpa]'); if (l) { S[l.dataset.poslimpa] = null; desenhar(); } });
    desenhar();
    $('#bPosRun').onclick = async () => {
      const bt = $('#bPosRun');
      try {
        bt.disabled = true;
        const E = {};
        SL_POS.forEach(([k]) => { const x = S[k]; if (x && !x.erro) E[k] = x; else if (!x && ant[k] && usar[k]) E[k] = { doc: ant[k] }; });
        const an = await gravarPos(p, E, prog);
        location.hash = 'a-' + an.id + '-nova';
      } catch (e) { prog(''); toast(erroMsg(e), true); }
      finally { bt.disabled = false; }
    };
  }

  const GRUPOS_POS = [['resolucao', 'Resolução x DUIMP', 'Itens de insumo na resolução, itens que não deveriam estar nela, numeração conforme a DUIMP, NCM e cabeçalho.'], ['finalidade', 'Finalidade dos itens', 'Planilha de validação do ICMS x aplicação na DUIMP. Insumo é registrado como Industrialização.'], ['documentos', 'Relatório de itens x DUIMP', 'O relatório enviado ao cliente precisa ter a mesma numeração, código e NCM da DUIMP registrada.']];
  const SIT_POS = { insumo: ['Insumo', 'sev-ok'], nao_insumo: ['Não é insumo', 'sev-info'], divergente: ['Divergente', 'sev-bloqueante'], sem_finalidade: ['Sem finalidade', 'sev-alerta'] };
  async function baixarDraftResolucao(p, a) {
    const r = a.resultado || {};
    const linhas = (r.itens || []).filter(i => i.noDraft).map(i => [i.item, i.ncm, i.descricao]);
    if (!linhas.length) { toast('Nenhum item de insumo para o draft.', true); return; }
    const [imp] = await dados(sb.from('confere_importadores').select('id,nome,cnpj,modelo_resolucao').eq('id', p.importador_id || IMP.id));
    const duimp = (r.duimp && r.duimp.numero) || p.duimp || '';
    const blob = await ConferePlanilha.gerarResolucao({ modelo: (imp && imp.modelo_resolucao) || null, importador: imp || IMP, duimp: duimp ? RSL().fmtDuimp(duimp) : '', ref: p.ref_cliente, linhas, colunas: RSL().COLUNAS });
    baixar(blob, `Draft_resolucao_IP_${nomeSeguro(p.ref_cliente)}.xlsx`);
    if (!duimp) toast('Draft gerado sem o número da DUIMP: anexe o extrato da DUIMP e rode de novo para ele sair no cabeçalho.', true);
  }
  async function vAnalisePos(a, nova) {
    const [p] = await dados(sb.from('confere_processos').select('*').eq('id', a.processo_id));
    const r = a.resultado || {}, rs = r.resumo || {}, A = (r.achados || []).slice();
    const docsTxt = (a.documentos || []).map(d => `${TIPOS[d.tipo] || d.tipo}: ${d.arquivo_nome}${d.reaproveitado ? ' (reaproveitado)' : ''}`).join(' · ');
    const SEVN = { erro: ['bloqueante', 'Bloqueante'], alerta: ['alerta', 'Alerta'], info: ['info', 'Info'] };
    const pesoSev = { erro: 0, alerta: 1, info: 2 };
    A.sort((x, y) => pesoSev[x.sev] - pesoSev[y.sev] || x.regra.localeCompare(y.regra) || String(x.item).localeCompare(String(y.item)));
    const linhaA = x => `<tr><td><span class="badge sev-${SEVN[x.sev][0]}">${SEVN[x.sev][1]}</span></td><td class="mono sm">${esc(x.item || '')}</td><td><span class="mono sm">${esc(x.regra)}</span> ${esc(x.titulo || x.campo)}</td><td class="sm">${esc(x.msg)}</td><td class="mono sm">${esc(x.encontrado == null ? '' : x.encontrado)}</td><td class="mono sm">${esc(x.esperado == null ? '' : x.esperado)}</td></tr>`;
    const temRes = !!r.resolucao;
    const errRes = A.filter(x => x.grupo === 'resolucao' && x.sev === 'erro').length, errOutros = (rs.erros || 0) - errRes;
    const banner = !temRes
      ? `<div class="banner" style="border-color:var(--ok)"><div><div class="t">Draft da resolução pronto: ${rs.noDraft || 0} item(ns) de insumo${r.duimp ? ' da DUIMP ' + esc(RSL().fmtDuimp(r.duimp.numero)) : ''}</div><div class="d">Baixe o draft e envie ao cliente junto com o relatório de itens. Quando a resolução voltar, use "Anexar novos documentos e rodar" para conferir.${rs.erros ? ` Antes, veja ${rs.erros} ponto(s) bloqueante(s) abaixo.` : ''}</div></div></div>`
      : errRes ? `<div class="banner al"><div><div class="t">A resolução tem ${errRes} ponto(s) bloqueante(s): do jeito que está, não serve para a homologação da NF</div><div class="d">${[rs.faltando ? `${rs.faltando} insumo(s) fora da resolução` : '', rs.indevidos ? `${rs.indevidos} item(ns) que não são insumo` : '', rs.numeracao ? `${rs.numeracao} problema(s) de numeração` : ''].filter(Boolean).join(' · ') || 'Veja os pontos abaixo'}. Peça ao cliente a correção da resolução.${errOutros ? ` Há também ${errOutros} divergência(s) de finalidade entre a DUIMP e a planilha de ICMS.` : ''}</div></div></div>`
        : errOutros ? `<div class="banner al"><div><div class="t">Resolução conferida (${rs.itensResolucao} item(ns), numeração conforme a DUIMP), com ${errOutros} divergência(s) de finalidade para resolver</div><div class="d">A planilha de validação do ICMS e a DUIMP não concordam sobre a finalidade de alguns itens. Confirme com o cliente se são insumo antes de homologar a NF.</div></div></div>`
        : `<div class="banner" style="border-color:var(--ok)"><div><div class="t">Resolução conferida: ${rs.itensResolucao} item(ns), todos de insumo e com a numeração da DUIMP</div><div class="d">${rs.alertas ? `Há ${rs.alertas} alerta(s) para conferir abaixo.` : 'Nenhuma divergência com a DUIMP e a planilha de validação do ICMS.'}</div></div></div>`;
    const it = r.itens || [];
    const itensTb = it.length ? `<div class="card"><h2>Itens da DUIMP</h2><p class="cs">${rs.itensDuimp} item(ns) · ${rs.insumos} insumo(s) · ${rs.naoInsumos} não insumo(s)${rs.divergentes ? ` · ${rs.divergentes} com finalidade divergente` : ''}${rs.semFinalidade ? ` · ${rs.semFinalidade} sem finalidade na planilha` : ''} · ${rs.noDraft} no draft. Sequência do relatório de itens.</p><div class="tbw"><table class="tb"><thead><tr><th>Item</th><th>Código</th><th>NCM</th><th>Aplicação na DUIMP</th><th>Finalidade na planilha de ICMS</th><th>Situação</th><th>No draft</th>${temRes ? '<th>Na resolução</th>' : ''}</tr></thead><tbody>${it.map(i => { const [sn, sc] = SIT_POS[i.situacao] || [i.situacao, '']; return `<tr><td class="mono"><b>${esc(i.item)}</b></td><td class="mono">${esc(i.codigo || '—')}</td><td class="mono">${esc(U.fmtNcm(i.ncm) || '—')}</td><td>${esc(i.aplicacao || '—')}</td><td>${esc(i.finalidade || '—')}</td><td><span class="badge ${sc}">${esc(sn)}</span></td><td>${i.noDraft ? 'sim' : '<span class="mut">não</span>'}</td>${temRes ? `<td>${i.naResolucao ? (i.situacao === 'nao_insumo' ? '<b style="color:var(--err)">sim</b>' : 'sim') : (i.situacao === 'insumo' ? '<b style="color:var(--err)">não</b>' : '<span class="mut">não</span>')}</td>` : ''}</tr>`; }).join('')}</tbody></table></div></div>` : '';
    view().innerHTML = `${voltarBtn('p-' + p.id + '~pos_registro')}<div class="top"><div><div class="eb">Conferência nº ${a.numero} · ${FASE_TITULO.pos_registro}</div><h1 class="tt">IP ${esc(p.ref_cliente)} <span>${esc(p.ref_agil || '')}</span></h1>
      <div class="sub">${dataHora(a.criado_em)} · por <b>${esc(a.analista_nome)}</b>${r.duimp ? ' · DUIMP ' + esc(RSL().fmtDuimp(r.duimp.numero)) + ' versão ' + esc(r.duimp.versao || '') : ''} · conferência ${esc(r.versao || '')}<br>${esc(docsTxt)}</div></div>
      <div class="acts"><button class="bt" id="bDraft">Baixar draft da resolução (${rs.noDraft || 0} itens)</button><button class="bt2" id="bPosTxt">Copiar texto</button><button class="bt2" onclick="location.hash='p-${p.id}~pos_registro'">Abrir processo</button><button class="bt2" onclick="location.hash='pos-${p.id}'">Anexar novos documentos e rodar</button></div></div>
      ${banner}
      ${GRUPOS_POS.map(([g, t, d]) => { const l = A.filter(x => x.grupo === g); if (g === 'resolucao' && !temRes) return `<div class="card"><h2>${esc(t)}</h2><p class="cs mut">Resolução ainda não anexada: o Confere conferiu a DUIMP e a planilha de ICMS e gerou o draft.</p></div>`; if (g === 'documentos' && !(r.duimp && r.relatorio) && !l.length) return ''; return `<div class="card"><h2>${esc(t)} ${l.length ? chipsResumo({ bloqueantes: l.filter(x => x.sev === 'erro').length, alertas: l.filter(x => x.sev === 'alerta').length, infos: l.filter(x => x.sev === 'info').length }) : '<span class="badge sev-ok">ok</span>'}</h2><p class="cs">${esc(d)}</p>${l.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Nível</th><th>Item</th><th>Verificação</th><th>O que foi encontrado</th><th>Encontrado</th><th>Esperado</th></tr></thead><tbody>${l.map(linhaA).join('')}</tbody></table></div>` : ''}</div>`; }).join('')}
      ${itensTb}`;
    view().onclick = e => { const b = e.target.closest('[data-doc]'); if (b) baixarArquivo(b.dataset.doc, b.dataset.nome); };
    const texto = () => {
      const L = [`Resolução de matéria-prima · IP ${p.ref_cliente}${p.ref_agil ? ' · ' + p.ref_agil : ''}${r.duimp ? ' · DUIMP ' + RSL().fmtDuimp(r.duimp.numero) : ''}`, ''];
      GRUPOS_POS.forEach(([g, t]) => { const l = A.filter(x => x.grupo === g && x.sev !== 'info'); if (l.length) { L.push(t + ':'); l.forEach(x => L.push('- ' + x.msg)); L.push(''); } });
      if (L.length === 2) L.push(temRes ? 'Resolução sem divergências.' : `Draft com ${rs.noDraft} item(ns) de insumo.`);
      return L.join('\n');
    };
    $('#bPosTxt').onclick = () => copiar(texto());
    $('#bDraft').onclick = async () => { const bt = $('#bDraft'); bt.disabled = true; try { await baixarDraftResolucao(p, a); } catch (er) { toast(erroMsg(er), true); } finally { bt.disabled = false; } };
  }

  const GRUPOS_NF = [['layout', 'Layout do TOTVS', 'Estrutura do arquivo: posições, casas decimais, campos fixos e obrigatórios. Erro aqui faz o TOTVS rejeitar o registro ou ler o valor errado.'], ['contas', 'Contas do TXT', 'Capa igual à soma dos itens e contas de cada item (II, IPI, PIS, COFINS, base e valor do ICMS).'], ['duimp', 'TXT x DUIMP', 'Número e data da DUIMP, itens, NCM, quantidade, peso, valor unitário e totais do registro.'], ['invoice', 'TXT x Invoice', 'Itens, quantidades, valores unitários, número da invoice e totais.'], ['espelho', 'Espelho da NF x TXT', 'O espelho tem de mostrar o mesmo que o TXT leva ao TOTVS. Divergência aqui pede correção no espelho.']];
  async function vAnaliseNF(a, nova) {
    const [p] = await dados(sb.from('confere_processos').select('*').eq('id', a.processo_id));
    const r = a.resultado || {}, rs = r.resumo || {}, A = r.achados || [];
    const docTxt = (a.documentos || []).find(d => d.tipo === 'txt_nf');
    const docsTxt = (a.documentos || []).map(d => `${TIPOS[d.tipo] || d.tipo}: ${d.arquivo_nome}${d.reaproveitado ? ' (reaproveitado)' : ''}`).join(' · ');
    const SEVN = { erro: ['bloqueante', 'Erro'], alerta: ['alerta', 'Alerta'], info: ['info', 'Info'] };
    const linhaA = x => `<tr><td>${`<span class="badge sev-${SEVN[x.sev][0]}">${SEVN[x.sev][1]}</span>`}</td><td class="mono sm">${esc(x.item || '')}</td><td>${esc(x.campo)}</td><td class="sm">${esc(x.msg)}</td><td class="mono sm">${esc(x.encontrado == null ? '' : x.encontrado)}</td><td class="mono sm">${esc(x.esperado == null ? '' : x.esperado)}</td><td style="text-align:center">${x.corr ? `<input type="checkbox" class="ckbox" data-corr="${x.id}" ${x.marcada || x.fixa ? 'checked' : ''} ${x.fixa ? 'disabled title="Sempre aplicada: o arquivo é remontado no layout"' : ''}>` : ''}</td></tr>`;
    const D = r.duimp, E = r.espelho, T = r.totais || {};
    const quadro = T.va == null ? '' : (() => {
      const lin = [['Valor aduaneiro (CIF)', T.va, D && D.cif, E && E.adicionais && E.adicionais.cif], ['II', T.ii, null, E && E.adicionais && E.adicionais.ii], ['IPI', T.vIPI, null, E && E.totais.ipi], ['PIS', T.vPIS, null, E && E.adicionais && E.adicionais.pis], ['COFINS', T.vCOF, null, E && E.adicionais && E.adicionais.cofins], ['Despesas (Siscomex + AFRMM)', T.despesas, D && D.siscomex != null ? U.arred((D.siscomex || 0) + (D.afrmm || 0), 2) : null, E && E.totais.despesas], ['Frete', T.frete, D && D.frete, E && E.totais.frete], ['Seguro', T.seguro, D && D.seguro, E && E.totais.seguro], ['Base do ICMS', T.baseICMS, null, E && E.totais.baseICMS], ['ICMS', T.icms, D && D.icmsExon != null ? U.arred((D.icmsExon || 0) + (D.icms || 0), 2) : null, E && E.totais.icms], ['Total dos produtos', T.vMerc, null, E && E.totais.totProdutos], ['Total da nota', T.totalNota, null, E && E.totais.totalNota], ['Peso líquido (kg)', T.pesoLiq, D && D.pesoLiq, E && E.pesoLiq]];
      const cel = (v, base, casas, branco) => v == null ? (branco && base != null && Math.abs(base) > 0.011 ? '<td class="mono" style="text-align:right;color:var(--err);font-weight:700">em branco</td>' : '<td class="mut">—</td>') : `<td class="mono" style="text-align:right;${base != null && Math.abs(v - base) > 0.011 ? 'color:var(--err);font-weight:700' : ''}">${U.fmt(v, casas)}</td>`;
      return `<div class="card"><h2>Totais confrontados</h2><p class="cs">Valores em R$ (peso em kg). Em vermelho, o que difere do TXT.</p><div class="tbw"><table class="tb"><thead><tr><th>Campo</th><th style="text-align:right">TXT</th><th style="text-align:right">DUIMP</th><th style="text-align:right">Espelho NF</th></tr></thead><tbody>${lin.map(([n, t, d, e]) => { const c = /Peso/.test(n) ? 4 : 2; return `<tr><td>${esc(n)}</td>${cel(t, null, c)}${cel(d, t, c)}${cel(e, t, c, !!E && /^(Frete|Seguro)$/.test(n))}</tr>`; }).join('')}</tbody></table></div></div>`;
    })();
    const itensTb = (r.itens || []).length ? `<div class="card"><h2>Itens do TXT</h2><div class="tbw"><table class="tb"><thead><tr><th>#</th><th>Código</th><th>NCM</th><th style="text-align:right">Quantidade</th><th style="text-align:right">Unit. moeda</th><th style="text-align:right">Valor aduaneiro</th><th style="text-align:right">II</th><th style="text-align:right">IPI</th><th style="text-align:right">PIS</th><th style="text-align:right">COFINS</th><th style="text-align:right">ICMS</th><th style="text-align:right">Peso líq.</th><th style="text-align:right">Dif. ICMS</th></tr></thead><tbody>${r.itens.map(i => `<tr><td>${i.ordem}</td><td class="mono">${esc(i.codigo)}</td><td class="mono">${esc(U.fmtNcm(i.ncm))}</td><td class="mono" style="text-align:right">${U.fmtAuto(i.qtd, 4)}</td><td class="mono" style="text-align:right">${i.precoMoeda == null ? '—' : U.fmt(i.precoMoeda, 7)}</td>${['va', 'ii', 'vIPI', 'vPIS', 'vCOF', 'icms'].map(k => `<td class="mono" style="text-align:right">${U.fmt(i[k], 2)}</td>`).join('')}<td class="mono" style="text-align:right">${U.fmt(i.pesoLiq, 4)}</td><td class="mono" style="text-align:right">${i.pctDiferimento == null ? '—' : U.fmt(i.pctDiferimento, 0) + '%'}</td></tr>`).join('')}</tbody></table></div></div>` : '';
    const hist = (r.correcoes || []).length ? `<div class="card"><h2>TXT corrigidos gerados</h2><table class="tb"><thead><tr><th>Data</th><th>Por</th><th>Arquivo</th><th>Correções</th><th>Conferência do arquivo novo</th><th></th></tr></thead><tbody>${r.correcoes.map(c => `<tr><td>${dataHora(c.em)}</td><td>${esc(nomeUsuario(c.por))}</td><td>${esc(c.arquivo)}</td><td>${c.aplicadas.length}</td><td>${c.conferencia.erros ? `<span class="badge sev-bloqueante">${c.conferencia.erros} erro(s)</span>` : '<span class="badge sev-ok">layout e contas ok</span>'}</td><td>${c.storage_path ? `<button class="bt3" data-doc="${esc(c.storage_path)}" data-nome="${esc(c.arquivo)}">baixar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '';
    const nCorr = A.filter(x => x.corr).length;
    const banner = rs.txtErros ? `<div class="banner al"><div><div class="t">O TXT tem ${rs.txtErros} erro(s): do jeito que está, o TOTVS rejeita ou lê valores errados</div><div class="d">Marque as correções e use "Gerar TXT corrigido". O arquivo novo é remontado no layout e conferido de novo antes do download.</div></div></div>` : `<div class="banner" style="border-color:var(--ok)"><div><div class="t">TXT no layout do TOTVS e com as contas fechando</div><div class="d">${rs.alertas ? `Há ${rs.alertas} alerta(s) para conferir abaixo.` : 'Nenhuma divergência com os documentos enviados.'}</div></div></div>`;
    const bannerEsp = rs.espelho ? `<div class="banner al"><div><div class="t">O espelho da NF tem ${rs.espelho} divergência(s) com o TXT</div><div class="d">O TXT é o que vai para o TOTVS; o espelho precisa mostrar os mesmos valores. Corrigir o espelho antes de enviar ao cliente.</div></div></div>` : '';
    view().innerHTML = `${voltarBtn('p-' + p.id + '~nf_entrada')}<div class="top"><div><div class="eb">Validação nº ${a.numero} · NF de entrada</div><h1 class="tt">IP ${esc(p.ref_cliente)} <span>${esc(p.ref_agil || '')}</span></h1>
      <div class="sub">${dataHora(a.criado_em)} · por <b>${esc(a.analista_nome)}</b> · nota ${esc(rs.nota)} · ${rs.itens} item(ns) · validador ${esc(r.versao || '')}<br>${esc(docsTxt)}<br><span class="sm mut">Layout: ${esc(r.layout || '')}</span></div></div>
      <div class="acts">${docTxt ? `<button class="bt" id="bNFcorr">Gerar TXT corrigido${nCorr ? ` (${nCorr})` : ''}</button>` : ''}<button class="bt2" id="bNFtxt">Copiar texto</button><button class="bt2" onclick="location.hash='p-${p.id}~nf_entrada'">Abrir processo</button><button class="bt2" onclick="location.hash='nf-${p.id}'">Anexar novos documentos e rodar</button></div></div>
      ${banner}${bannerEsp}
      ${GRUPOS_NF.map(([g, t, d]) => { const l = A.filter(x => x.grupo === g); const fonte = { duimp: D, espelho: E, invoice: r.invoice }[g]; if (!l.length && g !== 'layout' && g !== 'contas' && !fonte) return `<div class="card"><h2>${esc(t)}</h2><p class="cs mut">Documento não enviado nesta validação.</p></div>`; return `<div class="card"><h2>${esc(t)} ${l.length ? chipsResumo({ bloqueantes: l.filter(x => x.sev === 'erro').length, alertas: l.filter(x => x.sev === 'alerta').length, infos: l.filter(x => x.sev === 'info').length }) : '<span class="badge sev-ok">ok</span>'}</h2><p class="cs">${esc(d)}</p>${l.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Nível</th><th>Item</th><th>Campo</th><th>O que foi encontrado</th><th>No TXT / doc.</th><th>Esperado</th><th>Corrigir no TXT</th></tr></thead><tbody>${l.map(linhaA).join('')}</tbody></table></div>` : ''}</div>`; }).join('')}
      ${quadro}${itensTb}${hist}`;
    view().onclick = e => { const b = e.target.closest('[data-doc]'); if (b) baixarArquivo(b.dataset.doc, b.dataset.nome); };
    const texto = () => {
      const L = [`Validação do TXT da NF de entrada · IP ${p.ref_cliente}${p.ref_agil ? ' · ' + p.ref_agil : ''} · nota ${rs.nota}`, ''];
      GRUPOS_NF.forEach(([g, t]) => { const l = A.filter(x => x.grupo === g && x.sev !== 'info'); if (l.length) { L.push(t + ':'); l.forEach(x => L.push('- ' + x.msg)); L.push(''); } });
      if (L.length === 2) L.push('Sem divergências.');
      return L.join('\n');
    };
    $('#bNFtxt').onclick = () => copiar(texto());
    const bC = $('#bNFcorr');
    if (bC) bC.onclick = async () => {
      const ids = [...new Set([...$$('[data-corr]').filter(i => i.checked).map(i => i.dataset.corr)])];
      const m = modal({ titulo: 'Gerando o TXT corrigido', corpo: '<p class="sm" id="nfcP">Baixando o TXT original…</p>', botoes: [] });
      try {
        const { data, error } = await sb.storage.from('confere').download(docTxt.storage_path);
        if (error) throw error;
        const orig = NF().lerTxtNF(U.decodificar(await data.arrayBuffer()), docTxt.arquivo_nome);
        const k = NF().corrigirTxtNF(orig, A, ids);
        const nome = NF().nomeCorrigido(docTxt.arquivo_nome);
        const blob = new Blob([k.texto], { type: 'text/plain' });
        $('#nfcP', m.el).textContent = 'Guardando o arquivo no processo…';
        const caminho = `processos/${p.id}/${Date.now()}-${nomeSeguro(nome)}`;
        const up = await sb.storage.from('confere').upload(caminho, blob, { upsert: false, contentType: 'text/plain' });
        if (up.error) throw up.error;
        await dados(sb.from('confere_documentos').insert({ processo_id: p.id, tipo: 'txt_nf_corrigido', arquivo_nome: nome, arquivo_hash: await hashArquivo(await blob.arrayBuffer()), tamanho: blob.size, storage_path: caminho, extraido: { txt_nf: { origem: docTxt.arquivo_nome, analise: a.id, correcoes: k.aplicadas.length } } }));
        const reg = { em: new Date().toISOString(), por: EU.email, arquivo: nome, storage_path: caminho, aplicadas: k.aplicadas, conferencia: k.conferencia.resumo };
        r.correcoes = (r.correcoes || []).concat([reg]);
        await dados(sb.from('confere_analises').update({ resultado: r }).eq('id', a.id));
        m.fechar();
        baixar(blob, nome);
        const rest = k.conferencia.achados.filter(x => x.sev !== 'info');
        modal({ titulo: 'TXT corrigido gerado', largo: true, corpo: `<p><b>${esc(nome)}</b> baixado e guardado no processo.</p><p class="sm">${k.aplicadas.length} correção(ões) aplicada(s). Conferência do arquivo novo (layout e contas): ${rest.length ? `<b style="color:var(--err)">${rest.length} ponto(s) ainda abertos</b>` : '<b style="color:var(--ok)">sem erros</b>'}.</p>${k.aplicadas.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Item</th><th>Campo</th><th>De</th><th>Para</th></tr></thead><tbody>${k.aplicadas.map(c => `<tr><td class="mono sm">${esc(c.item || 'capa')}</td><td>${esc(c.campo)}</td><td class="mono sm">${esc(c.de)}</td><td class="mono sm">${esc(c.para)}</td></tr>`).join('')}</tbody></table></div>` : ''}${rest.length ? `<ul class="sm">${rest.map(x => `<li>${esc(x.msg)}</li>`).join('')}</ul>` : ''}<p class="sm mut">Pontos que dependem de decisão (ex.: ICMS diferente da DUIMP) e as divergências do espelho não são alterados automaticamente.</p>`, botoes: [{ txt: 'Fechar', acao: () => { vAnaliseNF(a, false); } }] });
      } catch (e) { m.fechar(); toast('Não foi possível gerar o TXT corrigido: ' + erroMsg(e), true); }
    };
    if (nova) toast(rs.txtErros ? `Validação concluída: ${rs.txtErros} erro(s) no TXT.` : 'Validação concluída.');
  }

  /* ---------------- planilha de conferência (Excel) para o cliente, com a volta das observações ---------------- */
  const FASES_PLANILHA = ['pre_alerta', 'pre_registro'];
  function montarPlanilha(a, p, r, ocs, obs) {
    const it = (r.itens || []).filter(o => o.invoice || o.txt || o.packing);
    const moeda = (r.documentos && r.documentos.invoice && r.documentos.invoice.moeda) || '';
    const moedaTxt = [...new Set(it.flatMap(o => (o.txt && o.txt.moedas) || []))].join('/') || moeda;
    const pedidos = (a.parecer && a.parecer.pedidos) || {};
    const vaoAoCliente = ocs.filter(o => o.status !== 'substituida' && o.incluir_pdf && !o.interna);
    // divergências de cada item que vão para o cliente (direto no item ou dentro de um tópico)
    const porItem = new Map();
    const marca = (cod, o, d) => { const k = U.normCod(refItem(cod)); if (!porItem.has(k)) porItem.set(k, []); porItem.get(k).push({ regra: o.regra, documento: (d && d.documento) || o.documento, txt: R.PROBLEMA[o.regra] || o.titulo }); };
    vaoAoCliente.forEach(o => { if (o.detalhes && o.detalhes.itens) o.detalhes.itens.forEach(d => marca(d.item, o, d)); else if (o.item) marca(o.item, o); });
    const doItem = o => porItem.get(U.normCod(o.codigo)) || [];
    const tem = (o, regras, doc) => doItem(o).some(x => regras.includes(x.regra) && (!doc || x.documento === doc));
    const ncms = l => l && l.length ? l.map(U.fmtNcm).join(' / ') : '';
    const difNcm = (l, cat) => cat && l && l.length && l.some(n => n !== cat) ? 'erro' : null;
    const fQtd = v => Number.isInteger(v) ? '#,##0' : '#,##0.#####';
    const r2 = v => v == null ? null : Math.round(v * 100) / 100, r6 = v => v == null ? null : Math.round(v * 1e6) / 1e6;
    const linhaTot = k => r.totais && r.totais.linhas ? r.totais.linhas.find(l => l.chave === k) : null;
    const totFora = k => { const l = linhaTot(k); return !l || Object.values(l.porDoc).some(x => !x.ok); };
    const produto = o => {
      const c = o.catalogo;
      if (!c) return ['', null];
      if (c.status === 'nao_encontrado') return ['não cadastrado', 'erro'];
      if (c.status === 'desativado') return ['só produto desativado', 'erro'];
      return [`${c.produto.codigo} v${c.produto.versao}${c.status === 'multiplos' ? ` (${c.ativos.length} ativos)` : ''}`, c.status === 'multiplos' ? 'alerta' : null];
    };
    const ncmCatDe = o => o.ncmCatalogo || (o.catalogo && o.catalogo.produto ? o.catalogo.produto.ncm : null);
    const descCat = o => o.catalogo && o.catalogo.produto ? K.descricaoSemCodigo(o.catalogo.produto, o.codigo) : '';
    const divTxt = o => [...new Set(doItem(o).map(x => x.txt))].join('; ');
    const marcasInv = o => tem(o, ['CAT-07', 'DSC-03', 'INV-04']) || tem(o, ['DSC-02'], 'invoice') ? 'erro' : tem(o, ['CAT-08']) ? 'alerta' : null;
    const base = (o, v, m) => { const [prod, mp] = produto(o); Object.assign(v, { codigo: o.codigo, produto: prod, ncmCat: U.fmtNcm(ncmCatDe(o)) || '', diverg: divTxt(o), obs: obs.get(U.normCod(o.codigo)) || '' }); if (mp) m.produto = mp; if (v.diverg) m.codigo = 'erro'; return { valores: v, marcas: m }; };
    let colunas, linhas;
    if (a.fase === 'pre_registro') {
      const dV = totFora('valor'), dP = totFora('pesoLiq'), temPlanDif = !!(r.documentos && r.documentos.diferimento);
      colunas = [
        { chave: 'codigo', titulo: 'Código / Referência', largura: 20 },
        { chave: 'produto', titulo: 'Produto no catálogo', largura: 15 },
        { chave: 'ncmCat', titulo: 'NCM catálogo', largura: 12, tipo: 'centro' },
        { chave: 'ncmTxt', titulo: 'NCM TXT', largura: 12, tipo: 'centro' },
        { chave: 'ncmInv', titulo: 'NCM invoice', largura: 12, tipo: 'centro' },
        { chave: 'ncmIcms', titulo: 'NCM planilha ICMS', largura: 12, tipo: 'centro' },
        { chave: 'dif', titulo: '% diferimento ICMS', largura: 12, tipo: 'centro' },
        { chave: 'qtdInv', titulo: 'Qtd invoice', largura: 11, tipo: 'num', formato: fQtd },
        { chave: 'qtdTxt', titulo: 'Qtd TXT', largura: 11, tipo: 'num', formato: fQtd },
        { chave: 'valInv', titulo: `Valor invoice${moeda ? ' (' + moeda + ')' : ''}`, largura: 13, tipo: 'num' },
        { chave: 'valTxt', titulo: `Valor TXT${moedaTxt ? ' (' + moedaTxt + ')' : ''}`, largura: 13, tipo: 'num' },
        { chave: 'plInv', titulo: 'Peso líquido invoice (kg)', largura: 12, tipo: 'num', formato: '#,##0.0000' },
        { chave: 'plTxt', titulo: 'Peso líquido TXT (kg)', largura: 12, tipo: 'num', formato: '#,##0.0000' },
        { chave: 'descInv', titulo: 'Descrição invoice', largura: 45, tipo: 'texto' },
        { chave: 'descTxt', titulo: 'Descrição TXT', largura: 45, tipo: 'texto' },
        { chave: 'descCat', titulo: 'Descrição catálogo', largura: 45, tipo: 'texto' },
        { chave: 'diverg', titulo: 'Divergências', largura: 34, tipo: 'texto' },
        { chave: 'obs', titulo: 'Observações do cliente', largura: 40, tipo: 'texto' }
      ];
      linhas = it.map(o => {
        const nc = ncmCatDe(o), inv = o.invoice || {}, txt = o.txt || null, dif = o.diferimento || null, v = {}, m = {};
        Object.assign(v, { ncmTxt: ncms(txt && txt.ncms), ncmInv: ncms(inv.ncms), ncmIcms: ncms(dif && dif.ncms),
          dif: dif ? (dif.pct == null ? 'não informado' : U.fmtAuto(dif.pct) + '%') : (temPlanDif ? 'não consta na planilha' : ''), qtdInv: inv.qtd, qtdTxt: txt ? txt.qtd : null,
          valInv: r2(inv.total), valTxt: txt ? r2(txt.valor) : null, plInv: r6(inv.pesoLiq), plTxt: txt ? r6(txt.pesoLiq) : null,
          descInv: inv.descricao || '', descTxt: txt ? txt.descricao : '', descCat: descCat(o) });
        m.ncmTxt = difNcm(txt && txt.ncms, nc); m.ncmInv = difNcm(inv.ncms, nc); m.ncmIcms = difNcm(dif && dif.ncms, nc);
        if (dif && dif.pct !== 100) m.dif = dif.pct == null || dif.pct === 0 ? 'erro' : 'alerta';
        else if (!dif && temPlanDif) m.dif = 'erro';
        if (txt && inv.qtd != null && !U.iguais(txt.qtd, inv.qtd, 5)) m.qtdTxt = 'erro';
        if (txt && dV && inv.total != null && !U.iguais(txt.valor, inv.total, 2)) m.valTxt = 'erro';
        if (txt && dP && inv.pesoLiq != null && !U.iguais(txt.pesoLiq, inv.pesoLiq, 2)) m.plTxt = 'erro';
        if (tem(o, ['DSC-01', 'ITM-08', 'TXT-14']) || tem(o, ['DSC-02'], 'txt')) m.descTxt = 'erro';
        const mi = marcasInv(o); if (mi) m.descInv = mi;
        return base(o, v, m);
      });
    } else {
      const bl = r.documentos && r.documentos.bl, noBl = bl ? new Set((bl.ncms || []).map(n => String(n).replace(/\D/g, '').slice(0, 4))) : null;
      colunas = [
        { chave: 'codigo', titulo: 'Código / Referência', largura: 20 },
        { chave: 'produto', titulo: 'Produto no catálogo', largura: 15 },
        { chave: 'ncmCat', titulo: 'NCM catálogo', largura: 12, tipo: 'centro' },
        { chave: 'ncmInv', titulo: 'NCM invoice', largura: 12, tipo: 'centro' },
        { chave: 'ncmPkl', titulo: 'NCM packing list', largura: 12, tipo: 'centro' },
        { chave: 'posBl', titulo: 'Posição NCM no BL (4 dígitos)', largura: 14, tipo: 'centro' },
        { chave: 'qtdInv', titulo: 'Qtd invoice', largura: 11, tipo: 'num', formato: fQtd },
        { chave: 'qtdPkl', titulo: 'Qtd packing list', largura: 11, tipo: 'num', formato: fQtd },
        { chave: 'plInv', titulo: 'Peso líquido invoice (kg)', largura: 12, tipo: 'num', formato: '#,##0.0000' },
        { chave: 'plPkl', titulo: 'Peso líquido packing list (kg)', largura: 12, tipo: 'num', formato: '#,##0.0000' },
        { chave: 'descInv', titulo: 'Descrição invoice', largura: 50, tipo: 'texto' },
        { chave: 'descCat', titulo: 'Descrição catálogo', largura: 50, tipo: 'texto' },
        { chave: 'diverg', titulo: 'Divergências', largura: 34, tipo: 'texto' },
        { chave: 'obs', titulo: 'Observações do cliente', largura: 40, tipo: 'texto' }
      ];
      linhas = it.map(o => {
        const nc = ncmCatDe(o), inv = o.invoice || {}, pk = o.packing || null, v = {}, m = {};
        const posicao = String(nc || (inv.ncms && inv.ncms[0]) || '').replace(/\D/g, '').slice(0, 4);
        Object.assign(v, { ncmInv: ncms(inv.ncms), ncmPkl: ncms(pk && pk.ncms), posBl: !noBl || !posicao ? '' : `${posicao} · ${noBl.has(posicao) ? 'consta' : 'não consta'}`,
          qtdInv: inv.qtd, qtdPkl: pk ? pk.qtd : null, plInv: r6(inv.pesoLiq), plPkl: pk ? r6(pk.pesoLiq) : null, descInv: inv.descricao || '', descCat: descCat(o) });
        m.ncmInv = difNcm(inv.ncms, nc); m.ncmPkl = difNcm(pk && pk.ncms, nc);
        if (noBl && posicao) m.posBl = noBl.has(posicao) ? 'ok' : 'erro';
        if (pk && inv.qtd != null && pk.qtd != null && !U.iguais(pk.qtd, inv.qtd, 5)) m.qtdPkl = 'erro';
        if (pk && inv.pesoLiq != null && pk.pesoLiq != null && !U.iguais(pk.pesoLiq, inv.pesoLiq, 2)) m.plPkl = 'alerta';
        const mi = marcasInv(o); if (mi) m.descInv = mi;
        return base(o, v, m);
      });
    }
    const ordem = Object.fromEntries(R.SECOES.map(([k], i) => [k, i])), PESO = { bloqueante: 3, alerta: 2, info: 1 };
    const linhasOc = vaoAoCliente.slice().sort((x, y) => (ordem[x.documento] - ordem[y.documento]) || (PESO[y.severidade] - PESO[x.severidade])).map(o => ({
      valores: { doc: R.DOCS[o.documento] || o.documento, nivel: { bloqueante: 'Bloqueante', alerta: 'Alerta', info: 'Informativo' }[o.severidade] || o.severidade, pedido: (pedidos[o.id] || R.pedidoDe(o)) === 'validar' ? 'VALIDAR' : 'AJUSTAR', verif: o.titulo || o.regra, itens: o.detalhes && o.detalhes.itens ? o.detalhes.itens.map(d => d.item).join(', ') : (o.item || ''), desc: o.texto_pdf || o.sugestao || o.mensagem, resp: o.resposta_cliente || '', id: o.id },
      marcas: { nivel: o.severidade === 'bloqueante' ? 'erro' : o.severidade === 'alerta' ? 'alerta' : null }
    }));
    return {
      titulo: 'ÁGIL CONFERE · CONFERÊNCIA DOCUMENTAL',
      subtitulo: `IP ${p.ref_cliente}${p.ref_agil ? ' · Ref. Ágil ' + p.ref_agil : ''} · ${FASE_TITULO[a.fase]} · Análise nº ${a.numero} de ${dataHora(a.criado_em)} · Analista: ${a.analista_nome || ''}`,
      meta: { analise_id: a.id, processo_id: p.id, fase: a.fase, numero: a.numero, ref_cliente: p.ref_cliente },
      abas: [
        { nome: 'Itens', chave: 'codigo', entrada: 'obs', colunas, linhas, legenda: 'Em vermelho, o que diverge do Catálogo de Produtos (a referência do registro da DUIMP) ou entre os documentos; em laranja, pontos de atenção. Preencha a coluna "Observações do cliente" e devolva esta planilha à Ágil.' },
        { nome: 'Ocorrências', chave: 'id', entrada: 'resp', legenda: 'AJUSTAR: o documento precisa ser corrigido. VALIDAR: precisamos da confirmação da informação. Responda na coluna "Resposta do cliente" e devolva esta planilha à Ágil.',
          colunas: [{ chave: 'doc', titulo: 'Documento', largura: 18 }, { chave: 'nivel', titulo: 'Nível', largura: 11, tipo: 'centro' }, { chave: 'pedido', titulo: 'Pedido', largura: 10, tipo: 'centro' }, { chave: 'verif', titulo: 'Verificação', largura: 32, tipo: 'texto' }, { chave: 'itens', titulo: 'Itens', largura: 28, tipo: 'texto' }, { chave: 'desc', titulo: 'Descrição', largura: 70, tipo: 'texto' }, { chave: 'resp', titulo: 'Resposta do cliente', largura: 40, tipo: 'texto' }, { chave: 'id', titulo: 'ID Confere', largura: 10, oculta: true }],
          linhas: linhasOc }
      ]
    };
  }
  async function importarPlanilha(a, p, ocs, file) {
    const lido = window.ConferePlanilha.ler(await file.arrayBuffer());
    const meta = lido.meta;
    if (meta.processo_id && meta.processo_id !== p.id) throw new Error(`Esta planilha é de outro processo (IP ${meta.ref_cliente || '?'}).`);
    const obsItens = lido.abas.Itens || [], resps = lido.abas['Ocorrências'] || [];
    if (!obsItens.length && !resps.length) throw new Error('A planilha não tem observações de itens nem respostas preenchidas.');
    const outra = meta.analise_id && meta.analise_id !== a.id;
    await new Promise((ok, cancela) => modal({ titulo: 'Importar planilha do cliente', corpo: `<p>Planilha da <b>análise nº ${esc(meta.numero || '?')}</b>${outra ? ` (você está na análise nº ${a.numero}: as respostas serão trazidas para esta)` : ''}.</p><p><b>${obsItens.length}</b> observação(ões) de itens e <b>${resps.length}</b> resposta(s) de ocorrências preenchidas.</p><p class="sm mut">O arquivo fica guardado no processo. Observações já importadas antes para os mesmos itens são substituídas.</p>`, botoes: [{ txt: 'Cancelar', acao: () => cancela(new Error('cancelado')) }, { txt: 'Importar', cls: 'bt ok', acao: () => ok() }] }));
    // guarda o arquivo devolvido no processo
    const buf = await file.arrayBuffer();
    const caminho = `processos/${p.id}/${Date.now()}-${nomeSeguro(file.name)}`;
    const up = await sb.storage.from('confere').upload(caminho, file, { upsert: false, contentType: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (up.error) throw up.error;
    const [doc] = await dados(sb.from('confere_documentos').insert({ processo_id: p.id, tipo: 'planilha_cliente', arquivo_nome: file.name, arquivo_hash: await hashArquivo(buf), tamanho: file.size, storage_path: caminho, extraido: { planilha_cliente: { analise: a.id, analise_origem: meta.analise_id || null, itens: obsItens.length, respostas: resps.length } } }).select('id'));
    // observações por item: casa pelo código interno
    const its = await dados(sb.from('confere_analise_itens').select('codigo_interno').eq('analise_id', a.id));
    const porCod = new Map(its.map(x => [U.normCod(x.codigo_interno), x.codigo_interno]));
    let nI = 0; const semItem = [];
    for (const x of obsItens) { const cod = porCod.get(U.normCod(refItem(x.chave))); if (!cod) { semItem.push(x.chave); continue; } await dados(sb.from('confere_analise_itens').update({ obs_cliente: x.valor }).eq('analise_id', a.id).eq('codigo_interno', cod)); nI++; }
    // respostas por ocorrência: pelo ID; se a planilha é de outra análise, pela mesma verificação (regra, documento, campo e item)
    let nR = 0;
    let alvo = id => ocs.find(o => o.id === id);
    if (outra) {
      const antigas = await dados(sb.from('confere_ocorrencias').select('id,regra,documento,campo,item').in('id', resps.map(x => x.chave)));
      const k = o => [o.regra, o.documento, o.campo || '', o.item || ''].join('|');
      const atuais = new Map(ocs.filter(o => o.status !== 'substituida').map(o => [k(o), o]));
      const mapa = new Map(antigas.map(o => [o.id, atuais.get(k(o))]));
      alvo = id => mapa.get(id);
    }
    for (const x of resps) { const o = alvo(x.chave); if (!o) continue; await dados(sb.from('confere_ocorrencias').update({ resposta_cliente: x.valor }).eq('id', o.id)); nR++; }
    const reg = { documento_id: doc.id, arquivo: file.name, storage_path: caminho, importado_por: EU.email, importado_em: new Date().toISOString(), itens: nI, respostas: nR, analise_origem: meta.numero || null, sem_item: semItem.slice(0, 50) };
    await dados(sb.from('confere_analises').update({ retorno_cliente: reg }).eq('id', a.id));
    return reg;
  }

  async function vAnalise(arg) {
    const nova = arg.endsWith('-nova'), abrirPdf = arg.endsWith('-pdf');
    const id = arg.replace(/-(nova|pdf)$/, '');
    const [a] = await dados(sb.from('confere_analises').select('*').eq('id', id));
    if (!a) { view().innerHTML = '<div class="card empty">Análise não encontrada.</div>'; return; }
    if (a.fase === 'nf_entrada') return vAnaliseNF(a, nova);
    if (a.fase === 'pos_registro') return vAnalisePos(a, nova);
    const [[p], ocs] = await Promise.all([dados(sb.from('confere_processos').select('*').eq('id', a.processo_id)), todos(() => sb.from('confere_ocorrencias').select('*').eq('analise_id', id).order('criado_em'))]);
    const r = a.resultado || {}, rs = a.resumo || {};
    const docsTxt = (a.documentos || []).map(d => `${TIPOS[d.tipo] || d.tipo}: ${d.arquivo_nome}${d.reaproveitado ? ' (reaproveitado)' : ''}`).join(' · ');
    const pend = ocs.filter(o => o.status !== 'substituida' && o.severidade !== 'info');
    view().innerHTML = `${voltarBtn('p-' + p.id + '~' + a.fase)}<div class="top"><div><div class="eb">Análise nº ${a.numero} · ${FASES[a.fase]}</div><h1 class="tt">IP ${esc(p.ref_cliente)} <span>${esc(p.ref_agil || '')}</span></h1>
      <div class="sub">${dataHora(a.criado_em)} · por <b>${esc(a.analista_nome)}</b> · catálogo ${r.resumo && r.resumo.catalogo ? `de ${dataHora(r.resumo.catalogo.geradoEm)}` : 'não carregado'} · motor ${esc(r.versaoMotor || '')}<br>${esc(docsTxt)}</div></div>
      <div class="acts">${a.fase === 'flexus' ? '' : '<button class="bt" id="bPdf">PDF para o cliente</button>'}${FASES_PLANILHA.includes(a.fase) ? '<button class="bt2" id="bXls" title="Planilha Excel com o comparativo por item e as ocorrências, com colunas para o cliente responder">Planilha Excel</button><button class="bt2" id="bXlsIn" title="Importar a planilha devolvida pelo cliente com as observações">Importar planilha do cliente</button><input type="file" id="xlsIn" accept=".xlsx,.xls" hidden>' : ''}<button class="bt2" id="bTxt">Copiar texto</button><button class="bt2" onclick="location.hash='p-${p.id}~${a.fase}'">Abrir processo</button><button class="bt2" onclick="location.hash='nova-${p.id}~${a.fase}'">Anexar novos documentos e rodar</button></div></div>
      <div id="decisao"></div>
      ${a.retorno_cliente ? `<div class="banner ok"><div><div class="t">Planilha do cliente importada</div><div class="d">${dataHora(a.retorno_cliente.importado_em)} · ${esc(nomeUsuario(a.retorno_cliente.importado_por))} · ${a.retorno_cliente.itens} observação(ões) de itens e ${a.retorno_cliente.respostas} resposta(s) de ocorrências${a.retorno_cliente.sem_item && a.retorno_cliente.sem_item.length ? ` · ${a.retorno_cliente.sem_item.length} código(s) da planilha não estão nesta análise: ${esc(a.retorno_cliente.sem_item.slice(0, 5).join(', '))}` : ''}</div></div><button class="bt2" id="bRetCli">Baixar planilha devolvida</button></div>` : ''}
      ${r.leituraPendente ? `<div class="banner al"><div><div class="t">Leitura com pontos sem decisão: ${Object.entries(r.leituraPendente).map(([k, v]) => `${esc(R.DOCS[k] || k)} (${v.length})`).join(', ')}</div><div class="d">As ocorrências de conta, soma e itens desses documentos ficaram como <b>possível erro de leitura</b>: internas e fora do PDF do cliente. Use "Ler novamente" no processo ou rode a fase com o documento e faça a conferência da leitura. Pontos: ${esc(Object.values(r.leituraPendente).flat().slice(0, 4).join('; '))}${Object.values(r.leituraPendente).flat().length > 4 ? '…' : ''}</div></div></div>` : ''}
      <div class="kpis"><div class="kpi"><b>${rs.bloqueantes || 0}</b><span>Bloqueantes</span></div><div class="kpi"><b>${rs.alertas || 0}</b><span>Alertas</span></div><div class="kpi"><b>${rs.infos || 0}</b><span>Informativos</span></div><div class="kpi"><b>${rs.itens || 0}</b><span>Itens conferidos${rs.itensComPendencia ? ` (${rs.itensComPendencia} com pendência)` : ''}</span></div></div>
      <div class="tabs2"><button class="on" data-t="oc">Ocorrências (${ocs.length})</button><button data-t="it">Itens (${(r.itens || []).length})</button><button data-t="ct">Catálogo</button><button data-t="dc">Documentos lidos</button></div>
      <div id="tOc"></div><div id="tIt" class="hide"></div><div id="tCt" class="hide"></div><div id="tDc" class="hide"></div>`;
    // quantas divergências já têm decisão (as aceitas com "Seguir" saem da lista)
    const situacaoOc = () => { const ac = pend.filter(o => o.decisao === 'seguir').length, ns = pend.filter(o => o.decisao === 'nao_seguir').length, sd = pend.length - ac - ns; return ac || ns ? `<b>${sd}</b> sem decisão · ${ns} não seguir · ${ac} aceita(s) com Seguir. ` : ''; };
    const desenharDecisao = () => {
      const el = $('#decisao');
      if (a.decisao) el.innerHTML = `<div class="banner ${a.decisao === 'seguir' ? 'ok' : 'er'}"><div><div class="t">Decisão: ${a.decisao === 'seguir' ? 'seguir com o processo' : 'não seguir até os ajustes'}</div><div class="d">${esc(nomeUsuario(a.decisao_por))} · ${dataHora(a.decisao_em)}${a.decisao_nota ? ' · ' + esc(a.decisao_nota) : ''}</div></div><button class="bt2" id="bDec">Alterar decisão</button></div>`;
      else if (pend.length) el.innerHTML = `<div class="banner al"><div><div class="t">${pend.length} divergência(s) encontrada(s): ${rs.bloqueantes || 0} bloqueante(s) e ${rs.alertas || 0} alerta(s)</div><div class="d">${situacaoOc()}Trate as ocorrências e registre se o processo segue ou não.</div></div><div class="acts"><button class="bt ok" data-d="seguir">Seguir com ressalvas</button><button class="bt er" data-d="nao_seguir">Não seguir</button></div></div>`;
      else el.innerHTML = `<div class="banner ok"><div><div class="t">Nenhuma divergência encontrada</div><div class="d">Documentos em conformidade com as regras ativas.</div></div><button class="bt ok" data-d="seguir">Registrar “seguir”</button></div>`;
    };
    const decidir = dec => modal({
      titulo: dec === 'seguir' ? 'Seguir com o processo' : 'Não seguir', corpo: `<p class="sm">${dec === 'seguir' ? 'Registre por que o processo pode seguir mesmo com as divergências (ex.: diferenças aceitas, ajustes já solicitados).' : 'Registre o que precisa ser ajustado antes de seguir (ex.: devolvido ao cliente).'}</p><textarea class="in" id="dNota" placeholder="Nota da decisão"></textarea>`,
      botoes: [{ txt: 'Cancelar' }, { txt: 'Confirmar', cls: dec === 'seguir' ? 'bt ok' : 'bt er', acao: async f => { const patch = { decisao: dec, decisao_nota: $('#dNota', f).value.trim() || null, decisao_por: EU.email, decisao_em: new Date().toISOString() }; await dados(sb.from('confere_analises').update(patch).eq('id', a.id)); Object.assign(a, patch); desenharDecisao(); toast('Decisão registrada.'); } }]
    });
    $('#decisao').onclick = e => { const b = e.target.closest('[data-d]'); if (b) decidir(b.dataset.d); if (e.target.id === 'bDec') { a.decisao = null; desenharDecisao(); } };
    desenharDecisao();
    // ocorrências
    const filtros = { sev: '', so: false, aceitas: false };
    // contexto dos tópicos: itens da análise (comparativo de NCM) e observações do cliente importadas da planilha
    const ctxOc = { itens: r.itens || [], obs: new Map() };
    const docTxtAn = a.fase === 'pre_registro' ? (a.documentos || []).find(d => d.tipo === 'txt') : null;
    try { (await dados(sb.from('confere_analise_itens').select('codigo_interno,obs_cliente').eq('analise_id', a.id))).forEach(x => { if (x.obs_cliente) ctxOc.obs.set(U.normCod(x.codigo_interno), x.obs_cliente); }); } catch (e) { /* sem observações */ }
    const desenharOc = () => {
      // aceitas com "Seguir" saem da lista; ficam acessíveis pela caixa "mostrar as aceitas"
      const nAc = ocs.filter(o => o.decisao === 'seguir').length;
      const tab = $('.tabs2 [data-t=oc]'); if (tab) tab.textContent = `Ocorrências (${ocs.length - nAc}${nAc ? ` · ${nAc} aceita${nAc > 1 ? 's' : ''}` : ''})`;
      const l = ocs.filter(o => (!filtros.sev || o.severidade === filtros.sev) && (!filtros.so || !o.decisao) && (filtros.aceitas || o.decisao !== 'seguir'));
      const grupos = R.SECOES.map(([k, t]) => [k, t, l.filter(o => o.documento === k)]).filter(g => g[2].length);
      $('#tOc').innerHTML = `<div class="acts" style="margin-bottom:6px"><select class="in" id="fSev" style="max-width:190px"><option value="">Todas as severidades</option><option value="bloqueante">Bloqueantes</option><option value="alerta">Alertas</option><option value="info">Informativos</option></select><label class="sm"><input type="checkbox" id="fSo" ${filtros.so ? 'checked' : ''}> só sem decisão</label>${nAc ? `<label class="sm"><input type="checkbox" id="fAc" ${filtros.aceitas ? 'checked' : ''}> mostrar as aceitas com Seguir (${nAc})</label>` : ''}</div>` +
        (grupos.length ? grupos.map(([k, t, g]) => `<div class="grp-doc">${esc(t)}</div>` + g.map(o => cartaoOcorrencia(o, (o.status === 'substituida' ? '<span class="badge" style="background:#eee;color:#777">substituída por análise mais nova</span>' : '') + (o.regra === 'TXT-01' && docTxtAn ? '<button class="bt3" data-txtcorr="1" style="margin-left:8px">Baixar TXT corrigido</button>' : ''), a.fase, ctxOc)).join('')).join('') : '<div class="empty">Nenhuma ocorrência com estes filtros.</div>') + quadroTotais(r.totais);
      $('#fSev').value = filtros.sev;
      $('#fSev').onchange = () => { filtros.sev = $('#fSev').value; desenharOc(); };
      $('#fSo').onchange = () => { filtros.so = $('#fSo').checked; desenharOc(); };
      if ($('#fAc')) $('#fAc').onchange = () => { filtros.aceitas = $('#fAc').checked; desenharOc(); };
    };
    // TXT-01: gera o TXT com o layout corrigido a partir do arquivo guardado no processo (só baixa; não muda a análise)
    $('#tOc').addEventListener('click', async e => {
      if (!e.target.closest('[data-txtcorr]')) return;
      const m = modal({ titulo: 'Corrigindo o TXT', corpo: '<p class="sm">Baixando o TXT guardado no processo…</p>', botoes: [] });
      try {
        const [d] = await dados(sb.from('confere_documentos').select('storage_path,arquivo_nome').eq('id', docTxtAn.id));
        const { data, error } = await sb.storage.from('confere').download(d.storage_path);
        if (error) throw error;
        const k = C.layoutTotvs.corrigir(new Uint8Array(await data.arrayBuffer()));
        m.fechar();
        if (!k.mudou) return modal({ titulo: 'Nada a corrigir', corpo: `<p>O Confere não encontrou neste TXT problema de layout que consiga corrigir.</p>${k.pendencias.length ? `<ul class="sm">${k.pendencias.slice(0, 10).map(c => `<li>${esc(c.texto)}</li>`).join('')}</ul><p class="sm">Gere o TXT de novo no TOTVS.</p>` : ''}`, botoes: [{ txt: 'Ok', cls: 'bt' }] });
        const nome = C.layoutTotvs.nomeCorrigido(d.arquivo_nome);
        baixar(new Blob([k.bytes], { type: 'text/plain' }), nome);
        modal({ titulo: 'TXT corrigido baixado', largo: true, corpo: `<p><b>${esc(nome)}</b> foi baixado. Só as quebras de linha e os espaços do layout mudaram; o conteúdo dos campos ficou igual.</p><ul class="sm">${k.correcoes.map(c => `<li>${esc(c.texto)}</li>`).join('')}</ul>${k.pendencias.length ? `<p class="sm" style="color:var(--err)"><b>Continua pendente (o Confere não corrige):</b></p><ul class="sm">${k.pendencias.slice(0, 10).map(c => `<li>${esc(c.texto)}</li>`).join('')}</ul>` : ''}<p class="sm">Para conferir o arquivo corrigido, rode uma nova análise da Fase 2 com ele.</p>`, botoes: [{ txt: 'Ok', cls: 'bt' }] });
      } catch (err) { m.fechar(); toast('Não foi possível corrigir o TXT: ' + erroMsg(err), true); }
    });
    // clique num item da lista de um tópico: abre o detalhe do item (descrições lado a lado)
    $('#tOc').addEventListener('click', e => {
      const tr = e.target.closest('tr[data-item]'); if (!tr || a.fase === 'flexus') return;
      const cod = U.normCod(refItem(tr.dataset.item)), o = (r.itens || []).find(x => U.normCod(x.codigo) === cod || U.normCod(x.ref || '') === cod);
      if (!o) return toast('Item não encontrado na análise.', true);
      if (a.fase === 'invoice_catalogo') descF2(o); else compararDescricoes(o);
    });
    ligarControles($('#tOc'), ocs, o => {
      desenharDecisao();
      const some = (o.decisao === 'seguir' && !filtros.aceitas) || (o.decisao && filtros.so);
      if (!some) return desenharOc();
      const card = $(`#tOc .oc[data-id="${o.id}"]`);
      if (card) { card.style.transition = 'opacity .35s'; card.style.opacity = '0'; }
      setTimeout(desenharOc, 380);
      if (o.decisao === 'seguir' && !filtros.aceitas) toast('Aceita com Seguir: saiu da lista. Para ver de novo, marque "mostrar as aceitas".');
    });
    desenharOc();
    // itens
    const it = r.itens || [];
    const cel = (v, ref, fmtf) => { const s = v == null ? '—' : fmtf(v); return ref != null && v != null && String(v) !== String(ref) ? `<td class="num cel-dif">${s}</td>` : `<td class="num">${s}</td>`; };
    const moedaInv = (r.documentos && r.documentos.invoice && r.documentos.invoice.moeda) || '';
    const moedaTxt = [...new Set(it.flatMap(o => (o.txt && o.txt.moedas) || []))].join('/') || (it.some(o => o.txt) ? moedaInv : '');
    const somaIt = (doc, k) => it.reduce((a, o) => a + ((o[doc] && o[doc][k]) || 0), 0);
    // destaque por item só quando o total daquela medida passou do limite (senão é arredondamento e vale o total)
    const linhaTot = k => r.totais && r.totais.linhas ? r.totais.linhas.find(l => l.chave === k) : null;
    const totFora = k => { const l = linhaTot(k); return !l || Object.values(l.porDoc).some(x => !x.ok); };
    const temDif = !!(r.documentos && r.documentos.diferimento) || it.some(o => o.diferimento), temObs = ctxOc.obs.size > 0;
    const tdDif = o => !temDif ? '' : `<td class="num ${o.diferimento && o.diferimento.pct !== 100 ? (o.diferimento.pct == null || o.diferimento.pct === 0 ? 'cel-blq' : 'cel-dif') : ''}">${o.diferimento ? (o.diferimento.pct == null ? 'não inf.' : U.fmtAuto(o.diferimento.pct) + '%') : '<span class="mut">não consta</span>'}</td>`;
    const tdObs = o => !temObs ? '' : `<td class="sm">${esc(ctxOc.obs.get(U.normCod(o.codigo)) || '')}</td>`;
    const destaca = { qtd: true, valor: totFora('valor'), pesoLiq: totFora('pesoLiq') };
    const ncmTd = (lista, cat) => !lista || !lista.length ? '<td class="mut">—</td>' : `<td class="${cat && lista.some(n => n !== cat) ? 'cel-blq' : ''}">${esc(lista.map(U.fmtNcm).join(' / '))}</td>`;
    const NIVEL_TXT = { variacao: '<span class="badge sev-ok">igual (variação de escrita)</span>', igual: '<span class="badge sev-ok">igual</span>', caixa: '<span class="badge sev-info">maiúsc./minúsc.</span>', acento: '<span class="badge sev-alerta">acentuação</span>', pontuacao: '<span class="badge sev-alerta">pontuação</span>', diferente: '<span class="badge sev-bloqueante">diferente</span>' };
    if (a.fase === 'flexus') {
      const dif = (x, y) => x && y && String(x) !== String(y);
      $('#tIt').innerHTML = `<p class="cs">Cada item da DUIMP no Flexus contra o produto ativo do catálogo vigente (${r.resumo && r.resumo.catalogo ? 'gerado em ' + dataHora(r.resumo.catalogo.geradoEm) : 'catálogo não informado'}). Em vermelho, o que difere do catálogo.</p><div class="tbw"><table class="tb"><thead><tr><th>Item</th><th>Adição</th><th>Código interno</th><th>Status</th><th>Flexus: produto</th><th>Catálogo: produto</th><th>NCM do produto (Flexus)</th><th>NCM do item (DUIMP)</th><th>NCM no catálogo</th></tr></thead><tbody>${it.map(o => { const f = o.flexus || {}, c = (o.catalogo && o.catalogo.produto) || null; return `<tr><td class="mono">${esc(o.item || '')}</td><td class="mono">${esc(o.adicao || '')}</td><td class="mono"><b>${esc(o.codigo)}</b></td><td><span class="dot ${o.status}"></span></td><td class="mono ${c && (dif(f.produto, c.codigo) || dif(f.versao, c.versao)) ? 'cel-blq' : ''}">${esc(f.produto)} v${esc(f.versao)}</td><td class="mono">${c ? `${esc(c.codigo)} v${esc(c.versao)}` : `<span class="badge sev-bloqueante">${esc((o.catalogo && o.catalogo.status) === 'desativado' ? 'só desativado' : 'não cadastrado')}</span>`}</td><td class="mono ${c && dif(f.ncmProduto, c.ncm) ? 'cel-blq' : ''}">${U.fmtNcm(f.ncmProduto) || '—'}</td><td class="mono ${c && dif(f.ncmItem, c.ncm) ? 'cel-blq' : ''}">${U.fmtNcm(f.ncmItem) || '—'}</td><td class="mono"><b>${c ? U.fmtNcm(c.ncm) : '—'}</b></td></tr>`; }).join('')}</tbody></table></div>`;
    } else if (a.fase === 'invoice_catalogo') $('#tIt').innerHTML = `<p class="cs">Cada linha da invoice contra o produto ativo do Catálogo de Produtos. Clique numa linha para ver as duas descrições inteiras, com as diferenças marcadas.</p><div class="tbw"><table class="tb"><thead><tr><th>Código</th><th>Status</th><th>Produto no catálogo</th><th>NCM invoice</th><th>NCM catálogo</th><th>Descrição</th><th>Fabricante na invoice</th><th>Fabricante(s) vinculado(s) no catálogo</th></tr></thead><tbody>${it.map((o, k) => `<tr class="cl" data-k="${k}"><td class="mono"><b>${esc(o.codigo)}</b>${o.seq != null ? `<div class="sm mut">linha ${o.seq}</div>` : ''}</td><td><span class="dot ${o.status}"></span></td><td>${o.catalogo ? `${esc(o.catalogo.codigo)} v${esc(o.catalogo.versao)}` : '<span class="mut">—</span>'}</td><td class="${o.catalogo && o.invoice.ncm !== o.catalogo.ncm ? 'cel-blq' : ''}">${o.invoice.ncm ? U.fmtNcm(o.invoice.ncm) : '<span class="mut">não informada</span>'}</td><td>${o.catalogo ? '<b>' + U.fmtNcm(o.catalogo.ncm) + '</b>' : '—'}</td><td>${o.comparacao && o.comparacao.descricao ? NIVEL_TXT[o.comparacao.descricao] : (o.catalogo ? '<span class="mut">não informada</span>' : '—')}</td><td>${esc(o.invoice.fabricante || '') || '<span class="mut">não informado</span>'}${o.invoice.fabPais ? `<div class="sm mut">${esc(o.invoice.fabPais)}</div>` : ''}${o.comparacao && o.comparacao.fabricante && o.comparacao.fabricante !== 'igual' ? ' ' + NIVEL_TXT[o.comparacao.fabricante] : ''}</td><td>${o.fabricantes == null ? '<span class="mut">arquivo não carregado</span>' : o.fabricantes.length ? o.fabricantes.map(f => `${esc(f.nome || 'operador ' + f.operador)}${f.pais ? ` <span class="sm mut">(${esc(f.pais)})</span>` : ''}`).join('<br>') : '<span class="badge sev-bloqueante">nenhum vínculo</span>'}</td></tr>`).join('')}</tbody></table></div>`;
    else $('#tIt').innerHTML = `<p class="cs">Conciliação por código interno (linhas do mesmo código somadas). A NCM do Catálogo de Produtos é a que vale no registro da DUIMP: em vermelho, o documento que diverge dele. Valor e peso por item só ficam em destaque quando o total daquela coluna passa do limite (US$ 1,00 no valor, 1 kg no peso); dentro do limite, a diferença é arredondamento e vale o total. Clique numa linha para comparar descrições.</p><div class="tbw"><table class="tb"><thead><tr><th>Código</th><th>Status</th><th>Catálogo (produto · NCM)</th><th>NCM invoice</th><th>NCM TXT</th><th>NCM planilha diferimento</th>${temDif ? '<th class="num">% dif. ICMS</th>' : ''}<th class="num">Qtd invoice</th><th class="num">Qtd TXT</th><th class="num">Valor invoice${moedaInv ? ' (' + esc(moedaInv) + ')' : ''}</th><th class="num">Valor TXT${moedaTxt ? ' (' + esc(moedaTxt) + ')' : ''}</th><th class="num">Peso líq. invoice (kg)</th><th class="num">Peso líq. TXT (kg)</th>${temObs ? '<th>Obs. do cliente</th>' : ''}</tr></thead><tbody>${it.map((o, k) => {
      const c = o.catalogo, ncmCat = o.ncmCatalogo || (c && c.produto ? c.produto.ncm : null);
      const catTxt = !c ? '—' : c.status === 'nao_encontrado' ? '<span class="badge sev-bloqueante">não cadastrado</span>' : c.status === 'desativado' ? '<span class="badge sev-bloqueante">desativado</span>' : `${c.status === 'multiplos' ? '<span class="badge sev-alerta">' + c.ativos.length + ' ativos</span> ' : ''}${esc(c.produto.codigo)} v${esc(c.produto.versao)} · <b>${U.fmtNcm(c.produto.ncm)}</b>`;
      return `<tr class="cl" data-k="${k}"><td class="mono"><b>${esc(o.codigo)}</b></td><td><span class="dot ${o.status}"></span></td><td>${catTxt}</td>${ncmTd(o.invoice && o.invoice.ncms, ncmCat)}${ncmTd(o.txt && o.txt.ncms, ncmCat)}${ncmTd(o.diferimento && o.diferimento.ncms, ncmCat)}${tdDif(o)}
        ${cel(o.invoice && o.invoice.qtd, null, v => U.fmtAuto(v, 5))}${o.txt ? `<td class="num ${o.invoice && !U.iguais(o.txt.qtd, o.invoice.qtd, 5) ? 'cel-dif' : ''}">${U.fmtAuto(o.txt.qtd, 5)}</td>` : '<td class="mut">—</td>'}
        ${cel(o.invoice && o.invoice.total, null, v => U.fmt(v))}${o.txt ? `<td class="num ${destaca.valor && o.invoice && !U.iguais(o.txt.valor, o.invoice.total, 2) ? 'cel-dif' : ''}">${U.fmt(o.txt.valor)}</td>` : '<td class="mut">—</td>'}
        ${cel(o.invoice && o.invoice.pesoLiq, null, v => U.fmt(v, 2))}${o.txt ? `<td class="num ${destaca.pesoLiq && o.invoice && !U.iguais(o.txt.pesoLiq, o.invoice.pesoLiq, 2) ? 'cel-dif' : ''}">${U.fmt(o.txt.pesoLiq, 4)}</td>` : '<td class="mut">—</td>'}${tdObs(o)}</tr>`;
    }).join('')}</tbody><tfoot><tr class="tot-it"><td colspan="${temDif ? 7 : 6}"><b>TOTAL</b> <span class="sm mut">(${it.length} código(s))</span></td>
      <td class="num"><b>${U.fmtAuto(somaIt('invoice', 'qtd'), 5)}</b></td><td class="num"><b>${it.some(o => o.txt) ? U.fmtAuto(somaIt('txt', 'qtd'), 5) : '—'}</b></td>
      <td class="num"><b>${moedaInv ? esc(moedaInv) + ' ' : ''}${U.fmt(somaIt('invoice', 'total'))}</b></td><td class="num"><b>${it.some(o => o.txt) ? (moedaTxt ? esc(moedaTxt) + ' ' : '') + U.fmt(somaIt('txt', 'valor')) : '—'}</b></td>
      <td class="num"><b>${U.fmt(somaIt('invoice', 'pesoLiq'), 2)}</b></td><td class="num"><b>${it.some(o => o.txt) ? U.fmt(somaIt('txt', 'pesoLiq'), 4) : '—'}</b></td>${temObs ? '<td></td>' : ''}</tr></tfoot></table></div>`;
    const marcarDif = (texto, outras) => { const set = new Set(outras); return String(texto || '').split(/(\s+)/).map(t => /^\s+$/.test(t) || !t ? t : R.tokensCanonicos(t).some(x => set.has(x)) ? `<mark style="background:#fde2e2;color:#a40000">${esc(t)}</mark>` : esc(t)).join(''); };
    const descF2 = o => {
      if (!o.catalogo) return toast('Item sem produto ativo no catálogo.', true);
      const dCat = K.descricaoSemCodigo({ descricao: o.catalogo.descricao, codigosInterno: [] }, o.codigo), dInv = o.invoice.descricao || '';
      const c = R.compararTexto(dCat, String(dInv).replace(new RegExp('^\\s*' + o.codigo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[-–:]\\s*', 'i'), ''), true);
      modal({ titulo: `Descrição · ${o.codigo}`, largo: true, corpo: `<p class="sm">Resultado: ${NIVEL_TXT[c.nivel]}${c.preenchidos && c.preenchidos.length ? ` · campos genéricos preenchidos na invoice: ${esc(c.preenchidos.join(' | '))}` : ''}</p><div class="row r2"><div><div class="sm b">No catálogo · esperado (produto ${esc(o.catalogo.codigo)} v${esc(o.catalogo.versao)})</div><div class="mono sm" style="white-space:pre-wrap;border:1px solid var(--line);border-radius:8px;padding:10px">${c.nivel === 'diferente' ? marcarDif(dCat, c.soCat) : esc(dCat)}</div></div><div><div class="sm b">Na invoice · encontrado</div><div class="mono sm" style="white-space:pre-wrap;border:1px solid var(--line);border-radius:8px;padding:10px">${c.nivel === 'diferente' ? marcarDif(dInv, c.soInv) : esc(dInv)}</div></div></div><p class="sm mut">Em vermelho, o que só aparece de um lado. Não contam como diferença: acentos, maiúsculas/minúsculas, espaços, pontuação entre palavras, número por extenso ("cinco por cento" = "5%") e unidade por extenso ("volts" = "V"). Ponto e vírgula entre números contam ("3,6" é diferente de "3.6").</p>`, botoes: [{ txt: 'Fechar' }] });
    };
    $('#tIt').onclick = e => { const tr = e.target.closest('tr[data-k]'); if (!tr) return; if (a.fase === 'flexus') return; if (a.fase === 'invoice_catalogo') descF2(it[+tr.dataset.k]); else compararDescricoes(it[+tr.dataset.k]); };
    // documentos lidos
    const dl = r.documentos || {};
    const kv = o => `<dl class="kv">${Object.entries(o).filter(([, v]) => v != null && v !== '' && typeof v !== 'object').map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
    $('#tDc').innerHTML = Object.entries(dl).filter(([, v]) => v).map(([k, v]) => `<div class="card"><h2>${esc(R.DOCS[k] || k)}</h2>${kv(Object.assign({}, v, v.totais ? { 'qtd total': U.fmtAuto(v.totais.qtd), 'peso líquido': U.fmt(v.totais.pesoLiq), 'peso bruto': U.fmt(v.totais.pesoBruto), 'valor total': U.fmt(v.totais.total != null ? v.totais.total : v.totais.totalMoeda) } : {}, v.frete ? { frete: `${v.frete.moeda || ''} ${U.fmt(v.frete.valor)}` } : {}, v.seguro ? { seguro: `${v.seguro.moeda || ''} ${U.fmt(v.seguro.valor)}` } : {}, v.volumes ? { volumes: `${v.volumes.qtd} ${v.volumes.especie || ''}` } : {}, v.ncms ? { ncms: v.ncms.join(', ') } : {}))}</div>`).join('') || '<div class="empty">Sem dados.</div>';
    // confronto item a item com o catálogo (gestão de catálogo)
    const ST = { ativo: 'Ativo', multiplos: 'Mais de um produto ativo', desativado: 'Só produto desativado', nao_encontrado: 'Não cadastrado' };
    const linhasCat = it.filter(o => !o.codigo.startsWith('#')).map(o => {
      const c = o.catalogo || {}, p = c.produto || {};
      const ncmDocs = [...new Set([].concat(o.invoice ? o.invoice.ncms : [], o.txt ? o.txt.ncms : [], o.diferimento ? o.diferimento.ncms : []))];
      const ocsItem = ocs.filter(x => /^CAT-|^ITM-02/.test(x.regra) && x.status !== 'substituida' && (x.detalhes && x.detalhes.itens ? x.detalhes.itens.map(d => d.item) : [x.item]).some(v => v && U.normCod(refItem(v)) === U.normCod(o.codigo)));
      const cf = o.comparacaoFatura;
      return { codigo: o.codigo, situacao: c.status ? ST[c.status] : 'Sem catálogo', produto: p.codigo ? `${p.codigo} v${p.versao}` : '', ativos: (c.ativos || []).map(a => a.codigo).join(', '), ncmCatalogo: p.ncm || '', ncmDocs: ncmDocs.join(', '), ncmOk: !p.ncm || !ncmDocs.length || ncmDocs.every(n => n === p.ncm), semelhanca: cf ? Math.round(cf.similaridade * 100) : null, faltamNoCatalogo: cf ? cf.faltamNoCatalogo.map(t => t.valor).join('; ') : '', faltamNaFatura: cf ? cf.faltamNaFatura.map(t => t.valor).join('; ') : '', ocorrencias: ocsItem.map(x => x.regra).join(', '), status: c.status };
    });
    const qt = k => linhasCat.filter(l => l.status === k).length;
    $('#tCt').innerHTML = !r.resumo || !r.resumo.catalogo ? '<div class="card empty">Esta análise rodou sem catálogo carregado. Carregue o JSON em Catálogo de produtos e rode uma nova análise.</div>' :
      `<p class="cs">Confronto de cada código interno do processo com o catálogo de ${dataHora(r.resumo.catalogo.geradoEm)} (${esc(r.resumo.catalogo.arquivo)}).</p>
      <div class="kpis"><div class="kpi"><b>${qt('ativo')}</b><span>Ativos</span></div><div class="kpi"><b>${qt('nao_encontrado')}</b><span>Não cadastrados</span></div><div class="kpi"><b>${qt('desativado')}</b><span>Só desativado</span></div><div class="kpi"><b>${qt('multiplos')}</b><span>Mais de um ativo</span></div><div class="kpi"><b>${linhasCat.filter(l => !l.ncmOk).length}</b><span>NCM do catálogo diferente</span></div></div>
      <div class="acts" style="margin:8px 0"><select class="in" id="fCt" style="max-width:260px"><option value="">Todos os itens</option><option value="pend">Só com pendência</option><option value="nao_encontrado">Não cadastrados</option><option value="desativado">Só desativado</option><option value="multiplos">Mais de um ativo</option><option value="ncm">NCM diferente</option></select><button class="bt2" id="bCtX">Baixar planilha (.xlsx)</button></div>
      <div class="tbw"><table class="tb"><thead><tr><th>Código interno</th><th>Situação no catálogo</th><th>Produto</th><th>NCM catálogo</th><th>NCM documentos</th><th class="num">Semelhança descrição</th><th>Na invoice e não no catálogo</th><th>No catálogo e não na invoice</th><th>Ocorrências</th></tr></thead><tbody id="tCtB"></tbody></table></div>`;
    const desenharCat = () => {
      const f = $('#fCt') ? $('#fCt').value : '';
      const l = linhasCat.filter(x => !f || (f === 'pend' ? x.ocorrencias : f === 'ncm' ? !x.ncmOk : x.status === f));
      if ($('#tCtB')) $('#tCtB').innerHTML = l.map(x => `<tr><td class="mono"><b>${esc(x.codigo)}</b></td><td>${x.status === 'ativo' ? esc(x.situacao) : `<span class="badge ${x.status === 'multiplos' ? 'sev-alerta' : 'sev-bloqueante'}">${esc(x.situacao)}</span>`}${x.status === 'multiplos' ? `<div class="sm mut">${esc(x.ativos)}</div>` : ''}</td><td>${esc(x.produto)}</td><td>${U.fmtNcm(x.ncmCatalogo)}</td><td class="${x.ncmOk ? '' : 'cel-blq'}">${esc(x.ncmDocs.split(', ').filter(Boolean).map(U.fmtNcm).join(', '))}</td><td class="num">${x.semelhanca == null ? '—' : x.semelhanca + '%'}</td><td class="sm">${esc(x.faltamNoCatalogo)}</td><td class="sm">${esc(x.faltamNaFatura)}</td><td class="sm">${esc(x.ocorrencias)}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">Nenhum item neste filtro.</td></tr>';
    };
    if ($('#fCt')) { $('#fCt').onchange = desenharCat; $('#bCtX').onclick = () => {
      const ws = XLSX.utils.json_to_sheet(linhasCat.map(x => ({ 'Código interno': x.codigo, 'Situação no catálogo': x.situacao, 'Produto (código v versão)': x.produto, 'Produtos ativos': x.ativos, 'NCM catálogo': U.fmtNcm(x.ncmCatalogo), 'NCM documentos': x.ncmDocs.split(', ').filter(Boolean).map(U.fmtNcm).join(', '), 'NCM confere': x.ncmOk ? 'sim' : 'NÃO', 'Semelhança descrição invoice x catálogo (%)': x.semelhanca, 'Na invoice e não no catálogo': x.faltamNoCatalogo, 'No catálogo e não na invoice': x.faltamNaFatura, 'Ocorrências': x.ocorrencias })));
      ws['!cols'] = [16, 24, 18, 18, 14, 22, 12, 14, 40, 40, 22].map(w => ({ wch: w }));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Catálogo');
      XLSX.writeFile(wb, `Confronto_catalogo_IP_${nomeSeguro(p.ref_cliente)}_analise${a.numero}.xlsx`);
    }; }
    desenharCat();
    $$('.tabs2 button').forEach(b => b.onclick = () => { $$('.tabs2 button').forEach(x => x.classList.toggle('on', x === b)); ['oc', 'it', 'ct', 'dc'].forEach(t => $('#t' + t[0].toUpperCase() + t[1]).classList.toggle('hide', b.dataset.t !== t)); });
    if ($('#bPdf')) $('#bPdf').onclick = () => editorParecer(a, p, ocs);
    // planilha Excel para o cliente e importação da planilha devolvida
    if ($('#bXls')) $('#bXls').onclick = async () => {
      const b = $('#bXls'); b.disabled = true; const t0 = b.textContent; b.textContent = 'Gerando…';
      try { const blob = await window.ConferePlanilha.gerar(montarPlanilha(a, p, r, ocs, ctxOc.obs)); baixar(blob, `Conferencia_IP_${nomeSeguro(p.ref_cliente)}_${a.fase === 'pre_registro' ? 'fase2' : 'fase1'}_n${a.numero}.xlsx`); }
      catch (e) { toast('Não foi possível gerar a planilha: ' + erroMsg(e), true); } finally { b.disabled = false; b.textContent = t0; }
    };
    if ($('#bXlsIn')) {
      $('#bXlsIn').onclick = () => $('#xlsIn').click();
      $('#xlsIn').onchange = async e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        try { const reg = await importarPlanilha(a, p, ocs, f); toast(`Planilha importada: ${reg.itens} observação(ões) de itens e ${reg.respostas} resposta(s).`); rota(); }
        catch (err) { if (err && err.message === 'cancelado') return; toast(erroMsg(err), true); }
      };
    }
    if ($('#bRetCli')) $('#bRetCli').onclick = () => baixarArquivo(a.retorno_cliente.storage_path, a.retorno_cliente.arquivo);
    $('#bTxt').onclick = () => { const pr = a.parecer || {}, pd = pr.pedidos || {}; copiar(R.montarParecer(r, ocs.filter(o => o.status !== 'substituida' && o.incluir_pdf).map(o => ({ documento: o.documento, texto: o.texto_pdf || o.sugestao, pedido: pd[o.id] || R.pedidoDe(o), base: o.base_legal, regra: o.regra })), Object.assign({}, pr, { documentosAnalisados: (rs.documentos || []) })).texto); };
    if (nova && pend.length && !a.decisao) {
      history.replaceState(null, '', '#a-' + a.id);
      modal({ titulo: 'Divergências encontradas', corpo: `<p>A análise encontrou <b>${rs.bloqueantes || 0} bloqueante(s)</b>, <b>${rs.alertas || 0} alerta(s)</b> e ${rs.infos || 0} informativo(s).</p><p class="sm mut">Trate cada ocorrência (ação e seguir/não seguir) e registre a decisão do processo. Você pode decidir agora ou depois.</p>`, botoes: [{ txt: 'Ver ocorrências', cls: 'bt2' }, { txt: 'Não seguir', cls: 'bt er', acao: () => { decidir('nao_seguir'); } }, { txt: 'Seguir com ressalvas', cls: 'bt ok', acao: () => { decidir('seguir'); } }] });
    } else if (nova) history.replaceState(null, '', '#a-' + a.id);
    if (abrirPdf) { history.replaceState(null, '', '#a-' + a.id); editorParecer(a, p, ocs); }
  }
  // totais confrontados: o TXT manda (registro da DUIMP); diferença até o limite é arredondamento
  function quadroTotais(t) {
    if (!t || !t.linhas || !t.linhas.length) return '';
    const NOMES = { txt: 'TXT', invoice: 'Invoice', packing: 'Packing list', bl: 'HBL' };
    const docs = t.documentos;
    const f = (l, v) => v == null ? '—' : l.chave === 'qtd' ? U.fmtAuto(v, 5) : l.chave === 'volumes' ? U.fmtAuto(v, 0) : U.fmt(v, l.unidade === 'kg' ? 4 : 2);
    return `<div class="card" style="margin-top:14px"><h2>Totais confrontados</h2><p class="cs">${t.referencia === 'txt' ? 'O TXT é a referência para o registro da DUIMP.' : 'Sem TXT nesta fase: a referência é a invoice.'} Diferenças até US$ 1,00 no valor e até 1 kg nos pesos são tratadas como arredondamento e não geram ocorrência.</p>
      <div class="tbw"><table class="tb"><thead><tr><th>Total</th>${docs.map(d => `<th class="num">${NOMES[d]}${d === t.referencia ? ' (ref.)' : ''}</th>`).join('')}<th>Situação</th></tr></thead><tbody>${t.linhas.map(l => {
        const ruins = Object.entries(l.porDoc).filter(([, r]) => !r.ok);
        return `<tr><td><b>${esc(l.nome)}</b></td>${docs.map(d => { const r = l.porDoc[d]; return !r ? '<td class="num mut">—</td>' : `<td class="num ${r.ok ? '' : 'cel-blq'}" title="${r.dif ? 'diferença ' + f(l, r.dif) : ''}">${f(l, r.valor)}${r.dif && Math.abs(r.dif) > 1e-9 && d !== l.base ? `<div class="sm ${r.ok ? 'mut' : ''}">${r.dif > 0 ? '+' : ''}${f(l, r.dif)}</div>` : ''}</td>`; }).join('')}<td>${ruins.length ? `<span class="badge sev-alerta">diferença em ${ruins.map(([d]) => NOMES[d]).join(', ')}</span>` : '<span class="badge" style="background:#e6f6ec;color:#1f9d55">confere</span>'}</td></tr>`;
      }).join('')}</tbody></table></div></div>`;
  }
  function marcarTokens(texto, toks, cls) {
    let h = esc(texto);
    (toks || []).forEach(t => { const v = esc(t.bruto || t.valor); if (v && v.length > 1) h = h.split(v).join(`<mark class="${cls}">${v}</mark>`); });
    return h;
  }
  function compararDescricoes(o) {
    const inv = o.invoice && o.invoice.descricao, txt = o.txt && o.txt.descricao, rel = o.relatorio && o.relatorio.descricao, cat = o.catalogo && o.catalogo.produto ? K.descricaoSemCodigo(o.catalogo.produto, o.codigo) : null;
    const cf = o.comparacaoFatura, ct = o.comparacaoTxt;
    const bloco = (t, v, extra) => `<div class="bx"><h4>${t}</h4>${v ? v : '<span class="mut">—</span>'}${extra || ''}</div>`;
    const toks = (l, cls) => (l || []).map(t => `<span class="tok ${cls}">${esc(D.NOMES_TIPO[t.tipo] || t.tipo)}: ${esc(t.valor)}</span>`).join('') || '<span class="mut sm">nenhuma</span>';
    modal({
      titulo: 'Descrições · ' + o.codigo, largo: true,
      corpo: `${cf ? `<p class="sm">Semelhança invoice × catálogo: <b>${Math.round(cf.similaridade * 100)}%</b>${ct && ct.comFatura ? ` · TXT × invoice: <b>${Math.round(ct.comFatura.similaridade * 100)}%</b>` : ''}${ct && ct.comCatalogo ? ` · TXT × catálogo: <b>${Math.round(ct.comCatalogo.similaridade * 100)}%</b>` : ''}</p>` : ''}
      <div class="cmp">${bloco('Invoice', inv ? marcarTokens(inv, cf && cf.faltamNoCatalogo, 'f') : null)}${bloco(`Catálogo ${o.catalogo && o.catalogo.produto ? `(produto ${esc(o.catalogo.produto.codigo)} v${esc(o.catalogo.produto.versao)})` : ''}`, cat ? marcarTokens(cat, cf && cf.faltamNaFatura, 'c') : null)}
      ${bloco('TXT (TOTVS)', txt ? esc(txt) : null)}${bloco('Planilha de validação do diferimento', o.diferimento && o.diferimento.descricao ? esc(o.diferimento.descricao) : null)}</div>
      ${cf ? `<div style="margin-top:12px"><div class="sm b">Informações sensíveis da invoice que não estão no catálogo</div>${toks(cf.faltamNoCatalogo, 'f')}<div class="sm b" style="margin-top:8px">Informações do catálogo que não estão na invoice</div>${toks(cf.faltamNaFatura, 'c')}</div>` : ''}`,
      botoes: [{ txt: 'Fechar' }]
    });
  }

  /* ---------------- editor do parecer (PDF) ---------------- */
  function editorParecer(a, p, ocs) {
    const r = a.resultado || {}, rs = a.resumo || {};
    const INTRO = 'Seguem os pontos identificados na análise documental deste processo, organizados por documento. AJUSTAR indica que o documento precisa ser corrigido; VALIDAR indica que precisamos da confirmação da informação antes do registro.';
    const pr = Object.assign({ saudacao: '', intro: INTRO, observacoes: '', fechamento: '', assinatura: a.analista_nome || EU.nome, extras: {}, detalhamento: false, pedidos: {} }, a.parecer || {});
    if (!pr.pedidos) pr.pedidos = {};
    const lista = ocs.filter(o => o.status !== 'substituida').map(o => ({ id: o.id, regra: o.regra, documento: o.documento, incluir: !!o.incluir_pdf, texto: o.texto_pdf || o.sugestao || o.mensagem, pedido: pr.pedidos[o.id] || R.pedidoDe(o), base: o.base_legal, sev: o.severidade, interna: o.interna, item: o.item, campo: o.campo, encontrado: o.encontrado, esperado: o.esperado, detalhes: o.detalhes || null, original: { incluir: !!o.incluir_pdf, texto: o.texto_pdf } }));
    const RAPIDOS = { ce: ['CE ainda não foi desconsolidado.', 'CE em conformidade.'], catalogo: ['Estamos realizando o cadastro dos itens e do fabricante; assim que finalizarmos, notificaremos.'] };
    const bl09 = ocs.find(o => o.regra === 'BL-09' && o.status !== 'substituida');
    if (bl09) RAPIDOS.ce.unshift(`Notar que faltou incluir a(s) NCM(s) ${String(bl09.sugestao || '').match(/NCM\(s\) ([\d, ]+)/) ? String(bl09.sugestao).match(/NCM\(s\) ([\d, ]+)/)[1].trim() : ''} no CE.`);
    const secoes = R.SECOES.filter(([k]) => k !== 'processo' || lista.some(o => o.documento === 'processo'));
    const corpo = `<div class="pdfed"><div>
      <label class="f">Introdução do PDF</label><textarea class="in" id="pIn" style="margin-bottom:12px">${esc(pr.intro)}</textarea>
      ${secoes.map(([k, t]) => `<div class="sec" data-sec="${k}"><h4># ${esc(t)}</h4>${lista.filter(o => o.documento === k).map(o => `<div class="li ${o.incluir ? '' : 'off'}" data-li="${o.id}"><input type="checkbox" ${o.incluir ? 'checked' : ''} title="Incluir no PDF"><select class="in" style="max-width:104px;padding:4px" title="O que se pede ao cliente"><option value="ajustar" ${o.pedido === 'ajustar' ? 'selected' : ''}>Ajustar</option><option value="validar" ${o.pedido === 'validar' ? 'selected' : ''}>Validar</option></select><textarea class="in">${esc(o.texto)}</textarea></div>`).join('') || ''}
        <div class="ex">${(pr.extras[k] || []).map(t => `<div class="li" data-ex><input type="checkbox" checked><textarea class="in">${esc(t)}</textarea></div>`).join('')}</div>
        <div class="acts"><button class="bt3" data-add="${k}">+ observação</button>${(RAPIDOS[k] || []).map(t => `<button class="bt3" data-rap="${k}" data-t="${esc(t)}">+ “${esc(t.length > 48 ? t.slice(0, 46) + '…' : t)}”</button>`).join('')}</div></div>`).join('')}
      <label class="f">Observações adicionais</label><textarea class="in" id="pOb" placeholder="Ex.: taxas consideradas, valores em BRL/USD, prazos">${esc(pr.observacoes)}</textarea>
      <div class="row r2" style="margin-top:10px"><div><label class="f">Fechamento (opcional)</label><input class="in" id="pFe" value="${esc(pr.fechamento)}" placeholder="Ex.: Ficamos à disposição."></div><div><label class="f">Anexo</label><label class="sm"><input type="checkbox" id="pDet" ${pr.detalhamento ? 'checked' : ''}> Incluir “Detalhamento por item” no PDF</label></div></div>
      </div><div><div class="sm mut" style="margin-bottom:6px">Prévia do texto (o PDF segue a identidade visual da Ágil)</div><div class="prev" id="pPrev"></div></div></div>`;
    const m = modal({ titulo: `Parecer · IP ${p.ref_cliente} · análise nº ${a.numero}`, corpo, largo: true, botoes: [{ txt: 'Fechar' }, { txt: 'Copiar texto', cls: 'bt2', acao: async () => { await salvar(false); copiar(montar().texto); return false; } }, { txt: 'Salvar', cls: 'bt2', acao: async () => { await salvar(false); toast('Parecer salvo.'); return false; } }, { txt: 'Gerar PDF', cls: 'bt', acao: async (f) => { await salvar(true); return false; } }] });
    const f = m.el;
    const ler = () => {
      $$('[data-li]', f).forEach(el => { const o = lista.find(x => x.id === el.dataset.li); o.incluir = $('input', el).checked; o.texto = $('textarea', el).value; o.pedido = $('select', el).value; if (o.pedido !== R.pedidoDe(o)) pr.pedidos[o.id] = o.pedido; else delete pr.pedidos[o.id]; el.classList.toggle('off', !o.incluir); });
      const extras = {};
      $$('[data-sec]', f).forEach(s => { extras[s.dataset.sec] = $$('[data-ex]', s).filter(el => $('input', el).checked).map(el => $('textarea', el).value.trim()).filter(Boolean); });
      Object.assign(pr, { intro: $('#pIn', f).value, observacoes: $('#pOb', f).value, fechamento: $('#pFe', f).value, extras, detalhamento: $('#pDet', f).checked });
    };
    const montar = () => {
      ler();
      return R.montarParecer(r, lista.filter(o => o.incluir).map(o => ({ documento: o.documento, texto: o.texto, pedido: o.pedido, base: o.base, regra: o.regra })), { saudacao: pr.saudacao, intro: pr.intro, observacoes: pr.observacoes, fechamento: pr.fechamento, extras: pr.extras, documentosAnalisados: rs.documentos || [] });
    };
    const ajusta = el => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 220) + 'px'; };
    const prev = () => { $('#pPrev', f).textContent = montar().texto; };
    setTimeout(() => $$('textarea', f).forEach(ajusta), 30);
    f.addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') ajusta(e.target); });
    f.addEventListener('input', prev);
    f.addEventListener('change', prev);
    f.addEventListener('click', e => {
      const add = e.target.closest('[data-add],[data-rap]');
      if (!add) return;
      const k = add.dataset.add || add.dataset.rap;
      const ex = $(`[data-sec="${k}"] .ex`, f);
      const d = document.createElement('div');
      d.className = 'li'; d.setAttribute('data-ex', '');
      d.innerHTML = `<input type="checkbox" checked><textarea class="in">${esc(add.dataset.t || '')}</textarea>`;
      ex.appendChild(d);
      $('textarea', d).focus();
      prev();
    });
    async function salvar(gerarPdf) {
      const par = montar();
      const mud = lista.filter(o => o.incluir !== o.original.incluir || o.texto !== (o.original.texto || ''));
      for (const o of mud) { await dados(sb.from('confere_ocorrencias').update({ incluir_pdf: o.incluir, texto_pdf: o.texto }).eq('id', o.id)); o.original = { incluir: o.incluir, texto: o.texto }; const oc = ocs.find(x => x.id === o.id); if (oc) { oc.incluir_pdf = o.incluir; oc.texto_pdf = o.texto; } }
      const parecer = { saudacao: pr.saudacao, intro: pr.intro, observacoes: pr.observacoes, fechamento: pr.fechamento, assinatura: pr.assinatura, extras: pr.extras, detalhamento: pr.detalhamento, pedidos: pr.pedidos, secoes: par.secoes };
      await dados(sb.from('confere_analises').update({ parecer }).eq('id', a.id));
      a.parecer = parecer;
      if (!gerarPdf) return;
      const docRes = r.documentos || {};
      const inv = docRes.invoice || {};
      const sel = lista.filter(o => o.incluir);
      const pontos = par.secoes.flatMap(x => x.itens.filter(t => t.pedido === 'ajustar' || t.pedido === 'validar'));
      const nAj = pontos.filter(t => t.pedido === 'ajustar').length, nVa = pontos.filter(t => t.pedido === 'validar').length;
      const arquivos = (a.documentos || []).map(d => d.arquivo_nome).filter(Boolean);
      const faseNome = FASE_TITULO[a.fase] || FASES[a.fase];
      const dadosPdf = {
        titulo: a.fase === 'pre_alerta' ? 'Análise prévia · pré-alerta' : a.fase === 'invoice_catalogo' ? 'Conferência da invoice com o Catálogo de Produtos' : 'Conferência para registro',
        subtitulo: `IP ${p.ref_cliente}${p.ref_agil ? ' · ' + p.ref_agil : ''} · Análise nº ${a.numero}`,
        refCurta: `IP ${p.ref_cliente} · nº ${a.numero}`,
        campos: [['Importador', IMP.nome], ['CNPJ', R.fmtCnpj(IMP.cnpj)], ['Exportador', inv.exportador || p.exportador || '—'], ['Ref. cliente (IP)', p.ref_cliente], ['Ref. Ágil', p.ref_agil || '—'], ['Invoice', inv.numero || p.invoice || '—'], ['Incoterm · moeda', [inv.incoterm, inv.moeda].filter(Boolean).join(' · ') || '—'], ['Fase', faseNome], ['Catálogo de produtos', rs.catalogo ? 'versão de ' + dataHora(rs.catalogo.geradoEm) : 'não utilizado']],
        totalAjustes: nAj + nVa,
        pill: nAj + nVa ? [nAj ? `${nAj} ${nAj === 1 ? 'AJUSTE' : 'AJUSTES'}` : null, nVa ? `${nVa} ${nVa === 1 ? 'VALIDAÇÃO' : 'VALIDAÇÕES'}` : null].filter(Boolean).join(' · ') : null,
        resumoLinha: nAj + nVa ? `Pontos em: ${listaDocs(par.secoes.filter(x => x.itens.some(t => t.pedido === 'ajustar' || t.pedido === 'validar')).map(x => R.DOCS[x.documento] || x.titulo))}.` : 'Documentos analisados sem pontos de ajuste.',
        intro: pr.intro, secoes: par.secoes, observacoes: pr.observacoes, fechamento: pr.fechamento,
        totais: r.totais || null,
        rodape: [
          `IP ${p.ref_cliente}${p.ref_agil ? '  ·  Ref. Ágil ' + p.ref_agil : ''}  ·  ${IMP.nome} (CNPJ ${R.fmtCnpj(IMP.cnpj)})  ·  ${faseNome}  ·  Análise nº ${a.numero}`,
          `Realizada por ${a.analista_nome} em ${dataHora(a.criado_em)}  ·  PDF emitido por ${EU.nome || EU.email} em ${dataHora(new Date().toISOString())}`,
          `Documentos analisados: ${arquivos.join('; ') || (rs.documentos || []).map(k => R.DOCS[k]).join(', ')}${rs.catalogo ? '; Catálogo de Produtos (' + rs.catalogo.arquivo + ')' : ''}`
        ],
        rotulos: rotulosOc(a.fase),
        detalhes: pr.detalhamento ? sel.flatMap(o => o.detalhes && o.detalhes.itens ? o.detalhes.itens.map(d => Object.assign({ regra: o.regra }, d)) : [o]).filter(o => o.item && (o.encontrado || o.esperado)).map(o => ({ item: o.item, documento: R.DOCS[o.documento] || o.documento, campo: o.campo || '', encontrado: o.encontrado || '', esperado: o.esperado || '' })) : []
      };
      const blob = await window.ConferePDF.gerar(dadosPdf);
      const nome = `Analise_documental_IP_${nomeSeguro(p.ref_cliente)}_n${a.numero}.pdf`;
      baixar(blob, nome);
      const caminho = `pdfs/${p.id}/${a.id}.pdf`;
      const up = await sb.storage.from('confere').upload(caminho, blob, { upsert: true, contentType: 'application/pdf' });
      if (up.error) { toast('PDF gerado, mas não foi salvo no sistema: ' + up.error.message, true); return; }
      await dados(sb.from('confere_analises').update({ pdf_path: caminho, pdf_emitido_por: EU.email, pdf_emitido_em: new Date().toISOString() }).eq('id', a.id));
      a.pdf_path = caminho;
      toast('PDF gerado e salvo no processo.');
    }
    prev();
  }

  /* ---------------- ocorrências (menu separado) ---------------- */
  async function vOcorrencias() {
    const [ocs, procs] = await Promise.all([
      todos(() => sb.from('confere_ocorrencias').select('*').in('status', ['aberta', 'tratada']).order('criado_em', { ascending: false })),
      dados(sb.from('confere_processos').select('id,ref_cliente,ref_agil,status').eq('importador_id', IMP.id))
    ]);
    const anals = await dados(sb.from('confere_analises').select('id,numero,fase').order('criado_em', { ascending: false }).limit(3000));
    const P = new Map(procs.map(p => [p.id, p])), A = new Map(anals.map(a => [a.id, a]));
    const f = { st: 'aberta', sev: 'pend', doc: '', q: '', proc: '', tipo: '' };
    const faseDe = o => (A.get(o.analise_id) || {}).fase;
    const tiposG = new Map(); ocs.forEach(o => { const [k, t] = tipoOc(o, faseDe(o)); if (!tiposG.has(k)) tiposG.set(k, t); });
    view().innerHTML = `<div class="top"><div><div class="eb">Tratamento</div><h1 class="tt">Ocorrências <span>em aberto</span></h1><div class="sub">Para cada divergência: escolha a ação (Ajuste Cliente, Ajuste Catálogo, Ajuste Documento ou Ciente e OK) e registre se o processo segue ou não.</div></div></div>
      <div class="card"><div class="acts"><input class="in" id="oQ" placeholder="Buscar processo, item ou texto" style="max-width:280px">
      <select class="in" id="oSt" style="max-width:170px"><option value="aberta">Sem decisão</option><option value="tratada">Tratadas</option><option value="">Todas</option></select>
      <select class="in" id="oSev" style="max-width:200px"><option value="pend">Bloqueantes e alertas</option><option value="bloqueante">Só bloqueantes</option><option value="alerta">Só alertas</option><option value="info">Informativos</option><option value="">Todas</option></select>
      <select class="in" id="oProc" style="max-width:220px"><option value="">Todos os processos</option>${procs.filter(p => p.status === 'aberto').map(p => `<option value="${p.id}">IP ${esc(p.ref_cliente)}${p.ref_agil ? ' · ' + esc(p.ref_agil) : ''}</option>`).join('')}</select>
      <select class="in" id="oDoc" style="max-width:200px"><option value="">Todos os documentos</option>${R.SECOES.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select><select class="in" id="oTipo" style="max-width:260px"><option value="">Todos os tipos de verificação</option>${[...tiposG.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt')).map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}</select></div></div><div id="oLista"></div>`;
    const desenhar = () => {
      const q = U.norm(f.q);
      const l = ocs.filter(o => (!f.st || o.status === f.st) && (f.sev === '' || (f.sev === 'pend' ? o.severidade !== 'info' : o.severidade === f.sev)) && (!f.doc || o.documento === f.doc) && (!f.tipo || tipoOc(o, faseDe(o))[0] === f.tipo) && (!f.proc || o.processo_id === f.proc) && (!q || U.norm([o.mensagem, o.item, (P.get(o.processo_id) || {}).ref_cliente, (P.get(o.processo_id) || {}).ref_agil].join(' ')).includes(q)));
      const porProc = new Map();
      l.forEach(o => { if (!porProc.has(o.processo_id)) porProc.set(o.processo_id, []); porProc.get(o.processo_id).push(o); });
      $('#oLista').innerHTML = porProc.size ? [...porProc.entries()].map(([pid, g]) => {
        const p = P.get(pid) || {};
        const cnt = sv => g.filter(o => o.severidade === sv).length;
        const porAn = new Map(); g.forEach(o => { if (!porAn.has(o.analise_id)) porAn.set(o.analise_id, []); porAn.get(o.analise_id).push(o); });
        const aberto = !fechados.has(pid);
        return `<div class="card" style="padding:0;overflow:hidden"><div class="acts" style="padding:14px 18px;cursor:pointer;justify-content:space-between" data-tg="${pid}"><div><b style="font-size:15px;color:var(--navy)">IP ${esc(p.ref_cliente || '?')}</b> <span class="mut">${esc(p.ref_agil || '')}</span> <span class="chips">${cnt('bloqueante') ? `<span class="badge sev-bloqueante">${cnt('bloqueante')} bloq.</span>` : ''}${cnt('alerta') ? `<span class="badge sev-alerta">${cnt('alerta')} alertas</span>` : ''}${cnt('info') ? `<span class="badge sev-info">${cnt('info')} info</span>` : ''}</span></div><div class="acts"><button class="bt2" data-p="${pid}">Abrir processo</button><span class="mut">${aberto ? '▲' : '▼'}</span></div></div>
          ${aberto ? [...porAn.entries()].map(([aid, l]) => { const an = A.get(aid); return `<div style="padding:0 18px 12px"><div class="grp-doc">${an ? `<a href="#a-${an.id}">Análise nº ${an.numero} · ${FASES[an.fase]}</a>` : 'Análise'} <span class="badge sev-info">${l.length}</span></div>${R.SECOES.map(([k, t]) => { const d = l.filter(o => o.documento === k); return d.length ? `<div class="sm b" style="margin:8px 0 4px;color:var(--mut)">${esc(t)}</div>` + d.slice(0, 150).map(o => cartaoOcorrencia(o, '', an && an.fase)).join('') : ''; }).join('')}</div>`; }).join('') : ''}</div>`;
      }).join('') : '<div class="card empty">Nenhuma ocorrência com estes filtros.</div>';
    };
    $('#oQ').oninput = e => { f.q = e.target.value; desenhar(); };
    $('#oSt').onchange = e => { f.st = e.target.value; desenhar(); };
    $('#oSev').onchange = e => { f.sev = e.target.value; desenhar(); };
    $('#oDoc').onchange = e => { f.doc = e.target.value; desenhar(); };
    $('#oTipo').onchange = e => { f.tipo = e.target.value; desenhar(); };
    $('#oProc').onchange = e => { f.proc = e.target.value; if (f.proc) fechados.delete(f.proc); desenhar(); };
    const fechados = new Set();
    $('#oLista').addEventListener('click', e => { const g = e.target.closest('[data-p]'); if (g) { e.stopPropagation(); location.hash = 'p-' + g.dataset.p; return; } const t = e.target.closest('[data-tg]'); if (t && !e.target.closest('[data-oc]')) { fechados.has(t.dataset.tg) ? fechados.delete(t.dataset.tg) : fechados.add(t.dataset.tg); desenhar(); } });
    // com o filtro "Sem decisão", a ocorrência decidida sai da lista
    ligarControles($('#oLista'), ocs, o => {
      if (!f.st || o.status === f.st) return;
      const card = $(`#oLista .oc[data-id="${o.id}"]`);
      if (card) { card.style.transition = 'opacity .35s'; card.style.opacity = '0'; }
      setTimeout(desenhar, 380);
    });
    desenhar();
  }

  /* ---------------- alertas ---------------- */
  async function vAlertas() {
    const [als, procs] = await Promise.all([
      dados(sb.from('confere_alertas').select('*').order('criado_em', { ascending: false }).limit(1000)),
      dados(sb.from('confere_processos').select('id,ref_cliente,ref_agil,status').eq('importador_id', IMP.id))
    ]);
    const P = new Map(procs.map(p => [p.id, p]));
    const abertos = als.filter(a => a.status === 'aberto'), resolvidos = als.filter(a => a.status !== 'aberto').slice(0, 50);
    const linha = a => {
      const p = P.get(a.processo_id) || {};
      const antes = a.antes || {}, depois = (a.depois || [])[0] || {};
      return `<tr><td><a href="#p-${a.processo_id}"><b>IP ${esc(p.ref_cliente || '?')}</b></a><div class="sm mut">${esc(p.ref_agil || '')}</div></td><td class="mono"><b>${esc(a.codigo_interno)}</b></td><td>${esc(ncmTexto(a.mensagem))}<div class="sm mut">Antes: produto ${esc(antes.produto || '—')} v${esc(antes.versao || '—')} · NCM ${U.fmtNcm(antes.ncm_catalogo)} → agora: ${depois.codigo ? `produto ${esc(depois.codigo)} v${esc(depois.versao)} · NCM ${U.fmtNcm(depois.ncm)}` : 'sem produto ativo'}</div></td><td>${dataHora(a.criado_em)}</td>
        <td>${a.status === 'aberto' ? `<div class="acts"><button class="bt2" data-nova="${a.processo_id}">Nova análise</button><button class="bt2" data-res="${a.id}">Resolver</button></div>` : `<span class="badge sev-ok">resolvido</span><div class="sm mut">${esc(nomeUsuario(a.resolvido_por))} · ${dataHora(a.resolvido_em)}${a.nota ? ' · ' + esc(a.nota) : ''}</div>`}</td></tr>`;
    };
    view().innerHTML = `<div class="top"><div><div class="eb">Monitoramento</div><h1 class="tt">Alertas de <span>catálogo</span></h1><div class="sub">Gerados quando uma nova versão do catálogo altera item já analisado em processo ainda não registrado.</div></div></div>
      <div class="banner al"><div><div class="t">O que revisar em cada alerta</div><div class="d">Numerário (NCM e alíquotas), relatório de itens, BL e CE Mercante (posições de NCM), planilha de diferimento de ICMS e rascunho da DUIMP. Depois, rode nova análise de pré-registro.</div></div></div>
      <div class="card"><h2>Em aberto (${abertos.length})</h2>${abertos.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Processo</th><th>Código interno</th><th>Mudança</th><th>Gerado em</th><th></th></tr></thead><tbody>${abertos.map(linha).join('')}</tbody></table></div>` : '<div class="empty">Nenhum alerta em aberto.</div>'}</div>
      ${resolvidos.length ? `<div class="card"><h2>Resolvidos recentemente</h2><table class="tb"><thead><tr><th>Processo</th><th>Código interno</th><th>Mudança</th><th>Gerado em</th><th>Status</th></tr></thead><tbody>${resolvidos.map(linha).join('')}</tbody></table></div>` : ''}`;
    view().onclick = e => {
      const n = e.target.closest('[data-nova]'); if (n) { location.hash = 'nova-' + n.dataset.nova; return; }
      const r = e.target.closest('[data-res]');
      if (r) modal({ titulo: 'Resolver alerta', corpo: `<label class="f">O que foi feito</label><textarea class="in" id="aNota" placeholder="Ex.: numerário reemitido, CE retificado, nova análise nº 4"></textarea>`, botoes: [{ txt: 'Cancelar' }, { txt: 'Marcar como resolvido', cls: 'bt ok', acao: async f => { await dados(sb.from('confere_alertas').update({ status: 'resolvido', nota: $('#aNota', f).value.trim() || null, resolvido_por: EU.email, resolvido_em: new Date().toISOString() }).eq('id', r.dataset.res)); toast('Alerta resolvido.'); contadores(); rota(); } }] });
    };
  }

  /* ---------------- catálogo ---------------- */
  async function vCatalogo() {
    await carregarCatalogo(true);
    await carregarFabricantes(true);
    const versoes = await dados(sb.from('confere_catalogo_versoes').select('id,arquivo_nome,gerado_em,total,ativos,desativados,resumo,carregado_por,carregado_em,storage_path').eq('importador_id', IMP.id).order('gerado_em', { ascending: false, nullsFirst: false }).order('carregado_em', { ascending: false }).limit(100));
    const saude = CAT ? K.saudeCatalogo(CAT) : null;
    view().innerHTML = `<div class="top"><div><div class="eb">Base</div><h1 class="tt">Catálogo de produtos <span>Eletra</span></h1><div class="sub">Cada carga do JSON exportado do Portal Único vira uma versão. Nada é sobrescrito: o sistema compara com a versão anterior e gera alertas para processos em aberto.</div></div></div>
      <div class="card"><h2>Versão vigente</h2>${CAT ? `<dl class="kv"><dt>Arquivo</dt><dd>${esc(CAT.meta.arquivo)}</dd><dt>Gerado em</dt><dd>${dataHora(CAT.meta.geradoEm)}</dd><dt>Carregado</dt><dd>${dataHora(CAT.meta.carregadoEm)} por ${esc(nomeUsuario(CAT.meta.carregadoPor))}</dd><dt>Produtos</dt><dd>${CAT.meta.total} (${CAT.meta.ativos} ativos, ${CAT.meta.desativados} desativados)</dd></dl>
        <div class="acts" style="margin-top:12px"><button class="bt2" id="bMult">${saude.multiplos.length} códigos internos com mais de um produto ativo</button><button class="bt2" id="bPh">${saude.placeholders.length} produtos ativos com campos genéricos na descrição</button></div>` : '<div class="empty">Nenhum catálogo carregado ainda. Envie o JSON abaixo.</div>'}</div>
      <div class="card"><h2>Atualizar catálogo</h2><p class="cs">Exporte o catálogo no Portal Único (JSON) e arraste aqui. Antes de salvar, você vê o que mudou.</p>
      <div class="drop" id="cDrop"><h3>JSON do catálogo</h3><div class="hint">Arquivo CATALOGO_PRODUTOS_&lt;CNPJ&gt;_&lt;data&gt;.json</div><div><label class="bt2" style="cursor:pointer">Escolher arquivo<input type="file" hidden id="cIn" accept=".json"></label></div><div id="cPrev"></div></div></div>
      <div class="card"><h2>Fabricantes do catálogo</h2><p class="cs">Exportações do Portal Único: Catálogo de Operadores Estrangeiros e vínculos fabricante x produto (JSON, CSV ou planilha). Pode enviar os dois arquivos juntos. Usado na Fase Extra · Descrições (invoice x catálogo).</p>
        ${FAB ? `<dl class="kv"><dt>Carregado</dt><dd>${dataHora(FAB.carregadoEm)} por ${esc(nomeUsuario(FAB.carregadoPor))}</dd><dt>Arquivos</dt><dd>${esc((FAB.arquivos || []).join(', '))}</dd><dt>Conteúdo</dt><dd>${FAB.vinculos.length} vínculos · ${FAB.operadores.length} operadores estrangeiros${CAT ? ` · ${(() => { const ativos = CAT.produtos.filter(K.ehAtivo); const com = ativos.filter(p => (C.fabricantes.fabricantesDoProduto(FAB, p.codigo) || []).length).length; return `${com} de ${ativos.length} produtos ativos com fabricante vinculado`; })()}` : ''}</dd></dl>` : '<p class="sm" style="color:var(--err);font-weight:700">Nenhum arquivo de fabricantes carregado.</p>'}
        <div class="drop" id="fDrop" style="margin-top:10px"><h3>Arquivos de fabricantes</h3><div class="hint">Operadores estrangeiros e/ou vínculos com os produtos</div><div id="fRes"></div><div><label class="bt2" style="cursor:pointer">Escolher arquivos<input type="file" hidden id="fIn" multiple accept=".json,.csv,.xlsx,.xls"></label></div></div></div>
      <div class="card"><h2>Consultar código interno</h2><div class="acts"><input class="in" id="cQ" placeholder="Ex.: MLT72R12023" style="max-width:300px"><button class="bt2" id="cB">Consultar</button></div><div id="cRes" style="margin-top:12px"></div></div>
      <div class="card"><h2>Versões carregadas</h2>${versoes.length ? `<table class="tb"><thead><tr><th>Gerado em</th><th>Arquivo</th><th>Carregado</th><th class="num">Ativos / total</th><th>Mudanças</th><th>Alertas</th></tr></thead><tbody>${versoes.map(v => `<tr><td>${dataHora(v.gerado_em)}</td><td>${esc(v.arquivo_nome)}</td><td>${dataHora(v.carregado_em)}<div class="sm mut">${esc(nomeUsuario(v.carregado_por))}</div></td><td class="num">${v.ativos} / ${v.total}</td><td>${v.resumo && v.resumo.anterior ? `${v.resumo.alterados || 0} alterados · ${v.resumo.novos || 0} novos · ${v.resumo.removidos || 0} removidos` : '<span class="mut">primeira versão</span>'}</td><td>${v.resumo && v.resumo.alertas ? `<span class="badge sev-alerta">${v.resumo.alertas}</span>` : '<span class="mut">—</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nenhuma versão.</div>'}</div>`;
    if (CAT) {
      $('#bMult').onclick = () => modal({ titulo: 'Códigos internos com mais de um produto ativo', largo: true, corpo: `<p class="sm mut">A DUIMP pode puxar o produto errado. Mantenha um único produto ativo por código interno.</p><table class="tb"><thead><tr><th>Código interno</th><th>Produtos ativos</th></tr></thead><tbody>${saude.multiplos.map(m => `<tr><td class="mono">${esc(m.codigoInterno)}</td><td>${m.produtos.map(p => `${esc(p.codigo)} v${esc(p.versao)} · ${U.fmtNcm(p.ncm)}`).join('<br>')}</td></tr>`).join('')}</tbody></table>`, botoes: [{ txt: 'Fechar' }] });
      $('#bPh').onclick = () => modal({ titulo: 'Descrições com campos genéricos', largo: true, corpo: `<p class="sm mut">Ex.: XXXX, MMMM. Os valores reais precisam constar na DUIMP.</p><table class="tb"><thead><tr><th>Produto</th><th>Código interno</th><th>Campos</th></tr></thead><tbody>${saude.placeholders.map(m => `<tr><td>${esc(m.codigo)}</td><td class="mono">${esc(m.codigosInterno.join(', '))}</td><td>${esc(m.campos.join(', '))}</td></tr>`).join('')}</tbody></table>`, botoes: [{ txt: 'Fechar' }] });
    }
    const lerArqFab = async f => {
      const buf = await f.arrayBuffer();
      let conteudo;
      if (/\.json$/i.test(f.name)) conteudo = JSON.parse(U.decodificar(buf));
      else { const abas = C.lerPastaTrabalho(XLSX, buf); conteudo = (abas[0] && abas[0].linhas) || []; }
      return C.fabricantes.lerFabricantes(conteudo, f.name);
    };
    const receberFab = async files => {
      const res = $('#fRes');
      try {
        const lidos = [];
        for (const f of files) { res.textContent = 'Lendo ' + f.name + '…'; lidos.push(await lerArqFab(f)); }
        const avisos = lidos.flatMap(l => l.avisos);
        const novo = C.fabricantes.juntarFabricantes(lidos.filter(l => l.operadores.length || l.vinculos.length));
        // vínculos sem nome só valem se houver operadores (novos ou já carregados) para dar o nome
        if (!novo.operadores.length && FAB && FAB.operadores.length && novo.vinculos.some(v => !v.nome)) { novo.operadores = FAB.operadores; novo.arquivos.push('(operadores da carga anterior)'); }
        if (!novo.vinculos.length && FAB && FAB.vinculos.length && novo.operadores.length) { novo.vinculos = FAB.vinculos; novo.arquivos.push('(vínculos da carga anterior)'); }
        const semNome = novo.vinculos.filter(v => !v.nome && !novo.operadores.some(o => String(o.codigo) === String(v.operador))).length;
        const cobre = CAT ? (() => { const ativos = CAT.produtos.filter(K.ehAtivo); const t = { arquivos: [], operadores: novo.operadores, vinculos: novo.vinculos }; return `${ativos.filter(p => (C.fabricantes.fabricantesDoProduto(t, p.codigo) || []).length).length} de ${ativos.length} produtos ativos do catálogo ficam com fabricante vinculado.`; })() : '';
        res.innerHTML = `<div class="file">${lidos.map(l => `${esc(l.arquivo)}: ${l.vinculos.length} vínculo(s), ${l.operadores.length} operador(es)`).join('<br>')}${avisos.map(a => `<div class="warn">${esc(a)}</div>`).join('')}${semNome ? `<div class="warn">${semNome} vínculo(s) sem nome do fabricante: envie também a exportação de operadores estrangeiros.</div>` : ''}<div class="sm" style="margin-top:6px">${esc(cobre)}</div>${novo.vinculos.length || novo.operadores.length ? '<div class="acts" style="margin-top:8px"><button class="bt" id="fSalvar">Salvar fabricantes</button></div>' : ''}</div>`;
        const bs = $('#fSalvar');
        if (bs) bs.onclick = async () => {
          bs.disabled = true;
          try {
            await dados(sb.from('confere_fabricantes').insert({ importador_id: IMP.id, arquivos: novo.arquivos, operadores: novo.operadores, vinculos: novo.vinculos, resumo: { operadores: novo.operadores.length, vinculos: novo.vinculos.length } }));
            await carregarFabricantes(true);
            toast('Fabricantes salvos.');
            vCatalogo();
          } catch (e) { bs.disabled = false; toast('Não foi possível salvar: ' + erroMsg(e), true); }
        };
      } catch (e) { res.innerHTML = `<div class="file err">${esc(erroMsg(e))}</div>`; }
    };
    $('#fIn').onchange = e => { if (e.target.files.length) receberFab([...e.target.files]); };
    $('#fDrop').addEventListener('dragover', e => { e.preventDefault(); });
    $('#fDrop').addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) receberFab([...e.dataTransfer.files]); });
    const consultar = async () => {
      const q = $('#cQ').value.trim();
      if (!q) return;
      const atual = CAT ? K.consultarCatalogo(CAT, q) : null;
      const hist = await dados(sb.from('confere_catalogo_produtos').select('versao_id,codigo,situacao,ncm,versao,descricao').ilike('codigo_interno', q).limit(200));
      const V = new Map(versoes.map(v => [v.id, v]));
      $('#cRes').innerHTML = `${atual ? `<p><b>Situação na versão vigente:</b> ${{ ativo: 'ativo', multiplos: 'mais de um produto ativo', desativado: 'só desativado', nao_encontrado: 'não cadastrado' }[atual.status]}</p>${[...atual.ativos, ...atual.inativos].map(p => `<div class="oc ${K.ehAtivo(p) ? '' : 'tratada'}"><div class="h"><b>Produto ${esc(p.codigo)} v${esc(p.versao)}</b><span class="badge ${K.ehAtivo(p) ? 'sev-ok' : 'sev-info'}">${esc(p.situacao)}</span><span>NCM ${U.fmtNcm(p.ncm)}</span></div><div class="m sm">${esc(p.descricao)}</div></div>`).join('')}` : ''}
        ${hist.length ? `<div class="sm b" style="margin-top:10px">Nas versões carregadas</div><table class="tb"><thead><tr><th>Versão do catálogo</th><th>Produto</th><th>Situação</th><th>NCM</th></tr></thead><tbody>${hist.sort((a, b) => String((V.get(b.versao_id) || {}).gerado_em).localeCompare(String((V.get(a.versao_id) || {}).gerado_em))).map(h => `<tr><td>${dataHora((V.get(h.versao_id) || {}).gerado_em)}</td><td>${esc(h.codigo)} v${esc(h.versao)}</td><td>${esc(h.situacao)}</td><td>${U.fmtNcm(h.ncm)}</td></tr>`).join('')}</tbody></table>` : ''}`;
    };
    $('#cB').onclick = consultar;
    $('#cQ').onkeydown = e => { if (e.key === 'Enter') consultar(); };
    const receber = async file => {
      const box = $('#cPrev');
      try {
        box.innerHTML = '<div class="prog">Lendo o catálogo…</div>';
        const buf = await file.arrayBuffer();
        const hash = await hashArquivo(buf);
        const json = JSON.parse(U.decodificar(buf));
        const novo = K.lerCatalogo(json, file.name);
        if (novo.meta.cnpjRaiz && novo.meta.cnpjRaiz !== String(IMP.cnpj).slice(0, 8)) throw new Error(`Este catálogo é do CNPJ raiz ${novo.meta.cnpjRaiz}, não da Eletra.`);
        const ja = await dados(sb.from('confere_catalogo_versoes').select('id,carregado_em').eq('importador_id', IMP.id).eq('arquivo_hash', hash));
        if (ja.length) { box.innerHTML = `<div class="warn">Este mesmo arquivo já foi carregado em ${dataHora(ja[0].carregado_em)}.</div>`; return; }
        const dif = K.diffCatalogos(CAT || null, novo);
        const lista = (t, l, f) => l.length ? `<div class="sm b" style="margin-top:8px">${t} (${l.length})</div><div class="sm">${l.slice(0, 40).map(f).join('<br>')}${l.length > 40 ? '<br>…' : ''}</div>` : '';
        const curto = x => x ? `${x.codigo} v${x.versao} · ${U.fmtNcm(x.ncm)}` : '—';
        box.innerHTML = `<div class="file"><b>${esc(file.name)}</b> · gerado em ${dataHora(novo.meta.geradoEm)} · ${novo.meta.total} produtos (${novo.meta.ativos} ativos)
          ${CAT ? `<div style="margin-top:6px">Comparado à versão vigente: <b>${dif.alterados.length}</b> alterados, <b>${dif.novos.length}</b> novos, <b>${dif.removidos.length}</b> removidos.</div>
          ${lista('Alterados', dif.alterados, a => `<span class="mono">${esc(a.codigoInterno)}</span>: ${esc(a.antes.map(curto).join(', ') || '—')} → ${esc(a.depois.map(curto).join(', ') || 'sem ativo')} <span class="mut">(${esc(a.mudancas.join(', '))})</span>`)}
          ${lista('Novos', dif.novos, a => `<span class="mono">${esc(a.codigoInterno)}</span>: ${esc(a.depois.map(curto).join(', ') || 'sem ativo')}`)}
          ${lista('Removidos', dif.removidos, a => `<span class="mono">${esc(a.codigoInterno)}</span>`)}` : '<div style="margin-top:6px">Primeira versão do catálogo no sistema.</div>'}
          <div class="acts" style="margin-top:12px"><button class="bt" id="cSalvar">Salvar nova versão</button><span class="prog" id="cProg"></span></div></div>`;
        $('#cSalvar').onclick = async () => {
          const bt = $('#cSalvar'), pg = $('#cProg');
          bt.disabled = true;
          try {
            pg.textContent = 'Criando a versão…';
            const [v] = await dados(sb.from('confere_catalogo_versoes').insert({ importador_id: IMP.id, arquivo_nome: file.name, arquivo_hash: hash, gerado_em: novo.meta.geradoEm, total: novo.meta.total, ativos: novo.meta.ativos, desativados: novo.meta.desativados }).select('id'));
            const linhas = [];
            const vistos = new Set();
            novo.produtos.forEach(p => (p.codigosInterno.length ? p.codigosInterno : [SEM_CI]).forEach(ci => {
              const k = p.codigo + '|' + ci;
              if (vistos.has(k)) return;
              vistos.add(k);
              linhas.push({ versao_id: v.id, codigo: p.codigo, codigo_interno: ci, seq: p.seq, situacao: p.situacao, ativo: K.ehAtivo(p), ncm: p.ncm, versao: p.versao, denominacao: p.denominacao, descricao: p.descricao, atributos: p.atributos, inicio_vigencia: p.inicioVigencia, fim_vigencia: p.fimVigencia, assinatura: p.assinatura });
            }));
            for (let k = 0; k < linhas.length; k += 400) { pg.textContent = `Gravando produtos ${Math.min(k + 400, linhas.length)}/${linhas.length}…`; await dados(sb.from('confere_catalogo_produtos').insert(linhas.slice(k, k + 400))); }
            pg.textContent = 'Guardando o arquivo original…';
            const caminho = `catalogos/${v.id}.json`;
            const up = await sb.storage.from('confere').upload(caminho, new Blob([buf], { type: 'application/json' }), { upsert: true });
            if (!up.error) await dados(sb.from('confere_catalogo_versoes').update({ storage_path: caminho }).eq('id', v.id));
            pg.textContent = 'Comparando com a versão anterior e gerando alertas…';
            const res = await dados(sb.rpc('confere_processar_catalogo', { p_versao: v.id }));
            CAT = null;
            toast(`Catálogo salvo. ${res.alterados || 0} alterações; ${res.alertas || 0} alerta(s) gerado(s) para processos em aberto.`);
            contadores();
            vCatalogo();
          } catch (e) { pg.textContent = ''; toast('Falha ao salvar o catálogo: ' + erroMsg(e), true); bt.disabled = false; }
        };
      } catch (e) { box.innerHTML = `<div class="err">${esc(erroMsg(e))}</div>`; }
    };
    $('#cIn').onchange = e => { if (e.target.files[0]) receber(e.target.files[0]); };
    const dz = $('#cDrop');
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('on'); };
    dz.ondragleave = () => dz.classList.remove('on');
    dz.ondrop = e => { e.preventDefault(); dz.classList.remove('on'); if (e.dataTransfer.files[0]) receber(e.dataTransfer.files[0]); };
  }

  /* ---------------- histórico ---------------- */
  async function vHistorico() {
    const [anals, procs] = await Promise.all([
      dados(sb.from('confere_analises').select('id,processo_id,numero,fase,resumo,decisao,analista_nome,analista_email,criado_em,pdf_path').order('criado_em', { ascending: false }).limit(2000)),
      dados(sb.from('confere_processos').select('id,ref_cliente,ref_agil').eq('importador_id', IMP.id))
    ]);
    const P = new Map(procs.map(p => [p.id, p]));
    const analistas = [...new Set(anals.map(a => a.analista_nome))].sort();
    view().innerHTML = `<div class="top"><div><div class="eb">Base</div><h1 class="tt">Histórico de <span>análises</span></h1><div class="sub">Todas as análises, com o perfil de quem realizou, o resultado e a decisão.</div></div></div>
      <div class="card"><div class="acts" style="margin-bottom:12px"><select class="in" id="hAn" style="max-width:220px"><option value="">Todos os analistas</option>${analistas.map(n => `<option>${esc(n)}</option>`).join('')}</select><select class="in" id="hFa" style="max-width:200px"><option value="">Todas as fases</option>${Object.entries(FASES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input class="in" id="hMes" type="month" style="max-width:180px"></div>
      <div class="tbw"><table class="tb"><thead><tr><th>Data</th><th>Processo</th><th>Fase</th><th>Nº</th><th>Analista</th><th>Resultado</th><th>Decisão</th><th>PDF</th></tr></thead><tbody id="hT"></tbody></table></div></div>`;
    const desenhar = () => {
      const an = $('#hAn').value, fa = $('#hFa').value, mes = $('#hMes').value;
      const l = anals.filter(a => (!an || a.analista_nome === an) && (!fa || a.fase === fa) && (!mes || a.criado_em.slice(0, 7) === mes));
      $('#hT').innerHTML = l.map(a => { const p = P.get(a.processo_id) || {}; return `<tr class="cl" data-a="${a.id}"><td>${dataHora(a.criado_em)}</td><td><b>IP ${esc(p.ref_cliente || '?')}</b><div class="sm mut">${esc(p.ref_agil || '')}</div></td><td>${FASES[a.fase]}</td><td>${a.numero}</td><td>${esc(a.analista_nome)}<div class="sm mut">${esc(a.analista_email)}</div></td><td>${chipsResumo(a.resumo)}</td><td>${a.decisao ? (a.decisao === 'seguir' ? '<span class="badge sev-ok">Seguir</span>' : '<span class="badge sev-bloqueante">Não seguir</span>') : '<span class="mut sm">pendente</span>'}</td><td>${a.pdf_path ? '<span class="badge sev-info">emitido</span>' : '<span class="mut sm">—</span>'}</td></tr>`; }).join('') || '<tr><td colspan="8"><div class="empty">Nenhuma análise.</div></td></tr>';
    };
    ['#hAn', '#hFa', '#hMes'].forEach(s => $(s).onchange = desenhar);
    $('#hT').onclick = e => { const tr = e.target.closest('tr[data-a]'); if (tr) location.hash = 'a-' + tr.dataset.a; };
    desenhar();
  }

  /* ---------------- biblioteca de leitura (master) ---------------- */
  // Documentos reais com os valores certos (conferidos por um master). A cada versão nova do leitor o Confere relê
  // todos e compara; também recebe as leituras com falha guardadas na conferência da leitura.
  const B_ = () => C.biblioteca;
  const SIT_BIB = { ok: ['sev-ok', 'Igual ao conferido'], corrigido: ['sev-ok', 'Passou a sair certo'], piorou: ['sev-bloqueante', 'Piorou'], melhorou: ['sev-alerta', 'Melhorou, ainda diferente'], diferente: ['sev-alerta', 'Diferente do conferido'], erro: ['sev-bloqueante', 'Erro ao reler'], sem_teste: ['sev-info', 'Não testado'] };
  const ORIGEM_LEITURA = { pdf: 'PDF com texto', ocr: 'escaneado (OCR)', ia: 'escaneado (IA)', planilha: 'planilha' };
  const SIT_FALHA = { aberta: ['sev-alerta', 'Em aberto'], na_biblioteca: ['sev-ok', 'Na biblioteca'], descartada: ['sev-info', 'Descartada'] };
  let RELENDO = null;
  const mimeDe = nome => /\.pdf$/i.test(nome) ? 'application/pdf' : /\.png$/i.test(nome) ? 'image/png' : /\.jpe?g$/i.test(nome) ? 'image/jpeg' : /\.csv$/i.test(nome) ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  async function arquivoDoStorage(caminho, nome) {
    const { data, error } = await sb.storage.from('confere').download(caminho);
    if (error) throw error;
    return new File([data], nome, { type: mimeDe(nome) });
  }
  const slotDoTipo = t => t === 'packing' ? 'packing' : 'invoice';
  const sitBib = b => B_().situacao(b.ultimo_teste, b.teste_anterior);
  async function relerUm(b) {
    try {
      const file = await arquivoDoStorage(b.storage_path, b.arquivo_nome);
      const x = await lerArquivo(file, () => {}, slotDoTipo(b.tipo), { semIA: true });
      if (x.tipo === 'erro') throw new Error(x.erro);
      const r = B_().comparar(b.esperado, B_().resumo(x));
      if (x.leitura && x.leitura.origem !== 'pdf') r.aviso = 'o arquivo foi lido como escaneado';
      return r;
    } catch (e) { return { erro: erroMsg(e), total: null }; }
  }
  // relê os documentos com o leitor desta versão e grava o resultado; a versão anterior fica para comparar (piorou ou melhorou)
  async function relerBiblioteca(lista, progresso) {
    if (RELENDO) return RELENDO;
    RELENDO = (async () => {
      const out = [];
      for (const [k, b] of lista.entries()) {
        if (progresso) progresso(`Relendo ${k + 1} de ${lista.length}: ${b.arquivo_nome}`);
        const r = Object.assign(await relerUm(b), { versao: VERSAO_LEITOR, em: new Date().toISOString() });
        const novaVersao = !!b.ultimo_teste_versao && b.ultimo_teste_versao !== VERSAO_LEITOR;
        const upd = { ultimo_teste: r, ultimo_teste_em: r.em, ultimo_teste_versao: VERSAO_LEITOR };
        if (novaVersao) upd.teste_anterior = b.ultimo_teste;
        const { error } = await sb.from('confere_biblioteca').update(upd).eq('id', b.id);
        if (error) console.warn('biblioteca', error);
        Object.assign(b, upd);
        out.push({ b, r, sit: sitBib(b) });
      }
      return out;
    })();
    try { return await RELENDO; } finally { RELENDO = null; }
  }
  // ao entrar (master): se o leitor mudou desde o último teste, relê a biblioteca sozinho e avisa
  async function verificarBiblioteca() {
    if (!EU || EU.papel !== 'master') return;
    try {
      const l = await dados(sb.from('confere_biblioteca').select('*').eq('ativo', true));
      const pend = l.filter(b => b.ultimo_teste_versao !== VERSAO_LEITOR);
      if (!pend.length) return;
      const res = await relerBiblioteca(pend);
      const ruins = res.filter(r => r.sit === 'piorou' || r.sit === 'erro'), certos = res.filter(r => r.sit === 'corrigido');
      if (ruins.length) toast(`Leitor atualizado: ${ruins.length} documento(s) da biblioteca de leitura passaram a sair diferente do conferido. Veja em Biblioteca de leitura.`, true);
      else toast(`Leitor atualizado: ${res.length} documento(s) da biblioteca relidos, nenhum piorou${certos.length ? ` e ${certos.length} passaram a sair certos` : ''}.`);
      contadores();
      if (location.hash === '#biblioteca') rota();
    } catch (e) { console.warn('biblioteca', e); }
  }
  // põe um arquivo na biblioteca: relê com o leitor atual e o master confirma os valores certos
  async function porNaBiblioteca(fonte, depois) {
    const m = modal({ titulo: 'Biblioteca de leitura · ' + fonte.arquivo_nome, corpo: '<p class="sm" id="bbPr">Baixando o arquivo…</p>', botoes: [] });
    const pr = t => { const e = $('#bbPr', m.el); if (e) e.textContent = t; };
    try {
      const file = await arquivoDoStorage(fonte.storage_path, fonte.arquivo_nome);
      const x = await lerArquivo(file, pr, fonte.tipo === 'packing' ? 'packing' : 'invoice', { semIA: true });
      m.fechar();
      if (x.tipo === 'erro' || !(x.invoice || x.packing)) throw new Error('Não reconheci invoice nem packing list neste arquivo.');
      if (x.leitura && x.leitura.origem !== 'pdf') throw new Error('Documento escaneado não entra na biblioteca: a leitura dele depende do reconhecimento da imagem e não serve de referência fixa para testar o leitor.');
      if (!x.leitura) x.leitura = { origem: 'planilha' };
      const lidoHoje = JSON.parse(JSON.stringify(B_().resumo(x)));
      const [ja] = await dados(sb.from('confere_biblioteca').select('id').eq('importador_id', IMP.id).eq('arquivo_hash', x.hash));
      if (ja) throw new Error('Este arquivo já está na biblioteca de leitura.');
      const gravar = async esperado => {
        if (!B_().tipoDe(esperado)) throw new Error('Nada a guardar: a conferência não tem invoice nem packing list.');
        const caminho = await guardarArquivo('biblioteca', x);
        const teste = Object.assign(B_().comparar(esperado, lidoHoje), { versao: VERSAO_LEITOR, em: new Date().toISOString() });
        const f = fonte.falha;
        const nota = !f ? null : f.relato ? 'Reportado: ' + f.relato : f.pontos >= LIMITE_PONTOS_FALHA ? `Leitura com ${f.pontos} pontos para conferir` : `Leitura com ${(f.correcoes || []).length} correção(ões) do analista`;
        const [b] = await dados(sb.from('confere_biblioteca').insert({ importador_id: IMP.id, arquivo_nome: x.nome, storage_path: caminho, arquivo_hash: x.hash, tamanho: x.file.size, tipo: B_().tipoDe(esperado), origem: x.leitura.origem === 'planilha' ? 'planilha' : 'pdf', esperado, nota, processo_ref: fonte.processo_ref || (f && f.processo_ref) || null, ultimo_teste: teste, ultimo_teste_em: teste.em, ultimo_teste_versao: VERSAO_LEITOR }).select('id'));
        await dados(sb.from('confere_falhas_leitura').update({ situacao: 'na_biblioteca', biblioteca_id: b.id, tratado_por: EU.email, tratado_em: new Date().toISOString() }).eq('arquivo_hash', x.hash).eq('situacao', 'aberta'));
        toast(teste.total ? `Documento guardado na biblioteca. O leitor de hoje ainda erra ${teste.total} valor(es) dele: fica marcado para corrigir.` : 'Documento guardado na biblioteca. O leitor de hoje já lê tudo certo.');
        contadores();
        if (depois) depois();
      };
      const conferir = () => telaConferencia(slotDoTipo(fonte.tipo), x, () => gravar(B_().resumo(x)).catch(e => toast(erroMsg(e), true)), { biblioteca: true, aviso: '<b>Biblioteca de leitura.</b> Confira com o original e corrija o que estiver diferente. Os valores que você confirmar aqui viram a referência fixa: a cada versão nova do leitor, o Confere relê este arquivo e compara com eles.' });
      const f = fonte.falha;
      if (f && f.conferido && B_().tipoDe(f.conferido)) {
        const c = B_().comparar(f.conferido, lidoHoje);
        modal({
          titulo: 'Valores conferidos pelo analista', largo: true,
          corpo: `<p>${esc(nomeUsuario(f.criado_por))} conferiu este arquivo em ${dataHora(f.criado_em)}${f.correcoes && f.correcoes.length ? `, com ${f.correcoes.length} correção(ões)` : ''}.</p><p>${c.total ? `A leitura de hoje difere em <b>${c.total}</b> valor(es) do que foi conferido:` : 'A leitura de hoje já sai igual ao que foi conferido.'}</p>${c.total ? `<ul class="difl">${c.difs.slice(0, 15).map(d => `<li>${esc(B_().descrever(d))}</li>`).join('')}${c.total > 15 ? `<li class="mut">e mais ${c.total - 15}</li>` : ''}</ul>` : ''}<p class="sm mut">Use os valores do analista se a conferência dele foi feita com cuidado. Na dúvida, confira de novo com o original.</p>`,
          botoes: [{ txt: 'Cancelar' }, { txt: 'Conferir de novo', cls: 'bt2', acao: () => { conferir(); } }, { txt: 'Usar os valores do analista', cls: 'bt', acao: () => gravar(f.conferido) }]
        });
      } else conferir();
    } catch (e) { m.fechar(); toast(erroMsg(e), true); }
  }
  async function baixarPacote(bib, pr) {
    const ativos = bib.filter(b => b.ativo), documentos = [];
    const base64 = blob => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => erro(r.error); r.readAsDataURL(blob); });
    for (const [k, b] of ativos.entries()) {
      pr(`Baixando ${k + 1} de ${ativos.length}: ${b.arquivo_nome}`);
      const { data, error } = await sb.storage.from('confere').download(b.storage_path);
      if (error) throw error;
      documentos.push({ id: b.id, arquivo_nome: b.arquivo_nome, tipo: b.tipo, origem: b.origem, nota: b.nota, processo_ref: b.processo_ref, esperado: b.esperado, ultimo_teste: b.ultimo_teste, ultimo_teste_versao: b.ultimo_teste_versao, conteudo: await base64(data) });
    }
    baixar(new Blob([JSON.stringify({ formato: 'confere-biblioteca-1', gerado_em: new Date().toISOString(), versao_leitor: VERSAO_LEITOR, documentos })], { type: 'application/json' }), `biblioteca-leitura-${new Date().toISOString().slice(0, 10)}.json`);
  }
  function verFalha(f) {
    const ct = f.correcoes || [], pt = f.pontos_lista || [];
    modal({
      titulo: 'Leitura com falha · ' + f.arquivo_nome, largo: true,
      corpo: `<dl class="kv"><dt>Processo</dt><dd>${esc(f.processo_ref ? 'IP ' + f.processo_ref : '—')}${f.fase ? ' · ' + esc(FASE_TITULO[f.fase] || f.fase) : ''}</dd><dt>Leitura</dt><dd>${esc(ORIGEM_LEITURA[f.origem] || f.origem || '—')} · versão do leitor ${esc(f.versao_leitor || '—')}</dd><dt>Registro</dt><dd>${f.motivo === 'reportado' ? 'reportado' : 'automático'} por ${esc(nomeUsuario(f.criado_por))} em ${dataHora(f.criado_em)}</dd></dl>
        ${f.relato ? `<p><b>Relato:</b> ${esc(f.relato)}</p>` : ''}
        <h3 style="margin:14px 0 4px">Pontos da conferência (${f.pontos})</h3>${pt.length ? `<ul class="difl">${pt.map(x => `<li>${esc(B_().NOME_DOC[x.documento] || x.documento)}: ${esc(x.ponto)}</li>`).join('')}${f.pontos > pt.length ? `<li class="mut">e mais ${f.pontos - pt.length}</li>` : ''}</ul>` : '<p class="sm mut">Nenhum.</p>'}
        <h3 style="margin:14px 0 4px">Correções do analista (${ct.length})</h3>${ct.length ? `<ul class="difl">${ct.slice(0, 120).map(c => `<li>${esc(B_().NOME_DOC[c.documento] || c.documento)}${c.item != null ? ', item ' + esc(c.item) : ''}, ${esc(B_().NOME[c.campo.replace(/^(cab|totais)\./, '')] || c.campo)}: ${esc(c.antes == null ? '(vazio)' : c.antes)} → ${esc(c.depois == null ? '(vazio)' : c.depois)}</li>`).join('')}</ul>` : `<p class="sm mut">${f.conferido ? 'Nenhuma: os pontos foram marcados como "o documento está assim".' : 'A conferência não foi concluída.'}</p>`}
        ${f.nota ? `<p class="sm"><b>Nota:</b> ${esc(f.nota)}</p>` : ''}`,
      botoes: [{ txt: 'Fechar' }]
    });
  }
  function verDiferencas(b) {
    const r = b.ultimo_teste, a = b.teste_anterior;
    modal({
      titulo: 'Último teste · ' + b.arquivo_nome, largo: true,
      corpo: `<p>${esc(B_().resumoTeste(r))}${r && r.versao ? ` <span class="sm mut">(leitor ${esc(r.versao)}, ${dataHora(r.em)})</span>` : ''}</p>${a ? `<p class="sm mut">Versão anterior do leitor (${esc(a.versao || '—')}): ${esc(B_().resumoTeste(a))}</p>` : ''}
        ${r && r.itens ? `<p class="sm">${Object.entries(r.itens).map(([t, n]) => `${esc(B_().NOME_DOC[t])}: ${n.esperado} itens conferidos, ${n.lido} lidos`).join(' · ')}</p>` : ''}
        ${r && r.difs && r.difs.length ? `<ul class="difl">${r.difs.map(d => `<li>${esc(B_().descrever(d))}</li>`).join('')}${r.total > r.difs.length ? `<li class="mut">e mais ${r.total - r.difs.length}</li>` : ''}</ul>` : ''}
        ${r && r.aviso ? `<p class="sm" style="color:var(--err)">Atenção: ${esc(r.aviso)}.</p>` : ''}
        ${b.nota ? `<p class="sm"><b>Nota:</b> ${esc(b.nota)}</p>` : ''}`,
      botoes: [{ txt: 'Fechar' }]
    });
  }
  async function vBiblioteca() {
    if (!EU || EU.papel !== 'master') { view().innerHTML = '<div class="card empty">Esta tela é só para usuários master.</div>'; return; }
    const [fal, bib] = await Promise.all([
      dados(sb.from('confere_falhas_leitura').select('*').order('criado_em', { ascending: false }).limit(500)),
      dados(sb.from('confere_biblioteca').select('*').order('criado_em', { ascending: false }))
    ]);
    let filtro = 'aberta';
    const resultado = b => { const s = SIT_BIB[sitBib(b)] || SIT_BIB.sem_teste; return `<span class="badge ${s[0]}">${s[1]}</span><div class="sm mut">${esc(B_().resumoTeste(b.ultimo_teste))}</div>`; };
    const desenhar = () => {
      const fl = fal.filter(f => !filtro || f.situacao === filtro);
      const ruins = bib.filter(b => b.ativo && ['piorou', 'erro'].includes(sitBib(b))).length, desatualizados = bib.filter(b => b.ativo && b.ultimo_teste_versao !== VERSAO_LEITOR).length;
      view().innerHTML = `<div class="top"><div><div class="eb">Configuração</div><h1 class="tt">Biblioteca de leitura</h1><div class="sub">Arquivos que o leitor errou e documentos com os valores certos. A cada versão nova do leitor, o Confere relê a biblioteca e compara com o que foi conferido.</div></div><div class="acts"><span class="sm mut">Versão do leitor: <b>${esc(VERSAO_LEITOR)}</b></span></div></div>
        ${ruins ? `<div class="banner er"><div><div class="t">${ruins} documento(s) da biblioteca pioraram com o leitor atual</div><div class="d">A versão nova do leitor lê estes arquivos pior que a anterior. Peça a correção do leitor antes de seguir com documentos parecidos.</div></div></div>` : ''}
        <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Leituras com falha</h2><select class="in" id="bbFil" style="max-width:200px">${[['aberta', 'Em aberto'], ['na_biblioteca', 'Na biblioteca'], ['descartada', 'Descartadas'], ['', 'Todas']].map(([v, n]) => `<option value="${v}" ${filtro === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <p class="sm mut" style="margin:6px 0 12px">Guardadas quando a conferência da leitura abre com ${LIMITE_PONTOS_FALHA} pontos ou mais, quando o analista corrige item ou total de um PDF com texto, ou quando ele usa "Reportar erro de leitura".</p>
        ${fl.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Data</th><th>Processo</th><th>Arquivo</th><th>Leitura</th><th>Motivo</th><th>Situação</th><th></th></tr></thead><tbody>${fl.map(f => `<tr><td>${dataHora(f.criado_em)}<div class="sm mut">${esc(nomeUsuario(f.criado_por))}</div></td><td>${f.processo_ref ? 'IP ' + esc(f.processo_ref) : '—'}${f.fase ? `<div class="sm mut">${esc(FASE_TITULO[f.fase] || f.fase)}</div>` : ''}</td><td>${esc(f.arquivo_nome)}</td><td>${esc(ORIGEM_LEITURA[f.origem] || f.origem || '—')}<div class="sm mut">leitor ${esc(f.versao_leitor || '—')}</div></td><td>${f.motivo === 'reportado' ? `<b>Reportado:</b> ${esc(f.relato || '')}` : `${f.pontos} ponto(s) para conferir`}${(f.correcoes || []).length ? `<div class="sm mut">${f.correcoes.length} correção(ões) do analista</div>` : ''}</td><td><span class="badge ${SIT_FALHA[f.situacao][0]}">${SIT_FALHA[f.situacao][1]}</span>${f.nota && f.situacao === 'descartada' ? `<div class="sm mut">${esc(f.nota)}</div>` : ''}</td><td style="white-space:nowrap"><button class="bt3" data-fver="${f.id}">ver</button> <button class="bt3" data-doc="${esc(f.storage_path)}" data-nome="${esc(f.arquivo_nome)}">baixar</button>${f.situacao === 'aberta' ? `${['pdf', 'planilha'].includes(f.origem) ? ` <button class="bt3" data-fbib="${f.id}">pôr na biblioteca</button>` : ''} <button class="bt3" data-fdesc="${f.id}">descartar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${filtro === 'aberta' ? 'Nenhuma leitura com falha em aberto.' : 'Nada aqui.'}</div>`}</div>
        <div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Documentos da biblioteca</h2><div class="acts">${bib.some(b => b.ativo) ? `<button class="bt2" id="bbPac" title="Arquivo para testar o leitor antes de publicar uma mudança. Tem documentos do cliente: não compartilhe.">Baixar pacote para teste</button><button class="bt" id="bbRel">Reler todos agora</button>` : ''}</div></div>
        <p class="sm mut" style="margin:6px 0 12px">${desatualizados ? `${desatualizados} documento(s) ainda não foram relidos com esta versão do leitor. ` : ''}Para incluir: "pôr na biblioteca" numa leitura com falha acima, ou no documento dentro do processo (lista de documentos da fase). Só entram PDF com texto e planilha.</p>
        ${bib.length ? `<div class="tbw"><table class="tb"><thead><tr><th>Arquivo</th><th>Documento</th><th>Itens conferidos</th><th>Último teste</th><th>Resultado</th><th></th></tr></thead><tbody>${bib.map(b => `<tr class="${b.ativo ? '' : 'inativo'}"><td>${esc(b.arquivo_nome)}${b.processo_ref ? `<div class="sm mut">IP ${esc(b.processo_ref)}</div>` : ''}${b.nota ? `<div class="sm mut">${esc(b.nota)}</div>` : ''}</td><td>${esc(TIPOS[b.tipo] || b.tipo)}<div class="sm mut">${esc(ORIGEM_LEITURA[b.origem] || b.origem)}</div></td><td>${B_().DOCS.filter(t => b.esperado[t]).map(t => `${esc(B_().NOME_DOC[t])}: ${b.esperado[t].itens.length}`).join('<br>')}</td><td>${b.ultimo_teste_em ? dataHora(b.ultimo_teste_em) : '—'}<div class="sm mut">leitor ${esc(b.ultimo_teste_versao || '—')}</div></td><td>${b.ativo ? resultado(b) : '<span class="sm mut">desativado</span>'}</td><td style="white-space:nowrap"><button class="bt3" data-bver="${b.id}">ver</button> <button class="bt3" data-doc="${esc(b.storage_path)}" data-nome="${esc(b.arquivo_nome)}">baixar</button> <button class="bt3" data-batv="${b.id}">${b.ativo ? 'desativar' : 'reativar'}</button> <button class="bt3" data-bexc="${b.id}" style="color:var(--err)">excluir</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">A biblioteca ainda está vazia.</div>'}</div>`;
      $('#bbFil').onchange = e => { filtro = e.target.value; desenhar(); };
      const bRel = $('#bbRel');
      if (bRel) bRel.onclick = async () => {
        const m = modal({ titulo: 'Relendo a biblioteca', corpo: '<p class="sm" id="bbRp">Preparando…</p>', botoes: [] });
        try {
          const res = await relerBiblioteca(bib.filter(b => b.ativo), t => { const e = $('#bbRp', m.el); if (e) e.textContent = t; });
          m.fechar();
          const dif = res.filter(r => r.r.total || r.r.erro).length;
          toast(dif ? `Releitura concluída: ${dif} de ${res.length} documento(s) ainda saem diferentes do conferido.` : `Releitura concluída: os ${res.length} documento(s) saem iguais ao conferido.`, !!res.filter(r => ['piorou', 'erro'].includes(r.sit)).length);
          contadores(); desenhar();
        } catch (e) { m.fechar(); toast(erroMsg(e), true); }
      };
      const bPac = $('#bbPac');
      if (bPac) bPac.onclick = async () => {
        const m = modal({ titulo: 'Pacote para teste', corpo: '<p class="sm" id="bbPp">Preparando…</p>', botoes: [] });
        try { await baixarPacote(bib, t => { const e = $('#bbPp', m.el); if (e) e.textContent = t; }); m.fechar(); toast('Pacote baixado. Ele tem documentos do cliente: guarde só no computador da Ágil.'); } catch (e) { m.fechar(); toast(erroMsg(e), true); }
      };
    };
    view().onclick = e => {
      const d = e.target.closest('[data-doc]'); if (d) return baixarArquivo(d.dataset.doc, d.dataset.nome);
      const fv = e.target.closest('[data-fver]'); if (fv) return verFalha(fal.find(f => f.id === fv.dataset.fver));
      const bv = e.target.closest('[data-bver]'); if (bv) return verDiferencas(bib.find(b => b.id === bv.dataset.bver));
      const fb = e.target.closest('[data-fbib]');
      if (fb) { const f = fal.find(x => x.id === fb.dataset.fbib); const tipo = f.conferido ? B_().tipoDe(f.conferido) : null; return porNaBiblioteca({ arquivo_nome: f.arquivo_nome, storage_path: f.storage_path, tipo: tipo === 'packing' ? 'packing' : 'invoice', processo_ref: f.processo_ref, falha: f }, () => rota()); }
      const fd = e.target.closest('[data-fdesc]');
      if (fd) return modal({ titulo: 'Descartar leitura com falha', corpo: `<p class="sm">Use quando não era erro do leitor (por exemplo, o próprio documento tem as contas erradas). O registro e o arquivo continuam guardados.</p><label class="f">Motivo</label><textarea class="in" id="fdN" placeholder="Ex.: a invoice veio com os totais errados; o exportador reenviou"></textarea>`, botoes: [{ txt: 'Cancelar' }, { txt: 'Descartar', cls: 'bt', acao: async f => { const n = $('#fdN', f).value.trim(); await dados(sb.from('confere_falhas_leitura').update({ situacao: 'descartada', nota: n || null, tratado_por: EU.email, tratado_em: new Date().toISOString() }).eq('id', fd.dataset.fdesc)); Object.assign(fal.find(x => x.id === fd.dataset.fdesc), { situacao: 'descartada', nota: n || null }); toast('Leitura descartada.'); contadores(); desenhar(); } }] });
      const ba = e.target.closest('[data-batv]');
      if (ba) { const b = bib.find(x => x.id === ba.dataset.batv); return dados(sb.from('confere_biblioteca').update({ ativo: !b.ativo, atualizado_por: EU.email, atualizado_em: new Date().toISOString() }).eq('id', b.id)).then(() => { b.ativo = !b.ativo; toast(b.ativo ? 'Documento reativado: entra na próxima releitura.' : 'Documento desativado: fica fora das releituras.'); contadores(); desenhar(); }).catch(er => toast(erroMsg(er), true)); }
      const bx = e.target.closest('[data-bexc]');
      if (bx) { const b = bib.find(x => x.id === bx.dataset.bexc); return modal({ titulo: 'Excluir da biblioteca', corpo: `<p>Isto tira <b>${esc(b.arquivo_nome)}</b> da biblioteca e apaga a cópia do arquivo e os valores conferidos. Não tem como desfazer. Se quiser só deixar de testar, use "desativar".</p>`, botoes: [{ txt: 'Cancelar' }, { txt: 'Excluir', cls: 'bt er', acao: async () => { await dados(sb.from('confere_biblioteca').delete().eq('id', b.id)); await sb.storage.from('confere').remove([b.storage_path]); bib.splice(bib.indexOf(b), 1); toast('Documento excluído da biblioteca.'); contadores(); desenhar(); } }] }); }
    };
    desenhar();
  }

  /* ---------------- regras ---------------- */
  async function vRegras() {
    const regs = await carregarRegras(true);
    const master = EU.papel === 'master';
    // a resolução de matéria-prima (Fase 4) tem validador próprio e não entra nas seções do PDF do cliente
    const porDoc = [...R.SECOES, ['resolucao', 'RESOLUÇÃO DE MATÉRIA-PRIMA (FASE 4)']].map(([k, t]) => [t, regs.filter(r => r.documento === k)]).filter(g => g[1].length);
    view().innerHTML = `<div class="top"><div><div class="eb">Configuração</div><h1 class="tt">Matriz de <span>regras</span></h1><div class="sub">A leitura extrai os dados; a regra decide. ${master ? 'Como master, você pode desligar uma regra ou mudar a severidade padrão.' : 'Somente usuários master alteram as regras.'} Regras “internas” não vão para o parecer do cliente por padrão.</div></div></div>
      ${porDoc.map(([t, l]) => `<div class="card"><h2># ${esc(t)}</h2><table class="tb"><thead><tr><th>Código</th><th>Regra</th><th>Severidade</th><th>Base</th><th>Fases</th><th>Uso</th><th>Ativa</th></tr></thead><tbody>${l.map(r => `<tr data-r="${r.codigo}"><td class="mono">${esc(r.codigo)}</td><td>${esc(r.titulo)}</td><td>${master ? `<select class="in" data-k="severidade" style="max-width:150px">${['bloqueante', 'alerta', 'info'].map(s => `<option value="${s}" ${r.severidade === s ? 'selected' : ''}>${SEV_NOME[s]}</option>`).join('')}</select>` : sev(r.severidade)}</td><td class="sm">${esc(r.base_legal || '')}</td><td class="sm">${(r.fases || []).map(f => FASES[f]).join(', ')}</td><td class="sm">${r.interna ? 'interna' : 'cliente'}</td><td>${master ? `<input type="checkbox" data-k="ativa" ${r.ativa ? 'checked' : ''}>` : (r.ativa ? 'sim' : 'não')}</td></tr>`).join('')}</tbody></table></div>`).join('')}`;
    if (master) view().onchange = async e => {
      const tr = e.target.closest('tr[data-r]'); const k = e.target.dataset.k; if (!tr || !k) return;
      const v = k === 'ativa' ? e.target.checked : e.target.value;
      try { await dados(sb.from('confere_regras').update({ [k]: v, atualizado_por: EU.email, atualizado_em: new Date().toISOString() }).eq('codigo', tr.dataset.r)); REGRAS_DB = null; toast('Regra atualizada.'); } catch (er) { toast(erroMsg(er), true); }
    };
  }

  /* ---------------- usuários ---------------- */
  async function vUsuarios() {
    if (EU.papel !== 'master') { view().innerHTML = '<div class="card empty">Somente usuários master.</div>'; return; }
    ACESSO = await dados(sb.from('confere_acesso').select('*').order('nome'));
    view().innerHTML = `<div class="top"><div><div class="eb">Configuração</div><h1 class="tt">Usuários e <span>acessos</span></h1><div class="sub">Cada analista entra com o próprio e-mail: o histórico registra quem fez cada análise. Quem já usa o Ágil Desk ou o Ágil Simula mantém o mesmo login e senha.</div></div></div>
      <div class="card" id="iaCard"><h2>Leitura por IA de documentos escaneados</h2><div class="sm">Carregando…</div></div>
      <div class="card"><h2>Adicionar usuário</h2><div class="row r4"><div><label class="f">Nome</label><input class="in" id="uNo" placeholder="Juan Pablo"></div><div><label class="f">E-mail</label><input class="in" id="uEm" placeholder="operacional7@agiladuaneira.com.br"></div><div><label class="f">Papel</label><select class="in" id="uPa"><option value="analista">Analista</option><option value="master">Master</option></select></div><div><label class="f">Senha provisória</label><input class="in" id="uSe" placeholder="mín. 8 caracteres"></div></div><button class="bt" id="uAdd">Liberar acesso</button><span class="prog sm"> O usuário troca a senha no primeiro acesso.</span></div>
      <div class="card"><h2>Usuários</h2><table class="tb"><thead><tr><th>Nome</th><th>E-mail</th><th>Papel</th><th>Ativo</th><th></th></tr></thead><tbody>${ACESSO.map(u => `<tr data-u="${esc(u.email)}"><td><b>${esc(u.nome || '')}</b></td><td>${esc(u.email)}</td><td><select class="in" data-k="papel" style="max-width:150px"><option value="analista" ${u.papel === 'analista' ? 'selected' : ''}>Analista</option><option value="master" ${u.papel === 'master' ? 'selected' : ''}>Master</option></select></td><td><input type="checkbox" data-k="ativo" ${u.ativo ? 'checked' : ''}></td><td><button class="bt3" data-sen="${esc(u.email)}">Redefinir senha</button></td></tr>`).join('')}</tbody></table></div>`;
    cartaoIA();
    const chamar = async corpo => {
      const { data, error } = await sb.functions.invoke('confere-usuarios', { body: corpo });
      if (error) { let m = error.message; try { const j = await error.context.json(); m = j.erro || m; } catch (x) { /* */ } throw new Error(m); }
      if (data && data.erro) throw new Error(data.erro);
      return data;
    };
    $('#uAdd').onclick = async () => {
      try {
        const r = await chamar({ acao: 'criar', nome: $('#uNo').value.trim(), email: $('#uEm').value.trim(), papel: $('#uPa').value, senha: $('#uSe').value });
        toast(r.contaExistente ? 'Acesso liberado (o login já existia; a senha não mudou).' : 'Usuário criado. Passe a senha provisória para a pessoa.');
        vUsuarios();
      } catch (e) { toast(erroMsg(e), true); }
    };
    view().onchange = async e => {
      const tr = e.target.closest('tr[data-u]'); const k = e.target.dataset.k; if (!tr || !k) return;
      const v = k === 'ativo' ? e.target.checked : e.target.value;
      if (tr.dataset.u === EU.email && (k === 'ativo' && !v || k === 'papel' && v !== 'master')) { toast('Você não pode remover o seu próprio acesso master.', true); e.target.checked = true; e.target.value = 'master'; return; }
      try { await dados(sb.from('confere_acesso').update({ [k]: v }).eq('email', tr.dataset.u)); toast('Acesso atualizado.'); } catch (er) { toast(erroMsg(er), true); }
    };
    view().onclick = e => {
      const b = e.target.closest('[data-sen]'); if (!b) return;
      modal({ titulo: 'Redefinir senha', corpo: `<p class="sm">Nova senha provisória para <b>${esc(b.dataset.sen)}</b> (a pessoa troca no próximo acesso).</p><input class="in" id="nsP" placeholder="mín. 8 caracteres">`, botoes: [{ txt: 'Cancelar' }, { txt: 'Redefinir', cls: 'bt', acao: async f => { await chamar({ acao: 'redefinir', email: b.dataset.sen, senha: $('#nsP', f).value }); toast('Senha redefinida.'); } }] });
    };
  }

  async function cartaoIA() {
    const el = $('#iaCard'); if (!el) return;
    const st = window.ConfereIA ? await window.ConfereIA.status(true) : {};
    let cfg, usos;
    try {
    cfg = ((await dados(sb.from('confere_config').select('valor').eq('chave', 'leitura_ia'))) [0] || {}).valor || { ativa: true, limite_mensal_usd: 15, modelo: 'claude-sonnet-5-5' };
    const ini = new Date(); ini.setDate(1); ini.setHours(0, 0, 0, 0);
    usos = await dados(sb.from('confere_ia_uso').select('criado_em,usuario,arquivo,pagina,etapa,modelo,custo_usd,ok,erro').gte('criado_em', ini.toISOString()).order('criado_em', { ascending: false }).limit(300));
    } catch (e) { el.innerHTML = '<h2>Leitura por IA de documentos escaneados</h2><div class="warn">⚠ As tabelas de controle de gasto ainda não foram criadas no banco. A leitura por IA fica desligada até isso ser feito.</div>'; return; }
    const gasto = usos.reduce((a, u) => a + Number(u.custo_usd || 0), 0), pags = usos.filter(u => u.etapa === 'leitura' && u.ok).length;
    const pct = cfg.limite_mensal_usd ? Math.min(100, gasto / cfg.limite_mensal_usd * 100) : 0;
    el.innerHTML = `<h2>Leitura por IA de documentos escaneados</h2>
      <p class="sm">PDFs com texto continuam sendo lidos de graça no navegador. Só as páginas escaneadas ou fotografadas vão para a IA (Claude, da Anthropic), que devolve cada número como está impresso. Itens que não fecham na conta são relidos automaticamente. Custo médio: cerca de US$ 0,05 por página com o modelo Sonnet.</p>
      ${st.configurada ? '<div class="ok sm" style="margin:6px 0">✓ Chave da API configurada no servidor.</div>' : '<div class="warn">⚠ Falta configurar a chave da API da Anthropic no servidor (segredo ANTHROPIC_API_KEY das Edge Functions do Supabase). Enquanto isso, o sistema usa o reconhecimento local.</div>'}
      <div class="row r4" style="margin-top:8px"><div><label class="f">Leitura por IA</label><select class="in" id="iaAt"><option value="1" ${cfg.ativa ? 'selected' : ''}>Ligada</option><option value="0" ${cfg.ativa ? '' : 'selected'}>Desligada</option></select></div>
      <div><label class="f">Limite de gasto por mês (US$)</label><input class="in" id="iaLim" type="number" min="0" step="1" value="${esc(cfg.limite_mensal_usd)}"></div>
      <div><label class="f">Modelo</label><select class="in" id="iaMod"><option value="claude-sonnet-5-5" ${cfg.modelo === 'claude-sonnet-5-5' ? 'selected' : ''}>Sonnet 5.5 (recomendado)</option><option value="claude-haiku-5-5" ${cfg.modelo === 'claude-haiku-5-5' ? 'selected' : ''}>Haiku 5.5 (mais barato, menos preciso)</option></select></div>
      <div><label class="f">&nbsp;</label><button class="bt" id="iaSalvar">Salvar</button></div></div>
      <div style="margin-top:10px"><b>Este mês:</b> US$ ${gasto.toFixed(2)} de US$ ${Number(cfg.limite_mensal_usd).toFixed(2)} · ${pags} página(s) lida(s)
      <div style="height:8px;background:var(--line,#e5e7eb);border-radius:4px;margin-top:4px"><div style="height:8px;width:${pct}%;background:${pct > 85 ? 'var(--err,#c0392b)' : 'var(--ok,#2e7d32)'};border-radius:4px"></div></div>
      <div class="sm" style="margin-top:4px">Ao atingir o limite, a leitura volta para o reconhecimento local até o mês virar ou o limite ser aumentado.</div></div>
      ${usos.length ? `<details style="margin-top:8px"><summary class="sm">Últimas leituras</summary><div class="tbw"><table class="tb"><thead><tr><th>Quando</th><th>Usuário</th><th>Arquivo</th><th>Pág.</th><th>Etapa</th><th>US$</th><th></th></tr></thead><tbody>${usos.slice(0, 60).map(u => `<tr><td>${esc(new Date(u.criado_em).toLocaleString('pt-BR'))}</td><td>${esc(u.usuario)}</td><td>${esc(u.arquivo || '')}</td><td>${u.pagina || ''}</td><td>${u.etapa}</td><td>${Number(u.custo_usd).toFixed(3)}</td><td>${u.ok ? '' : `<span class="warn" title="${esc(u.erro || '')}">falhou</span>`}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
    $('#iaSalvar').onclick = async () => {
      const lim = Number($('#iaLim').value);
      if (!(lim >= 0)) { toast('Informe um limite válido.', true); return; }
      try {
        await dados(sb.from('confere_config').upsert({ chave: 'leitura_ia', valor: { ativa: $('#iaAt').value === '1', limite_mensal_usd: lim, modelo: $('#iaMod').value }, atualizado_por: EU.email, atualizado_em: new Date().toISOString() }));
        toast('Configuração da leitura por IA salva.'); cartaoIA();
      } catch (e) { toast(erroMsg(e), true); }
    };
  }

  /* ---------------- início ---------------- */
  window.__confere = { sb, estado: () => ({ EU, IMP, CAT }) };
  sb.auth.getSession().then(({ data }) => data.session ? entrar(data.session) : telaLogin());
})();
