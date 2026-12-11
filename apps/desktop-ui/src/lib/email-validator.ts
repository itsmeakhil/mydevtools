/**
 * Email validation that runs on the device: format, disposable and role
 * checks are pure; the domain's mail servers are read through DNS-over-HTTPS
 * (dns-doh). No account, no MyDevTools backend.
 *
 * It never contacts the mail server, so it cannot say whether one mailbox
 * exists. Results say only what was actually checked.
 */
import { dohLookup } from './dns-doh';

export type SyntaxProblem =
  | 'missingAt'
  | 'emptyLocal'
  | 'localTooLong'
  | 'localChars'
  | 'localDots'
  | 'emptyDomain'
  | 'domainTooLong'
  | 'domainLabel'
  | 'noTld'
  | 'tooLong';

export type EmailStatus = 'VALID' | 'RISKY' | 'INVALID' | 'UNKNOWN';

/** Why an address got its status. */
export type EmailReason =
  | 'ok'
  | 'syntax'
  | 'noDomain'
  | 'noMail'
  | 'implicitMx'
  | 'disposable'
  | 'roleBased'
  | 'lookupFailed';

export interface EmailChecks {
  syntax: boolean;
  /** null = not checked (bad syntax, or the lookup failed). */
  domain: boolean | null;
  mx: boolean | null;
  disposable: boolean;
  roleBased: boolean;
  freeProvider: boolean;
}

export interface EmailResult {
  email: string;
  status: EmailStatus;
  reason: EmailReason;
  /** 0–100, or null when the domain could not be looked up. */
  score: number | null;
  checks: EmailChecks;
  syntaxProblem: SyntaxProblem | null;
  /** Mail servers in priority order. */
  mxHosts: string[];
  /** Company that runs the mail servers, when recognised. */
  provider: string | null;
  /** The same address on a well-known domain one typo away. */
  suggestion: string | null;
}

// ---------------------------------------------------------------------------
// Syntax
// ---------------------------------------------------------------------------

// ponytail: the practical subset of RFC 5321/5322. Quoted local parts
// ("john doe"@example.com) are valid on paper and rejected here, as almost
// every mail provider does.
const LOCAL_CHARS = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.\u0080-￿-]+$/;
const LABEL = /^[A-Za-z0-9\u0080-￿](?:[A-Za-z0-9\u0080-￿-]*[A-Za-z0-9\u0080-￿])?$/;

export function checkSyntax(
  email: string
): { local: string; domain: string } | { problem: SyntaxProblem } {
  const text = email.trim();
  const at = text.lastIndexOf('@');
  if (at === -1) return { problem: 'missingAt' };
  const local = text.slice(0, at);
  const domain = text.slice(at + 1).toLowerCase();

  if (!local) return { problem: 'emptyLocal' };
  if (!domain) return { problem: 'emptyDomain' };
  if (text.length > 254) return { problem: 'tooLong' };
  if (local.length > 64) return { problem: 'localTooLong' };
  if (!LOCAL_CHARS.test(local)) return { problem: 'localChars' };
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return { problem: 'localDots' };
  if (domain.length > 253) return { problem: 'domainTooLong' };

  const labels = domain.split('.');
  if (labels.some((label) => label.length > 63 || !LABEL.test(label))) return { problem: 'domainLabel' };
  const tld = labels[labels.length - 1];
  if (labels.length < 2 || tld.length < 2 || /^\d+$/.test(tld)) return { problem: 'noTld' };

  return { local, domain };
}

/** Local part and domain of a well-formed address, or null. */
export function splitEmail(email: string): { local: string; domain: string } | null {
  const parts = checkSyntax(email);
  return 'problem' in parts ? null : { local: parts.local.toLowerCase(), domain: parts.domain };
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

const ROLE_LOCALS = new Set([
  'abuse', 'accounts', 'admin', 'administrator', 'billing', 'careers', 'contact', 'enquiries',
  'help', 'hello', 'hr', 'info', 'jobs', 'legal', 'mail', 'marketing', 'newsletter',
  'noreply', 'no-reply', 'office', 'postmaster', 'press', 'privacy', 'sales',
  'security', 'support', 'team', 'webmaster',
]);

// ponytail: a short list of the best-known services, not a full blocklist.
// Swap in a maintained list if catching every throwaway domain matters.
const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com', '20minutemail.com', '33mail.com', 'anonbox.net',
  'burnermail.io', 'byom.de', 'dispostable.com', 'dropmail.me',
  'emailondeck.com', 'fakeinbox.com', 'getairmail.com', 'getnada.com',
  'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org',
  'harakirimail.com', 'inboxkitten.com', 'incognitomail.com', 'jetable.org',
  'mail-temp.com', 'mail.tm', 'mailcatch.com', 'maildrop.cc',
  'mailinator.com', 'mailnesia.com', 'mailsac.com', 'minuteinbox.com',
  'mohmal.com', 'mytemp.email', 'nada.email', 'sharklasers.com',
  'spamgourmet.com', 'tempail.com', 'temp-mail.io', 'temp-mail.org',
  'tempinbox.com', 'tempmail.dev', 'tempmailo.com', 'tempr.email',
  'throwawaymail.com', 'trash-mail.com', 'trashmail.com', 'yopmail.com',
  'yopmail.fr', 'zohomail.party',
]);

/** Consumer mail domains: flagged as free providers, and the targets for typo suggestions. */
const FREE_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com',
  'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
  'gmx.com', 'gmx.net', 'gmx.de', 'web.de', 'mail.com', 'email.com',
  'zoho.com', 'yandex.com', 'qq.com', '163.com', 'fastmail.com',
]);

/** MX host suffix → who runs it. */
const MX_PROVIDERS: [string, string][] = [
  ['google.com', 'Google'],
  ['googlemail.com', 'Google'],
  ['outlook.com', 'Microsoft 365'],
  ['yahoodns.net', 'Yahoo'],
  ['icloud.com', 'iCloud'],
  ['protonmail.ch', 'Proton'],
  ['zoho.com', 'Zoho'],
  ['zoho.eu', 'Zoho'],
  ['zoho.in', 'Zoho'],
  ['messagingengine.com', 'Fastmail'],
  ['mimecast.com', 'Mimecast'],
  ['pphosted.com', 'Proofpoint'],
  ['amazonaws.com', 'Amazon SES'],
  ['mailgun.org', 'Mailgun'],
  ['secureserver.net', 'GoDaddy'],
  ['yandex.net', 'Yandex'],
  ['gmx.net', 'GMX'],
];

export function isRoleBased(local: string): boolean {
  // "support+billing" is still the support mailbox.
  return ROLE_LOCALS.has(local.toLowerCase().split('+')[0]);
}

/** True for a listed domain and for any subdomain of one. */
export function isDisposable(domain: string): boolean {
  const labels = domain.toLowerCase().split('.');
  return labels.some((_, i) => i < labels.length - 1 && DISPOSABLE_DOMAINS.has(labels.slice(i).join('.')));
}

export function isFreeProvider(domain: string): boolean {
  return FREE_DOMAINS.has(domain.toLowerCase());
}

export function mxProvider(hosts: string[]): string | null {
  for (const host of hosts) {
    const hit = MX_PROVIDERS.find(([suffix]) => host === suffix || host.endsWith(`.${suffix}`));
    if (hit) return hit[1];
  }
  return null;
}

/** One insert, delete, substitute or swap of neighbours apart. */
function oneTypoApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const rest = (x: string, n: number) => x.slice(i + n);
  return (
    rest(a, 1) === rest(b, 1) || // substitution
    rest(a, 1) === rest(b, 0) || // extra character in a
    rest(a, 0) === rest(b, 1) || // missing character in a
    (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, 2) === rest(b, 2)) // swap
  );
}

/** A well-known mail domain one typo away from `domain` (gmial.com → gmail.com). */
export function suggestDomain(domain: string): string | null {
  const d = domain.toLowerCase();
  if (FREE_DOMAINS.has(d)) return null;
  for (const known of FREE_DOMAINS) if (oneTypoApart(d, known)) return known;
  return null;
}

// ---------------------------------------------------------------------------
// Domain lookup
// ---------------------------------------------------------------------------

export type DomainInfo =
  | { state: 'ok'; exists: boolean; mx: string[]; nullMx: boolean }
  | { state: 'error' };
export type DomainCache = Map<string, Promise<DomainInfo>>;

/** IDN domains are looked up in their ASCII (punycode) form. */
function asciiDomain(domain: string): string {
  try {
    return new URL(`http://${domain}`).hostname;
  } catch {
    return domain;
  }
}

async function queryDomain(domain: string): Promise<DomainInfo> {
  const name = asciiDomain(domain);
  try {
    const mx = await dohLookup(name, ['MX']);
    const records = [...(mx.records.MX ?? [])].sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
    // RFC 7505: a single "0 ." record says the domain accepts no mail.
    if (records.length === 1 && !records[0].value) return { state: 'ok', exists: true, mx: [], nullMx: true };
    if (records.length) return { state: 'ok', exists: true, mx: records.map((r) => r.value), nullMx: false };
    // No MX: mail falls back to the domain's own address, if it has one.
    // ponytail: only A is checked; add AAAA if IPv6-only mail hosts turn up.
    const a = await dohLookup(name, ['A']);
    return { state: 'ok', exists: (a.records.A ?? []).length > 0, mx: [], nullMx: false };
  } catch {
    return { state: 'error' };
  }
}

function lookupDomain(domain: string, cache: DomainCache): Promise<DomainInfo> {
  let hit = cache.get(domain);
  if (!hit) {
    hit = queryDomain(domain).then((info) => {
      // A failed lookup is not remembered, so a retry asks again.
      if (info.state === 'error') cache.delete(domain);
      return info;
    });
    cache.set(domain, hit);
  }
  return hit;
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

/** Pure verdict over what the lookup found. */
export function judgeEmail(email: string, info: DomainInfo | null): EmailResult {
  const text = email.trim();
  const parts = checkSyntax(text);
  const base = { email: text, mxHosts: [] as string[], provider: null, suggestion: null };

  if ('problem' in parts) {
    return {
      ...base,
      status: 'INVALID',
      reason: 'syntax',
      score: 0,
      syntaxProblem: parts.problem,
      checks: { syntax: false, domain: null, mx: null, disposable: false, roleBased: false, freeProvider: false },
    };
  }

  const { local, domain } = parts;
  const flags = {
    disposable: isDisposable(domain),
    roleBased: isRoleBased(local),
    freeProvider: isFreeProvider(domain),
  };
  const typo = suggestDomain(domain);
  const shared = { ...base, syntaxProblem: null, suggestion: typo && `${local}@${typo}` };

  if (!info || info.state === 'error') {
    return {
      ...shared,
      status: 'UNKNOWN',
      reason: 'lookupFailed',
      score: null,
      checks: { syntax: true, domain: null, mx: null, ...flags },
    };
  }

  const hasMx = info.mx.length > 0;
  const checks: EmailChecks = { syntax: true, domain: info.exists, mx: hasMx, ...flags };
  let score = 25;
  if (info.exists) score += 20;
  if (hasMx) score += 35;
  else if (info.exists && !info.nullMx) score += 15;
  if (!flags.disposable) score += 15;
  if (!flags.roleBased) score += 5;

  const [status, reason]: [EmailStatus, EmailReason] = !info.exists
    ? ['INVALID', 'noDomain']
    : info.nullMx
      ? ['INVALID', 'noMail']
      : flags.disposable
        ? ['RISKY', 'disposable']
        : !hasMx
          ? ['RISKY', 'implicitMx']
          : ['VALID', flags.roleBased ? 'roleBased' : 'ok'];

  // An address that cannot receive mail scores nothing, whatever else is fine about it.
  if (status === 'INVALID') score = 0;

  return { ...shared, status, reason, score, checks, mxHosts: info.mx, provider: mxProvider(info.mx) };
}

export async function validateEmail(email: string, cache: DomainCache = new Map()): Promise<EmailResult> {
  const parts = checkSyntax(email);
  return judgeEmail(email, 'problem' in parts ? null : await lookupDomain(parts.domain, cache));
}

// ---------------------------------------------------------------------------
// Bulk
// ---------------------------------------------------------------------------

/**
 * Every address-looking token in a blob of text, first occurrence only. Works
 * for a pasted list, a CSV with the addresses in any column, or prose. Tokens
 * that hold an @ but are malformed are kept, so the report can flag them.
 */
export function extractEmails(text: string): { emails: string[]; duplicates: number } {
  const seen = new Set<string>();
  const emails: string[] = [];
  let duplicates = 0;
  for (const raw of text.split(/[\s,;<>"'()[\]]+/)) {
    const token = raw.replace(/^mailto:/i, '').replace(/[.:]+$/, '');
    if (!token.includes('@') || token === '@') continue;
    const key = token.toLowerCase();
    if (seen.has(key)) duplicates++;
    else {
      seen.add(key);
      emails.push(token);
    }
  }
  return { emails, duplicates };
}

export interface BulkOptions {
  cache?: DomainCache;
  onProgress?: (done: number, total: number) => void;
  /** Stops starting new lookups once aborted; finished results are still returned. */
  signal?: AbortSignal;
}

/** Bulk validation: one lookup per domain, eight at a time. Cancelled runs return what finished. */
export async function validateEmails(emails: string[], options: BulkOptions = {}): Promise<EmailResult[]> {
  const { cache = new Map(), onProgress, signal } = options;
  const results: (EmailResult | undefined)[] = new Array(emails.length);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < emails.length && !signal?.aborted) {
      const i = next++;
      results[i] = await validateEmail(emails[i], cache);
      onProgress?.(++done, emails.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, emails.length) }, worker));
  return results.filter((r): r is EmailResult => r !== undefined);
}
