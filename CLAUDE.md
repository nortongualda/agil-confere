# Ágil Confere

Sistema de conferência documental dos processos de importação da Ágil Soluções Aduaneiras (Ágil Aduaneira, Fortaleza). O primeiro e hoje único cliente atendido é a Eletra (Eletra Indústria e Comércio de Medidores Elétricos, CNPJ 12.115.480/0001-15). O dono do projeto é o Norton Gualda, sócio da Ágil.

Site: https://nortongualda.github.io/agil-confere/

## Como trabalhar neste projeto

- **Idioma:** tudo em português do Brasil: conversa, textos da tela, mensagens das regras, PDF, planilha e mensagens de commit.
- **Estilo:** o Norton copia textos para e-mails e o PDF vai para o cliente. Por isso, nada de travessão (—) e nada de frases com cara de texto gerado por IA. Frases curtas, linguagem de despacho aduaneiro, sem jargão técnico de programação nas telas.
- **Explicações:** explique o resultado em termos do negócio (processo, fase, ocorrência, item), não do código. Ele não é programador.
- **Regras de negócio:** as regras de tolerância e de severidade foram definidas pelo Norton. Não afrouxe nem endureça uma regra sem ele pedir. Na dúvida sobre o comportamento esperado, pergunte antes de mudar.
- **Escopo:** faça o que foi pedido. Ideias guardadas para depois (não começar sem pedido):
  - corrigir o catálogo dentro do Confere e gerar o JSON para subir no Portal Único;
  - fechar sozinhos os alertas de catálogo de um processo quando ele for reanalisado;
  - aviso automático de "nova versão do catálogo disponível".

## Arquitetura

- **Página estática:** HTML e JavaScript puros, sem build. O push em `main` publica pelo GitHub Pages em cerca de 1 minuto.
- **Arquivos principais:**
  - `index.html`: estrutura, CSS e a ordem dos scripts.
  - `js/app.js`: telas, fluxo e acesso ao banco.
  - `js/nucleo/base.js`: leitura dos arquivos (TXT do TOTVS, planilhas, BL, relatório Sigraweb, planilha de diferimento, catálogo, fabricantes, CSV do Flexus) e comparação de descrições.
  - `js/nucleo/regras.js`: tabela de regras e motor de conferência. Roda também no Node.
  - `js/nucleo/txtnf.js`: validador e corretor do TXT da NF de entrada (layout TOTVS).
  - `js/nucleo/cadastro.js`: itens não publicados no catálogo e linhas da planilha de cadastro do Sigra. Roda também no Node.
  - `js/nucleo/resolucao.js`: Fase 4 · Pós-registro (leitura e conferência da resolução de matéria-prima). Roda também no Node.
  - `js/nucleo/biblioteca.js`: resumo conferido de uma invoice ou packing list e comparação com uma leitura nova (biblioteca de leitura). Roda também no Node.
  - `js/leitorpdf.js` e `js/leitoria.js`: leitura de PDF; página escaneada vai para a IA pela função `confere-leitura`.
  - `js/pdf.js`: PDF para o cliente (jsPDF).
  - `js/planilha.js`: planilha Excel para o cliente (ExcelJS, carregado sob demanda), leitura da planilha devolvida (SheetJS), planilha de cadastro no modelo do Sigra (`gerarCadastro`) e draft da resolução de matéria-prima (`gerarResolucao`).
  - `js/vendor/`: bibliotecas copiadas (não editar).
- **Atualização no navegador:** a cada mudança de JS ou CSS, troque o `?v=AAAAMMDDx` de **todas** as ocorrências em `index.html` (ex.: `20261127e` para `20261128a`). Sem isso o navegador usa a versão antiga. Depois de publicar, os usuários precisam de Ctrl+F5, e o GitHub Pages pode levar até 10 minutos para entregar o arquivo novo.

## Banco de dados (Supabase)

- **Projeto:** `gnexrxuniwxbtrtlpxga` (agil-desk). A chave em `js/config.js` é publicável; a proteção vem das regras de acesso (RLS).
- **Outros sistemas no mesmo projeto:** só mexa nas tabelas `confere_*`. As tabelas `simula_*`, `docs` e `usuarios` são de outros sistemas da Ágil.
- **Acesso:**
  - `confere_usuario()` libera usuários cadastrados em `confere_acesso`;
  - `confere_master()` libera exclusões e gestão (papel master);
  - os arquivos ficam no bucket `confere` (`processos/<id>/...`; biblioteca de leitura em `biblioteca/...` e leituras com falha em `falhas/...`).
  - quem não fez login (papel `anon`) não tem privilégio nas tabelas `confere_*`. Toda tabela nova do Confere precisa de RLS ligado e de `revoke all on table ... from anon` na migração;
  - depois de mudar o banco, rode o verificador de segurança do Supabase (advisors). Os avisos sobre `confere_usuario`, `confere_master`, `confere_nome` e `confere_processar_catalogo` são esperados: as regras de acesso e o app precisam dessas funções, e elas só respondem sobre o próprio usuário ou conferem o acesso antes de agir.
- **Tabelas principais:**
  - `confere_processos`;
  - `confere_documentos` (com `extraido` em JSON);
  - `confere_analises` (com `resultado` e `resumo`);
  - `confere_ocorrencias`;
  - `confere_analise_itens`;
  - `confere_catalogo_versoes` e `confere_catalogo_produtos`;
  - `confere_fabricantes`;
  - `confere_alertas`;
  - `confere_regras`;
  - `confere_acesso`;
  - `confere_cadastro_itens` (itens não publicados de cada processo: valores revisados e situação);
  - `confere_operadores_sigra` (operadores como estão no Sigra, com o ID do Sigra e as chaves de busca: nome da invoice e código de fabricante do TOTVS);
  - `confere_importadores.modelo_resolucao` (cabeçalho, textos e logo da resolução de matéria-prima do cliente, usados no draft). Fica só no banco: o site é público.
  - `confere_biblioteca` (documentos com os valores conferidos, o último teste e o teste da versão anterior do leitor; só master grava);
  - `confere_falhas_leitura` (leituras guardadas pela conferência da leitura: pontos, correções do analista, relato e situação).
- **Migrações:** em `supabase/migrations/AAAAMMDD[x]_confere_*.sql`, sempre aditivas. Aplique e mantenha o arquivo no repositório.
- **Funções:**
  - `confere-leitura` faz a leitura por IA; a chave da Anthropic fica só no segredo `ANTHROPIC_API_KEY`;
  - `confere-usuarios` faz a gestão de usuários.
- **Exclusões:** nunca apague dados sem pedido explícito do Norton. Exemplo: existem 11 análises vazias da Fase Extra do processo 032A/2026, criadas por um erro já corrigido, aguardando a decisão dele.

## Fases

As chaves internas ficam no banco e não mudam; só os nomes mostrados mudam.

| Chave | Nome na tela | O que confere |
|---|---|---|
| `pre_alerta` | Fase 1 · Pré-alerta | Invoice, packing list e BL contra o Regulamento Aduaneiro (art. 557), entre si e contra o catálogo |
| `pre_registro` | Fase 2 · Pré-registro | TXT do TOTVS contra a invoice e o packing list finais, o catálogo e a planilha de diferimento de ICMS |
| `flexus` | Fase 3 · Double Check Flexus | CSV de itens da DUIMP do Flexus: produto ativo, versão mais nova e NCM do catálogo. Interna, sem PDF |
| `pos_registro` | Fase 4 · Pós-registro | Resolução de matéria-prima contra o extrato da DUIMP, o relatório de itens e a planilha de ICMS; gera o draft da resolução. Validador próprio (`resolucao.js`), interna |
| `nf_entrada` | Fase 5 · NF de entrada | Validador próprio (`txtnf.js`), com TXT corrigido. Interna |
| `invoice_catalogo` | Fase Extra · Descrições | Só a invoice (em português): NCM, descrição e fabricante contra o catálogo |

A ordem das abas e os nomes estão em `FASES`, `FASE_NUM` e `ORDEM` em `app.js`. Depois das fases vem a aba **Itens não publicados** (chave de tela `cadastro`, não é fase nem análise).

## Regras de negócio que não podem se perder

- **Catálogo:** o Catálogo de Produtos (Portal Único) é a referência do registro da DUIMP para NCM, descrição e produto. A decisão da NCM é do cliente, por isso divergência de NCM vira pedido de VALIDAR, não de AJUSTAR.
- **Totais:** o TXT manda (registro da DUIMP). Diferença até US$ 1,00 no valor ou 1 kg no peso é arredondamento e não gera ocorrência (`LIM` em `regras.js`).
- **Comparação de descrições** (`compararTexto` e `tokensCanonicos` em `regras.js`):
  - ignora acentos, maiúsculas, espaços e pontuação entre palavras;
  - trata número e unidade por extenso como iguais ("cinco por cento" = "5%", "volts" = "V");
  - ponto ou vírgula entre números conta como erro ("3,6" é diferente de "3.6");
  - "XXXXXX" no catálogo aceita o valor preenchido no outro documento.
  - na comparação TXT x catálogo (DSC-01), o próprio código do item não conta como diferença, em qualquer posição e com ou sem rótulo ("REF 2070101017", "(2060501441)") (`semCodigoItem`).
- **Especificações técnicas** (`especificacoes` e `especificacoesDivergentes`): valores com unidade são convertidos ("1.000 V" = "1 kV"; "0,1 uF" = "100 nF"). É divergência quando, para a mesma grandeza, nenhum valor coincide.
- **Máquinas e equipamentos** (DSC-03): são os itens cujo cadastro no catálogo traz ano de fabricação ou número de série. A invoice precisa ter marca, modelo, ano e série, e valor genérico ("XXXX") não conta.
- **Assinatura da invoice (INV-13):** no PDF com texto, carimbo ou assinatura aparecem como imagem desenhada fora do topo da página (`imagensDaPagina` em `leitorpdf.js`, `assinaturaNoPdf` em `app.js`); achou, não há ocorrência. Planilha e documento escaneado não permitem verificar.
- **Diferimento de ICMS:** percentual diferente de 100% gera alerta (0% significa recolhimento do ICMS).
- **Tópicos** (`agruparTopicos`): a mesma verificação em 2 ou mais itens vira uma ocorrência só, com a lista em `detalhes.itens`. NCM divergente (ITM-02) junta todos os documentos num tópico só, na seção do catálogo. Os contadores de bloqueantes e alertas contam tópicos.
- **Decisões:** Seguir ou Não seguir em cada ocorrência; a aceita (Seguir) sai da lista.
  - Na reanálise, decisão, observação do cliente e resposta do cliente são herdadas pela "assinatura" da divergência (`assinaturas()` em `app.js`).
  - Num tópico, a decisão só é herdada se todos os itens já tinham a mesma decisão.
- **Itens não publicados** (aba do processo, `painelCadastro` em `app.js` e `cadastro.js`):
  - são os códigos internos da última análise da Fase 2, da Fase Extra e da Fase 1 que não existem no catálogo vigente. Código com produto só desativado não entra: o caminho é reativar no Portal Único;
  - a descrição sugerida é a do TXT (o catálogo precisa ficar igual ao TXT da DUIMP). Se a invoice, a planilha de diferimento ou a invoice da Fase Extra dizem o mesmo com acentos, fica essa. Texto com letras trocadas pela exportação ("medicAo") não serve de modelo;
  - o padrão do catálogo da Eletra é "código - texto" na descrição e na denominação; a denominação é o começo da descrição, até 120 caracteres;
  - NCM: a do TXT; diferença entre documentos vira aviso (a decisão é do cliente);
  - Cód. Registro fica em branco (quem atribui é o Portal Único) e Modalidade é IMPORTACAO;
  - o ID do operador é gerado pelo Sigra; o analista informa uma vez (ou carrega a aba Operadores de uma planilha do Sigra) e o Confere sugere pelo nome do fabricante na invoice ou pelo código do fabricante no TOTVS;
  - a planilha sai com todos os itens fora do catálogo e o que der para preencher ("Extrair planilha de cadastro"); há também a opção de extrair só os validados. Fabricante sem ID do Sigra vai para a aba Operadores com nome e país e o ID em branco. Validar é opcional e marca o item revisado; alterar um item validado ou já extraído faz ele voltar para pendente; quando o código aparece no catálogo, o item passa a "No catálogo".
- **Tratamento dentro do processo:** ocorrências e alertas de catálogo são tratados dentro da página do processo. As telas Ocorrências e Alertas saíram do menu a pedido do Norton.
- **O que vai para o cliente:** regras internas (`INTERNAS` em `regras.js`) nunca vão para o PDF nem para a planilha. O que vai é escolhido pelo analista (`incluir_pdf`). No PDF, cada documento sai num quadro próprio (barra com o nome e o resumo de AJUSTAR/VALIDAR); quadro que passa de página reabre com "(continuação)".

## Fase 4 · Pós-registro: resolução de matéria-prima

Definida com o Norton em 04/12/2026 (`vPos`, `gravarPos`, `vAnalisePos` em `app.js`; `resolucao.js`; regras RES-01 a RES-12 em `confere_regras`, documento `resolucao`).

- **Para que serve:** os itens de insumo (matéria-prima) precisam constar na resolução que a Eletra envia, cada um com o número do item da DUIMP. A Ágil anexa a resolução na homologação da NF na SEFAZ. A ordem das linhas não é exigência da SEFAZ; o número é.
- **Fluxo:** depois do registro, a equipe anexa o relatório de itens (Sigraweb), o extrato da DUIMP e a planilha de validação do ICMS (reaproveitada da Fase 2). O Confere gera o draft da resolução para o cliente. Quando a resolução volta (PDF com texto ou Excel), a equipe anexa e roda de novo.
- **O que vale:** a DUIMP registrada (extrato) para número, NCM e aplicação de cada item; o relatório de itens para a sequência e o código interno; a planilha de ICMS para a finalidade.
- **Insumo:** finalidade da planilha com "INSUMO" (qualquer variação) e, na DUIMP, aplicação "Industrialização". Se as duas não concordam, RES-10 (bloqueante) e o item entra no draft para não ficar de fora; a resolução não é cobrada por esse item. Código da DUIMP fora da planilha: RES-11 (alerta).
- **Verificações da resolução:** insumo fora (RES-01), item que não é insumo (RES-02), número trocado (RES-03, o Confere diz qual seria o certo pelo código ou pela descrição), número inexistente (RES-04), repetido (RES-05), NCM (RES-06), número da DUIMP no cabeçalho (RES-07), referência do processo (RES-08), sequência do relatório (RES-09, alerta). Relatório x extrato: RES-12 (alerta).
- **Leitura da resolução em PDF:** item e NCM ficam na mesma linha, no meio da linha da tabela; as linhas de texto da descrição vão para o item mais próximo, e uma descrição que começa com "código - " marca o começo do item seguinte. Parte das descrições não traz o código, por isso a ligação é pelo número do item.
- **Extrato da DUIMP:** a linha "Código do produto" traz o produto do catálogo e a denominação, que nem sempre tem o código interno. O código vem do relatório de itens ou do catálogo (produto e versão). `lerDuimpTexto` também lê a aplicação e o detalhamento do produto.
- **Draft:** Excel no modelo do cliente (`confere_importadores.modelo_resolucao`: título, dados da empresa, destinatário, texto de abertura com {DUIMP}, fecho, assinatura e logo). Só os itens de insumo, na sequência do relatório de itens. Item, NCM e descrição preenchidos; justificativa, produto final e NCM do produto final em branco. Sem modelo, sai um cabeçalho genérico com o nome e o CNPJ do importador.

## Como mexer nas regras

1. Adicione a regra na tabela `REGRAS` de `regras.js`: código, título, documento, severidade, base legal e fases (use as chaves internas).
2. Crie uma migração inserindo a regra em `confere_regras`. As fases vão como array com as chaves internas.
3. Ponha o texto do problema em `PROBLEMA`, usado no título do tópico; se a regra pede confirmação ao cliente, inclua em `VALIDAR`.
4. Para regras da Fase Extra ou do Flexus, inclua o nome curto em `TIPO_F2` (`app.js`), que alimenta o filtro por tipo da tela Ocorrências (fora do menu). Na página da análise o filtro é só por severidade: os botões por tipo de verificação saíram a pedido do Norton.
5. Suba `VERSAO_MOTOR` em `regras.js`.

## Armadilhas conhecidas

- **Insert em lote no Supabase:** todas as linhas precisam ter exatamente as mesmas chaves. O PostgREST preenche com null as colunas que faltam em algumas linhas, e isso já derrubou a gravação por violar `status NOT NULL`.
- **Item de PDF partido em duas linhas:** em algumas invoices o nº do item e os pesos ficam numa altura e código, quantidade, preço e total em outra (alinhamento vertical diferente nas células). `linhasLogicas` em `pdfgrade.js` junta as duas quando uma tem o nº e a outra não, e nenhuma coluna numérica se repete (caso IPH 032D, invoice revisada).
- **TXT do TOTVS com acentos corrompidos:** o motor marca esses trechos (TXT-14) e trata como curinga na comparação.
- **Layout do TXT da DUIMP (TXT-01):** `C.layoutTotvs` em `base.js` acha a linha e o item do problema. Registro partido por quebra de linha dentro do texto e linha de texto (DP, IC, IP) curta são corrigidos: a quebra vira espaço e a linha é completada com espaços, mexendo só nesses bytes (acentos e codificação ficam iguais). Registro de dados curto ou linha longa não têm correção segura: gerar o TXT de novo. O analista corrige no envio ("Corrigir o TXT") ou baixa o corrigido pela ocorrência TXT-01.
- **Layout do TXT da NF (variante aceita pela Eletra):**
  - capa com 399 posições e item com 697;
  - quantidade com 12 posições e 4 casas;
  - fim de linha LF, sem quebra no final do arquivo;
  - total da nota sem o ICMS diferido.
- **Leitura por IA:** tem limite de gasto mensal definido pelo master. Não chame a função de leitura em testes.

## Biblioteca de leitura e leituras com falha

Definida com o Norton em 04/12/2026 para tornar a leitura de documentos confiável (`vBiblioteca`, `registrarFalha`, `avaliarFalha`, `porNaBiblioteca`, `relerBiblioteca`, `verificarBiblioteca` em `app.js`; `biblioteca.js`). Tela "Biblioteca de leitura" no menu Configuração, só para master.

- **Leituras com falha:** ao confirmar a conferência da leitura, o Confere guarda o arquivo (fora do site público) quando a conferência abriu com 10 pontos ou mais (`LIMITE_PONTOS_FALHA`) ou quando o analista corrigiu item ou total de um PDF com texto. Escaneado só pelos pontos (dígito trocado no OCR é esperado). O analista também pode usar "Reportar erro de leitura" na conferência. O master vê, baixa, põe na biblioteca ou descarta. O contador do menu soma falhas em aberto e documentos da biblioteca que pioraram.
- **Biblioteca:** documentos reais (PDF com texto ou planilha, nunca escaneado) com os valores certos confirmados por um master: pela conferência da leitura (sem registrar falha) ou pelos valores que o analista já conferiu. Entram por uma leitura com falha ou pelo botão "pôr na biblioteca" na lista de documentos do processo.
- **Versão do leitor:** é o `?v=` do `pdfgrade.js` no `index.html` (`VERSAO_LEITOR`). Quando um master entra e a versão mudou, o Confere relê a biblioteca sozinho (sem IA), grava o resultado e guarda o da versão anterior para dizer se piorou ou melhorou.
- **Antes de publicar mudança no leitor** (`pdfgrade.js`, `leitorpdf.js`, leitura de invoice e packing em `base.js`): rode `node testes/biblioteca.mjs tests/biblioteca/<pacote>.json`. O pacote sai da tela ("Baixar pacote para teste"; peça ao Norton se não houver cópia em `tests/biblioteca/`). Tem documentos do cliente: fica só em `tests/`. Saída com código 1 = algum documento piorou em relação à versão publicada: não publique. `--detalhe` lista as diferenças; `--estrito` falha também com documento ainda diferente do conferido.

## Testes

- **Pasta `tests/`:** fica fora do repositório (`.gitignore`) porque tem documentos reais da Eletra. O site é público pelo GitHub Pages, então **nunca coloque dados de clientes no repositório**.
- **Motor:** roda no Node. Por exemplo, `node -e "const C = require('./js/nucleo/regras.js'); ..."`; monte dados sintéticos para testar uma regra.
- **Tela:** Playwright com Chrome headless e o Supabase falso de `testes/mock-supabase.js`:
  - sirva os arquivos do disco com `page.route('http://localhost:8765/**', ...)`;
  - troque `js/vendor/supabase.js` pelo mock;
  - responda `functions/v1/confere-leitura` com `{"configurada": false}`;
  - o login do mock é qualquer e-mail com a senha `teste1234`, e o banco falso fica em `window.__DB`.
- **Produção:** não grave dados de teste no Supabase de produção.

## Publicação

1. Rode os testes que couberem e confira a sintaxe: `node -e "new Function(require('fs').readFileSync('js/app.js','utf8'))"`. Mudança no leitor de PDF ou planilha: rode antes o teste da biblioteca de leitura (`testes/biblioteca.mjs`, ver acima).
2. Troque o `?v=` no `index.html`.
3. Commit com mensagem em português explicando o porquê e push em `main`.
4. Ao terminar, conte ao Norton o que muda para quem usa e lembre do Ctrl+F5. Quando mudar uma regra ou uma tela, avise para ele atualizar o documento "Ágil Confere · Fases e verificações" e o manual do time.
