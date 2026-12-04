/* Ágil Confere · planilha de conferência para o cliente (Excel) e leitura da planilha devolvida.
   A planilha é gerada com ExcelJS, carregado só na hora de gerar; a devolvida é lida com o SheetJS que a página já usa.
   Cada aba tem uma coluna de entrada (observação ou resposta do cliente) e uma coluna-chave para casar a volta. */
(function () {
  'use strict';
  const VERSAO = 1;
  const COR = {
    navy: 'FF0C2B44', laranja: 'FFF28C28', branco: 'FFFFFFFF', linha: 'FFDDE3EA', mut: 'FF6A7886',
    erroBg: 'FFFDECEA', erroTx: 'FFA40000', alertaBg: 'FFFFF3E6', alertaTx: 'FF8A4B00', entradaBg: 'FFFFF8E6', okTx: 'FF1F9D55'
  };
  const FONTE = 'Calibri', TAM = 10;
  let carga = null;
  function carregarExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (!carga) carga = new Promise((ok, erro) => {
      const s = document.createElement('script');
      s.src = 'js/vendor/exceljs.min.js?v=4.4.0';
      s.onload = () => window.ExcelJS ? ok(window.ExcelJS) : erro(new Error('Gerador de Excel indisponível.'));
      s.onerror = () => { carga = null; erro(new Error('Não foi possível carregar o gerador de Excel.')); };
      document.head.appendChild(s);
    });
    return carga;
  }
  const fonte = o => Object.assign({ name: FONTE, size: TAM }, o || {});
  const borda = { top: { style: 'thin', color: { argb: COR.linha } }, left: { style: 'thin', color: { argb: COR.linha } }, bottom: { style: 'thin', color: { argb: COR.linha } }, right: { style: 'thin', color: { argb: COR.linha } } };
  const preench = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

  // d = { titulo, subtitulo, abas: [{ nome, legenda, colunas: [{ chave, titulo, largura, tipo, formato, oculta }], linhas: [{ valores: {}, marcas: {} }], chave, entrada }], meta: {} }
  async function gerar(d) {
    const ExcelJS = await carregarExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Ágil Confere'; wb.created = new Date();
    d.abas.forEach(aba => {
      const ws = wb.addWorksheet(aba.nome, { properties: { defaultRowHeight: 15 }, pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
      const cols = aba.colunas, n = cols.length, visiveis = cols.filter(c => !c.oculta).length;
      ws.columns = cols.map(c => ({ key: c.chave, width: c.largura || 14, hidden: !!c.oculta }));
      const faixa = (r, txt, estilo) => {
        ws.mergeCells(r, 1, r, Math.max(visiveis, 1));
        const cel = ws.getCell(r, 1);
        cel.value = txt; Object.assign(cel, estilo);
      };
      faixa(1, d.titulo, { font: fonte({ bold: true, color: { argb: COR.branco } }), fill: preench(COR.navy), alignment: { vertical: 'middle', indent: 1 } });
      ws.getRow(1).height = 22;
      faixa(2, d.subtitulo, { font: fonte({ bold: true, color: { argb: COR.navy } }), alignment: { vertical: 'middle', indent: 1, wrapText: true } });
      ws.getRow(2).height = 18;
      faixa(3, aba.legenda || '', { font: fonte({ italic: true, color: { argb: COR.mut } }), alignment: { vertical: 'top', indent: 1, wrapText: true } });
      ws.getRow(3).height = 30;
      const CAB = 5;
      const cab = ws.getRow(CAB);
      cols.forEach((c, i) => {
        const cel = cab.getCell(i + 1);
        cel.value = c.titulo;
        const entrada = c.chave === aba.entrada;
        cel.font = fonte({ bold: true, color: { argb: COR.branco } });
        cel.fill = preench(entrada ? COR.laranja : COR.navy);
        cel.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cel.border = borda;
      });
      cab.height = 32;
      aba.linhas.forEach((l, k) => {
        const row = ws.getRow(CAB + 1 + k);
        cols.forEach((c, i) => {
          const cel = row.getCell(i + 1);
          const v = l.valores[c.chave];
          cel.value = v == null || v === '' ? null : v;
          cel.font = fonte();
          cel.border = borda;
          const longo = c.tipo === 'texto';
          cel.alignment = { vertical: 'top', wrapText: longo || c.chave === aba.entrada, horizontal: c.tipo === 'num' ? 'right' : c.tipo === 'centro' ? 'center' : 'left' };
          if (c.tipo === 'num' && typeof v === 'number') cel.numFmt = typeof c.formato === 'function' ? c.formato(v) : (c.formato || '#,##0.00');
          const m = l.marcas && l.marcas[c.chave];
          if (m === 'erro') { cel.fill = preench(COR.erroBg); cel.font = fonte({ bold: true, color: { argb: COR.erroTx } }); }
          else if (m === 'alerta') { cel.fill = preench(COR.alertaBg); cel.font = fonte({ bold: true, color: { argb: COR.alertaTx } }); }
          else if (m === 'ok') cel.font = fonte({ color: { argb: COR.okTx } });
          else if (c.chave === aba.entrada) cel.fill = preench(COR.entradaBg);
        });
        // altura da linha pelo texto mais longo (Excel e LibreOffice não ajustam sozinhos o texto quebrado)
        const linhasTexto = cols.filter(c => !c.oculta).reduce((mx, c) => {
          const v = l.valores[c.chave]; if (v == null || v === '') return mx;
          const t = String(v), cabe = Math.max(4, Math.floor((c.largura || 14) * 1.15));
          const n = t.split('\n').reduce((s2, parte) => s2 + Math.max(1, Math.ceil(parte.length / cabe)), 0);
          return Math.max(mx, n);
        }, 1);
        row.height = Math.min(409, Math.max(15, linhasTexto * 13 + 3));
      });
      ws.views = [{ state: 'frozen', xSplit: 1, ySplit: CAB, topLeftCell: 'B' + (CAB + 1), activeCell: 'B' + (CAB + 1) }];
      if (aba.linhas.length) ws.autoFilter = { from: { row: CAB, column: 1 }, to: { row: CAB, column: visiveis } };
      ws.pageSetup.printTitlesRow = `${CAB}:${CAB}`;
    });
    // dados para reconhecer a planilha na volta (aba oculta)
    const meta = wb.addWorksheet('_confere', { state: 'veryHidden' });
    const reg = Object.assign({ versao_planilha: VERSAO, gerada_em: new Date().toISOString() }, d.meta || {}, { abas: JSON.stringify(d.abas.map(a => ({ nome: a.nome, chave: (a.colunas.find(c => c.chave === a.chave) || {}).titulo, entrada: (a.colunas.find(c => c.chave === a.entrada) || {}).titulo }))) });
    Object.entries(reg).forEach(([k, v]) => meta.addRow([k, v == null ? '' : String(v)]));
    const buf = await wb.xlsx.writeBuffer();
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // lê a planilha devolvida: { meta, abas: { [nome]: [{ chave, valor }] } } só com as entradas preenchidas
  function ler(buf) {
    if (!window.XLSX) throw new Error('Leitor de planilhas indisponível.');
    const wb = window.XLSX.read(buf, { type: 'array' });
    const wsMeta = wb.Sheets._confere;
    if (!wsMeta) throw new Error('Esta planilha não foi gerada pelo Confere (falta a identificação da análise). Use a planilha baixada no botão "Planilha Excel".');
    const meta = {};
    window.XLSX.utils.sheet_to_json(wsMeta, { header: 1, defval: '' }).forEach(r => { if (r[0]) meta[String(r[0])] = String(r[1] == null ? '' : r[1]); });
    let defs = [];
    try { defs = JSON.parse(meta.abas || '[]'); } catch (e) { defs = []; }
    const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
    const abas = {};
    defs.forEach(def => {
      const ws = wb.Sheets[def.nome];
      if (!ws || !def.chave || !def.entrada) return;
      const rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
      const iCab = rows.findIndex(r => r.some(c => norm(c) === norm(def.chave)) && r.some(c => norm(c) === norm(def.entrada)));
      if (iCab < 0) return;
      const cab = rows[iCab].map(norm), cK = cab.indexOf(norm(def.chave)), cE = cab.indexOf(norm(def.entrada));
      abas[def.nome] = rows.slice(iCab + 1).map(r => ({ chave: String(r[cK] == null ? '' : r[cK]).trim(), valor: String(r[cE] == null ? '' : r[cE]).replace(/\r\n/g, '\n').trim() })).filter(x => x.chave && x.valor);
    });
    return { meta, abas };
  }

  // planilha de cadastro de itens no modelo do Sigra: abas Itens e Operadores, cabeçalho na linha 1, Calibri 11 sem formatação
  // d = { abas: [{ nome, colunas: [títulos], larguras: [], linhas: [[valores]] }] }
  async function gerarCadastro(d) {
    const ExcelJS = await carregarExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Ágil Confere'; wb.created = new Date();
    d.abas.forEach(a => {
      const ws = wb.addWorksheet(a.nome);
      ws.columns = a.colunas.map((c, i) => ({ width: (a.larguras || [])[i] || 12 }));
      ws.addRow(a.colunas);
      a.linhas.forEach(l => ws.addRow(l.map(v => v == null ? '' : v)));
      ws.eachRow(r => r.eachCell({ includeEmpty: true }, c => { c.font = { name: 'Calibri', size: 11 }; }));
    });
    const buf = await wb.xlsx.writeBuffer();
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // draft da resolução de matéria-prima no modelo do cliente (cabeçalho, logo e colunas como ele usa hoje)
  // d = { modelo, importador: { nome, cnpj }, duimp, ref, linhas: [[item, ncm, descrição]], colunas }
  async function gerarResolucao(d) {
    const ExcelJS = await carregarExcelJS();
    const cnpjFmt = c => { const x = String(c || '').replace(/\D/g, ''); return x.length === 14 ? x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(c || ''); };
    const imp = d.importador || {};
    const m = d.modelo || {
      titulo: 'D E C L A R A Ç Ã O', dados: [imp.nome || '', 'CNPJ: ' + cnpjFmt(imp.cnpj)],
      destinatario: 'À: Secretaria da Fazenda do Estado do Ceará – SEFAZ:',
      abertura: `${imp.nome || 'A empresa'} vem por meio deste informar que os itens da tabela abaixo, importados através da DUIMP nº {DUIMP}, serão utilizados como matéria-prima na sua produção.`,
      fecho: 'Desde já agradecemos a atenção e ficamos à disposição para o esclarecimento de dúvidas.', secao: 'RELAÇÃO DE NCMs',
      assinatura: [imp.nome || '', 'CNPJ ' + cnpjFmt(imp.cnpj)]
    };
    const colunas = (m.colunas && m.colunas.length === 6) ? m.colunas : d.colunas;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Ágil Confere'; wb.created = new Date();
    const ws = wb.addWorksheet('Resolução', { views: [{ showGridLines: false }] });
    ws.columns = [7, 11, 62, 30, 16, 18].map(w => ({ width: w }));
    const fonte = (tam, neg) => ({ name: 'Calibri', size: tam, bold: !!neg });
    const fino = { style: 'thin', color: { argb: 'FF7F7F7F' } };
    const borda = { top: fino, left: fino, bottom: fino, right: fino };
    const cinza = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } };
    const mesclar = (ref, valor, f, al) => { ws.mergeCells(ref); const c = ws.getCell(ref.split(':')[0]); c.value = valor; c.font = f; c.alignment = Object.assign({ vertical: 'middle', wrapText: true }, al || {}); return c; };
    // logo à esquerda; título e dados da empresa à direita
    if (m.logo && m.logo.base64) {
      const id = wb.addImage({ base64: m.logo.base64, extension: m.logo.extensao || 'jpeg' });
      ws.addImage(id, { tl: { col: 1.1, row: 0.2 }, ext: { width: 118, height: 116 } });
    }
    mesclar('D1:F1', m.titulo || 'D E C L A R A Ç Ã O', fonte(14, true));
    ws.getRow(1).height = 22;
    (m.dados || []).slice(0, 6).forEach((t, k) => { mesclar(`D${k + 2}:F${k + 2}`, t, fonte(8, true)); });
    mesclar('A9:D9', m.destinatario || '', fonte(10, true));
    mesclar('E9:F9', d.ref || '', fonte(10, true));
    const ab = String(m.abertura || '');
    const [antes, depois] = ab.includes('{DUIMP}') ? ab.split('{DUIMP}') : [ab + ' ', ''];
    mesclar('A10:F11', { richText: [{ text: antes, font: fonte(10) }, { text: d.duimp || '____________________', font: fonte(10, true) }, { text: depois, font: fonte(10) }] }, fonte(10), { vertical: 'top' });
    ws.getRow(10).height = 16; ws.getRow(11).height = 16;
    mesclar('A12:F12', m.fecho || '', fonte(10));
    const sec = mesclar('A14:F14', m.secao || 'RELAÇÃO DE NCMs', fonte(10, true), { horizontal: 'center' });
    sec.fill = cinza;
    ['A', 'B', 'C', 'D', 'E', 'F'].forEach(c => { ws.getCell(c + '14').border = borda; });
    const cab = ws.getRow(15);
    colunas.forEach((t, k) => { const c = cab.getCell(k + 1); c.value = t; c.font = fonte(8, true); c.fill = cinza; c.border = borda; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
    cab.height = 24;
    d.linhas.forEach((l, k) => {
      const row = ws.getRow(16 + k);
      [String(l[0] || ''), String(l[1] || ''), String(l[2] || ''), '', '', ''].forEach((v, j) => {
        const c = row.getCell(j + 1);
        c.value = v; c.font = fonte(8); c.border = borda;
        c.alignment = { vertical: 'middle', horizontal: j === 2 ? 'left' : 'center', wrapText: true };
      });
      const linhasTexto = Math.max(2, Math.ceil(String(l[2] || '').length / 72));
      row.height = Math.min(160, 11 * linhasTexto + 8);
    });
    let r = 16 + d.linhas.length + 2;
    mesclar(`A${r}:C${r}`, '___________________________________', fonte(10));
    (m.assinatura || []).forEach((t, k) => { mesclar(`A${r + 1 + k}:C${r + 1 + k}`, t, fonte(9, true)); });
    ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
    ws.pageSetup.printTitlesRow = '15:15';
    const buf = await wb.xlsx.writeBuffer();
    return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  window.ConferePlanilha = { gerar, ler, gerarCadastro, gerarResolucao, VERSAO };
})();
