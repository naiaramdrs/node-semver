// Parte do sensor: compara a análise de complexidade atual com o baseline
// e verifica o critério principal em replaceXRange.
// Uso: node scripts/check-complexity.js <baseline.json> <current.json> <SENSOR_HOME>
// Sai com 0 se aprovado, 1 se reprovado. Mensagens em stdout.

const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { relative, join } = require('node:path')

const [baselinePath, currentPath, sensorHome] = process.argv.slice(2)
const TARGET_FILE = 'classes/range.js'
const TARGET_FN = 'replaceXRange'
const LIMIT = 15
const RULE = 'sonarjs/cognitive-complexity'

// espree vem com o ESLint instalado fora do repositório
const sensorRequire = createRequire(join(sensorHome, 'package.json'))
const espree = sensorRequire('espree')

const root = process.cwd()
let failed = false
const out = (s = '') => console.log(s)
const fail = (tag, msg) => {
  failed = true
  out('')
  out(`REPROVADO [${tag}]`)
  out(`  ${msg}`)
}

const complexityOf = (m) => Number((m.message.match(/from (\d+)/) || [])[1])

function alertsByFile (path) {
  const result = new Map()
  for (const f of JSON.parse(readFileSync(path, 'utf8'))) {
    const file = relative(root, f.filePath)
    for (const m of f.messages) {
      if (m.fatal) {
        fail('análise estática', `${file}:${m.line} erro de sintaxe: ${m.message}`)
        continue
      }
      if (m.ruleId !== RULE) {
        continue
      }
      if (!result.has(file)) {
        result.set(file, [])
      }
      result.get(file).push({ line: m.line, column: m.column, complexity: complexityOf(m) })
    }
  }
  return result
}

// Linhas onde replaceXRange começa e termina no código atual
function findTarget () {
  const source = readFileSync(join(root, TARGET_FILE), 'utf8')
  let ast
  try {
    ast = espree.parse(source, { ecmaVersion: 'latest', sourceType: 'script', loc: true })
  } catch (e) {
    return { error: `não foi possível analisar ${TARGET_FILE}: ${e.message}` }
  }
  for (const node of ast.body) {
    if (node.type === 'FunctionDeclaration' && node.id?.name === TARGET_FN) {
      return { start: node.loc.start.line, end: node.loc.end.line }
    }
    if (node.type === 'VariableDeclaration') {
      for (const d of node.declarations) {
        if (d.id?.name === TARGET_FN && d.init &&
            ['ArrowFunctionExpression', 'FunctionExpression'].includes(d.init.type)) {
          return { start: d.init.loc.start.line, end: d.init.loc.end.line }
        }
      }
    }
  }
  return { error: `a função ${TARGET_FN} não existe mais no nível superior de ${TARGET_FILE}` }
}

const baseline = alertsByFile(baselinePath)
const current = alertsByFile(currentPath)

// 1) Critério principal
const target = findTarget()
if (target.error) {
  fail('critério', `${target.error}. Esperado: ${TARGET_FN} continua existindo em ${TARGET_FILE}, com esse nome, como função de nível superior.`)
} else {
  const inside = (current.get(TARGET_FILE) || [])
    .filter(a => a.line >= target.start && a.line <= target.end)
  if (inside.length > 0) {
    for (const a of inside) {
      fail('critério', `${TARGET_FILE}:${a.line}:${a.column} função dentro de ${TARGET_FN} ` +
        `(linhas ${target.start}-${target.end}) com complexidade cognitiva ${a.complexity}. Esperado: <= ${LIMIT}.`)
    }
  } else {
    out(`OK [critério] ${TARGET_FN} (${TARGET_FILE}:${target.start}-${target.end}): nenhuma função acima de ${LIMIT}.`)
  }
}

// 2) Alertas novos, arquivo por arquivo
const files = new Set([...baseline.keys(), ...current.keys()])
let newAlerts = false
for (const file of [...files].sort()) {
  const before = (baseline.get(file) || []).length
  const allowed = file === TARGET_FILE ? before - 1 : before
  const all = current.get(file) || []
  // os alertas dentro do alvo já são tratados pelo critério principal
  const now = file === TARGET_FILE && !target.error
    ? all.filter(a => a.line < target.start || a.line > target.end)
    : all
  if (now.length > allowed) {
    newAlerts = true
    const list = now.map(a => `    - ${file}:${a.line}:${a.column} complexidade ${a.complexity} (limite ${LIMIT})`).join('\n')
    fail('alerta novo', `${file} tem ${now.length} alerta(s) de complexidade; o máximo permitido é ${allowed} ` +
      `(baseline: ${before}${file === TARGET_FILE ? `, menos o alerta de ${TARGET_FN}` : ''}).\n` +
      `  Alertas atuais nesse arquivo:\n${list}\n` +
      '  Esperado: não criar funções novas, nem piorar outras, acima do limite.')
  }
}
if (!newAlerts) {
  out('OK [alertas] nenhum alerta novo de complexidade em relação ao baseline.')
}

process.exit(failed ? 1 : 0)
