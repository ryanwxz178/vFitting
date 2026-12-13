// This script reads only the public catalog, never the upstream gallery artwork.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { illustrate, rig } from './sync-poses.art.mjs'

const out = fileURLToPath(new URL('../public/poses/', import.meta.url))
function readCatalog() {
  const digest = '2383bf449fa8ddf42ecac8654aa67f679a0778ad49c28ebd26c215c1435ec0ad'
  const url = 'https://posewear.pages.dev/assets/poses.' + digest.slice(0, 10) + '.json'
  const json = execFileSync('curl', ['--fail', '--silent', '--show-error', '--max-time', '40', url], {
    encoding: 'utf8',
    maxBuffer: 5_000_000,
  })
  if (createHash('sha256').update(json).digest('hex') !== digest) {
    throw new Error('Mismatched poses catalog fingerprint')
  }

  const records = JSON.parse(json)
    .filter(p => !p.a && ['全身·标准', '上半身'].includes(p.line))
    .map(({ id, line, cat, zh, en }) => {
      if (!/^(full_single|upper80v2)_P\d{3}$/.test(id) || !cat || !zh || !en) {
        throw new Error('Review catalog format for ' + id)
      }
      return {
        id,
        name: zh,
        category: cat,
        thumb: '/poses/' + id + '.svg',
        reference: '/poses/' + id + '.svg',
        prompt: (line === '上半身' ? 'upper body gesture, ' : '') + en,
      }
    })

  const popular = [15, 17, 18, 16, 12, 24, 29, 22, 30].map(n => 'full_single_P0' + n)
  const rank = p => popular.includes(p.id) ? popular.indexOf(p.id) : p.category === '站姿' ? 50 : 100
  records.sort((a, b) => rank(a) - rank(b))
  return records
}

// node scripts/sync-poses.mjs --rigs regenerates only src/rigs.json offline.
const rigsOnly = process.argv.includes('--rigs')
const records = rigsOnly
  ? JSON.parse(await readFile(out + 'index.json', 'utf8'))
  : readCatalog()
if (records.length !== 98 || new Set(records.map(p => p.id)).size !== 98) {
  throw new Error('Review changes to the default single-person poses')
}
const drawings = records.map(p => [p.id, illustrate(p.id)])
if (new Set(drawings.map(([, svg]) => svg)).size !== drawings.length) {
  throw new Error('Unexpected duplicate artwork')
}
if (!rigsOnly) {
  await mkdir(out, { recursive: true })
  for (const [id, svg] of drawings) {
    await writeFile(out + id + '.svg', svg)
  }
  await writeFile(out + 'index.json', JSON.stringify(records, null, 2) + '\n')
} else {
  for (const [id, svg] of drawings) {
    if (await readFile(out + id + '.svg', 'utf8') !== svg) {
      throw new Error('Rig does not match bundled drawing for ' + id)
    }
  }
}
const rows = records.map(({id}) => '  ' + JSON.stringify(id) + ': ' + JSON.stringify(rig(id)))
await writeFile(new URL('../src/rigs.json', import.meta.url), '{\n' + rows.join(',\n') + '\n}\n')
console.log('Generated ' + records.length + (rigsOnly ? ' pose rigs' : ' poses, illustrations and rigs'))
