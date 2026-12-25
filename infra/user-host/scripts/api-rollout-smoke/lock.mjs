// 작업 잠금의 대역: 연결 하나에만 쥐었다고 알리고, 그 연결이 끊기면 다음 연결에 준다(PostgreSQL session advisory lock과 같은 성질).
import net from 'node:net';

const waiting = [];
net
  .createServer((socket) => {
    waiting.push(socket);
    if (waiting.length === 1) socket.write('held');
    socket.on('error', () => {});
    socket.on('close', () => {
      const first = waiting[0] === socket;
      waiting.splice(waiting.indexOf(socket), 1);
      if (first) waiting[0]?.write('held');
    });
  })
  .listen(7000);
