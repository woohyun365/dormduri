import {
  GetAccountCommand,
  GetConfigurationSetCommand,
  GetEmailIdentityCommand,
  type GetAccountCommandOutput,
  type GetConfigurationSetCommandOutput,
  type GetEmailIdentityCommandOutput,
} from '@aws-sdk/client-sesv2';
import type { ConfigType } from '@nestjs/config';
import type emailConfig from './email.config.js';
import {
  describeSesProviderError,
  formatSesProviderErrorFields,
  mapSesEmailErrorCategory,
} from './ses-email-error.js';
import { resolveSesEmailConfig } from './ses-email-sender.service.js';

// Mail config check before an API rollout (user host deploy document: a one-off run of the api compose service). It
// uses the new API image with the same environment and the same SES credential file as the API container and asks SES
// three read-only questions: can the account send, does the configuration set exist and send, is the sender domain
// verified for sending. No mail is sent. Each call has its own time limit, so a silent endpoint ends as a failed check
// instead of holding the deploy. Output lines carry no address, account number, ARN or provider text.
export interface SesPreflightSendOptions {
  readonly abortSignal?: AbortSignal;
}

export interface SesPreflightClient {
  send(
    command: GetAccountCommand,
    options?: SesPreflightSendOptions,
  ): Promise<GetAccountCommandOutput>;
  send(
    command: GetConfigurationSetCommand,
    options?: SesPreflightSendOptions,
  ): Promise<GetConfigurationSetCommandOutput>;
  send(
    command: GetEmailIdentityCommand,
    options?: SesPreflightSendOptions,
  ): Promise<GetEmailIdentityCommandOutput>;
}

export const SES_PREFLIGHT_CALL_TIMEOUT_MS = 10_000;

export interface SesPreflightResult {
  readonly ok: boolean;
  readonly lines: string[];
}

const PREFIX = 'MAIL_CONFIG';

export async function runSesPreflight(
  settings: ConfigType<typeof emailConfig>,
  client: SesPreflightClient,
  options: { readonly production: boolean; readonly callTimeoutMs?: number },
): Promise<SesPreflightResult> {
  const config = resolveSesEmailConfig(settings);
  const limit = () => ({
    abortSignal: AbortSignal.timeout(options.callTimeoutMs ?? SES_PREFLIGHT_CALL_TIMEOUT_MS),
  });
  const lines: string[] = [];
  let ok = true;
  const fail = (line: string) => {
    ok = false;
    lines.push(line);
  };

  if (!config.credentialsFile && options.production) {
    return { ok: false, lines: [`${PREFIX} check=credentials result=failed reason=missing-file`] };
  }
  lines.push(
    `${PREFIX} check=credentials result=ok source=${config.credentialsFile ? 'file' : 'default-chain'}`,
  );

  await check('account', fail, async () => {
    const account = await client.send(new GetAccountCommand({}), limit());
    if (account.SendingEnabled !== true) {
      return 'reason=sending-disabled';
    }
    lines.push(
      `${PREFIX} check=account result=ok sending=enabled productionAccess=${account.ProductionAccessEnabled === true ? 'yes' : 'no'}`,
    );
    return null;
  });

  if (config.configurationSet) {
    const name = config.configurationSet;
    await check('configuration-set', fail, async () => {
      const set = await client.send(
        new GetConfigurationSetCommand({ ConfigurationSetName: name }),
        limit(),
      );
      if (set.SendingOptions?.SendingEnabled === false) {
        return 'reason=sending-disabled';
      }
      lines.push(`${PREFIX} check=configuration-set result=ok`);
      return null;
    });
  } else if (options.production) {
    fail(`${PREFIX} check=configuration-set result=failed reason=not-configured`);
  } else {
    lines.push(`${PREFIX} check=configuration-set result=skipped`);
  }

  const domain = config.fromEmail.slice(config.fromEmail.lastIndexOf('@') + 1);
  await check('sender-domain', fail, async () => {
    const identity = await client.send(
      new GetEmailIdentityCommand({ EmailIdentity: domain }),
      limit(),
    );
    if (identity.VerifiedForSendingStatus !== true) {
      return 'reason=not-verified';
    }
    lines.push(`${PREFIX} check=sender-domain result=ok`);
    return null;
  });

  return { ok, lines };
}

async function check(
  name: string,
  fail: (line: string) => void,
  run: () => Promise<string | null>,
): Promise<void> {
  try {
    const reason = await run();
    if (reason) {
      fail(`${PREFIX} check=${name} result=failed ${reason}`);
    }
  } catch (error) {
    fail(
      `${PREFIX} check=${name} result=failed category=${mapSesEmailErrorCategory(error)} ${formatSesProviderErrorFields(describeSesProviderError(error))}`,
    );
  }
}
