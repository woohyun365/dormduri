import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createHiddenLineReader, type HiddenLineInput } from './hidden-line-reader.js';

function terminalInput() {
  const input: HiddenLineInput = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode: vi.fn(),
  });
  const prompts: string[] = [];
  const exit = vi.fn();
  const read = createHiddenLineReader({ input, prompt: (text) => prompts.push(text), exit });
  return { input, prompts, exit, read, setRawMode: vi.mocked(input.setRawMode!) };
}

describe('hidden line reader', () => {
  it('reads a terminal line in raw mode and writes back only the prompt and a line end', async () => {
    const t = terminalInput();

    const line = t.read('password: ');
    (t.input as PassThrough).write('Q7m!x2Lp9#vR4tZ8kW1nx\x7f\r');

    await expect(line).resolves.toBe('Q7m!x2Lp9#vR4tZ8kW1n');
    expect(t.setRawMode.mock.calls).toEqual([[true], [false]]);
    expect(t.prompts).toEqual(['password: ', '\n']);
    expect(t.exit).not.toHaveBeenCalled();
  });

  it('leaves raw mode and exits 130 on Ctrl-C without returning the typed part', async () => {
    const t = terminalInput();

    void t.read('password: ');
    (t.input as PassThrough).write('Q7m!x2\x03');
    await vi.waitFor(() => expect(t.exit).toHaveBeenCalledWith(130));

    expect(t.setRawMode.mock.calls).toEqual([[true], [false]]);
    expect(t.prompts.join('')).not.toContain('Q7m!x2');
  });

  it('reads piped input line by line without raw mode', async () => {
    const input = new PassThrough();
    const prompts: string[] = [];
    const read = createHiddenLineReader({
      input,
      prompt: (text) => prompts.push(text),
      exit: vi.fn(),
    });

    input.end('first-line-password-1\nsecond-line-password\n');

    await expect(read('password: ')).resolves.toBe('first-line-password-1');
    await expect(read('password again: ')).resolves.toBe('second-line-password');
    await expect(read('password: ')).resolves.toBe('');
    expect(prompts).toEqual([]);
  });
});
