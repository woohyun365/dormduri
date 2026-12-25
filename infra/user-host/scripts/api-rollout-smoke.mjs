// API 무중단 전환(infra/user-host/api/ssm/rollout.sh)을 실제 Docker·compose·ingress image로 돌린다. 배포 document 본문의 배포 갈래와
// 함수를 그대로 쓰고, host가 해 주는 것(ECR·Secrets Manager·migrate·관측·Auth 확인)만 비운 script를 이 host의 bash로 실행한다.
// compose 조각도 실제 조각 둘이고 host 경로와 network 이름만 임시 값이다. API는 stub image(api-rollout-smoke/api.mjs)다.
// - 전환 두 번: 요청과 실시간 socket을 계속 보내는 동안 실패 요청 0, 응답하는 판이 한 번씩만 바뀜, socket은 전환마다 한 번 끊기고 다시 붙음.
// - 작업을 넘기고 보낼 곳까지 바꾼 뒤의 실패: 옛 container의 id·시작 시각이 그대로이고 실패 요청 0. 그 뒤 옛 API process를 죽이면
//   재시작 정책으로 다시 뜬다.
// 이름에 PID·시각을 붙이고 끝나면 이 실행이 만든 container·network·volume·image만 지운다. node 내장 module만 쓴다.
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  loadImageInventory,
  resolveImageReference,
} from '../../tooling/scripts/artifacts/image-inventory.mjs';
import { readApiSources, readSources } from './ssm-document.mjs';

const defaultRepoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const SMOKE_DIRECTORY = fileURLToPath(new URL('./api-rollout-smoke', import.meta.url));
export const LABEL = 'dormduri.local.created-by=infra/user-host/scripts/api-rollout-smoke.mjs';
const digest = (character) => `sha256:${character.repeat(64)}`;

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', ...options });
  if (result.status !== 0 && !options.allowFailure)
    throw new Error(`docker ${args.slice(0, 3).join(' ')} failed: ${result.stderr}`);
  return result;
}

// 배포 document 본문에서 이 host에 없는 것만 바꾼 script. 바꾸는 자리가 본문에 없으면 멈춘다.
export function rolloutScript({ script, lib, rollout }, { root, project }) {
  const between = (from, to) => {
    const start = script.indexOf(from);
    const end = script.indexOf(to, start);
    if (start < 0 || end < 0) throw new Error(`deploy-api.sh lost its section: ${from}`);
    return script.slice(start, end);
  };
  const branch = script.lastIndexOf('\ncase "${action}" in\n');
  if (branch < 0) throw new Error('deploy-api.sh lost its action case');
  const functions = between(
    'remove_secret_release() {',
    '\ncase "${action}" in\n  deploy)',
  ).replace('#__API_ROLLOUT__', () => rollout.replace('/proc/meminfo', () => `${root}/meminfo`));
  return [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    `root=${root}`,
    `project=${project}`,
    'base=${root}/host state=${root}/host/state log=${root}/deploy.log',
    'action=$1 api=$2 api_migrate=$3 obs=$3 document_name=smoke document_source=smoke registry=smoke',
    lib,
    'secrets_root=${base}/secrets/api secret_releases=${base}/secrets/api/releases runtime_uid=0',
    'tools=none obs_root=${base}/observability/config',
    'web_record=${web_state}/current',
    'use_web_record "${web_record}"',
    'new_release=api-$(date -u +%Y%m%dT%H%M%SZ)-${api:7:12}-$$',
    'new_dir=${releases}/api/${new_release}',
    'mkdir -p "${new_dir}" && cp "${root}/api-fragment.yml" "${new_dir}/compose.yml"',
    functions,
    // 이 host에 없는 것: registry, Secrets Manager, migrate, 메일·Auth 확인, 관측, GNU mv.
    'ref() { cat "${root}/images/${2#sha256:}"; }',
    'pull_bundle() { :; }',
    'install_runtime_secret() { cp -R "${root}/secret" "${secret_releases}/$1"; }',
    'mail_preflight() { :; }',
    'auth_stage() { :; }',
    'run_migrate() { migrate_started=none; }',
    'observability_up() { obs_status=none; }',
    'prune_repository_images() { :; }',
    'activate_secret() { rm -f "${secrets_root}/current" && ln -s "releases/$1" "${secrets_root}/current"; }',
    'sleep() { if [ "$1" = 35 ]; then command sleep "${RETIRE_WAIT:-35}"; else command sleep "$1"; fi; }',
    'if [ -n "${FAIL_HOST_SMOKE:-}" ]; then host_smoke() { return 1; }; fi',
    'trap finish_run EXIT',
    script.slice(branch),
  ].join('\n');
}

// 실제 조각 둘을 임시 host 경로·network 이름으로 바꾼다. Web 자리는 요청을 보내는 node container이고, 고정 주소와 network는 그대로다.
function writeHost({ repoRoot, root, project, network, nodeImage, ingressImage, lockService }) {
  const host = join(root, 'host');
  for (const path of [
    'state/api',
    'releases/web/web-smoke',
    'releases/api',
    'observability/config',
    'secrets/api/releases',
    'secrets/api/ses-credentials',
    'acme-webroot',
    'tls',
    'mode',
  ])
    mkdirSync(join(host, path), { recursive: true });
  mkdirSync(join(root, 'images'));
  mkdirSync(join(root, 'secret'));
  cpSync(SMOKE_DIRECTORY, join(root, 'smoke'), { recursive: true });
  writeFileSync(join(root, 'secret/METRICS_BEARER_TOKEN'), 'rollout-smoke-token\n');
  writeFileSync(join(root, 'meminfo'), 'MemAvailable: 4000000 kB\n');
  const tls = spawnSync(
    'openssl',
    [
      ...[
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '2',
        '-subj',
        '/CN=dormduri.com',
      ],
      ...['-keyout', join(host, 'tls/privkey.pem'), '-out', join(host, 'tls/fullchain.pem')],
    ],
    { encoding: 'utf8' },
  );
  if (tls.status !== 0) throw new Error(`openssl failed: ${tls.stderr}`);
  for (const file of ['privkey.pem', 'fullchain.pem']) chmodSync(join(host, 'tls', file), 0o644);

  const local = (text) =>
    text.replaceAll('/opt/dormduri', host).replaceAll('dormduri-api-transit', network);
  const webFragment = join(host, 'releases/web/web-smoke/compose.yml');
  writeFileSync(join(root, 'web-source.yml'), local(readSources(repoRoot).compose));
  writeFileSync(
    join(root, 'web-override.yml'),
    [
      'services:',
      '  web:',
      "    entrypoint: ['node', '-e', 'setInterval(() => {}, 1000)']",
      `    volumes: !override ['${root}/smoke:/smoke:ro']`,
      '  ingress:',
      '    ports: !reset []',
      ...(lockService
        ? [
            '  lock:',
            `    image: ${nodeImage}`,
            "    entrypoint: ['node', '/smoke/lock.mjs']",
            `    volumes: ['${root}/smoke:/smoke:ro']`,
            '    networks: [api-transit]',
          ]
        : []),
      '',
    ].join('\n'),
  );
  const rendered = docker(
    [
      ...['compose', '-p', project, '-f', join(root, 'web-source.yml')],
      ...['-f', join(root, 'web-override.yml'), 'config'],
    ],
    {
      env: { ...process.env, WEB_IMAGE: nodeImage, INGRESS_IMAGE: ingressImage, WEB_RELEASE: 'x' },
    },
  ).stdout;
  writeFileSync(webFragment, rendered);
  writeFileSync(join(root, 'api-fragment.yml'), local(readApiSources(repoRoot).compose));
  writeFileSync(
    join(host, 'state/current'),
    `recordFormat=2\nrelease=web-smoke\nweb=${digest('a')}\ningress=${digest('b')}\nfragment=${webFragment}\n`,
  );
  for (const [character, image] of [
    ['a', nodeImage],
    ['b', ingressImage],
    ['c', nodeImage],
  ])
    writeFileSync(join(root, 'images', character.repeat(64)), image);
  const { script, lib, rollout } = { ...readApiSources(repoRoot), lib: readSources(repoRoot).lib };
  writeFileSync(
    join(root, 'deploy.sh'),
    rolloutScript({ script, lib, rollout }, { root, project }),
  );
  return { webFragment };
}

// 한 host를 만들고 배포와 요청을 다루는 손잡이를 낸다. 끝나면 close()가 이 실행의 것만 지운다.
export function openRolloutHost({ repoRoot = defaultRepoRoot, lockService = true } = {}) {
  const inventory = loadImageInventory(repoRoot);
  const nodeImage = resolveImageReference(
    repoRoot,
    inventory.images.find((image) => image.name === 'web-build-node'),
  );
  const project = `dormduri-rollout-smoke-${process.pid}-${Date.now()}`;
  const network = `${project}-api`;
  const root = mkdtempSync(join(tmpdir(), 'dormduri-rollout-smoke-'));
  const images = [];
  const build = (tag, args, options) => {
    docker(['build', '--quiet', '--label', LABEL, '-t', tag, ...args], options);
    images.push(tag);
    return tag;
  };
  const close = () => {
    const ids = docker(['ps', '-aq', '--filter', `label=com.docker.compose.project=${project}`])
      .stdout.split('\n')
      .filter(Boolean);
    if (ids.length) docker(['rm', '-f', '-v', ...ids], { allowFailure: true });
    for (const kind of ['network', 'volume']) {
      const names = docker([
        ...[kind, 'ls', '-q', '--filter', `label=com.docker.compose.project=${project}`],
      ])
        .stdout.split('\n')
        .filter(Boolean);
      if (names.length) docker([kind, 'rm', ...names], { allowFailure: true });
    }
    docker(['network', 'rm', network], { allowFailure: true });
    if (images.length) docker(['image', 'rm', '-f', ...images], { allowFailure: true });
    rmSync(root, { recursive: true, force: true });
  };
  try {
    const ingressImage = build(`${project}:ingress`, [
      resolve(repoRoot, 'infra/user-host/ingress'),
    ]);
    docker(['network', 'create', '--label', LABEL, network]);
    const { webFragment } = writeHost({
      ...{ repoRoot, root, project, network, nodeImage, ingressImage, lockService },
    });
    docker([
      ...['compose', '-p', project, '-f', webFragment],
      ...['up', '-d', '--wait', 'web', 'ingress', ...(lockService ? ['lock'] : [])],
    ]);
    const web = `${project}-web-1`;
    return {
      root,
      project,
      network,
      close,
      build,
      // 묶음 글자에 image를 잇는다.
      setImage: (character, image) =>
        writeFileSync(join(root, 'images', character.repeat(64)), image),
      buildStub: (version) =>
        build(`${project}:api-${version}`, ['-'], {
          input: [
            `FROM ${nodeImage}`,
            'LABEL dormduri.api.background-job-lock=1',
            `ENV STUB_VERSION=${version}`,
            'WORKDIR /app',
            `RUN echo ${readFileSync(join(SMOKE_DIRECTORY, 'api.mjs')).toString('base64')} | base64 -d >api.mjs`,
            `RUN printf '%s\\n' '#!/bin/sh' 'exec node -e "fetch(\\"http://127.0.0.1:4000/health/ready\\").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"' >healthcheck.sh && chmod 0755 healthcheck.sh`,
            'CMD ["node", "/app/api.mjs"]',
            '',
          ].join('\n'),
        }),
      deploy: (character, environment = {}) =>
        new Promise((done) => {
          const child = spawn(
            'bash',
            [join(root, 'deploy.sh'), 'deploy', digest(character), digest('c')],
            { env: { ...process.env, ...environment } },
          );
          let output = '';
          child.stdout.on('data', (chunk) => (output += chunk));
          child.stderr.on('data', (chunk) => (output += chunk));
          child.on('close', (exit) =>
            done({ exit, output, result: /RESULT=.*$/mu.exec(output)?.[0] ?? 'none' }),
          );
        }),
      apiContainers: () => {
        const ids = docker([
          ...['ps', '-aq', '--no-trunc', '--filter', `label=com.docker.compose.project=${project}`],
          ...['--filter', 'label=com.docker.compose.service=api'],
        ])
          .stdout.split('\n')
          .filter(Boolean);
        if (!ids.length) return [];
        return JSON.parse(docker(['inspect', ...ids]).stdout).map((item) => ({
          id: item.Id,
          name: item.Name.slice(1),
          startedAt: item.State.StartedAt,
          status: item.State.Status,
          health: item.State.Health?.Status,
          restarts: item.RestartCount,
        }));
      },
      // 요청을 보내기 시작한다. stop()이 결과를 낸다.
      startClient: (environment = { SLOW: '1', SOCKET: '1' }) => {
        const stopFile = join(root, 'smoke/stop');
        rmSync(stopFile, { force: true });
        const child = spawn('docker', [
          'exec',
          ...Object.entries(environment).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
          ...[web, 'node', '/smoke/client.mjs'],
        ]);
        let output = '';
        child.stdout.on('data', (chunk) => (output += chunk));
        child.stderr.on('data', (chunk) => (output += chunk));
        const closed = new Promise((done) => child.on('close', done));
        return {
          stop: async () => {
            writeFileSync(stopFile, '');
            await closed;
            return JSON.parse(output);
          },
        };
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}

export function judgeSwitches({ deploys, traffic, containers }) {
  const problems = [];
  deploys.forEach(({ exit, result }, index) => {
    if (exit !== 0 || !/^RESULT=succeeded .* order=rolling orderReason=none$/u.test(result))
      problems.push(`deploy ${index + 1}: exit ${exit} ${result}`);
  });
  if (traffic.sent < 100) problems.push(`only ${traffic.sent} requests were sent`);
  if (traffic.failed.length)
    problems.push(`${traffic.failed.length} failed requests: ${JSON.stringify(traffic.failed[0])}`);
  if (traffic.versions.join() !== 'v1,v2,v3' || traffic.last !== 'v3')
    problems.push(`answering versions ${traffic.versions.join()}, last ${traffic.last}`);
  const { opened, closed, refused } = traffic.socket;
  if (opened !== 3 || closed !== 2 || refused !== 0)
    problems.push(`socket opened ${opened} closed ${closed} refused ${refused}`);
  if (containers.length !== 1) problems.push(`${containers.length} API containers left`);
  return problems;
}

export function judgeFailure({ deploy, traffic, before, after, restarted }) {
  const problems = [];
  if (
    deploy.exit !== 1 ||
    !deploy.result.startsWith('RESULT=failed action=deploy reason=rolled-back-to-current ')
  )
    problems.push(`exit ${deploy.exit} ${deploy.result}`);
  if (!/ROLLOUT step=hand-over ok[\s\S]*ROLLOUT step=switch ok/u.test(deploy.output))
    problems.push('the failure came before the switch');
  if (traffic.failed.length)
    problems.push(`${traffic.failed.length} failed requests: ${JSON.stringify(traffic.failed[0])}`);
  if (traffic.last !== 'v3') problems.push(`last version ${traffic.last}`);
  if (JSON.stringify(after) !== JSON.stringify(before))
    problems.push(`the old container changed: ${JSON.stringify(after)}`);
  if (restarted.length !== 1 || restarted[0].id !== before[0].id || restarted[0].restarts !== 1)
    problems.push(`the restart policy did not bring it back: ${JSON.stringify(restarted)}`);
  return problems;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function runApiRolloutSmoke({ repoRoot = defaultRepoRoot } = {}) {
  const host = openRolloutHost({ repoRoot });
  try {
    for (const [index, character] of ['1', '2', '3', '4'].entries())
      host.setImage(character, host.buildStub(`v${index + 1}`));
    // 옛 API로 가는 요청이 3초 안에 끝나므로 기다림을 줄인다. 35초가 private listener의 상한을 덮는지는 ssm-document.test.mjs가 본다.
    const wait = { RETIRE_WAIT: '5' };
    const first = await host.deploy('1', wait);
    if (first.exit !== 0) throw new Error(`the first deploy failed: ${first.output}`);
    let client = host.startClient();
    await sleep(2000);
    const deploys = [await host.deploy('2', wait), await host.deploy('3', wait)];
    await sleep(2000);
    const switches = { deploys, traffic: await client.stop(), containers: host.apiContainers() };

    const before = host.apiContainers();
    client = host.startClient();
    await sleep(1000);
    const deploy = await host.deploy('4', { ...wait, FAIL_HOST_SMOKE: '1' });
    await sleep(2000);
    const traffic = await client.stop();
    const after = host.apiContainers();
    if (after.length === 1)
      docker(['exec', after[0].id, 'sh', '-c', 'kill -9 "$(cat /tmp/pid)"'], {
        allowFailure: true,
      });
    let restarted = [];
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await sleep(1000);
      restarted = host.apiContainers();
      if (restarted[0]?.restarts === 1 && restarted[0].health === 'healthy') break;
    }
    const failure = { deploy, traffic, before, after, restarted };
    return {
      switches,
      failure,
      problems: [
        ...judgeSwitches(switches).map((problem) => `switch: ${problem}`),
        ...judgeFailure(failure).map((problem) => `failure: ${problem}`),
      ],
    };
  } finally {
    host.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { switches, failure, problems } = await runApiRolloutSmoke();
  if (process.argv.includes('--output'))
    console.log(JSON.stringify({ switches, failure }, null, 2));
  for (const problem of problems) console.error(problem);
  console.log(
    `api-rollout: ${switches.traffic.sent + failure.traffic.sent} requests, ${problems.length} problems.`,
  );
  process.exitCode = problems.length ? 1 : 0;
}
