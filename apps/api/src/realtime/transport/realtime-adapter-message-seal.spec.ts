import { describe, expect, it } from 'vitest';
import {
  RealtimeAdapterMessageKeyError,
  RealtimeAdapterMessageSeal,
} from './realtime-adapter-message-seal.js';

const key = Buffer.alloc(32, 1).toString('base64');
const otherKey = Buffer.alloc(32, 2).toString('base64');

describe('realtime adapter message seal', () => {
  it('opens a sealed NOTIFY payload with the same key and channel, and hides the text', () => {
    const seal = new RealtimeAdapterMessageSeal(key);
    const sealed = seal.sealText(
      'socket.io#/chat',
      '{"uid":"a","nsp":"/chat","marker":"plain-marker"}',
    );

    expect(sealed.startsWith('v1.')).toBe(true);
    expect(sealed).not.toContain('plain-marker');
    expect(seal.openText('socket.io#/chat', sealed)).toBe(
      '{"uid":"a","nsp":"/chat","marker":"plain-marker"}',
    );
    // A fresh IV each time: two seals of one payload differ.
    expect(seal.sealText('socket.io#/chat', 'x')).not.toBe(seal.sealText('socket.io#/chat', 'x'));
  });

  it('refuses a payload sealed for another channel, with another key, tampered, or plaintext', () => {
    const seal = new RealtimeAdapterMessageSeal(key);
    const sealed = seal.sealText('socket.io#/chat', '{"uid":"a"}');
    const body = Buffer.from(sealed.slice(3), 'base64url');
    body.writeUInt8(body.readUInt8(body.length - 1) ^ 1, body.length - 1);

    expect(seal.openText('socket.io#/other', sealed)).toBeNull();
    expect(new RealtimeAdapterMessageSeal(otherKey).openText('socket.io#/chat', sealed)).toBeNull();
    expect(seal.openText('socket.io#/chat', `v1.${body.toString('base64url')}`)).toBeNull();
    expect(seal.openText('socket.io#/chat', '{"uid":"a"}')).toBeNull();
    expect(seal.openText('socket.io#/chat', 'v1.')).toBeNull();
  });

  it('seals attachment bytes bound to the table and refuses unsealed or foreign rows', () => {
    const seal = new RealtimeAdapterMessageSeal(key);
    const bytes = Buffer.from('binary-marker');
    const sealed = seal.sealBytes('"SocketIoAttachment"', bytes);

    expect(sealed.includes(bytes)).toBe(false);
    expect(seal.openBytes('"SocketIoAttachment"', sealed)).toEqual(bytes);
    expect(seal.openBytes('"OtherTable"', sealed)).toBeNull();
    expect(
      new RealtimeAdapterMessageSeal(otherKey).openBytes('"SocketIoAttachment"', sealed),
    ).toBeNull();
    expect(seal.openBytes('"SocketIoAttachment"', bytes)).toBeNull();
    expect(seal.openBytes('"SocketIoAttachment"', Buffer.alloc(0))).toBeNull();
  });

  it('takes only a 32-byte base64 key', () => {
    expect(() => new RealtimeAdapterMessageSeal(Buffer.alloc(16).toString('base64'))).toThrow(
      RealtimeAdapterMessageKeyError,
    );
    expect(() => new RealtimeAdapterMessageSeal('not base64 at all')).toThrow(
      RealtimeAdapterMessageKeyError,
    );
  });
});
