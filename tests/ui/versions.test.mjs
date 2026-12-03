// Comparing versions before an update (src/plugins/appVersions.js), run with Node:
//   pnpm test:ui        or        node --test tests/ui
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isMajorJump, majorOf, releaseNotesUrl, tagOf, updateNotice, wouldGoBack } from '../../src/plugins/appVersions.js'

test('the tag of an image', () => {
  assert.equal(tagOf('nginx:1.2'), '1.2')
  assert.equal(tagOf('nginx'), 'latest')
  assert.equal(tagOf('registry.example:5000/team/app'), 'latest')
  assert.equal(tagOf('registry.example:5000/team/app:v2@sha256:abc'), 'v2')
})

test('the major number of plain versions, with a v and with suffixes', () => {
  assert.equal(majorOf('2'), 2)
  assert.equal(majorOf('1.14.5'), 1)
  assert.equal(majorOf('v2.0.0'), 2)
  assert.equal(majorOf('v2.0.0-rc1'), 2)
  assert.equal(majorOf('10.10-alpine'), 10)
  assert.equal(majorOf('1.14.5-ls123'), 1)
  assert.equal(majorOf('4.8.1.2'), 4)
})

test('latest, names and dates have no major number', () => {
  for (const tag of ['latest', 'stable', 'nightly', 'release-2.0', '', undefined, null]) assert.equal(majorOf(tag), null, String(tag))
  // A year is not a major version
  for (const tag of ['2023.10.0', '2024.1', '20231015', '2023-10-15', 'v2023.10.0']) assert.equal(majorOf(tag), null, tag)
})

test('year.month versions, as Ubuntu images and some date tags, are not major versions', () => {
  for (const tag of ['22.04', '24.04', '24.04-alpine','v25.01.1', '23.05.2']) assert.equal(majorOf(tag), null, tag)
  assert.equal(isMajorJump('22.04', '24.04'), false)
  assert.equal(isMajorJump('v24.12.1', 'v25.01.1'), false)
  // Plain versions with two digits stay what they are
  assert.ok(isMajorJump('22.12.0', '24.0.0'))
  assert.ok(isMajorJump('9.0', '10.01'))
})

test('a new major version is a jump', () => {
  assert.ok(isMajorJump('1.9.3', '2.0.0'))
  assert.ok(isMajorJump('v1.9.3', 'v2.0.0'))
  assert.ok(isMajorJump('1', '2'))
  assert.ok(isMajorJump('27.1.3', '28.0.0-alpine'))
  assert.ok(isMajorJump('0.9', '1.0'))
  assert.ok(isMajorJump('1.14.5-ls1', '2.0.0-ls2'))
})

test('the same major, or going down, is not a jump', () => {
  assert.equal(isMajorJump('1.2.0', '1.3.0'), false)
  assert.equal(isMajorJump('1.9', '1.10'), false)
  assert.equal(isMajorJump('2.0.0', '2.0.0-rc1'), false)
  assert.equal(isMajorJump('2.0.0', '1.9.0'), false)
  assert.equal(isMajorJump('v1.2', '1.3'), false)
})

test('when it cannot be told, it is not said to be a jump', () => {
  assert.equal(isMajorJump('latest', '2.0.0'), false)
  assert.equal(isMajorJump('1.0.0', 'latest'), false)
  assert.equal(isMajorJump('2023.10.0', '2024.1.0'), false)
  assert.equal(isMajorJump('20231015', '20240101'), false)
  assert.equal(isMajorJump('1.0', '2024.1.0'), false)
  assert.equal(isMajorJump('', '2'), false)
  assert.equal(isMajorJump(undefined, undefined), false)
})

test('release notes: the releases page of a GitHub project', () => {
  assert.equal(releaseNotesUrl('https://github.com/jc21/nginx-proxy-manager'), 'https://github.com/jc21/nginx-proxy-manager/releases')
  assert.equal(releaseNotesUrl('https://github.com/jc21/nginx-proxy-manager.git'), 'https://github.com/jc21/nginx-proxy-manager/releases')
  assert.equal(releaseNotesUrl('https://github.com/linuxserver/docker-obsidian/'), 'https://github.com/linuxserver/docker-obsidian/releases')
  assert.equal(releaseNotesUrl('https://github.com/a/b/tree/main/docker'), 'https://github.com/a/b/releases')
})

test('release notes: another site gives its project page, and nothing unreliable gives nothing', () => {
  assert.equal(releaseNotesUrl('https://gitlab.com/team/app'), 'https://gitlab.com/team/app')
  for (const source of ['', undefined, 'github.com/a/b', 'http://github.com/a/b', 'https://github.com/a', 'https://github.com',
    'https://user:pass@github.com/a/b', 'https://example.com/', 'javascript:alert(1)', 'https://example.com/a?x=1']) {
    assert.equal(releaseNotesUrl(source), '', String(source))
  }
})

test('the notice before an update', () => {
  assert.deepEqual(updateNotice('1.9.3', '2.0.0', 'https://github.com/a/b'), { major: true, from: '1.9.3', to: '2.0.0', url: 'https://github.com/a/b/releases' })
  assert.deepEqual(updateNotice('1.9.3', '1.10.0'), { major: false, from: '1.9.3', to: '1.10.0', url: '' })
})

test('going back is still told apart from going forward', () => {
  assert.ok(wouldGoBack('2.0.0', '1.9.0'))
  assert.equal(wouldGoBack('1.9.0', '2.0.0'), false)
})
