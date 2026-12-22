// An answer a closed inquiry refused, on its way into the writing page. It stays in this tab's memory for that one page
// change: not in the address, which would put the member's words in logs and in the history, and not in the storage.
type CarriedInquiry = { readonly subject: string; readonly body: string };

let carried: CarriedInquiry | undefined;

export function carryInquiry(inquiry: CarriedInquiry) {
  carried = inquiry;
}

/** What was carried here. It stays until `dropCarriedInquiry`, so a render that React repeats reads the same. */
export function readCarriedInquiry(): CarriedInquiry | undefined {
  return carried;
}

export function dropCarriedInquiry() {
  carried = undefined;
}
