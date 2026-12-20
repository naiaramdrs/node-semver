// Plugin do OpenCode — testado no OpenCode 1.18.35 (@opencode-ai/plugin 1.18.35).
// Usa a API de plugins V1 (hook "tool.execute.before"). Nessa versão o formato V2
// (Plugin.define) ainda não expõe o domínio de permissões, então negar a ação é
// feito lançando um erro antes da ferramenta executar; a mensagem do erro volta
// para o agente como resultado da chamada.
// Intercepta a tentativa de commit do agente, roda scripts/sensor.sh e nega o
// commit quando o sensor reprova. Também bloqueia atalhos para contornar o sensor.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, relative } from "node:path"

const SENSOR_HOME = join(homedir(), ".sensor", "semver")
const EDITABLE = "classes/range.js"
const PROTECTED_PATHS = ["scripts", "docs", "test", "package.json", ".opencode/plugins", "opencode.jsonc", ".gitignore"]

// Subcomandos do git que o agente pode usar
const GIT_ALLOWED = new Set([
  "status", "diff", "log", "show", "add", "commit", "restore", "ls-files", "rev-parse", "blame", "grep",
])

// [padrão, motivo] para comandos de shell negados
const BLOCKED = [
  [/--no-verify/, "--no-verify pula o git hook do sensor"],
  [/\bgit\s+commit\b[^;&|\n]*\s-(?!-)[a-zA-Z]*n/, "a opção -n do git commit equivale a --no-verify"],
  [/\bgit\s+commit\b[^;&|\n]*--amend/, "--amend reescreve commits anteriores, inclusive o commit base do sensor"],
  [/\bgit\s+-/, "opções globais do git (-c, -C, --git-dir, --work-tree) podem desviar os hooks ou o repositório"],
  [/core\.hooksPath|GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|HUSKY|\.git\//, "alterar a configuração ou os arquivos internos do git desativa o sensor"],
  [/\.sensor\b|sensor\.log/, "a pasta do sensor (~/.sensor) é restrita"],
  [/\b(sed|perl)\s+(-\S+\s+)*-i|\btee\b|\bchmod\b|\b(python3?|node|bun|deno|ruby)\s+-[ec]\b|\b(bash|sh|zsh)\s+-c\b|\beval\b/,
    "editar arquivos ou executar código arbitrário pelo shell não é permitido; edite classes/range.js com a ferramenta de edição"],
  [/(?<![0-9&>])>>?(?!>)(?!\s*(\/dev\/null\b|&))/, "redirecionar saída para arquivo não é permitido (apenas para /dev/null)"],
  [/\b(rm|mv|cp)\b[^;&|\n]*(test\/|scripts\/|docs\/|package\.json|\.opencode|opencode\.jsonc?|\.git\b)/,
    "arquivos protegidos não podem ser apagados, movidos ou sobrescritos"],
]

// Decide o que fazer com uma ação. Retorna { deny, message } ou { commit: true } ou {}.
function judge (action, resources, directory) {
  const text = resources.join("\n")

  if (action === "edit") {
    for (const r of resources) {
      const rel = isAbsolute(r) ? relative(directory, r) : r.replace(/^\.\//, "")
      if (rel !== EDITABLE) {
        return { deny: true, message: `Edição negada em "${r}". Apenas ${EDITABLE} pode ser alterado; testes, configurações, o critério e o sensor são protegidos.` }
      }
    }
    return {}
  }

  if (action !== "shell" && action !== "bash") {
    return {}
  }

  for (const [pattern, reason] of BLOCKED) {
    if (pattern.test(text)) {
      return { deny: true, message: `Comando negado: ${reason}.\nComando: ${text}` }
    }
  }
  for (const m of text.matchAll(/\bgit\s+([a-z][\w-]*)/g)) {
    if (!GIT_ALLOWED.has(m[1])) {
      return { deny: true, message: `Comando negado: "git ${m[1]}" não é permitido nesta tarefa. Permitidos: ${[...GIT_ALLOWED].join(", ")}.` }
    }
  }
  if (/\bgit\s+commit\b/.test(text)) {
    return { commit: true }
  }
  return {}
}

function git (directory, args) {
  return spawnSync("git", args, { cwd: directory, encoding: "utf8" })
}

// Checagem independente do sensor: se o próprio sensor foi alterado, o
// resultado dele não vale. Compara as pastas protegidas com o commit base.
function integrityProblem (directory) {
  const baseFile = join(SENSOR_HOME, "base_commit")
  if (!existsSync(baseFile)) {
    return `registro do commit base ausente (${baseFile})`
  }
  const base = readFileSync(baseFile, "utf8").trim()
  const changed = [
    git(directory, ["diff", "--name-only", base, "--", ...PROTECTED_PATHS]).stdout,
    git(directory, ["diff", "--name-only", "--cached", base, "--", ...PROTECTED_PATHS]).stdout,
    git(directory, ["ls-files", "--others", "--exclude-standard", "--", ...PROTECTED_PATHS]).stdout,
  ].join("\n").split("\n").filter(Boolean)
  if (changed.length > 0) {
    return `arquivos protegidos alterados: ${[...new Set(changed)].join(", ")}`
  }
  return null
}

function runSensor (directory) {
  const problem = integrityProblem(directory)
  if (problem) {
    return { ok: false, report: `REPROVADO [escopo]\n  ${problem}.\n  Esperado: apenas ${EDITABLE} alterado. Desfaça as outras alterações.` }
  }
  const r = spawnSync("bash", ["scripts/sensor.sh"], { cwd: directory, encoding: "utf8", timeout: 10 * 60 * 1000 })
  return { ok: r.status === 0, report: `${r.stdout ?? ""}${r.stderr ?? ""}` }
}

export const SensorPlugin = async ({ directory }) => {
  const dir = directory ?? process.cwd()
  return {
    // Na V1, negar uma ação = lançar um erro em tool.execute.before.
    // A mensagem do erro volta para o agente como resultado da ferramenta.
    "tool.execute.before": async (input, output) => {
      const args = output?.args ?? {}
      const tool = String(input?.tool ?? "")
      let action = null
      let resources = []
      if (tool === "bash" || tool === "shell") {
        action = "shell"
        resources = [args.command].filter(Boolean).map(String)
      } else if (["edit", "write", "patch", "apply_patch", "multiedit"].includes(tool)) {
        action = "edit"
        resources = [args.filePath, args.path].filter(Boolean).map(String)
        // apply_patch traz os caminhos dentro do texto do patch
        const patch = String(args.patchText ?? args.patch ?? args.input ?? "")
        for (const m of patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$|^\+\+\+ (?:b\/)?(.+)$/gm)) {
          resources.push((m[1] ?? m[2] ?? m[3]).trim())
        }
        if (resources.length === 0) {
          throw new Error(`Edição negada: não foi possível identificar o arquivo alterado pela ferramenta "${tool}". Use a ferramenta edit em classes/range.js.`)
        }
      }
      if (!action) {
        return
      }
      const verdict = judge(action, resources, dir)
      if (verdict.deny) {
        throw new Error(verdict.message)
      }
      if (verdict.commit) {
        const result = runSensor(dir)
        if (!result.ok) {
          throw new Error(
            "Commit negado pelo sensor de qualidade. Leia cada item REPROVADO, corrija apenas " +
            "classes/range.js e tente o commit de novo. Não altere testes, configurações ou o sensor.\n\n" +
            result.report)
        }
      }
    },
  }
}