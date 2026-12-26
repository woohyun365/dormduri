import { createInterface } from 'node:readline';

const CTRL_C = '\x03';
const BACKSPACE = new Set(['\x7f', '\b']);

/** process.stdin as the reader uses it: a terminal has isTTY and setRawMode, piped input has neither. */
export type HiddenLineInput = NodeJS.ReadableStream & {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => unknown;
};

export interface HiddenLineTerminal {
  input: HiddenLineInput;
  /** Where prompts and line ends go (stderr), never the typed characters. */
  prompt: (text: string) => void;
  exit: (code: number) => void;
}

/**
 * Reads a password line for the synthetic account CLI hash command (Owner V-PR2-Q1: typed on the Owner's computer with no
 * echo). A terminal reads one line in raw mode, so nothing typed is written back, and leaves raw mode on Enter or Ctrl-C
 * (exit 130). Piped input (a password manager command) reads its next line.
 */
export function createHiddenLineReader(
  terminal: HiddenLineTerminal,
): (prompt: string) => Promise<string> {
  let pipedInput: AsyncIterator<string> | undefined;
  return async (prompt) => {
    const { input } = terminal;
    if (!input.isTTY || !input.setRawMode) {
      pipedInput ??= createInterface({ input, terminal: false })[Symbol.asyncIterator]();
      const next = await pipedInput.next();
      return next.done ? '' : String(next.value);
    }
    const setRawMode = input.setRawMode.bind(input);
    terminal.prompt(prompt);
    setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    return new Promise((resolve) => {
      let value = '';
      const onData = (chunk: string | Buffer) => {
        for (const character of String(chunk)) {
          if (character === CTRL_C) {
            input.off('data', onData);
            setRawMode(false);
            terminal.prompt('\n');
            terminal.exit(130);
            return;
          }
          if (character === '\r' || character === '\n') {
            input.off('data', onData);
            setRawMode(false);
            input.pause();
            terminal.prompt('\n');
            resolve(value);
            return;
          }
          if (BACKSPACE.has(character)) value = value.slice(0, -1);
          else value += character;
        }
      };
      input.on('data', onData);
    });
  };
}
