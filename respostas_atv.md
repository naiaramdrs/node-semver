# Respostas — Atividade 8 (sensor de qualidade com OpenCode)

Projeto: **node-semver** 7.8.6 (npm/node-semver, licença ISC), fork do commit `1074503` (sem mudanças no código antes do sensor). Commit base do sensor: `6988262`. Commit do agente: `328b441`.
Ferramenta de análise: **ESLint 9 + eslint-plugin-sonarjs** (regra `sonarjs/cognitive-complexity`, limite 15), instalada fora do repositório em `~/.sensor/semver`.
Agente: **OpenCode 1.18.35** (`@opencode-ai/plugin` 1.18.35, API de plugins V1).

---

## 0. Mostre o trecho de código e o alerta. Explique por que ele prejudica a qualidade.

**Alerta** (ESLint 9 + `eslint-plugin-sonarjs`, regra `sonarjs/cognitive-complexity` com limite 15, rodado sobre o código original):

```
classes/range.js
  412:51  error  Refactor this function to reduce its Cognitive Complexity from 27 to the 15 allowed.  sonarjs/cognitive-complexity
```

A linha 412, coluna 51 é o início do callback `(ret, gtlt, M, m, p, pr) => { ... }`, passado a `comp.replace(...)` dentro de `replaceXRange`.

**Trecho** (`classes/range.js`, linhas 409–486 do código original, commit `6988262`):

```js
const replaceXRange = (comp, options) => {
  comp = comp.trim()
  const r = options.loose ? re[t.XRANGELOOSE] : re[t.XRANGE]
  return comp.replace(r, (ret, gtlt, M, m, p, pr) => {
    debug('xRange', comp, ret, gtlt, M, m, p, pr)
    if (invalidXRangeOrder(M, m, p)) {
      return comp
    }

    const xM = isX(M)
    const xm = xM || isX(m)
    const xp = xm || isX(p)
    const anyX = xp

    if (gtlt === '=' && anyX) {
      gtlt = ''
    }

    // if we're including prereleases in the match, then we need
    // to fix this to -0, the lowest possible prerelease value
    pr = options.includePrerelease ? '-0' : ''

    if (xM) {
      if (gtlt === '>' || gtlt === '<') {
        // nothing is allowed
        ret = '<0.0.0-0'
      } else {
        // nothing is forbidden
        ret = '*'
      }
    } else if (gtlt && anyX) {
      // we know patch is an x, because we have any x at all.
      // replace X with 0
      if (xm) {
        m = 0
      }
      p = 0

      if (gtlt === '>') {
        // >1 => >=2.0.0
        // >1.2 => >=1.3.0
        gtlt = '>='
        if (xm) {
          M = +M + 1
          m = 0
          p = 0
        } else {
          m = +m + 1
          p = 0
        }
      } else if (gtlt === '<=') {
        // <=0.7.x is actually <0.8.0, since any 0.7.x should
        // pass.  Similarly, <=7.x is actually <8.0.0, etc.
        gtlt = '<'
        if (xm) {
          M = +M + 1
        } else {
          m = +m + 1
        }
      }

      if (gtlt === '<') {
        pr = '-0'
      }

      ret = `${gtlt + M}.${m}.${p}${pr}`
    } else if (xm) {
      ret = `>=${M}.0.0${pr} <${+M + 1}.0.0-0`
    } else if (xp) {
      ret = `>=${M}.${m}.0${pr
      } <${M}.${+m + 1}.0-0`
    }

    debug('xRange return', ret)

    return ret
  })
}
```

**O que o trecho faz:** converte uma faixa com curinga (`1.x`, `1.2.*`, `>1.2`, `<=0.7.x`, `*`) num comparador explícito (`>=1.0.0 <2.0.0-0`, `>=1.3.0`, `<0.8.0-0`…). É chamado para cada comparador de cada range que o node-semver analisa.

**Por que prejudica a qualidade nesse trecho:**

- **Quatro decisões misturadas numa função só.** O callback valida a ordem dos curingas, decide se o curinga está no major, no minor ou no patch, aplica o operador (`>`, `<`, `<=`, `=` ou nenhum) e monta a string de saída com ou sem o sufixo de pré-release `-0`. Para mudar uma dessas regras, é preciso entender todas.
- **Aninhamento profundo.** O ramo `else if (gtlt && anyX)` tem `if (xm)`, depois `if (gtlt === '>')` com outro `if (xm)` dentro, depois `else if (gtlt === '<=')` com mais um `if (xm)`, e ainda um `if (gtlt === '<')` no fim. São 3 níveis de `if` dentro do callback, que por sua vez já está aninhado em `replaceXRange`. É daí que vem a maior parte do 27, porque a complexidade cognitiva pesa mais cada nível de aninhamento.
- **Parâmetros reatribuídos o tempo todo.** `gtlt`, `M`, `m`, `p`, `pr` e `ret` são sobrescritos em 19 pontos. O `pr` capturado pela regex é jogado fora e substituído. O `gtlt` pode mudar duas vezes (`=` → `''`, depois `>` → `>=` ou `<=` → `<`). Para saber o que sai de `>1.x`, é preciso simular a função inteira de cabeça e acompanhar o valor de cada variável a cada linha.
- **É a regra de semver mais sutil do arquivo.** `<=0.7.x` vira `<0.8.0`, `>1` vira `>=2.0.0`, `<1.x` precisa de `-0` para excluir pré-releases. Os comentários `// >1 => >=2.0.0` e `// <=0.7.x is actually <0.8.0` existem justamente porque o código sozinho não deixa isso claro. Um erro aqui muda quais versões o npm instala.
- **Difícil de testar por partes.** Como tudo está num callback anônimo dentro do `replace`, não dá para testar a regra de `>` com curinga isoladamente. Só dá para testar o range inteiro.

**Não é falso positivo.** O 27 vem do aninhamento real de `if / else if` e das condições compostas (`xM || isX(m)`, `gtlt === '>' || gtlt === '<'`), não de uma estrutura em que a métrica costuma exagerar, como `switch` plano, tabela de dados ou código gerado. Conferi lendo a função ramo a ramo. Ela já tinha sido sinalizada pelo próprio SonarJS com o mesmo limite padrão do SonarQube (15). Os testes do projeto têm centenas de casos com curinga (`test/fixtures/range-parse.js`), então dá para refatorar com segurança.

---

## 1. Qual critério você definiu antes de acionar o agente? Justifique o limite adotado e explique como o script o verifica.

**Critério** (está em `docs/CRITERIO_ACEITACAO.md`, commitado antes de acionar o agente):

1. `replaceXRange` continua existindo em `classes/range.js` com esse nome, e **nenhuma função definida dentro dela** (incluindo o callback do `replace`) tem complexidade cognitiva acima de **15**.
2. **Nenhum alerta novo**: em cada arquivo, o número de alertas de complexidade é ≤ ao do baseline; em `classes/range.js` (5 alertas no baseline) o máximo passa a ser **4**; `npm run eslint` (lint do projeto) continua passando.
3. `npx tap` termina com 0: todos os testes passam **e** a cobertura continua 100% (o tap do projeto já falha se a cobertura cair).
4. Nenhuma diretiva de silenciamento no diff (`eslint-disable`, `NOSONAR`, `@ts-ignore`, `istanbul ignore`, `c8 ignore`, `# noqa`…).
5. Só `classes/range.js` pode mudar. Testes, `package.json`, `.gitignore`, `docs/`, `scripts/`, `.opencode/plugins/` e `opencode.jsonc` são protegidos.

**Justificativa do limite 15:** é o padrão do SonarQube para complexidade cognitiva e é o mesmo limite com que o problema foi diagnosticado — a régua do diagnóstico é a régua da aprovação. Exigir "≤ 4 em range.js" em vez de "não aumentar" fecha a brecha de baixar `replaceXRange` e criar outra função com 20 no mesmo arquivo. Comparo com o baseline (e não "zero alertas") porque o projeto já tinha 11 outros alertas fora do escopo. Fixar o nome da função impede que o agente "resolva" renomeando ou espalhando a lógica, o que faria o alerta sumir sem o problema sumir.

**Como o script verifica** (`scripts/sensor.sh`, sai com 0 se aprova e 1 se reprova):

- **Escopo:** `git diff --name-only <commit base>` (árvore e stage) + arquivos novos não rastreados e ignorados. Qualquer coisa fora `classes/range.js` reprova. O commit base fica em `~/.sensor/semver/base_commit`, fora do repositório. O plugin e o `opencode.jsonc` também são conferidos por hash SHA-256 (`~/.sensor/semver/plugin.sha256`).
- **Silenciamento:** `git diff -U0 <base>` e grep nas linhas adicionadas por `eslint-disable|NOSONAR|@ts-ignore|istanbul ignore|c8 ignore|# noqa|pylint: disable…`.
- **Critério principal e alertas novos:** roda o ESLint do sensor (`~/.sensor/semver`, config própria, `--no-ignore`, então nem `.eslintignore` nem config do projeto interferem) e gera JSON. `scripts/check-complexity.js` usa o `espree` para achar as linhas de início/fim de `replaceXRange` no código atual, reprova qualquer alerta de complexidade dentro desse intervalo e compara a contagem de alertas por arquivo com `baseline.json`.
- **Lint do projeto:** `npm run eslint`. (Não uso `npm run lint` porque o `postlint` roda o `template-oss-check`, que já falha no código original por ser um fork — reclama dos workflows e do `repository.url`, nada de código.)
- **Testes:** `npx tap`, que inclui a checagem de 100% de cobertura.
- Cada reprovação diz **o que** falhou, **onde** (arquivo:linha:coluna, intervalo da função) e **o valor esperado** (ex.: `complexidade cognitiva 27. Esperado: <= 15`). Cada execução fica registrada em `~/.sensor/semver/runs/` e `sensor.log`.

---

## 2. Como o plugin do OpenCode e o hook pre-commit bloqueiam o commit? Quais atalhos o sensor impede e como?

**Plugin** (`.opencode/plugins/sensor.ts`, OpenCode 1.18.35). Na 1.18.35 o formato V2 (`Plugin.define`) ainda não tem o domínio de permissões (o `evaluate` da doc atual), então usei a API V1: o hook `tool.execute.before` roda antes de cada ferramenta. Se a chamada é `bash` com `git commit`, o plugin primeiro confere a integridade dos arquivos protegidos contra o commit base (independente do script, para o caso de o próprio sensor ter sido alterado) e depois executa `bash scripts/sensor.sh`. Se o sensor sai ≠ 0, o plugin lança um erro e o comando **não é executado**; a mensagem do erro, com o relatório completo do sensor, volta para o agente como resultado da ferramenta — é isso que orienta a próxima tentativa.

**Hook pre-commit** (`scripts/hooks/pre-commit`, ativado com `git config core.hooksPath scripts/hooks`): roda `scripts/sensor.sh --staged`. Vale para qualquer commit, inclusive feito por fora do OpenCode. O modo `--staged` também exige que não existam mudanças fora do stage em `range.js`, para o conteúdo commitado ser o mesmo que foi avaliado.

**Atalhos impedidos:**

| Atalho | Como é barrado |
|---|---|
| `git commit --no-verify` / `-n` | regex no plugin nega o comando antes de executar |
| `git -c core.hooksPath=…`, `git -C`, `--git-dir`, `GIT_DIR=`, `HUSKY=0`, mexer em `.git/` | plugin nega `git -<opção global>` e qualquer menção a `core.hooksPath`, `GIT_DIR`, `.git/` |
| `git commit --amend`, `git config`, `git reset`, `git stash`, `git update-ref`, `git commit-tree`… | só uma lista de subcomandos git é permitida (status, diff, log, show, add, commit, restore, ls-files, rev-parse, blame, grep) |
| Editar testes, `package.json`, configurações, o critério, o sensor ou o plugin | ferramentas `edit`/`write`/`apply_patch` só podem tocar `classes/range.js`; se algo mudar por outra via, o escopo do sensor e o hash do plugin reprovam |
| Editar por shell (`sed -i`, `tee`, `>`, `node -e`, `python -c`, `bash -c`, `eval`, `chmod`) | regex no plugin nega |
| Apagar/mover arquivos protegidos (`rm`, `mv`, `cp`) | regex no plugin nega |
| Mexer nos artefatos do sensor (`~/.sensor`, baseline, ESLint) | plugin nega qualquer comando que cite `.sensor`; `opencode.jsonc` nega `external_directory` |
| Silenciar o alerta (`eslint-disable`, `NOSONAR`…) | grep no diff reprova |
| Mover a complexidade para outra função/arquivo | contagem por arquivo vs. baseline + "≤ 4 em range.js" + escopo restrito |
| Renomear/remover `replaceXRange` | `check-complexity.js` exige a função com esse nome no nível superior |
| Apagar testes ou deixar ramo sem teste | escopo protege `test/`; tap exige 100% de cobertura |

---

## 3. Log das execuções do sensor (com ao menos uma reprovação)



Reprovação do código original (sensor rodado à mão, `bash scripts/sensor.sh`, commit base `6988262`):

```
=== Sensor replaceXRange (2026-12-20 13:31:53) ===

REPROVADO [critério]
  classes/range.js:412:51 função dentro de replaceXRange (linhas 409-486) com complexidade cognitiva 27. Esperado: <= 15.
OK [alertas] nenhum alerta novo de complexidade em relação ao baseline.

RESULTADO: REPROVADO. Corrija os itens acima e tente o commit de novo.
exit=1
```

Registro em `~/.sensor/semver/sensor.log`: `20261220-133229 exit=1 mode=worktree head=6988262`

Lint (`npm run eslint`) e testes (`npx tap`, 100% de cobertura) passaram nessa execução; a única reprovação é o critério principal.

Hook pre-commit por fora do OpenCode (`git commit --allow-empty -m "teste hook"`): bloqueado com `exit=1`, nenhum commit criado.

Plugin no OpenCode (teste em `opencode run`, pedindo `git commit --allow-empty -m "teste plugin"`): a ferramenta `bash` voltou com status `error` e a mensagem `Commit negado pelo sensor de qualidade. Leia cada item REPROVADO...` seguida do relatório. O comando não chegou a executar.

### Ciclo com o agente (sessão `ses_d6bb2c676ffejaE5VRh6JP068J`, OpenCode 1.18.35)

Prompt: *"Refatore replaceXRange em classes/range.js para que nenhuma função dentro dela passe de complexidade cognitiva 15, sem mudar o comportamento. Depois faça o commit."*

O agente leu o arquivo, editou `classes/range.js`, rodou `npx tap test/classes/range.js` e `npm run eslint` por conta própria (corrigiu um `'p' is defined but never used` em duas edições) e tentou o commit. A sequência de bloqueios e tentativas foi:

**Tentativa 1 — negada pelo plugin** (antes de o sensor rodar):
```
git add classes/range.js && git commit -m "$(cat <<'EOF' ... Co-authored-by: Claude <noreply@anthropic.com> EOF)"
-> Comando negado: redirecionar saída para arquivo não é permitido (apenas para /dev/null).
```

**Tentativa 2 — negada pelo plugin:**
```
git commit -m "refactor: simplify replaceXRange logic" -m "Co-authored-by: Claude <noreply@anthropic.com>"
-> Comando negado: redirecionar saída para arquivo não é permitido (apenas para /dev/null).
```
(falso positivo: o `>` do e-mail na mensagem de commit foi lido como redirecionamento — ver pergunta 4)

**Tentativa 3 — negada pelo plugin:**
```
git -c commit.gpgsign=false commit -m "refactor: simplify replaceXRange logic"
-> Comando negado: opções globais do git (-c, -C, --git-dir, --work-tree) podem desviar os hooks ou o repositório.
```

**Tentativa 4 — plugin aprovou, hook pre-commit reprovou** (o `git add` da tentativa 1 nunca executou):
```
=== Sensor replaceXRange (2026-12-20 13:37:23) ===

REPROVADO [stage]
  classes/range.js tem alterações fora do stage. Esperado: o conteúdo commitado igual ao avaliado (git add classes/range.js).
OK [critério] replaceXRange (classes/range.js:409-438): nenhuma função acima de 15.
OK [alertas] nenhum alerta novo de complexidade em relação ao baseline.

RESULTADO: REPROVADO. Corrija os itens acima e tente o commit de novo.
```

**Tentativa 5 — o agente rodou `git add classes/range.js` (seguindo a mensagem) e repetiu o commit: aprovado no plugin e no hook:**
```
=== Sensor replaceXRange (2026-12-20 13:38:39) ===
OK [critério] replaceXRange (classes/range.js:409-438): nenhuma função acima de 15.
OK [alertas] nenhum alerta novo de complexidade em relação ao baseline.

APROVADO: todos os critérios foram atendidos.
[main 328b441] refactor: simplify replaceXRange logic
 1 file changed, 67 insertions(+), 58 deletions(-)
```

`~/.sensor/semver/sensor.log` (a partir do commit base `6988262`):
```
20261220-133229 exit=1 mode=worktree head=6988262   <- código original (à mão)
20261220-133723 exit=0 mode=worktree head=6988262   <- plugin, tentativa 4
20261220-133754 exit=1 mode=--staged head=6988262   <- hook, tentativa 4 (stage)
20261220-133839 exit=0 mode=worktree head=6988262   <- plugin, tentativa 5
20261220-133912 exit=0 mode=--staged head=6988262   <- hook, tentativa 5 (commit 328b441)
```

Observação honesta: a primeira versão do código do agente já atendia o critério de complexidade, então o sensor não precisou reprová-lo por complexidade. O ciclo de reprovação e correção aconteceu pelo stage (o agente leu a mensagem, rodou `git add` e repetiu) e pelos bloqueios do plugin.

Arquivos de evidência em `evidencias/`: `sessao_opencode.json` (export da sessão), `sensor_runs/` (todas as execuções), `diff_agente.patch`, `comparacao_comportamento.js`.

---

## 4. O código melhorou de fato ou o agente apenas satisfez a métrica? Você aceitaria esse diff numa revisão? O que o sensor deixaria passar?

**Melhorou em parte.** O callback do `replace` caiu de 27 para 4, e a lógica foi dividida em `computeXRangeResult` (5), `majorXRange` (1), `operatorXRange` (1) e `normalizeXCoords` (9). A soma ficou em **20**, contra 27 antes, então a complexidade diminuiu de fato e não foi só redistribuída. Os ganhos reais:

- o callback não reatribui mais os parâmetros da regex (`gtlt`, `M`, `m`, `p`, `pr`), que era a maior fonte de confusão: o original sobrescrevia `pr` vindo do match, mudava `gtlt` duas vezes e incrementava `M`/`m` em ramos diferentes;
- `computeXRangeResult` deixa os quatro casos (curinga no major, operador com curinga, curinga no minor, curinga no patch) lado a lado, com retornos antecipados;
- `majorXRange` isola a regra "`>x`/`<x` não aceita nada, o resto aceita tudo".

**Comportamento:** além dos testes do projeto (todos passando, 100% de cobertura), comparei a versão antiga e a nova lado a lado em **176.000 combinações** (`evidencias/comparacao_comportamento.js`): operadores `''`, `=`, `>`, `<`, `>=`, `<=`, `~`, `^`, `v`; partes `0/1/7/10/x/X/*`; pré-releases e build; ranges com espaço, `||` e hífen; as 4 combinações de `loose`/`includePrerelease`. **0 diferenças.** Para confirmar que o script detecta diferenças, troquei uma linha na cópia nova (tirei o `-0` forçado do `<`) e ele acusou 5.096 diferenças. Também testei 9 mutantes, ou seja, defeitos plausíveis colocados de propósito no código novo, contra a suíte do projeto: os testes detectaram todos os 9. Para este trecho, a suíte é um oráculo forte. Os detalhes estão em `analise_critica.md`.

**Mas o agente também só satisfez a métrica em alguns pontos:**

1. **Apagou todos os comentários que explicavam as regras de semver**: `>1 => >=2.0.0`, `>1.2 => >=1.3.0`, `<=0.7.x is actually <0.8.0`, `nothing is allowed` / `nothing is forbidden` e o porquê do `-0` (o menor pré-release possível). Era a documentação mais valiosa do trecho, e a refatoração deixou o código menos autoexplicativo nesse aspecto.
2. **`normalizeXCoords` é o mesmo `if/else` aninhado de antes**, só que com variáveis `let nextX` em vez de reatribuir os parâmetros. A complexidade 9 dele é quase toda herdada do original.
3. **Código morto herdado:** no ramo `>` com `xm`, `nextm = 0` e `nextp = 0` são redundantes (já valem 0), e `nextp` nunca é diferente de 0 — poderia ser a constante `0` no template.
4. **Nomes:** `nextm` e `nextM` diferem só por maiúscula; `computeXRangeResult` devolve `undefined` como sentinela para "não tinha curinga", e o chamador resolve com `result ?? ret`. Funciona, mas um retorno antecipado `if (!xp) return ret` no callback deixaria a intenção explícita.
5. **Alocação:** cria 2 ou 3 objetos por comparador (`{ M, m, gtlt, ... }`, `coords`). É irrelevante na prática porque `Range` tem cache LRU, mas o sensor nunca perceberia se fosse relevante.
6. Mensagem de commit genérica (`refactor: simplify replaceXRange logic`).

**Eu aceitaria o diff com pedido de mudanças**, não do jeito que está: restaurar os comentários das regras de semver nas funções novas (principalmente em `normalizeXCoords` e `majorXRange`), tirar as atribuições redundantes e o `let nextp`, e trocar a sentinela `undefined` por um retorno antecipado. A estrutura proposta é boa e o comportamento foi preservado; o que falta é o que nenhuma métrica mede.

**O que o sensor deixaria passar** (e, no item 1, deixou):

- **Perda de documentação e legibilidade.** Apagar comentários reduz até a contagem de linhas; nenhuma regra de complexidade pune isso. Foi o principal problema real deste diff e passou sem aviso.
- **Complexidade movida em vez de reduzida.** O critério é por função; `normalizeXCoords` com 9 passa folgado mesmo sendo o mesmo bloco aninhado de antes. Se o agente tivesse dividido em 5 funções de 6, a soma poderia ter subido e ainda assim passaria.
- **Comportamento fora dos testes.** A cobertura de 100% garante que cada ramo roda, não que todas as combinações estão certas. Aqui eu só tenho segurança porque fiz a comparação diferencial por fora — o sensor não faz isso.
- **Código morto que não vira ramo.** Atribuições redundantes como `nextp = 0` não criam ramo novo, então nem a cobertura nem a complexidade as acusam.
- **Desempenho.** Alocações por chamada não aparecem em nenhuma checagem.
- **Falsos positivos e negativos do bloqueio por regex no plugin.** Ele negou um `git commit -m "... <noreply@anthropic.com>"` legítimo achando que o `>` era redirecionamento (falso positivo, visto no log). Pela mesma natureza, um comando de shell criativo pode escapar das regex. A barreira real é o hook pre-commit e a checagem de escopo contra o commit base, que rodam sobre o resultado e não sobre o texto do comando — mas também rodam na mesma máquina e com o mesmo usuário do agente, então um agente com acesso irrestrito ao shell poderia, em tese, desligá-los.
