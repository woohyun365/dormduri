// nftables 규칙 두 파일의 계약. 규칙 문장이 아래 목록과 글자 그대로 같아야 한다. 허용이 하나 늘거나 거절·counter 줄이 빠지면
// 부하나 메일이 운영·외부로 나갈 수 있다. 순서도 규칙의 뜻이라 함께 본다.
export const EGRESS_RULES = Object.freeze({
  'reference-egress.nft': {
    container_out: [
      'ct state established,related accept',
      'oifname "br-*" accept',
      'oifname "docker0" accept',
      'tcp dport { 53, 5432 } accept',
      'udp dport 53 accept',
      'counter name container_rejected reject with icmpx admin-prohibited',
    ],
    forward: [
      'type filter hook forward priority -10; policy accept;',
      'iifname "br-*" jump container_out',
      'iifname "docker0" jump container_out',
    ],
  },
  'load-egress.nft': {
    k6_out: [
      'ip daddr __REFERENCE_ADDRESS__ tcp dport { 443, 8026 } accept',
      'meta l4proto tcp counter name k6_rejected reject with tcp reset',
      'counter name k6_rejected reject with icmpx admin-prohibited',
    ],
    output: [
      'type filter hook output priority 0; policy accept;',
      'meta skuid "dormduri-k6" jump k6_out',
    ],
  },
});

/** 파일의 chain마다 규칙 문장 목록. 주석과 빈 줄은 뺀다. */
export function parseChains(text) {
  const chains = {};
  let current = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const start = /^chain (\S+) \{$/u.exec(line);
    if (start) current = chains[start[1]] = [];
    else if (line === '}') current = null;
    else if (current) current.push(line);
  }
  return chains;
}

export function egressProblems(name, text) {
  const expected = EGRESS_RULES[name];
  const chains = parseChains(text);
  const problems = [];
  if (JSON.stringify(Object.keys(chains)) !== JSON.stringify(Object.keys(expected)))
    problems.push(`${name}: the chains changed`);
  for (const [chain, rules] of Object.entries(expected))
    if (JSON.stringify(chains[chain]) !== JSON.stringify(rules))
      problems.push(`${name}: chain ${chain} is not the agreed rules`);
  return problems;
}
