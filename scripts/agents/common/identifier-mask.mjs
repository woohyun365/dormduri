#!/usr/bin/env node
// Identifier mask for the output of cloud and SaaS CLIs an agent runs. Rule owner:
// docs/development/agent-workflows/agent-execution-contract.md "Untrusted input and destructive boundaries".
//
// Usage: <command> 2>&1 | node scripts/htyc.mjs common:identifier-mask
//        node scripts/htyc.mjs common:identifier-mask <file>
// Reads stdin (or `-`) or the file and writes the same text to stdout with each identifier replaced by
// `[masked:<kind>]`. Lines, line endings and every character outside a masked span stay as they are; the file is not
// rewritten. Exit 0 = written, 2 = input error (unknown option, a second file, an unreadable file), which writes
// nothing to stdout. A reader that closes early (`| head`) ends the mask with exit 0.
//
// The first guarantee is the command's own output selection: an agent takes only the fields it needs with `--query` and
// keeps a log whose fields it cannot select off the screen. This tool is the second means for the text that still comes
// out. A form whose shape is common (a 12-digit number, an activation code) is found only in one of these contexts on the
// same line, never by a wide pattern alone: a key and its value (JSON, YAML, env, a CLI flag, an AWS CLI table cell, also
// inside a JSON-encoded string field with escaped quotes) whose name holds one of the key words `account`, `owner`,
// `registry id`, `user id`, `support code` (an account ID; `account ids` takes the IDs of a one-line list, and ECR's
// `registry with id` sentence counts as `registry id`), `activation code` or `activation id` (an activation code or ID),
// in any case and notation and with any words before or after it (`PROD_AWS_ACCOUNT_ID`, `CDK_DEFAULT_ACCOUNT`,
// `aws.account.id`, `ssmActivationCode`); an ECR registry or console sign-in host, an AWS log delivery key
// (`AWSLogs/<account>/`) or log file or stream name (`<account>_<service>_<region>`), an ACME account URI, a Route 53
// `/hostedzone/<ID>` or `/change/<ID>` path or a key with the words `hosted zone id` (a hosted zone ID), an ARN or an
// IAM unique ID prefix. A form with a shape of its own (an email, an instance ID, an address, also an EC2 or SSM host
// name that spells an address with dashes) is found by that shape and an address must be valid. A number, hash or UUID
// without context is not masked, so GitHub run and job IDs, times, git SHAs, UUIDs and the Prisma baseline migration
// name (twelve zeros) stay readable, and so do the loopback and unspecified addresses. A value outside these contexts is
// not masked either: one whose context is on another line or absent (an account ID taken with `--output text`, a table
// value row under its header row, a list item on its own line as the default JSON and YAML output write the items of
// `AccountIds`) and one in another context (an Organizations account `"Id"`, a key name without a key word, an account
// ID in an S3 bucket name or an SQS queue URL path, a string encoded twice). Output selection keeps such values off the
// screen; do not print them. The exit status of
// `<command> 2>&1 | …` is the mask's; read the command's own with `set -o pipefail` or `${PIPESTATUS[0]}`. The patterns
// are this tool's own: the secret scan of scripts/git/tracked-scope.mjs and the infra record scanners judge other
// records with other lists. Node built-in modules only.
import { once } from 'node:events';
import { readFileSync, realpathSync } from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';

const placeholder = (kind) => `[masked:${kind}]`;
// Sentence punctuation that a greedy span may take from the text after it; it is given back after the placeholder.
const TRAILING = /[.,:;]+$/u;
const wholeSpan = (kind) => (span) => {
  const tail = TRAILING.exec(span)?.[0] ?? '';
  return placeholder(kind) + tail;
};
const keyValue = (kind) => (_span, key, separator) => key + separator + placeholder(kind);
// `<key><quote?><: or = or | with spaces, or spaces><quote?>`, as JSON, YAML, env, CLI flags and AWS CLI table cells
// write a key and its value; a quote may be escaped (`\"`) inside a JSON-encoded string field. The spaces are one run
// tried once per key, so a long run with no value after it costs its length.
const SEPARATOR = String.raw`(\\?["']?(?:\s*[:=|]\s*|\s+)\\?["']?)`;
// A key: one name of letters, digits, `_`, `-` and `.` (`PROD_AWS_ACCOUNT_ID`, `recipientAccountId`, `aws.account.id`,
// `--account-id`) that holds a key word in any case with any words before or after it, and the second word of a spaced
// key (`Account ID`, `registry with id`, `Activation Code`). The name starts where no name character comes before it and
// the lookahead looks for the word inside that name only, so each name is read once.
const keyName = (words, spaced = '') =>
  String.raw`(?<![A-Za-z0-9_.-])(?=[A-Za-z0-9_.-]*?(?:${words}))([A-Za-z0-9_.-]+${spaced && `(?:${spaced})?`})`;
// A region label (`us-east-1`, `us-gov-west-1`) names no account.
const REGION = /^[a-z]{2}(?:-gov)?-[a-z]+-[0-9]+$/u;
// The IPv6 unspecified address `::` has no digit, so the IPv6 rule keeps it without this list.
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '0.0.0.0', '::1']);

function maskIpv6(span) {
  const zone = span.indexOf('%');
  let address = zone === -1 ? span : span.slice(0, zone);
  let tail = '';
  // A sentence colon after an address (`… 2001:db8::17:`) is not part of it and is given back. A valid address that ends
  // with `::` keeps its colons.
  if (zone === -1 && address.endsWith(':') && !isIPv6(address)) {
    address = address.slice(0, -1);
    tail = ':';
  }
  // Code paths such as `dead::beef` are valid addresses without a digit; an address an agent meets has one.
  if (!isIPv6(address) || !/[0-9]/u.test(address) || LOCAL_ADDRESSES.has(address)) return span;
  return placeholder('ipv6') + tail;
}

// In order: whole identifiers that hold other forms (ARN, URLs) before the forms inside them.
export const MASK_RULES = Object.freeze([
  {
    kind: 'arn',
    pattern: /(?<![A-Za-z0-9])arn:aws(?:-[a-z]+)*:[^\s"'`<>()[\]{};]*/gu,
    replace: wholeSpan('arn'),
  },
  {
    // A host label is at most 63 characters (RFC 1035) and a dotted portal host starts where no label or `<label>.`
    // comes before it, so a long unbroken run is scanned once and not again from every position in it.
    kind: 'access-portal-url',
    pattern:
      /(?:https?:\/\/)?(?:[A-Za-z0-9-]{1,63}\.awsapps\.com|(?<![A-Za-z0-9-]|[A-Za-z0-9-]\.)(?:[A-Za-z0-9-]+\.)+portal\.[a-z0-9-]+\.app\.aws)\b(?:[/?#][^\s"'`<>]*)?/gu,
    replace: wholeSpan('access-portal-url'),
  },
  {
    kind: 'acme-account-uri',
    pattern: /(?:https?:\/\/[^\s"'`<>/]+)?\/acme\/acct\/[^\s"'`<>]*/gu,
    replace: wholeSpan('acme-account-uri'),
  },
  {
    // The account ID or alias label (at most 63 characters) of a console sign-in URL.
    kind: 'account-id',
    pattern: /[A-Za-z0-9-]{1,63}(?=\.signin\.aws\.amazon\.com\b)/gu,
    replace: (label) => (REGION.test(label) ? label : placeholder('account-id')),
  },
  {
    // The account ID of an ECR registry host (`<account>.dkr.ecr.<region>` and the dual-stack `dkr-ecr`).
    kind: 'account-id',
    pattern: /[0-9]{12}(?=\.dkr[.-]ecr[.-])/gu,
    replace: () => placeholder('account-id'),
  },
  {
    // The account ID of an AWS log delivery key (`AWSLogs/<account>/`, also after an organization ID) and of a log file
    // or stream name (`<account>_CloudTrail_<region>…`, `<account>_vpcflowlogs_<region>_…`).
    kind: 'account-id',
    pattern:
      /(?<=AWSLogs\/(?:o-[a-z0-9]{10,32}\/)?)[0-9]{12}(?![0-9])|(?<![A-Za-z0-9])[0-9]{12}(?=_[A-Za-z-]+_[a-z]{2}(?:-gov)?-[a-z]+-[0-9])/gu,
    replace: () => placeholder('account-id'),
  },
  {
    // The account IDs after a key with the words `account ids` up to the list end or the line end: a list on one line
    // (`"AccountIds": ["111122223333", …]`), one value or a CLI flag (`--account-ids 111122223333 444455556666`). It
    // comes before the one-value rule, which would take the first of several values. The second word of a spaced key
    // (`Account IDs`) needs no rule of its own: the list after `Account` takes it with the values.
    kind: 'account-id',
    pattern: new RegExp(
      keyName(String.raw`account(?:[_.-]?| )ids`) + SEPARATOR + String.raw`([^\]\n]*)`,
      'giu',
    ),
    replace: (_span, key, separator, list) =>
      key + separator + list.replace(/(?<![0-9])[0-9]{12}(?![0-9])/gu, placeholder('account-id')),
  },
  {
    // An account ID after a key with the words `account`, `owner`, `registry id`, `user id` or `support code`
    // (`Account`, `AWS_ACCOUNT_ID`, `CDK_DEFAULT_ACCOUNT`, `OwnerId`, `RegistryId`, ECR's `registry with id`, a root
    // `UserId`, `--account-id`, Lightsail's `supportCode` `<account>/<resource>`), also in the console's `1111-2222-3333`
    // form.
    kind: 'account-id',
    pattern: new RegExp(
      keyName(
        String.raw`account|owner|registry(?:[_.-]?| (?:with )?)id|user(?:[_.-]?| )id|support(?:[_.-]?| )code`,
        ' id| code| with id',
      ) +
        SEPARATOR +
        String.raw`(?:[0-9]{12}|[0-9]{4}-[0-9]{4}-[0-9]{4})(?![0-9])`,
      'giu',
    ),
    replace: keyValue('account-id'),
  },
  {
    // An IAM Identity Center role name and the user after it.
    kind: 'sso-role',
    pattern: /AWSReservedSSO_[A-Za-z0-9+=,.@_-]+(?:\/[A-Za-z0-9+=,.@_-]+)?/gu,
    replace: wholeSpan('sso-role'),
  },
  {
    // An IAM unique ID (role, user, group, policy, key, certificate prefixes) and an assumed role's `<ID>:<session>`. An
    // access key ID is its prefix and 16 characters and the other IDs are longer, so a shorter run is a word, not an ID.
    kind: 'aws-unique-id',
    pattern:
      /(?<![A-Za-z0-9])(?:ABIA|ACCA|AGPA|AIDA|AIPA|AKIA|ANPA|ANVA|APKA|AROA|ASCA|ASIA)[A-Z0-9]{16,}(?![A-Za-z0-9])(?::[A-Za-z0-9_+=,.@-]+)?/gu,
    replace: wholeSpan('aws-unique-id'),
  },
  {
    // A hybrid activation code or ID after a key with the words `activation code` or `activation id`
    // (`ActivationCode`, `activation-id`, `--activation-code`, `SSM_ACTIVATION_CODE`).
    kind: 'activation',
    pattern: new RegExp(
      keyName(String.raw`activation(?:[_.-]?| )(?:code|id)`, ' code| id') +
        SEPARATOR +
        String.raw`[A-Za-z0-9+/=-]{8,}`,
      'giu',
    ),
    replace: keyValue('activation'),
  },
  {
    // The ID of a Route 53 hosted zone path (`/hostedzone/<ID>` in the API's `Id` fields and URLs). AWS documents the shape
    // as `^[A-Z0-9]{1,32}$` with no first letter of its own.
    kind: 'hosted-zone-id',
    pattern: /(?<=\/hostedzone\/)[A-Z0-9]{1,32}(?![A-Za-z0-9])/gu,
    replace: () => placeholder('hosted-zone-id'),
  },
  {
    // The ID of a Route 53 change path (`/change/<ID>`), at most 32 characters as well. Other paths have a `/change/` part
    // too, so a number, a file name and a longer name (`/change/1234`, `/change/README.md`, `/change/ABC-123`) are no ID.
    kind: 'change-id',
    pattern: /(?<=\/change\/)(?=[0-9]*[A-Z])[A-Z0-9]{1,32}(?![A-Za-z0-9_-]|\.[A-Za-z0-9])/gu,
    replace: () => placeholder('change-id'),
  },
  {
    // A Route 53 hosted zone ID after a key with the words `hosted zone id` (`HostedZoneId`, `--hosted-zone-id`,
    // `HOSTED_ZONE_ID`, `Hosted zone ID`). Only the key is read in any case: a lower-case word after it is no ID, and it
    // may be the key of the ID that follows.
    kind: 'hosted-zone-id',
    pattern: new RegExp(
      keyName(
        String.raw`hosted(?:[_.-]?| )zone(?:[_.-]?| )id`,
        String.raw` zone(?:[_.-]?| )id| id`,
      ) +
        SEPARATOR +
        String.raw`(?-i:[A-Z0-9]{1,32})(?![A-Za-z0-9_])`,
      'giu',
    ),
    replace: keyValue('hosted-zone-id'),
  },
  {
    kind: 'instance-id',
    pattern: /(?<![A-Za-z0-9-])(?:mi-[0-9a-f]{17}|i-[0-9a-f]{17}|i-[0-9a-f]{8})(?![A-Za-z0-9-])/gu,
    replace: () => placeholder('instance-id'),
  },
  {
    // A local part is at most 64 characters (RFC 5321).
    kind: 'email',
    pattern: /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/gu,
    replace: () => placeholder('email'),
  },
  {
    // Candidates are hex groups with colons (an IPv4 tail first); node:net decides which are addresses.
    kind: 'ipv6',
    pattern:
      /(?<![0-9A-Za-z:.])(?:[0-9A-Fa-f]{0,4}:){2,8}(?:(?:[0-9]{1,3}\.){3}[0-9]{1,3}|[0-9A-Fa-f]{1,4})?(?:%[0-9A-Za-z._-]+)?(?![0-9A-Za-z:]|\.[0-9])/gu,
    replace: maskIpv6,
  },
  {
    // An EC2 or SSM host name that spells a valid address with dashes (`ip-10-0-1-23`, `ec2-203-0-113-25`).
    kind: 'ipv4',
    pattern: /(?<![A-Za-z0-9-])(ip|ec2)-([0-9]{1,3}(?:-[0-9]{1,3}){3})(?![0-9A-Za-z-])/gu,
    replace: (span, prefix, dashed) => {
      const address = dashed.replaceAll('-', '.');
      return isIPv4(address) && !LOCAL_ADDRESSES.has(address)
        ? `${prefix}-${placeholder('ipv4')}`
        : span;
    },
  },
  {
    kind: 'ipv4',
    pattern:
      /(?<![0-9])(?<![0-9]\.)(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])(?![0-9])(?!\.[0-9])/gu,
    replace: (address) => (LOCAL_ADDRESSES.has(address) ? address : placeholder('ipv4')),
  },
]);

export function maskLine(line) {
  return MASK_RULES.reduce((text, { pattern, replace }) => text.replace(pattern, replace), line);
}

// Masks line by line, so no pattern reaches across a line end and `\r\n` stays.
export function maskText(text) {
  return text.split('\n').map(maskLine).join('\n');
}

// Masks a byte or text stream into a writable one line at a time: a chunk that ends inside a line or inside a UTF-8
// character waits for the rest. The writable is not ended.
export async function maskStream(input, output) {
  const decoder = new StringDecoder('utf8');
  const write = async (text) => {
    if (!output.write(text)) await once(output, 'drain');
  };
  let pending = '';
  for await (const chunk of input) {
    pending += typeof chunk === 'string' ? chunk : decoder.write(chunk);
    const end = pending.lastIndexOf('\n');
    if (end === -1) continue;
    await write(maskText(pending.slice(0, end + 1)));
    pending = pending.slice(end + 1);
  }
  pending += decoder.end();
  if (pending) await write(maskText(pending));
}

const USAGE = [
  'usage: node scripts/htyc.mjs common:identifier-mask [<file> | -]',
  '  reads the file or stdin and writes it to stdout with each identifier replaced by [masked:<kind>]',
  '',
].join('\n');

class InputError extends Error {}

function parse(args) {
  const files = [];
  let optionsEnd = false;
  for (const arg of args) {
    if (!optionsEnd && arg === '--') optionsEnd = true;
    else if (!optionsEnd && (arg === '-h' || arg === '--help')) return { help: true };
    else if (!optionsEnd && arg.startsWith('-') && arg !== '-')
      throw new InputError(`unknown option: ${arg}`);
    else files.push(arg);
  }
  if (files.length > 1)
    throw new InputError(`expected one file or stdin, got ${files.length} files`);
  return { file: files[0] ?? '-' };
}

async function main(args) {
  let options;
  let text = null;
  try {
    options = parse(args);
    if (!options.help && options.file !== '-') {
      try {
        text = readFileSync(options.file, 'utf8');
      } catch (error) {
        throw new InputError(`cannot read ${options.file}: ${error.code ?? error.message}`);
      }
    }
  } catch (error) {
    if (!(error instanceof InputError)) throw error;
    process.stderr.write(`identifier-mask: ${error.message}\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (text !== null) process.stdout.write(maskText(text));
  else await maskStream(process.stdin, process.stdout);
  return 0;
}

// A checkout reached through a symlink runs too: the module URL is a real path, so argv[1] is compared as one.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  // A reader that stops early (`| head`) ends the output, not the mask with an error.
  process.stdout.on('error', (error) => {
    if (error.code !== 'EPIPE') throw error;
    process.exit(0);
  });
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
