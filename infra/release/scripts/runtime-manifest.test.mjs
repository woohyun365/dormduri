import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { gzipSync } from 'node:zlib';

import {
  NEXT_VOLATILE,
  nextLines,
  overlay,
  packageLines,
  readTar,
  runtimeManifest,
} from './runtime-manifest.mjs';

// ustar 묶음 하나. entry: { path, data?, type? ('0' 파일, '5' 디렉터리, '2' symlink), link? }.
function tar(entries) {
  const blocks = [];
  for (const { path, data = '', type = '0', link = '' } of entries) {
    const body = Buffer.from(data);
    const header = Buffer.alloc(512);
    const put = (value, offset, length) => header.write(value, offset, length, 'utf8');
    put(path, 0, 100);
    put('0000644\0', 100, 8);
    put('0000000\0', 108, 8);
    put('0000000\0', 116, 8);
    put(`${body.length.toString(8).padStart(11, '0')}\0`, 124, 12);
    put('00000000000\0', 136, 12);
    put('        ', 148, 8);
    put(type, 156, 1);
    put(link, 157, 100);
    put('ustar\0', 257, 6);
    put('00', 263, 2);
    const sum = header.reduce((total, byte) => total + byte, 0);
    put(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
    blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

// buildx OCI layout(index → image index → platform manifest·attestation manifest)을 만든다.
function layout(layers) {
  const root = mkdtempSync(join(tmpdir(), 'runtime-manifest-'));
  mkdirSync(join(root, 'blobs/sha256'), { recursive: true });
  const put = (data) => {
    const digest = `sha256:${createHash('sha256').update(data).digest('hex')}`;
    writeFileSync(join(root, 'blobs/sha256', digest.slice(7)), data);
    return digest;
  };
  const layerDescriptors = layers.map((entries) => ({
    mediaType: 'application/vnd.oci.image.layer.v1.tar+gzip',
    digest: put(gzipSync(tar(entries))),
  }));
  const image = put(JSON.stringify({ layers: layerDescriptors }));
  const attestation = put(JSON.stringify({ layers: [] }));
  const index = put(
    JSON.stringify({
      manifests: [
        { mediaType: 'application/vnd.oci.image.manifest.v1+json', digest: image },
        {
          mediaType: 'application/vnd.oci.image.manifest.v1+json',
          digest: attestation,
          annotations: {
            'vnd.docker.reference.type': 'attestation-manifest',
            'vnd.docker.reference.digest': image,
          },
        },
      ],
    }),
  );
  writeFileSync(
    join(root, 'index.json'),
    JSON.stringify({
      manifests: [{ mediaType: 'application/vnd.oci.image.index.v1+json', digest: index }],
    }),
  );
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const PNPM = 'app/node_modules/.pnpm';

test('the tar reader keeps paths, long pax names and link targets', () => {
  const long = `app/${'x'.repeat(120)}/file.js`;
  const pax = Buffer.from(`${(` path=${long}\n`.length + 3).toString()} path=${long}\n`);
  const entries = readTar(
    Buffer.concat([
      tar([{ path: 'PaxHeaders/file', data: pax.toString(), type: 'x' }]).subarray(0, -1024),
      tar([
        { path: 'ignored-short-name', data: 'a' },
        { path: 'app/link', type: '2', link: 'file.js' },
      ]),
    ]),
  );
  assert.deepEqual(
    entries.map(({ path, type, link }) => [path, type, type === '2' ? link : '']),
    [
      [long, '0', ''],
      ['app/link', '2', 'file.js'],
    ],
  );
});

test('layers overlay in order with whiteouts and opaque directories', () => {
  const files = overlay([
    [
      { path: 'app/a', data: Buffer.from('1'), type: '0' },
      { path: 'app/old/x', data: Buffer.from('2'), type: '0' },
      { path: 'app/keep/y', data: Buffer.from('3'), type: '0' },
    ],
    [
      { path: 'app/.wh.a', data: Buffer.alloc(0), type: '0' },
      { path: 'app/old/.wh..wh..opq', data: Buffer.alloc(0), type: '0' },
      { path: 'app/old/z', data: Buffer.from('4'), type: '0' },
    ],
  ]);
  assert.deepEqual([...files.keys()].sort(), ['app/keep/y', 'app/old/z']);
});

test('the package manifest lists external store packages, registry or not, and leaves workspace packages out', () => {
  const { root, cleanup } = layout([
    [
      { path: `${PNPM}/engine.io@6.6.4/node_modules/engine.io/package.json`, data: '{}' },
      { path: `${PNPM}/@nestjs+core@11.1.0_reflect-metadata@0.2.2/node_modules/x`, data: '' },
      { path: `${PNPM}/file+packages+database/node_modules/@repo/database/index.js`, data: '' },
      {
        path: `${PNPM}/@repo+shared@file+packages+shared/node_modules/@repo/shared/index.js`,
        data: '',
      },
      {
        path: `${PNPM}/left-pad@https+++codeload.github.com+example+left-pad+tar.gz+0a1b2c3/node_modules/left-pad/index.js`,
        data: '',
      },
      { path: `${PNPM}/node_modules/.modules.yaml`, data: '' },
      { path: `${PNPM}/lock.yaml`, data: '' },
      { path: 'app/dist/main.js', data: 'console.log(1)' },
    ],
  ]);
  try {
    const { lines, digest } = runtimeManifest('packages', root, '/app/node_modules/.pnpm');
    assert.deepEqual(lines, [
      '@nestjs+core@11.1.0_reflect-metadata@0.2.2',
      'engine.io@6.6.4',
      'left-pad@https+++codeload.github.com+example+left-pad+tar.gz+0a1b2c3',
    ]);
    assert.match(digest, /^sha256:[a-f0-9]{64}$/u);
    assert.throws(() => runtimeManifest('packages', root, '/app/missing'), /nothing under/u);
  } finally {
    cleanup();
  }
});

// 같은 tree를 두 번 build하면 BUILD_ID·preview key·server action 암호 key만 다르다.
function nextBuild({ buildId, preview, actionKey, chunk = 'chunk', release = 'comparison' }) {
  const next = 'app/apps/web/.next';
  return overlay([
    [
      { path: `${next}/BUILD_ID`, data: Buffer.from(buildId), type: '0' },
      {
        path: `${next}/prerender-manifest.json`,
        data: Buffer.from(
          JSON.stringify({
            preview: {
              previewModeId: preview[0],
              previewModeSigningKey: preview[1],
              previewModeEncryptionKey: preview[2],
            },
          }),
        ),
        type: '0',
      },
      {
        path: `${next}/server/server-reference-manifest.json`,
        data: Buffer.from(JSON.stringify({ encryptionKey: actionKey, node: {} })),
        type: '0',
      },
      {
        path: `${next}/static/${buildId}/_buildManifest.js`,
        data: Buffer.from(`self.__BUILD_MANIFEST={id:"${buildId}"}`),
        type: '0',
      },
      {
        path: `${next}/static/chunks/main.js`,
        data: Buffer.from(`${chunk};release="${release}"`),
        type: '0',
      },
      { path: 'app/apps/web/server.js', data: Buffer.from('require("next")'), type: '0' },
    ],
  ]);
}
const BUILD_A = {
  buildId: 'aaaaaaaaaaaaaaaaaaaa1',
  preview: ['p1aaaaaaaa', 's1aaaaaaaa', 'e1aaaaaaaa'],
  actionKey: 'k1aaaaaaaaaaaaaaaa',
};
const BUILD_B = {
  buildId: 'bbbbbbbbbbbbbbbbbbbb2',
  preview: ['p2bbbbbbbb', 's2bbbbbbbb', 'e2bbbbbbbb'],
  actionKey: 'k2bbbbbbbbbbbbbbbb',
};

test('the Next manifest normalizes the values each build draws and keeps every other byte', () => {
  const same = [nextLines(nextBuild(BUILD_A), '/app'), nextLines(nextBuild(BUILD_B), '/app')];
  assert.deepEqual(same[0], same[1], 'two builds of one tree normalize to one manifest');
  assert.ok(same[0].some((line) => line.startsWith('apps/web/.next/static/<BUILD_ID>/')));
  const bundled = nextLines(
    nextBuild({ ...BUILD_B, chunk: 'chunk-with-a-new-bundled-dependency' }),
    '/app',
  );
  assert.notDeepEqual(bundled, same[0], 'a bundled dependency change shows in the output');
  const withoutActionKey = NEXT_VOLATILE.filter(
    ({ name }) => name !== 'serverActionsEncryptionKey',
  );
  assert.notDeepEqual(
    nextLines(nextBuild(BUILD_A), '/app', withoutActionKey),
    nextLines(nextBuild(BUILD_B), '/app', withoutActionKey),
    'without the server action key rule two builds of one tree differ',
  );
});
