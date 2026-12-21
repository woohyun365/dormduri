// 부하 시험 덮어쓰기(compose.load-test.yml)의 계약. 운영 조각 셋과 덮어쓰기를 합친 render가 운영 render와 다른 곳은 아래
// 목록뿐이다. 제한 값, memory 한도, pool, forwarding trust가 하나라도 바뀌면 운영을 잰 것이 아니다.
import { API_TRANSIT } from '../../user-host/scripts/compose-contract.mjs';

export const MAIL_SINK_ADDRESS = '10.217.11.2';
export const ALLOWED_API_ENVIRONMENT = Object.freeze({
  AWS_ENDPOINT_URL_SESV2: `http://${MAIL_SINK_ADDRESS}:8025`,
  AUTH_SIGNUP_MODE: 'open',
});
const ALERTMANAGER_CONFIG = '/etc/dormduri-load-test/alertmanager.yml';

// docker compose config에 넣는 자리 값. 실제 값은 회차마다 prepare-reference.sh가 넣는다.
export const LOAD_TEST_RENDER_ENVIRONMENT = Object.freeze({
  LOAD_TEST_RUN_ID: 'validation',
  LOAD_TEST_REFERENCE_ADDRESS: '127.0.0.1',
});

const ALLOWED_DIFFERENCES = [
  /^\.services\.mail-sink$/u,
  /^\.services\.api\.environment\.(?:AWS_ENDPOINT_URL_SESV2|AUTH_SIGNUP_MODE)$/u,
  /^\.services\.alertmanager\.command\[0\]$/u,
  /^\.services\.alertmanager\.volumes$/u,
];

function differences(left, right, path, out) {
  if (Array.isArray(left) && Array.isArray(right) && left.length === right.length) {
    left.forEach((item, index) => differences(item, right[index], `${path}[${index}]`, out));
  } else if (isObject(left) && isObject(right)) {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
      differences(left[key], right[key], `${path}.${key}`, out);
  } else if (JSON.stringify(left) !== JSON.stringify(right)) out.push(path);
  return out;
}
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** 운영 render와 부하 시험 render를 대조해 허용하지 않은 차이를 문장으로 낸다. */
export function loadTestDifferenceProblems(production, loadTest, proxyRange = API_TRANSIT.ipRange) {
  const problems = differences(production, loadTest, '', [])
    .filter((path) => !ALLOWED_DIFFERENCES.some((pattern) => pattern.test(path)))
    .map((path) => `load test differs from the host compose at ${path}`);

  const { api, alertmanager, 'mail-sink': sink } = loadTest.services ?? {};
  for (const [name, value] of Object.entries(ALLOWED_API_ENVIRONMENT))
    if (api?.environment?.[name] !== value) problems.push(`api ${name} is not ${value}`);

  if (alertmanager?.command?.[0] !== `--config.file=${ALERTMANAGER_CONFIG}`)
    problems.push('alertmanager does not read the config without receivers');
  const added = (alertmanager?.volumes ?? []).filter(
    ({ target }) => target === ALERTMANAGER_CONFIG,
  );
  const kept = (alertmanager?.volumes ?? []).filter(({ target }) => target !== ALERTMANAGER_CONFIG);
  if (added.length !== 1 || added[0].read_only !== true)
    problems.push('alertmanager config mount is not read only');
  if (JSON.stringify(kept) !== JSON.stringify(production.services?.alertmanager?.volumes ?? []))
    problems.push('alertmanager loses a host mount');

  problems.push(...mailSinkProblems(sink, api, proxyRange));
  return problems;
}

function mailSinkProblems(sink, api, proxyRange) {
  if (!sink) return ['mail-sink is missing'];
  const problems = [];
  // 새 image를 들이지 않는다. API image의 Node로만 돈다.
  if (sink.image !== api?.image) problems.push('mail-sink does not run on the api image');
  const ports = (sink.ports ?? []).map(({ host_ip, published, target }) => [
    host_ip,
    String(published),
    target,
  ]);
  if (
    JSON.stringify(ports) !==
    JSON.stringify([[LOAD_TEST_RENDER_ENVIRONMENT.LOAD_TEST_REFERENCE_ADDRESS, '8026', 8026]])
  )
    problems.push('mail-sink must publish only the reader port on the private address');
  const networks = Object.entries(sink.networks ?? {}).map(([name, value]) => [
    name,
    value?.ipv4_address,
  ]);
  if (JSON.stringify(networks) !== JSON.stringify([['api-transit', MAIL_SINK_ADDRESS]]))
    problems.push('mail-sink must sit only on the api transit at its fixed address');
  if (sink.read_only !== true || JSON.stringify(sink.cap_drop) !== '["ALL"]')
    problems.push('mail-sink is not hardened like the other services');
  // API는 이 범위의 주소가 준 X-Forwarded-For를 믿는다. 가짜 서버가 그 안에 있으면 안 된다.
  if (insideRange(MAIL_SINK_ADDRESS, proxyRange))
    problems.push('mail-sink sits in the trusted proxy range');
  return problems;
}

function insideRange(address, range) {
  const [base, bits] = range.split('/');
  const number = (value) => value.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
  const size = 2 ** (32 - Number(bits));
  return Math.floor(number(address) / size) === Math.floor(number(base) / size);
}
