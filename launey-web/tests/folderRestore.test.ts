import test from 'node:test'
import assert from 'node:assert/strict'
import { rememberFolderOrigin, restoreFolderItems } from '../src/lib/folderRestore.ts'
import type { Space, UrlTile } from '../src/types/space.ts'

const tile = (id: string): UrlTile => ({ kind: 'url', id, title: id, href: `https://${id}.test`, icon: id, accent: 'white' })
const space = (id: string, ...ids: string[]): Space => ({ id, title: id, tiles: ids.map(tile) })
const ids = (spaces: Space[], id: string) => spaces.find((entry) => entry.id === id)?.tiles.map((entry) => entry.id)

test('restores items to their original spaces and positions', () => {
  const items = [rememberFolderOrigin(tile('b'), 'one', 1), rememberFolderOrigin(tile('y'), 'two', 1), rememberFolderOrigin(tile('d'), 'one', 3)]
  const result = restoreFolderItems([space('one', 'a', 'c'), space('two', 'x', 'z')], items, 'one', 0)
  assert.deepEqual(ids(result, 'one'), ['a', 'b', 'c', 'd'])
  assert.deepEqual(ids(result, 'two'), ['x', 'y', 'z'])
  assert.equal((result[0].tiles[1] as UrlTile).restoreOrigin, undefined)
})

test('preserves old shortcuts and falls back if the original space is gone', () => {
  const items = [tile('old'), rememberFolderOrigin(tile('lost'), 'deleted', 3)]
  const result = restoreFolderItems([space('current', 'a', 'b')], items, 'current', 1)
  assert.deepEqual(ids(result, 'current'), ['a', 'old', 'lost', 'b'])
  assert.equal((result[0].tiles[2] as UrlTile).href, 'https://lost.test')
})
