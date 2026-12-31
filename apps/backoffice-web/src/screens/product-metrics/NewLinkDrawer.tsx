import type { FormEvent } from 'react';
import {
  PROMOTION_LINK_NAME_MAX_LENGTH,
  type CreatePromotionLinkRequest,
  type PromotionLink,
} from '@repo/product-metrics-contract';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import { CHANNEL_NAMES } from './metric-text';
import { CAMPAIGN_PATTERN, LINK_CHANNELS, linkTags, PAGE_NAMES } from './promotion-link-address';

export function NewLinkDrawer({
  pending,
  message,
  onCreate,
  onClose,
}: {
  readonly pending: boolean;
  readonly message: ResultMessage | null;
  readonly onCreate: (request: CreatePromotionLinkRequest) => void;
  readonly onClose: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const channel = form.channel as PromotionLink['channel'];
    onCreate({
      name: String(form.name).trim(),
      channel,
      page: form.page as PromotionLink['page'],
      tags: linkTags(channel, String(form.campaign)),
    });
  }

  return (
    <Overlay
      id="new-link"
      title="홍보 링크 만들기"
      onClose={onClose}
      busy={pending}
      footer={
        <Button type="submit" form="new-link-form" disabled={pending}>
          {pending ? '만드는 중' : '만들기'}
        </Button>
      }
    >
      <form
        id="new-link-form"
        aria-label="홍보 링크 만들기"
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        <TextField
          id="link-name"
          name="name"
          label="이름"
          hint="백오피스에서만 보입니다."
          autoComplete="off"
          maxLength={PROMOTION_LINK_NAME_MAX_LENGTH}
          pattern=".*\S.*"
          required
        />
        <SelectField id="link-channel" name="channel" label="경로" defaultValue={LINK_CHANNELS[0]}>
          {LINK_CHANNELS.map((channel) => (
            <option key={channel} value={channel}>
              {CHANNEL_NAMES[channel]}
            </option>
          ))}
        </SelectField>
        <SelectField id="link-page" name="page" label="열릴 화면" defaultValue="LANDING">
          {Object.entries(PAGE_NAMES).map(([page, name]) => (
            <option key={page} value={page}>
              {name}
            </option>
          ))}
        </SelectField>
        <TextField
          id="link-campaign"
          name="campaign"
          label="링크에 붙는 이름"
          hint="영문 소문자, 숫자, -만 씁니다. 만든 뒤에는 바꿀 수 없습니다."
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={40}
          pattern={CAMPAIGN_PATTERN}
          title="영문 소문자, 숫자, -만 씁니다. -로 시작할 수 없습니다."
          required
        />
      </form>
      {message ? (
        <Notice tone={message.tone} role={message.role}>
          {message.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
