import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { SESv2Client, type SendEmailCommandInput } from '@aws-sdk/client-sesv2';
import type { ConfigType } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type emailConfig from './email.config.js';
import { SesMailTransport } from './ses-mail-transport.js';

const settings = {
  provider: 'ses',
  ses: { region: 'ap-northeast-2', fromEmail: 'no-reply@example.com' },
} as unknown as ConfigType<typeof emailConfig>;

const mail: SendEmailCommandInput = {
  FromEmailAddress: 'no-reply@example.com',
  Destination: { ToAddresses: ['member@example.com'] },
  Content: { Simple: { Subject: { Data: '제목' }, Body: { Text: { Data: '본문' } } } },
};

// Longer than the client waits before a try of its own, so a try that still came would be counted.
const RETRY_WAIT_MS = 500;

/** The real client with its default retries, against a mail server on this machine. */
describe('SesMailTransport와 실제 SES client', () => {
  let server: Server;
  let client: SESv2Client;

  async function start(answer: RequestListener) {
    server = createServer(answer);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    client = new SESv2Client({
      region: 'ap-northeast-2',
      endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    return new SesMailTransport(settings, client);
  }

  afterEach(async () => {
    client.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('client가 스스로 세 번까지 시도한다', async () => {
    let requests = 0;
    const transport = await start((_request, response) => {
      requests += 1;
      response.writeHead(500).end();
    });

    await expect(transport.send(mail, new AbortController().signal)).rejects.toMatchObject({
      name: 'SesEmailSenderError',
    });
    expect(requests).toBe(3);
  });

  it('신호를 끊으면 답을 기다리던 연결을 닫고 다시 시도하지 않는다', async () => {
    let requests = 0;
    let closed = 0;
    const transport = await start((request) => {
      requests += 1;
      request.socket.once('close', () => (closed += 1));
    });
    const controller = new AbortController();

    const sent = expect(transport.send(mail, controller.signal)).rejects.toMatchObject({
      providerErrorCategory: 'TRANSIENT',
      providerError: { name: 'AbortError', hint: 'timeout' },
    });
    await vi.waitFor(() => expect(requests).toBe(1));
    controller.abort();
    await sent;
    await delay(RETRY_WAIT_MS);

    expect({ requests, closed }).toEqual({ requests: 1, closed: 1 });
  });

  it('client가 스스로 다시 시도하던 중에 끊어도 그 뒤의 시도가 없다', async () => {
    let requests = 0;
    const transport = await start((_request, response) => {
      requests += 1;
      if (requests === 1) response.writeHead(500).end();
    });
    const controller = new AbortController();

    const sent = expect(transport.send(mail, controller.signal)).rejects.toMatchObject({
      providerErrorCategory: 'TRANSIENT',
    });
    await vi.waitFor(() => expect(requests).toBe(2));
    controller.abort();
    await sent;
    await delay(RETRY_WAIT_MS);

    expect(requests).toBe(2);
  });
});
