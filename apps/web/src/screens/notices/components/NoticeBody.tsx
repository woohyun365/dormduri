/** A notice's text as the operator wrote it: paragraphs split at blank lines, in the notice's page and its window. */
export function NoticeBody({ body }: { body: string }) {
  return body.split(/\n{2,}/).map((paragraph, index) => (
    // The paragraphs keep the body's own order, so their place is their key.
    <p key={index} className="whitespace-pre-line wrap-anywhere">
      {paragraph}
    </p>
  ));
}
