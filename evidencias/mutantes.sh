#!/usr/bin/env bash
# Roda cada mutante: aplica uma linha de sed numa cópia, roda a suíte do projeto (como o sensor) e a comparação diferencial.
S="$1"; OUT="$S/mutantes.txt"; : > "$OUT"
declare -a NAMES SEDS
NAMES+=("M1 '<' deixa de forçar -0");                 SEDS+=("465s/coords.gtlt === '<' ? '-0' : pr/pr/")
NAMES+=("M2 '<x' (major) passa a aceitar tudo");        SEDS+=("457s/gtlt === '>' || gtlt === '<'/gtlt === '>'/")
NAMES+=("M3 '=' só some se o minor for x");             SEDS+=("422s/gtlt === '=' \&\& xp/gtlt === '=' \&\& xm/")
NAMES+=("M4 '>1.2' soma como string (m + 1)");          SEDS+=("482s/+m + 1/m + 1/")
NAMES+=("M5 '<=1.x' soma como string (M + 1)");         SEDS+=("488s/+M + 1/M + 1/")
NAMES+=("M6 includePrerelease ignorado");              SEDS+=("423s/options.includePrerelease ? '-0' : ''/''/")
NAMES+=("M7 '1.x' perde o -0 do limite superior");     SEDS+=("448s/.0.0-0\`/.0.0\`/")
NAMES+=("M8 '1.2.x' perde o -0 do limite superior");   SEDS+=("451s/.0-0\`/.0\`/")
NAMES+=("M9 '>1.x' não zera o minor");                  SEDS+=("471s/let nextm = xm ? 0 : m/let nextm = m/")
for i in "${!NAMES[@]}"; do
  D="$S/mut_$i"; rm -rf "$D"; cp -a "$S/mutbase" "$D"
  sed -i "${SEDS[$i]}" "$D/classes/range.js"
  if cmp -s "$S/mutbase/classes/range.js" "$D/classes/range.js"; then echo "${NAMES[$i]}: SED NÃO APLICOU" >> "$OUT"; continue; fi
  (cd "$D" && npx tap --reporter=terse > tap.txt 2>&1); TAP=$?
  DIFFS=$(node "$S/diff.js" "$S/mutbase" "$D" | tail -1)
  EX=$(node "$S/diff.js" "$S/mutbase" "$D" | grep '^DIFF' | head -1)
  if [ $TAP -eq 0 ]; then T="SOBREVIVEU aos testes"; else T="morto pelos testes"; fi
  echo "${NAMES[$i]} | $T | $DIFFS | $EX" >> "$OUT"
  rm -rf "$D"
done
echo FIM >> "$OUT"
