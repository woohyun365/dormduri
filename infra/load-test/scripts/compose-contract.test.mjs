import assert from 'node:assert/strict';
import { test } from 'vitest';

import { loadTestDifferenceProblems } from './compose-contract.mjs';

const production = () => ({
  services: {
    api: {
      image: 'api',
      environment: { AUTH_SIGNUP_MODE: 'allowlist', AUTH_LOGIN_BURST_LIMIT: '30' },
    },
    alertmanager: {
      command: [
        '--config.file=/etc/alertmanager/alertmanager.production.yml',
        '--data.retention=120h',
      ],
      volumes: [{ target: '/etc/alertmanager', read_only: true }],
    },
    ingress: {
      ports: [{ target: 8443, published: '443' }],
      deploy: { resources: { limits: { memory: '96' } } },
    },
  },
});
const loadTest = () => {
  const value = production();
  value.services.api.environment.AWS_ENDPOINT_URL_SESV2 = 'http://10.217.11.2:8025';
  value.services.api.environment.AUTH_SIGNUP_MODE = 'open';
  value.services.alertmanager.command[0] = '--config.file=/etc/dormduri-load-test/alertmanager.yml';
  value.services.alertmanager.volumes.push({
    target: '/etc/dormduri-load-test/alertmanager.yml',
    read_only: true,
  });
  value.services['mail-sink'] = {
    image: 'api',
    read_only: true,
    cap_drop: ['ALL'],
    ports: [{ host_ip: '127.0.0.1', published: '8026', target: 8026 }],
    networks: { 'api-transit': { ipv4_address: '10.217.11.2' } },
  };
  return value;
};
const problemsAfter = (change) => {
  const value = loadTest();
  change(value.services);
  return loadTestDifferenceProblems(production(), value);
};

test('only the listed keys differ from the host compose', () => {
  assert.deepEqual(
    problemsAfter(() => {}),
    [],
  );
});

test('a changed limit, memory budget or port is named', () => {
  assert.deepEqual(
    problemsAfter(({ api }) => (api.environment.AUTH_LOGIN_BURST_LIMIT = '3000')),
    ['load test differs from the host compose at .services.api.environment.AUTH_LOGIN_BURST_LIMIT'],
  );
  assert.deepEqual(
    problemsAfter(({ ingress }) => (ingress.deploy.resources.limits.memory = '512')),
    ['load test differs from the host compose at .services.ingress.deploy.resources.limits.memory'],
  );
  assert.deepEqual(
    problemsAfter((services) => (services.extra = {})),
    ['load test differs from the host compose at .services.extra'],
  );
});

test('mail that would reach real SES is refused', () => {
  assert.deepEqual(
    problemsAfter(({ api }) => delete api.environment.AWS_ENDPOINT_URL_SESV2),
    ['api AWS_ENDPOINT_URL_SESV2 is not http://10.217.11.2:8025'],
  );
});

test('alerts that would reach Slack are refused', () => {
  assert.deepEqual(
    problemsAfter(
      ({ alertmanager }) =>
        (alertmanager.command[0] = production().services.alertmanager.command[0]),
    ),
    ['alertmanager does not read the config without receivers'],
  );
});

test('a writable alertmanager config mount is refused', () => {
  assert.deepEqual(
    problemsAfter(({ alertmanager }) => (alertmanager.volumes.at(-1).read_only = false)),
    ['alertmanager config mount is not read only'],
  );
});

test('a mail sink inside the trusted proxy range is refused', () => {
  assert.deepEqual(loadTestDifferenceProblems(production(), loadTest(), '10.217.11.0/29'), [
    'mail-sink sits in the trusted proxy range',
  ]);
});

test('a mail sink that is open, elsewhere or on another image is refused', () => {
  assert.deepEqual(
    problemsAfter((services) => {
      services['mail-sink'].ports[0].host_ip = '0.0.0.0';
      services['mail-sink'].networks['api-transit'].ipv4_address = '10.217.11.9';
      services['mail-sink'].image = 'node:26';
    }),
    [
      'mail-sink does not run on the api image',
      'mail-sink must publish only the reader port on the private address',
      'mail-sink must sit only on the api transit at its fixed address',
    ],
  );
});
