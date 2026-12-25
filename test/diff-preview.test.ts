/**
 * The diff file-preview address matches the host's session-file grammar for
 * repository-relative, absolute, encoded and Windows-spelled paths.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffFileAddress } from '../src/client/diff/file-preview.ts'

test('diff preview addresses join the repository root and encode each segment', () => {
  assert.equal(
    diffFileAddress('sess/1', '/home/me/repo', 'src/notes #1.md'),
    'dsh-resource://file/session/sess%2F1//home/me/repo/src/notes%20%231.md',
  )
  assert.equal(
    diffFileAddress('s', 'C:\\repo', 'src\\a.ts'),
    'dsh-resource://file/session/s/C:/repo/src/a.ts',
  )
  assert.equal(
    diffFileAddress('s', '/repo', '/absolute/file.ts'),
    'dsh-resource://file/session/s//absolute/file.ts',
  )
  assert.equal(
    diffFileAddress('s', undefined, 'relative/path.ts'),
    'dsh-resource://file/session/s/relative/path.ts',
  )
})
