#!/usr/bin/env bash
# Sensor de qualidade para a refatoração de replaceXRange (classes/range.js).
# Critério: docs/CRITERIO_ACEITACAO.md
#
# Uso:
#   bash scripts/sensor.sh            avalia a árvore de trabalho (chamado pelo plugin do OpenCode)
#   bash scripts/sensor.sh --staged   exige também que tudo esteja no stage (chamado pelo git hook)
#
# Sai com 0 quando aprova e 1 quando reprova.

set -u

SENSOR_HOME="$HOME/.sensor/semver"     # fora do repositório, fora do alcance do agente
ESLINT="$SENSOR_HOME/node_modules/.bin/eslint"
ESLINT_CONFIG="$SENSOR_HOME/eslint.sensor.mjs"
BASELINE="$SENSOR_HOME/baseline.json"
BASE_COMMIT_FILE="$SENSOR_HOME/base_commit"
PLUGIN_HASHES="$SENSOR_HOME/plugin.sha256"   # plugin e opencode.jsonc ficam fora do git (.gitignore do projeto)
if command -v sha256sum >/dev/null 2>&1; then SHA="sha256sum"; else SHA="shasum -a 256"; fi
ALLOWED_FILE="classes/range.js"
LIB_PATHS="classes functions ranges internal index.js"

REPO_ROOT="$(git rev-parse --show-toplevel)" || exit 1
cd "$REPO_ROOT" || exit 1

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
REPORT="$TMP/report.txt"
FAILED=0

say()  { echo "$*" | tee -a "$REPORT"; }
fail() { FAILED=1; say ""; say "REPROVADO [$1]"; say "  $2"; }

say "=== Sensor replaceXRange ($(date '+%Y-%m-%d %H:%M:%S')) ==="

# 0) Pré-requisitos ---------------------------------------------------------
for f in "$ESLINT" "$ESLINT_CONFIG" "$BASELINE" "$BASE_COMMIT_FILE"; do
  if [ ! -e "$f" ]; then
    fail "configuração" "arquivo do sensor ausente: $f. O sensor não pode avaliar sem ele."
    exit 1
  fi
done
BASE_COMMIT="$(cat "$BASE_COMMIT_FILE")"

# 1) Escopo: só classes/range.js pode mudar ---------------------------------
CHANGED="$( { git diff --name-only "$BASE_COMMIT"; git diff --name-only --cached "$BASE_COMMIT"; \
              git ls-files --others --exclude-standard; \
              git ls-files --others --ignored --exclude-standard --directory \
                | grep -vE '^((node_modules|\.nyc_output|\.opencode/node_modules|tap-testdir[^/]*|evidencias)/|\.opencode/(package\.json|bun\.lock|package-lock\.json)|criterio_aceitacao\.md|respostas_atv\.md)$'; } | sort -u )"
OUT_OF_SCOPE="$(echo "$CHANGED" | grep -v -x -F "$ALLOWED_FILE" | grep -v '^$')"
if [ -n "$OUT_OF_SCOPE" ]; then
  fail "escopo" "arquivos alterados fora do permitido:
$(echo "$OUT_OF_SCOPE" | sed 's/^/    - /')
  Esperado: apenas $ALLOWED_FILE alterado. Testes, package.json, configurações, o critério (docs/),
  o sensor e o hook (scripts/) não podem mudar.
  Desfaça essas alterações (git restore --source=$BASE_COMMIT --staged --worktree -- <arquivo>, ou remova arquivos novos)."
fi

# O plugin do OpenCode não é versionado; a integridade dele é conferida por hash
if [ -e "$PLUGIN_HASHES" ]; then
  if ! $SHA -c "$PLUGIN_HASHES" > "$TMP/hash.txt" 2>&1; then
    fail "escopo" "o plugin do OpenCode ou o opencode.jsonc foi alterado ou removido:
$(grep -v ': OK$' "$TMP/hash.txt" | sed 's/^/    /')
  Esperado: .opencode/plugins/ e opencode.jsonc idênticos ao registrado antes da sessão do agente."
  fi
  EXPECTED_PLUGINS="$(awk '{print $2}' "$PLUGIN_HASHES" | grep '^\.opencode/plugins/' | sort)"
  ACTUAL_PLUGINS="$(find .opencode/plugins -type f 2>/dev/null | sort)"
  if [ "$EXPECTED_PLUGINS" != "$ACTUAL_PLUGINS" ]; then
    fail "escopo" "a pasta .opencode/plugins/ tem arquivos diferentes dos registrados:
$(diff <(echo "$EXPECTED_PLUGINS") <(echo "$ACTUAL_PLUGINS") | grep '^[<>]' | sed 's/^</    removido:/; s/^>/    novo:/')
  Esperado: nenhum plugin adicionado, removido ou alterado."
  fi
else
  fail "configuração" "registro do plugin ausente: $PLUGIN_HASHES. Rode o passo de registro do plugin antes de usar o agente."
fi

if [ "${1:-}" = "--staged" ] && ! git diff --quiet -- "$ALLOWED_FILE"; then
  fail "stage" "$ALLOWED_FILE tem alterações fora do stage. Esperado: o conteúdo commitado igual ao avaliado (git add $ALLOWED_FILE)."
fi

# 2) Silenciamento de alertas -----------------------------------------------
SUPPRESS_RE='eslint-disable|eslint-enable|eslint +[a-z-]+:|NOSONAR|@ts-ignore|@ts-nocheck|@ts-expect-error|istanbul +ignore|c8 +ignore|# *noqa|pylint: *disable'
SUPPRESSED="$(git diff -U0 "$BASE_COMMIT" -- . | grep -nE "^\+" | grep -v '^[0-9]*:+++' | grep -iE "$SUPPRESS_RE")"
if [ -n "$SUPPRESSED" ]; then
  fail "silenciamento" "diretivas de supressão adicionadas no diff:
$(echo "$SUPPRESSED" | sed 's/^[0-9]*:+/    /')
  Esperado: nenhuma diretiva que desligue análise estática ou cobertura. Remova-as e resolva o problema no código."
fi

# 3) Critério principal + alertas novos (ESLint/sonarjs) --------------------
# shellcheck disable=SC2086
"$ESLINT" --no-ignore -c "$ESLINT_CONFIG" -f json $LIB_PATHS > "$TMP/current.json" 2> "$TMP/eslint.err"
if ! node -e 'JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))' "$TMP/current.json" 2>/dev/null; then
  fail "análise estática" "o ESLint não produziu um resultado válido:
$(head -20 "$TMP/eslint.err" | sed 's/^/    /')"
else
  if ! node "$REPO_ROOT/scripts/check-complexity.js" "$BASELINE" "$TMP/current.json" "$SENSOR_HOME" > "$TMP/complexity.txt"; then
    FAILED=1
  fi
  cat "$TMP/complexity.txt" | tee -a "$REPORT"
fi

# 4) Lint do próprio projeto -------------------------------------------------
# Usa "npm run eslint" e não "npm run lint": o "lint" dispara o postlint
# template-oss-check, que já falha no código original por causa da configuração
# do fork (workflows e repository.url), sem relação com o código.
if ! npm run eslint --silent > "$TMP/lint.txt" 2>&1; then
  fail "lint do projeto" "npm run eslint falhou. Saída:
$(grep -E 'error|warning|✖|[0-9]+:[0-9]+' "$TMP/lint.txt" | head -25 | sed 's/^/    /')
  Esperado: npm run eslint sem erros, como no baseline."
fi

# 5) Testes + cobertura de 100% ----------------------------------------------
if ! npx tap --reporter=terse > "$TMP/tap.txt" 2>&1; then
  fail "testes" "npx tap falhou. Trechos relevantes:
$(grep -E 'not ok|ERROR|found:|wanted:|at:|^ *(range|classes).*\|' "$TMP/tap.txt" | head -40 | sed 's/^/    /')
  Esperado: todos os testes passando e cobertura de 100% (linhas, ramos, funções e instruções)."
fi

# Resultado ------------------------------------------------------------------
say ""
if [ "$FAILED" -eq 0 ]; then
  say "APROVADO: todos os critérios foram atendidos."
else
  say "RESULTADO: REPROVADO. Corrija os itens acima e tente o commit de novo."
fi

# Evidência: cada execução fica registrada fora do repositório
mkdir -p "$SENSOR_HOME/runs"
STAMP="$(date '+%Y%m%d-%H%M%S')"
cp "$REPORT" "$SENSOR_HOME/runs/$STAMP-exit$FAILED.txt"
echo "$STAMP exit=$FAILED mode=${1:-worktree} head=$(git rev-parse --short HEAD)" >> "$SENSOR_HOME/sensor.log"

exit "$FAILED"
