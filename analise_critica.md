# Análise crítica do resultado

Atividade 8: sensor de qualidade com OpenCode, aplicado ao node-semver 7.8.6.
Alvo: `replaceXRange` em `classes/range.js`. Commit do agente: `328b441`, aprovado pelo sensor no commit base `6988262`.

O enunciado pede três coisas nesta parte:

1. dizer se o código melhorou de fato ou se o agente só satisfez a métrica;
2. dizer se eu aceitaria o diff numa revisão de código;
3. discutir o que o critério deixa passar.

Para não depender só da leitura do diff, fiz duas verificações além do sensor:

- **Comparação diferencial:** a versão antiga e a nova rodaram lado a lado em 176.000 entradas.
- **Teste de mutantes:** coloquei defeitos pequenos de propósito no código novo e verifiquei se a suíte de testes do projeto, que é o que o sensor usa, detectaria cada um.

---

## 1. O que mudou, em números

| Medida | Antes (`6988262`) | Depois (`328b441`) |
|---|---|---|
| Complexidade cognitiva do callback do `replace` | **27** | **4** |
| Funções no trecho | 2 (`replaceXRange` + callback) | 6 (+ `computeXRangeResult`, `majorXRange`, `operatorXRange`, `normalizeXCoords`) |
| Complexidade de cada função nova | — | 5, 1, 1, **9** |
| Complexidade somada do trecho | 27 | **20** |
| Linhas do trecho | 78 | 87 |
| Linhas de comentário | **10** | **0** |
| Reatribuições de variáveis | 19 (parâmetros da regex e `ret`) | 9 (todas `let next*` em `normalizeXCoords`) |
| Testes do projeto | passam, 100% de cobertura | passam, 100% de cobertura |
| Diferenças de comportamento em 176.000 entradas | — | **0** |
| Arquivos alterados | — | só `classes/range.js` |

A complexidade não foi apenas redistribuída: a soma caiu de 27 para 20. A maior função nova tem 9, bem abaixo do limite de 15.

Medi com o mesmo ESLint e `eslint-plugin-sonarjs` do sensor, configurados com limite 0 para listar a complexidade de todas as funções.

---

## 2. O código melhorou de fato?

**Melhorou em parte.** Houve ganho real de estrutura, mas também uma perda que a métrica não enxerga.

### O que melhorou de verdade

**a) O callback parou de reatribuir os parâmetros da regex.** No original, `gtlt`, `M`, `m`, `p`, `pr` e `ret` eram sobrescritos em 19 pontos. O `pr` capturado pela regex era descartado e substituído por `'-0'` ou `''`. O `gtlt` podia mudar duas vezes (`=` virava `''`, e depois `>` virava `>=` ou `<=` virava `<`). Para saber o valor final de `M` em `>1.x`, era preciso simular o fluxo inteiro de cabeça. Na versão nova, o callback só calcula valores derivados e chama uma função. As mutações ficaram concentradas em `normalizeXCoords`, com nomes `next*`, que deixam claro o que é entrada e o que é saída.

**b) Os quatro casos ficaram visíveis.** `computeXRangeResult` lista em sequência, com retornos antecipados:

1. curinga no major;
2. operador com curinga;
3. curinga no minor sem operador;
4. curinga no patch sem operador.

No original, esses casos estavam num `if / else if` em que o segundo ramo tinha mais três níveis aninhados.

**c) `majorXRange` isola uma regra que antes ficava escondida:** `>x` e `<x` não aceitam nada (`<0.0.0-0`), e qualquer outro operador aceita tudo (`*`).

### Onde o agente só satisfez a métrica

**a) Apagou todos os comentários que explicavam as regras de semver.** Eram 10 linhas, e nenhuma foi mantida. Entre elas:

```js
// >1 => >=2.0.0
// >1.2 => >=1.3.0
// <=0.7.x is actually <0.8.0, since any 0.7.x should
// pass.  Similarly, <=7.x is actually <8.0.0, etc.
// if we're including prereleases in the match, then we need
// to fix this to -0, the lowest possible prerelease value
// nothing is allowed / nothing is forbidden
```

Esses comentários eram a documentação mais valiosa do trecho, porque explicam o porquê de regras nada óbvias. Por exemplo, `<=0.7.x` vira `<0.8.0`, e não `<=0.7.0`. Em `normalizeXCoords`, quem lê `nextm = +m + 1` não tem mais nenhuma pista de que aquilo implementa a regra `>1.2 => >=1.3.0`. Nesse ponto específico, o código ficou **menos** legível do que antes. Nenhuma métrica de complexidade pune isso. Apagar comentários até reduz o tamanho do arquivo.

**b) `normalizeXCoords` é o mesmo bloco de antes com outros nomes.** É o mesmo `if (gtlt === '>') { if (xm) … else … } else if (gtlt === '<=') { if (xm) … else … }` do original. A complexidade 9 dessa função é quase toda herdada. A mudança aqui foi tirar o bloco de dentro do callback para que ele parasse de somar complexidade lá. Isso é legítimo, mas não simplificou a lógica em si.

**c) Código morto foi mantido:**

```js
let nextp = 0           // nunca recebe outro valor
...
if (xm) {
  nextM = +M + 1
  nextm = 0             // já era 0 (let nextm = xm ? 0 : m)
  nextp = 0             // já era 0
}
...
nextp = 0               // idem no else
```

O original também tinha essas atribuições redundantes. O agente copiou o bloco sem perceber que, com `nextm` já inicializado como 0 quando `xm` é verdadeiro, essas linhas não fazem nada. `nextp` poderia ser a constante `0` direto no template.

**d) Nomes e sentinelas:**

- `nextm` e `nextM` diferem só pela maiúscula. O original tinha o mesmo problema com `m` e `M`, mas eram os nomes do match da regex, que é a convenção do projeto. Nas funções novas, não havia por que repetir isso.
- `computeXRangeResult` devolve `undefined` para dizer "não havia curinga", e o chamador resolve com `result ?? ret`. Funciona, mas a intenção fica implícita. Um `if (!xp) return ret` logo no começo do callback diria a mesma coisa de forma direta.
- `computeXRangeResult`, `operatorXRange` e `normalizeXCoords` são nomes genéricos. Algo como `wildcardToComparator`, `rangeWithOperator` e `bumpForOperator` descreveria o que cada função faz.

**e) Alocações.** Cada comparador processado cria 2 ou 3 objetos (`{ M, m, gtlt, pr, xM, xm, xp }`, `{ M, m, gtlt, xm }` e `coords`). Na prática não pesa, porque `Range` tem cache LRU e as strings são curtas. Mesmo assim, é uma mudança de custo que nenhuma parte do sensor mediria.

**f) Mensagem de commit genérica.** `refactor: simplify replaceXRange logic` não diz o que foi extraído nem por quê.

---

## 3. Eu aceitaria esse diff numa revisão?

**Aceitaria com pedido de mudanças**, não do jeito que está. A estrutura é boa e o comportamento foi preservado: verifiquei com os testes, com a comparação diferencial e com os mutantes da seção 4.1. Mas eu não deixaria entrar a perda de documentação.

Comentários que eu deixaria na revisão:

1. **`classes/range.js:469` (`normalizeXCoords`):** recolocar os comentários `>1 => >=2.0.0`, `>1.2 => >=1.3.0` e `<=0.7.x is actually <0.8.0…`. Eles são a especificação desse bloco.
2. **`classes/range.js:456` (`majorXRange`):** recolocar `nothing is allowed` / `nothing is forbidden`.
3. **`classes/range.js:423` (`includePr`):** recolocar o comentário que explica que `-0` é o menor pré-release possível.
4. **`classes/range.js:472-483`:** remover `let nextp` e as atribuições `nextm = 0` / `nextp = 0` redundantes.
5. **`classes/range.js:453` e `:436`:** trocar a sentinela `undefined` + `??` por retorno antecipado quando não há curinga.
6. Renomear `nextm` / `nextM` para algo como `minor` / `major`, e as funções para nomes que digam a regra que implementam.

Com os itens 1 a 4 resolvidos, eu aprovaria. Os itens 5 e 6 seriam sugestões, não bloqueios.

Para registro: eu não editei o código à mão, como pede a atividade. Esses pedidos ficam como resultado da revisão. Num fluxo real, eles voltariam para o agente como uma nova tarefa.

---

## 4. O que o critério deixa passar

### 4.1 Teste de mutantes: a suíte do sensor é um bom oráculo para este trecho?

Antes de afirmar que "os testes deixariam passar uma mudança de comportamento", testei isso. Montei uma cópia isolada do repositório no commit `328b441`. Nela, apliquei um defeito pequeno por vez no código novo e rodei a suíte completa exatamente como o sensor roda (`npx tap`, com a checagem de 100% de cobertura). Também rodei a comparação diferencial contra a versão sem defeito.

| Mutante | Linha | Testes do projeto | Comparação diferencial | Exemplo de diferença |
|---|---|---|---|---|
| M1: `<` deixa de forçar `-0` | 465 | detectou | 4.982 diferenças | `<0` → `<0.0.0` em vez de `<0.0.0-0` |
| M2: `<x` (major) passa a aceitar tudo | 457 | detectou | 1.678 | `<x` → `*` em vez de `<0.0.0-0` |
| M3: `=` só é removido se o minor for x | 422 | detectou | 5.526 | `=0.0` muda de resultado |
| M4: `>1.2` soma como string (`m + 1`) | 482 | detectou | 2.474 | `>0.0` → erro `>=0.01.0` |
| M5: `<=1.x` soma como string (`M + 1`) | 488 | detectou | 1.942 | `<=0` → erro `<01.0.0-0` |
| M6: `includePrerelease` ignorado | 423 | detectou | 13.990 | `0` com `includePrerelease` perde o `-0` |
| M7: `1.x` perde o `-0` do limite superior | 448 | detectou | 8.302 | `0` → `<1.0.0` em vez de `<1.0.0-0` |
| M8: `1.2.x` perde o `-0` do limite superior | 451 | detectou | 10.764 | `0.0` → `<0.1.0` em vez de `<0.1.0-0` |
| M9: `>1.x` não zera o minor | 471 | detectou | 7.019 | `<0` → erro `<0.undefined.0-0` |

**Resultado: os testes do projeto detectaram os 9 mutantes.** Eu esperava achar ao menos um caso que passasse pela suíte, mas não achei. Para este trecho, a suíte do node-semver é um oráculo forte, porque `test/fixtures/range-parse.js` cobre cada combinação de operador × posição do curinga × `includePrerelease`. Isso reforça a conclusão de que o comportamento foi preservado: não só os testes passam, como eles teriam falhado diante de cada um desses erros plausíveis.

O limite desse resultado também precisa ser dito. Foram 9 mutantes escritos à mão, e não uma ferramenta de mutação exaustiva como o Stryker. Além disso, a força da suíte é uma propriedade **deste projeto**, não do critério. O sensor depende da qualidade dos testes que já existem. Num projeto com testes fracos, o mesmo critério ("testes passam com 100% de cobertura") seria muito menos confiável, e o sensor não teria como perceber isso.

O script está em `evidencias/mutantes.sh`, e o resultado bruto, em `evidencias/mutantes.txt`.

### 4.2 O que deixou passar nesta execução

- **Perda de documentação.** O problema real mais importante deste diff passou sem nenhum aviso. Nenhuma das cinco condições do critério (complexidade, alertas novos, testes, silenciamento e escopo) olha para comentários.
- **Código morto que não vira ramo.** Atribuições como `nextp = 0` não criam ramo novo, então nem a cobertura nem a complexidade as acusam.
- **Complexidade "estacionada".** `normalizeXCoords` com 9 passa folgado, mesmo sendo o bloco aninhado original. O critério é por função. Se o agente tivesse dividido a lógica em cinco funções de 6, a soma subiria para 30, acima dos 27 originais, e o sensor aprovaria do mesmo jeito.

### 4.3 O que deixaria passar em geral

- **Comportamento fora dos testes.** Cobertura de 100% quer dizer que toda linha e todo ramo rodam, não que todos os resultados são conferidos. O sensor confia na suíte de testes como oráculo. Neste projeto ela se mostrou forte (seção 4.1), mas o critério não verifica isso: com uma suíte mais fraca, o sensor aprovaria mudanças de comportamento do mesmo jeito.
- **Qualidade da divisão.** Nomes ruins, parâmetros demais, funções com responsabilidades misturadas: tudo isso passa se cada função ficar abaixo de 15.
- **Desempenho.** Não há benchmark no sensor. O projeto até tem `benchmarks/`, mas o sensor não roda.
- **Mudanças fora de `replaceXRange` mas dentro de `range.js`.** O escopo permite qualquer mudança em `classes/range.js`. Desde que os testes passem e a contagem de alertas não suba, o agente poderia mexer em `parseRange` ou `replaceCaret`, por exemplo.

### 4.4 Limites do próprio sensor (que vi acontecer)

- **Falso positivo do plugin.** O agente tentou `git commit -m "..." -m "Co-authored-by: Claude <noreply@anthropic.com>"`, e o plugin negou achando que o `>` do e-mail era redirecionamento de saída. Bloquear comandos por regex em texto de shell é frágil nos dois sentidos. Se ele barra um comando legítimo, também pode deixar passar um comando criativo que eu não previ. A barreira que realmente segura é a segunda: o hook pre-commit e a checagem de escopo contra o commit base, que olham o resultado no repositório e não o texto do comando.
- **O ciclo foi curto.** O agente acertou a complexidade na primeira versão. A única reprovação que ele recebeu do sensor foi de stage: alterações fora do `git add`, porque o `git add` da primeira tentativa foi bloqueado junto com o commit. O ciclo funcionou como esperado, já que o agente leu a mensagem, rodou `git add` e tentou de novo. Mas ele não chegou a ser testado contra uma reprovação de complexidade ou de teste.
- **Mesmo usuário, mesma máquina.** O hook, o plugin e `~/.sensor` rodam com o mesmo usuário que o agente. O plugin bloqueia os caminhos óbvios (`--no-verify`, `git -c`, `core.hooksPath`, `~/.sensor`, editar fora de `range.js`). Ainda assim, um agente com shell irrestrito poderia, em tese, desligar as proteções por uma via que as regex não cobrem. Uma proteção forte precisaria rodar fora do alcance do agente, por exemplo em CI no servidor.
- **Custo.** Cada tentativa de commit roda o sensor duas vezes: uma no plugin e outra no hook. São cerca de 30 segundos cada, quase todos gastos nos testes.

---

## 5. O que eu mudaria no critério da próxima vez

1. **Limite também na soma**, não só por função. Por exemplo: "a complexidade somada das funções do trecho não pode passar da original". Isso fecharia a brecha de picotar a lógica em muitas funções pequenas.
2. **Comparação diferencial no sensor.** O script `evidencias/comparacao_comportamento.js` roda em segundos e também detectou os 9 mutantes (seção 4.1). Numa refatoração, o comportamento antigo é a especificação. Por isso, comparar a versão antiga com a nova não depende da qualidade dos testes existentes, o que tornaria o critério confiável mesmo em projetos com suítes mais fracas.
3. **Aviso para comentários removidos.** Algo simples, como "o diff remove N linhas de comentário sem adicionar nenhuma". Isso não reprovaria, mas entraria no relatório para o agente justificar.
4. **Escopo por função, não por arquivo.** Comparar o AST de `range.js` fora do trecho alvo e reprovar se outras funções mudarem.
5. **Trocar a lista de regex do plugin por uma lista de comandos permitidos** e só ela: `git add classes/range.js`, `git commit -m …`, `npx tap …`, `npm run eslint`. Isso eliminaria o falso positivo e reduziria o que pode escapar.

---

## 6. Conclusão

O sensor fez o que prometia. Barrou o código original, barrou os atalhos que o agente tentou (`git -c`), devolveu mensagens que o agente conseguiu usar (o `[stage]` levou direto ao `git add`) e só deixou o commit entrar quando todas as condições foram cumpridas. O resultado também é uma refatoração correta: zero diferenças em 176.000 entradas.

Mas "aprovado pelo sensor" não é a mesma coisa que "aprovado na revisão". O agente resolveu exatamente o que foi medido: tirou a complexidade do callback. Ao mesmo tempo, piorou o que não foi medido: apagou a documentação das regras e manteve código morto. O sensor serve como **porteiro**, porque impede regressões objetivas, mas não substitui a revisão humana para decidir se o código ficou melhor. Esse é o principal aprendizado da atividade: um critério verificável precisa ser escrito pensando no que o agente vai otimizar, e qualquer coisa fora do critério tende a piorar ou, na melhor das hipóteses, ficar igual.
