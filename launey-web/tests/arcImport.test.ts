import assert from 'node:assert/strict'
import test from 'node:test'
import { parseArcImportPayload } from '../src/lib/arcImport.ts'

const url = (title: string, id?: string) => ({ type: 'url', id, title, url: `https://${title}.example` })
const folder = (...items: unknown[]) => ({ type: 'folder', items })
const parse = (...items: unknown[]) => parseArcImportPayload({ spaces: [{ id: 's', items }] })![0].tiles

test('flattening Arc folders retains every URL with missing IDs, in order', () => {
  const raw = [url('outside'), folder(folder(url('left')), folder(url('right')), url('end'))]
  const tiles = parse(...raw)
  const parent = tiles[1]
  assert.equal(parent.kind, 'folder')
  if (parent.kind !== 'folder') {
    throw Error('expected folder')
  }
  assert.deepEqual(parent.items.map((tile) => tile.title), ['left', 'right', 'end'])
  const ids = [...tiles, ...parent.items].map((tile) => tile.id)
  assert.ok(ids.every(Boolean))
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(parse(...raw), tiles)
})

test('real IDs win over generated IDs, and a duplicate ID does not discard a link', () => {
  const tiles = parse(url('missing'), folder(url('a', 's-url-1'), url('b', 's-url-1')), url('tail', 's-url-1~2'))
  const group = tiles[1]
  if (group.kind !== 'folder') {
    throw Error('expected folder')
  }
  assert.deepEqual(group.items.map((tile) => tile.title), ['a', 'b'])
  assert.equal(group.items[0].id, 's-url-1')
  assert.equal(tiles[2].id, 's-url-1~2')
  const ids = [...tiles, ...group.items].map((tile) => tile.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('deep folder nesting does not change order or require recursive calls', () => {
  let branch = folder(url('leaf', 'original'))
  for (let i = 0; i < 10_000; i++) branch = folder(branch)
  const [tile] = parse(null, folder(), folder(branch, { type: 'url', url: '' }, url('last')))
  if (tile.kind !== 'folder') {
    throw Error('expected folder')
  }
  assert.deepEqual(tile.items.map((tile) => tile.title), ['leaf', 'last'])
  assert.equal(tile.items[0].id, 'original')
})
