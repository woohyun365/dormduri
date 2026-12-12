#!/usr/bin/env node
// CD가 push하기 전에 build한 image의 filesystem에 secret 비슷한 값이 없는지 본다. 입력은 BuildKit이 쓴 OCI layout
// 디렉터리(`--output type=oci,dest=<dir>,tar=false`)이고, attestation manifest가 아닌 image manifest의 layer를 모두
// 푼다. 걸린 값은 출력하지 않고 종류·image 안 경로·줄 번호만 적는다.
// pattern 목록은 저장소 tracked-scope guard(scripts/git/tracked-scope.mjs)의 종류를 모두 담고 Slack webhook·Sentry auth
// token을 더한다. 그 module은 목록을 export하지 않아 여기에 따로 두며, 두 목록을 한 원본으로 합치는 일은 그 module owner의
// 후속이다. image에서는 build 입력에 섞이면 안 되는 local env 파일 이름도 본다.
import { createReadStream, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';

export const IMAGE_SECRET_PATTERNS = Object.freeze([
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/u],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/u],
  ['GitHub token', /\b(?:gh[opsur]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/u],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/u],
  [
    'Slack webhook',
    /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{8,}/u,
  ],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}/u],
  ['API secret key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/u],
  ['Sentry auth token', /\bsntry[su]_[A-Za-z0-9+/=_-]{20,}/u],
  ['credential in a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/iu],
]);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
// API image의 pnpm store 안 외부 package(`/app`과 migrate image의 `/app/packages/database` 아래
// `node_modules/.pnpm/<이름의 /를 +로>@<version>/node_modules/<이름>/`). version은 열어 두고 이름은 정확히 맞춘다.
const apiImagePackage = (name) =>
  new RegExp(
    `^app/(?:packages/database/)?node_modules/\\.pnpm/${escapeRegExp(name.replace('/', '+'))}@[^/]+/node_modules/${escapeRegExp(name)}/`,
    'u',
  );
const API_IMAGE_PACKAGE_EXAMPLES = [
  [
    'AWS access key',
    '@aws-sdk/nested-clients',
    'STS 명령 type 문서가 AWS 공식 예시 access key(`EXAMPLE` 접미)를 적는다',
  ],
  ['private key', 'dotenv', 'README가 여러 줄 값 예시로 PEM header를 적는다'],
  [
    'credential in a URL',
    '@electric-sql/pglite-socket',
    'README·server script 도움말·test가 local PostgreSQL 연결 예시를 적는다',
  ],
  [
    'credential in a URL',
    '@prisma/dev',
    'local 개발 DB의 `localhost` 연결 문자열을 template으로 만든다',
  ],
  [
    'credential in a URL',
    '@prisma/query-plan-executor',
    '연결 문자열 형식 설명(`<user>`·`<host>` 자리표시)을 적는다',
  ],
  [
    'credential in a URL',
    '@sentry/conventions',
    'attribute 이름 목록의 설명이 message broker의 `localhost` 연결 예시를 적는다',
  ],
  ['credential in a URL', '@types/node', 'URL type 문서 주석이 example host 예시를 적는다'],
  ['credential in a URL', 'fast-uri', 'URI parser 문서·test가 example host 예시를 적는다'],
  ['credential in a URL', 'pg-connection-string', 'README가 연결 문자열 형식 예시를 적는다'],
  ['credential in a URL', 'pg-pool', 'README가 연결 문자열 예시를 적는다'],
  ['credential in a URL', 'pino', 'transport 문서가 `localhost` 연결 예시를 적는다'],
  ['credential in a URL', 'postgres', 'README가 연결 문자열 예시를 적는다'],
  [
    'credential in a URL',
    'prisma',
    'CLI bundle이 도움말·오류 문구에 `localhost` 연결 예시를 적는다',
  ],
  [
    'credential in a URL',
    'sentry',
    'CLI bundle이 URL attribute 설명의 `www.example.com` 예시를 담는다',
  ],
  ['credential in a URL', 'zod', 'URL 검사 test가 예시 URL을 적는다'],
];
// 알려진 오탐. 종류와 image 안 경로를 함께 좁힌다(경로만으로 넓게 빼지 않는다). API image에서 실행에 쓰지 않는 저장소
// source·test·npm cache·snakeoil key는 허용하지 않고 image에서 뺀다(apps/api/docker/Dockerfile).
export const ALLOWED_FINDINGS = Object.freeze([
  {
    kind: 'private key',
    path: /^usr\/local\/lib\/node_modules\/npm\//u,
    reason: 'Node base image의 npm 문서·설정 정의가 `key` 설정 예시로 PEM header를 적는다',
  },
  {
    kind: 'credential in a URL',
    path: /^usr\/local\/lib\/node_modules\/npm\/node_modules\/hosted-git-info\/lib\/parse-url\.js$/u,
    reason:
      'Node base image의 npm hosted-git-info가 주석에 `proto://user:pass@host` 형식의 URL 예시를 적는다',
  },
  ...API_IMAGE_PACKAGE_EXAMPLES.map(([kind, name, reason]) => ({
    kind,
    path: apiImagePackage(name),
    reason: `API image의 ${name}: ${reason}`,
  })),
  {
    kind: 'credential in a URL',
    path: /^app\/(?:dist\/platform\/database\/database\.config\.js(?:\.map)?|prisma\/seed\.js|prisma\/seeds\/reference\/common\/reference-seed-runner\.js|packages\/database\/prisma\.config\.ts)$/u,
    reason:
      'API image의 저장소 code가 쓰는 local 개발 DB 기본값(`localhost`)이다. 운영 연결 값은 runtime secret mount로 받는다',
  },
  {
    kind: 'credential in a URL',
    path: /^usr\/share\/perl\/[0-9.]+\/HTTP\/Tiny\.pm$/u,
    reason: 'migrate image의 Debian perl HTTP::Tiny 문서가 example host proxy 예시를 적는다',
  },
]);
// Web server bundle에 묶인 외부 package의 예시 값. Bundle은 한 줄로 압축돼 경로로 빼면 같은 줄의 진짜 값까지 놓치므로, 이
// 경로에서는 적힌 값만 지우고 나머지를 검사한다.
const BUNDLED_EXAMPLES = Object.freeze([
  {
    path: /^app\/apps\/web\/\.next\/server\/chunks\/(?:ssr\/)?[^/]+\.js$/u,
    value: 'amqp://guest:guest@localhost:5672',
    reason:
      'Web Sentry SDK가 쓰는 `@sentry/conventions`의 attribute 설명표가 message broker의 `localhost` 연결 예시를 적는다',
  },
]);
const allowed = (finding) =>
  ALLOWED_FINDINGS.some((rule) => rule.kind === finding.kind && rule.path.test(finding.path));
// local env 파일. 예시 파일(`.env.example` 등)은 값이 없는 template이라 뺀다.
const ENV_FILE = /(?:^|\/)\.env(?:\.(?!example$|sample$|template$)[A-Za-z0-9_-]+)?$/u;
// 이보다 큰 파일과 NUL byte가 있는 파일은 text가 아니라 보지 않는다(image의 binary·대형 asset).
const MAX_TEXT_BYTES = 8 * 1024 * 1024;
const ATTESTATION = 'attestation-manifest';

function readBlob(layout, digest) {
  return readFileSync(resolve(layout, 'blobs', ...digest.split(':')));
}

// OCI layout → 검사할 image manifest(attestation manifest 제외)의 layer digest 목록.
export function imageLayers(layout) {
  const root = JSON.parse(readFileSync(resolve(layout, 'index.json'), 'utf8'));
  const layers = [];
  const visit = (descriptor) => {
    const document = JSON.parse(readBlob(layout, descriptor.digest).toString('utf8'));
    if (Array.isArray(document.manifests)) {
      for (const child of document.manifests) {
        if (child.annotations?.['vnd.docker.reference.type'] === ATTESTATION) continue;
        visit(child);
      }
      return;
    }
    for (const layer of document.layers ?? []) layers.push(layer);
  };
  for (const descriptor of root.manifests ?? []) visit(descriptor);
  if (!layers.length) throw new Error(`${layout}: no image layers`);
  return layers;
}

export function textFindings(path, buffer) {
  const findings = [];
  if (ENV_FILE.test(path)) findings.push({ kind: 'local env file', path, line: 0 });
  if (buffer.length > MAX_TEXT_BYTES || buffer.includes(0)) return findings;
  const content = BUNDLED_EXAMPLES.filter((example) => example.path.test(path)).reduce(
    (text, example) => text.replaceAll(example.value, ''),
    buffer.toString('utf8'),
  );
  const lines = content.split('\n');
  lines.forEach((text, index) => {
    for (const [kind, pattern] of IMAGE_SECRET_PATTERNS) {
      if (pattern.test(text)) findings.push({ kind, path, line: index + 1 });
    }
  });
  return findings;
}

const field = (header, start, length) =>
  header
    .subarray(start, start + length)
    .toString('utf8')
    .replace(/\0.*$/su, '');
const octal = (header, start, length) =>
  Number.parseInt(field(header, start, length).trim() || '0', 8);

// gzip 또는 무압축 tar stream을 읽어 일반 파일마다 onFile(path, buffer)를 부른다. GNU long name(L)과 PAX(x) header를
// 따라 긴 경로를 복원한다. 큰 파일은 내용 없이 경로만 넘긴다.
export function walkTar(stream, onFile) {
  return new Promise((resolvePromise, reject) => {
    let pending = Buffer.alloc(0);
    let entry = null; // { path, size, remaining, chunks, type, keep }
    let longName = null;
    let paxPath = null;
    const finishEntry = () => {
      const content = entry.keep ? Buffer.concat(entry.chunks) : Buffer.alloc(0);
      if (entry.type === 'L') longName = content.toString('utf8').replace(/\0.*$/su, '');
      else if (entry.type === 'x') {
        const match = /(?:^|\n)\d+ path=([^\n]*)\n/u.exec(content.toString('utf8'));
        paxPath = match ? match[1] : null;
      } else if (entry.type === '0' || entry.type === '\0' || entry.type === '') {
        onFile(entry.path, entry.keep ? content : Buffer.alloc(MAX_TEXT_BYTES + 1));
      }
      entry = null;
    };
    stream.on('data', (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      for (;;) {
        if (entry) {
          if (entry.remaining > 0) {
            const take = Math.min(entry.remaining, pending.length);
            if (take === 0) return;
            if (entry.keep) entry.chunks.push(pending.subarray(0, take));
            entry.remaining -= take;
            pending = pending.subarray(take);
            if (entry.remaining > 0) return;
          }
          const padding = (512 - (entry.size % 512)) % 512;
          if (pending.length < padding) return;
          pending = pending.subarray(padding);
          finishEntry();
          continue;
        }
        if (pending.length < 512) return;
        const header = pending.subarray(0, 512);
        pending = pending.subarray(512);
        if (header.every((byte) => byte === 0)) continue;
        const type = field(header, 156, 1);
        const prefix = field(header, 345, 155);
        const name = field(header, 0, 100);
        const headerPath = prefix ? `${prefix}/${name}` : name;
        const size = octal(header, 124, 12);
        const path = (paxPath ?? longName ?? headerPath).replace(/^\.\//u, '');
        if (type !== 'L' && type !== 'x') {
          longName = null;
          paxPath = null;
        }
        const metadata = type === 'L' || type === 'x';
        entry = {
          path,
          size,
          remaining: size,
          chunks: [],
          type,
          keep: metadata || size <= MAX_TEXT_BYTES,
        };
      }
    });
    stream.on('end', () => resolvePromise());
    stream.on('error', reject);
  });
}

export async function scanLayout(layout) {
  const findings = [];
  let files = 0;
  for (const layer of imageLayers(layout)) {
    const raw = createReadStream(resolve(layout, 'blobs', ...layer.digest.split(':')));
    const stream = /gzip/u.test(layer.mediaType ?? '') ? raw.pipe(createGunzip()) : raw;
    await walkTar(stream, (path, buffer) => {
      files += 1;
      findings.push(
        ...textFindings(path, buffer)
          .filter((finding) => !allowed(finding))
          .map((finding) => ({ ...finding, layer: layer.digest })),
      );
    });
  }
  return { layout, files, findings };
}

const isDirectExecution = () =>
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution()) {
  const layouts = process.argv.slice(2);
  if (!layouts.length) {
    console.error('usage: image-secret-scan.mjs <oci layout dir>...');
    process.exit(2);
  }
  let failed = false;
  for (const layout of layouts) {
    const result = await scanLayout(layout);
    console.log(
      `image secret scan: ${result.files} files, ${result.findings.length} findings (${layout})`,
    );
    for (const finding of result.findings) {
      failed = true;
      console.error(`  ${finding.kind}: ${finding.path}${finding.line ? `:${finding.line}` : ''}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
