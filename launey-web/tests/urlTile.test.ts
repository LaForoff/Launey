import assert from 'node:assert/strict'
import test from 'node:test'
import { getTileFallbackIcon, getTextIconDataUrl, getUrlTileDisplayIcon } from '../src/lib/urlTile.ts'

function svgText(icon: string) {
  const uri = getTextIconDataUrl(icon)
  assert.ok(uri.startsWith('data:image/svg+xml;charset=UTF-8,'))
  return decodeURIComponent(uri.slice(uri.indexOf(',') + 1)).match(/>([^<>]*)<\/text>/)?.[1]
}

test('the text-icon render path preserves initials and never splits emoji', () => {
  for (const [title, expected] of [
    ['🚀 Launch', '🚀L'],
    ['𐐷', '𐐏'],
    ['👩🏽‍💻 Lab', '👩🏽‍💻L'],
    ['🇵🇹 Porto', '🇵🇹P'],
    ['  новый   год снова ', 'НГ'],
    ['e\u0301 cole', 'E\u0301C'],
    ['   ', '?'],
  ]) {
    const icon = getUrlTileDisplayIcon({ id: '1', kind: 'url', href: '/', icon: '', accent: '', title })
    assert.equal(icon.type, 'text')
    assert.equal(svgText(icon.value), expected)
  }
})

test('custom text icons truncate at three graphemes and still escape XML', () => {
  assert.equal(svgText('AB😀C'), 'AB😀')
  assert.equal(svgText('👩🏽‍💻🇵🇹e\u0301z'), '👩🏽‍💻🇵🇹e\u0301')
  assert.equal(svgText('<&"'), '&lt;&amp;&quot;')
})

test('old saved or pasted unmatched surrogate halves become replacement characters', () => {
  assert.equal(svgText('\uD83DA\uDC00'), '�A�')
  assert.equal(getTileFallbackIcon('\uD83D saved'), '�S')
})
