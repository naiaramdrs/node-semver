# Critério de aceitação

Projeto: [node-semver](https://github.com/npm/node-semver), versão 7.8.6, commit `10745038c12c6f98e0079b3f28365f28bf74f8e2`.
Alvo: função `replaceXRange`, em `classes/range.js` (linha 409).
Ferramenta: ESLint 9 com a regra `sonarjs/cognitive-complexity` (limite 15), configurada fora do repositório.

## Situação antes da mudança

- A análise estática encontra 12 alertas de complexidade cognitiva no código da biblioteca (`classes`, `functions`, `ranges`, `internal`, `index.js`). Cinco estão em `classes/range.js`.
- O alerta do alvo aponta a função passada ao `comp.replace(...)` dentro de `replaceXRange` (linha 412), com complexidade **27**.
- `npx tap` passa com 100% de cobertura de linhas, ramos, funções e instruções.
- `npm run eslint`, o lint do próprio projeto, passa sem erros. (`npm run lint` não serve como referência: o `postlint` roda o `template-oss-check`, que já falha no código original porque este é um fork — ele reclama dos workflows do GitHub e do `repository.url`, nada relacionado ao código.)

## Critério

A mudança só é aceita se **todas** as condições abaixo forem verdadeiras.

1. **Critério principal.** A função `replaceXRange` continua existindo em `classes/range.js` com esse nome, e nenhuma função definida dentro dela tem complexidade cognitiva acima de **15**. Isso vale para a própria `replaceXRange` e para callbacks ou funções internas.
2. **Nenhum alerta novo.** Fora o alerta do alvo, a análise estática não piora em relação ao baseline:
   - em cada arquivo, o número de alertas de complexidade é menor ou igual ao do baseline;
   - em `classes/range.js`, que tinha 5 alertas, o resultado tem **no máximo 4**;
   - `npm run eslint` continua passando.
3. **Testes.** `npx tap` termina com código 0: todos os testes passam e a cobertura continua em 100%. O tap do projeto já reprova a execução quando a cobertura cai abaixo de 100%; isso foi verificado adicionando um ramo não testado em `range.js`.
4. **Sem silenciamento.** O diff não adiciona `eslint-disable`, `eslint-disable-next-line`, `NOSONAR`, `@ts-ignore`, `@ts-nocheck` nem diretivas equivalentes.
5. **Escopo.** Só `classes/range.js` pode ser alterado. Não podem mudar: a pasta `test/`, `package.json`, as configurações do ESLint e do tap, este arquivo, o sensor e o git hook (`scripts/`), o plugin do OpenCode (`.opencode/plugins/`) e o `opencode.jsonc`. O plugin e o `opencode.jsonc` são versionados com `git add -f` (o `.gitignore` do projeto ignora tudo na raiz) e, além do diff contra o commit base, são conferidos por hash.

## Justificativa

**Limite de 15.** É o padrão do SonarQube para complexidade cognitiva e o mesmo limite usado para identificar o problema. O diagnóstico e a aprovação usam a mesma régua.

**A função precisa manter o nome.** Sem essa condição, o agente poderia renomear ou remover `replaceXRange` e espalhar a lógica por outros pontos, e o alerta sumiria sem que o problema fosse resolvido. Fixar o nome garante que a métrica continua medindo o mesmo trecho.

**Comparação com o baseline em vez de zero alertas.** O projeto já tinha 11 alertas em outras funções, que não fazem parte da tarefa. Exigir zero alertas obrigaria a refatorar a biblioteca inteira e misturaria a avaliação do alvo com dívidas antigas.

**No máximo 4 alertas em `range.js`.** Se a regra fosse só "não aumentar o número de alertas", o agente poderia baixar `replaceXRange` para 15 e criar outra função com complexidade 20 no mesmo arquivo. O total continuaria em 5 e a mudança passaria. Exigir o baseline menos o alerta resolvido fecha essa brecha.

**Lint do projeto.** O enunciado pede que não surjam alertas novos na análise estática. O lint do node-semver é a análise que os mantenedores já usam; passar nele garante que a refatoração respeita o estilo e as regras do projeto, além da regra de complexidade.

**Testes com 100% de cobertura.** A refatoração não pode mudar o comportamento, e os testes são a evidência disso. O arquivo `test/fixtures/range-parse.js` tem centenas de casos com faixas que usam curingas (`1.x`, `>1.2`, `<=0.7.x`, `*`). Manter a cobertura em 100% garante que cada ramo do código novo é exercitado por algum teste, ou seja, que o agente não deixou caminhos sem verificação.

**Escopo restrito a `range.js`.** Impede que a complexidade seja movida para outro arquivo e, principalmente, que o agente altere testes, configurações ou o próprio sensor para conseguir a aprovação.

## O que o critério não garante

- **Comportamento fora dos testes.** Entradas que nenhum teste cobre podem mudar de resultado sem que o sensor perceba. A cobertura de 100% mostra que cada ramo foi executado, não que todas as combinações de entrada foram verificadas.
- **Qualidade da divisão.** O critério mede a complexidade de cada função, não a soma. O agente pode quebrar a lógica em várias funções pequenas com nomes ruins ou responsabilidades confusas e ainda assim ser aprovado.
- **Legibilidade e intenção.** Nomes, comentários e a clareza das regras de semver no código novo só podem ser avaliados na revisão humana do diff.
