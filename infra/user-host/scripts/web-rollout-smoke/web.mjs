// Web 전환 시험의 stub Web(web-rollout-smoke.mjs가 image로 만든다). 화면 하나, BFF 하나, 법적 문서 둘을 흉내 낸다. BFF와 문서는 실제
// Web처럼 ingress private listener로 API를 부르므로, 새 Web의 주소가 그 listener에서 막히면 드러난다.
import http from 'node:http';

const version = process.env.STUB_VERSION;
const readApi = () =>
  fetch('http://ingress:8081/api/legal/documents/active-bundle', {
    signal: AbortSignal.timeout(5_000),
  });
const server = http.createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  const status = await readApi().then(
    (answer) => answer.status,
    () => 502,
  );
  if (path.startsWith('/api/')) {
    response.writeHead(status, { 'content-type': 'application/json', 'x-stub-version': version });
    return response.end('{}');
  }
  const published = status === 200 && process.env.STUB_LEGAL !== 'missing';
  response.writeHead(200, { 'content-type': 'text/html', 'x-stub-version': version });
  return response.end(
    `<title>stub</title>${published ? '<div hidden data-dormduri-legal-source="published"></div>' : ''}`,
  );
});
process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
});
setTimeout(() => server.listen(3000), 800);
