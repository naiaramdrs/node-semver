const [oldDir, newDir] = process.argv.slice(2)
const OldRange = require(oldDir + '/classes/range.js')
const NewRange = require(newDir + '/classes/range.js')
const ops = ['', '=', '>', '<', '>=', '<=', '~', '^', 'v', '=v']
const parts = ['0', '1', '7', '10', 'x', 'X', '*']
const pres = ['', '-0', '-beta.1', '-rc']
const builds = ['', '+build.5']
const inputs = new Set()
for (const op of ops) for (const a of parts) {
  inputs.add(op + a)
  for (const b of parts) {
    inputs.add(`${op}${a}.${b}`)
    for (const c of parts) for (const pr of pres) for (const bd of builds) inputs.add(`${op}${a}.${b}.${c}${pr}${bd}`)
  }
}
// combinações com espaços e ||
const base = [...inputs]
for (let i = 0; i < 4000; i++) {
  const r = () => base[Math.floor(Math.random() * base.length)]
  inputs.add(`${r()} ${r()}`); inputs.add(`${r()} || ${r()}`); inputs.add(`${r()} - ${r()}`); inputs.add(` ${r()}  ${r()} `)
}
const optsList = [{}, { loose: true }, { includePrerelease: true }, { loose: true, includePrerelease: true }]
const run = (R, s, o) => { try { return new R(s, o).range } catch (e) { return 'THROW ' + e.message } }
let n = 0, diffs = 0
for (const s of inputs) for (const o of optsList) {
  n++
  const a = run(OldRange, s, o), b = run(NewRange, s, o)
  if (a !== b) { if (diffs++ < 10) console.log('DIFF', JSON.stringify(s), o, a, '|', b) }
}
console.log(`comparações: ${n}, diferenças: ${diffs}`)
