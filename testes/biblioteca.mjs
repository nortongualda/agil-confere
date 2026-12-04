// Biblioteca de leitura: relê os documentos do pacote com o leitor que está nesta pasta (antes de publicar)
// e compara com os valores conferidos e com o resultado da versão publicada.
//
// Uso: node testes/biblioteca.mjs <pacote.json> [--saida resultado.json] [--detalhe] [--estrito]
//   O pacote sai da tela Biblioteca de leitura ("Baixar pacote para teste"). Ele tem documentos do cliente:
//   guarde em tests/ (fora do repositório), nunca em testes/.
//   Sai com erro (código 1) quando algum documento piora em relação à versão publicada.
//   Com --estrito, sai com erro também quando algum documento continua diferente do conferido.
// Precisa do Playwright e do Chrome (variáveis PLAYWRIGHT e CHROME, se não estiverem no lugar de sempre).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') + '/';
const args = process.argv.slice(2);
const pacote = args.find(a => !a.startsWith('--'));
const saida = args.includes('--saida') ? args[args.indexOf('--saida') + 1] : null;
const estrito = args.includes('--estrito');
if (!pacote) { console.error('Uso: node testes/biblioteca.mjs <pacote.json> [--saida resultado.json] [--estrito]'); process.exit(2); }
const P = JSON.parse(fs.readFileSync(pacote, 'utf8'));
if (P.formato !== 'confere-biblioteca-1') { console.error('Arquivo não é um pacote da biblioteca de leitura.'); process.exit(2); }

let pw;
try { pw = await import(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright/index.mjs'); } catch (e) { pw = await import('playwright'); }
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
const tipo = f => /\.m?js$/.test(f) ? 'application/javascript' : /\.html$/.test(f) ? 'text/html' : /\.css$/.test(f) ? 'text/css' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream';
await page.route('http://localhost:8765/**', r => {
  const u = new URL(r.request().url()).pathname;
  const f = RAIZ + (u === '/' ? 'index.html' : decodeURIComponent(u.slice(1)));
  if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ path: f, contentType: tipo(f) });
});
await page.route('**/js/vendor/supabase.js*', r => r.fulfill({ path: RAIZ + 'testes/mock-supabase.js', contentType: 'application/javascript' }));
await page.route('**/functions/v1/confere-leitura*', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"configurada": false}' }));
await page.route('https://fonts.googleapis.com/**', r => r.abort());
await page.route('https://fonts.gstatic.com/**', r => r.abort());
await page.goto('http://localhost:8765/index.html');
await page.waitForFunction(() => window.ConfereApp && window.ConfereApp.lerArquivo && window.Confere && window.Confere.biblioteca, null, { timeout: 30000 });

const B = createRequire(import.meta.url)(RAIZ + 'js/nucleo/biblioteca.js').biblioteca;
const resultados = [];
let pioraram = 0, diferentes = 0;
console.log(`Pacote de ${P.gerado_em.slice(0, 10)} · ${P.documentos.length} documento(s) · versão publicada ${P.versao_leitor}\n`);
for (const d of P.documentos) {
  const t0 = Date.now();
  const r = await page.evaluate(async ({ conteudo, nome, tipo, esperado }) => {
    try {
      const bin = atob(conteudo), bytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      const mime = /\.pdf$/i.test(nome) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const x = await window.ConfereApp.lerArquivo(new File([bytes], nome, { type: mime }), () => {}, tipo === 'packing' ? 'packing' : 'invoice', { semIA: true });
      if (x.tipo === 'erro') return { erro: x.erro };
      const B = window.Confere.biblioteca;
      return Object.assign(B.comparar(esperado, B.resumo(x)), { origem: x.leitura ? x.leitura.origem : 'planilha' });
    } catch (e) { return { erro: String(e && e.message || e) }; }
  }, { conteudo: d.conteudo, nome: d.arquivo_nome, tipo: d.tipo, esperado: d.esperado });
  const pub = d.ultimo_teste;
  const piorou = !!r.erro || (pub && !pub.erro && pub.total != null && r.total > pub.total);
  if (piorou) pioraram++;
  if (r.erro || r.total) diferentes++;
  const sit = r.erro ? 'ERRO' : piorou ? 'PIOROU' : !r.total ? (pub && pub.total ? 'PASSOU A SAIR CERTO' : 'ok') : pub && r.total < pub.total ? 'melhorou' : 'diferente';
  console.log(`${sit.padEnd(20)} ${d.arquivo_nome}${d.processo_ref ? ' (IP ' + d.processo_ref + ')' : ''} · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`${''.padEnd(20)} agora: ${B.resumoTeste(r)} · publicado (${d.ultimo_teste_versao || '—'}): ${B.resumoTeste(pub)}${r.origem && r.origem !== 'pdf' && r.origem !== 'planilha' ? ' · ATENÇÃO: lido como escaneado' : ''}`);
  if (r.difs && r.difs.length && (piorou || estrito || args.includes('--detalhe'))) r.difs.slice(0, 15).forEach(x => console.log(`${''.padEnd(22)}- ${B.descrever(x)}`));
  resultados.push({ id: d.id, arquivo: d.arquivo_nome, situacao: sit, agora: r, publicado: pub || null });
}
await browser.close();
console.log(`\n${P.documentos.length} documento(s): ${pioraram} pioraram, ${diferentes} ainda diferentes do conferido.`);
if (saida) fs.writeFileSync(saida, JSON.stringify({ pacote: path.basename(pacote), em: new Date().toISOString(), resultados }, null, 1));
process.exit(pioraram || (estrito && diferentes) ? 1 : 0);
