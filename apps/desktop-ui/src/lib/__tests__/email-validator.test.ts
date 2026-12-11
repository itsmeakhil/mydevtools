import {
  checkSyntax,
  extractEmails,
  isDisposable,
  isFreeProvider,
  isRoleBased,
  judgeEmail,
  mxProvider,
  splitEmail,
  suggestDomain,
  validateEmails,
  type DomainInfo,
} from '../email-validator';

jest.mock('../dns-doh', () => ({ dohLookup: jest.fn() }));
import { dohLookup } from '../dns-doh';
const lookup = dohLookup as jest.Mock;

const mx = (...hosts: string[]): DomainInfo => ({ state: 'ok', exists: true, mx: hosts, nullMx: false });

describe('checkSyntax', () => {
  const problem = (email: string) => {
    const result = checkSyntax(email);
    return 'problem' in result ? result.problem : null;
  };

  it('accepts ordinary and unusual-but-valid addresses', () => {
    expect(checkSyntax(' John.Doe@Example.COM ')).toEqual({ local: 'John.Doe', domain: 'example.com' });
    expect(problem("o'brien+tag@sub.example.co.uk")).toBeNull();
    expect(problem('user@münchen.de')).toBeNull();
  });

  it('names what is wrong', () => {
    expect(problem('nope')).toBe('missingAt');
    expect(problem('@example.com')).toBe('emptyLocal');
    expect(problem('a@')).toBe('emptyDomain');
    expect(problem(`${'a'.repeat(65)}@example.com`)).toBe('localTooLong');
    expect(problem('a b@example.com')).toBe('localChars');
    expect(problem('a..b@example.com')).toBe('localDots');
    expect(problem('.a@example.com')).toBe('localDots');
    expect(problem('a@-example.com')).toBe('domainLabel');
    expect(problem('a@exa_mple.com')).toBe('domainLabel');
    expect(problem('a@example..com')).toBe('domainLabel');
    expect(problem('a@b')).toBe('noTld');
    expect(problem('a@example.c')).toBe('noTld');
    expect(problem('a@192.168.1.1')).toBe('noTld');
    expect(problem(`a@${'b'.repeat(60)}.${'c'.repeat(60)}.${'d'.repeat(60)}.${'e'.repeat(60)}.${'f'.repeat(20)}.com`)).toBe('tooLong');
  });

  it('splitEmail lowercases both parts', () => {
    expect(splitEmail(' John.Doe@Example.COM ')).toEqual({ local: 'john.doe', domain: 'example.com' });
    expect(splitEmail('a@b')).toBeNull();
  });
});

describe('lists', () => {
  it('flags role addresses, ignoring case and plus tags', () => {
    expect(isRoleBased('Admin')).toBe(true);
    expect(isRoleBased('support+billing')).toBe(true);
    expect(isRoleBased('john.doe')).toBe(false);
  });

  it('flags disposable domains and their subdomains', () => {
    expect(isDisposable('mailinator.com')).toBe(true);
    expect(isDisposable('inbox.YOPMAIL.com')).toBe(true);
    expect(isDisposable('gmail.com')).toBe(false);
    expect(isDisposable('com')).toBe(false);
  });

  it('knows free providers and who runs an MX host', () => {
    expect(isFreeProvider('Gmail.com')).toBe(true);
    expect(isFreeProvider('example.com')).toBe(false);
    expect(mxProvider(['aspmx.l.google.com'])).toBe('Google');
    expect(mxProvider(['example-com.mail.protection.outlook.com'])).toBe('Microsoft 365');
    expect(mxProvider(['mx.example.com'])).toBeNull();
    expect(mxProvider(['notgoogle.com'])).toBeNull();
  });

  it('suggests a well-known domain one typo away', () => {
    expect(suggestDomain('gmial.com')).toBe('gmail.com'); // swap
    expect(suggestDomain('gmai.com')).toBe('gmail.com'); // missing
    expect(suggestDomain('gmaill.com')).toBe('gmail.com'); // extra
    expect(suggestDomain('hotmaik.com')).toBe('hotmail.com'); // substitution
    expect(suggestDomain('gmail.com')).toBeNull();
    expect(suggestDomain('mail.com')).toBeNull(); // a real provider, not a typo of gmail
    expect(suggestDomain('example.com')).toBeNull();
  });
});

describe('judgeEmail', () => {
  it('a clean address with mail servers is valid at 100', () => {
    const r = judgeEmail('ann@example.com', mx('aspmx.l.google.com'));
    expect(r).toMatchObject({ status: 'VALID', reason: 'ok', score: 100, provider: 'Google' });
    expect(r.checks).toMatchObject({ syntax: true, domain: true, mx: true });
  });

  it('bad syntax is invalid without a lookup', () => {
    expect(judgeEmail('a..b@example.com', null)).toMatchObject({
      status: 'INVALID', reason: 'syntax', score: 0, syntaxProblem: 'localDots',
    });
  });

  it('a failed lookup is unknown, never invalid', () => {
    const r = judgeEmail('ann@example.com', { state: 'error' });
    expect(r).toMatchObject({ status: 'UNKNOWN', reason: 'lookupFailed', score: null });
    expect(r.checks).toMatchObject({ domain: null, mx: null });
  });

  it('a missing domain and a null MX are invalid', () => {
    expect(judgeEmail('a@nope.example', { state: 'ok', exists: false, mx: [], nullMx: false }))
      .toMatchObject({ status: 'INVALID', reason: 'noDomain' });
    expect(judgeEmail('a@example.com', { state: 'ok', exists: true, mx: [], nullMx: true }))
      .toMatchObject({ status: 'INVALID', reason: 'noMail' });
  });

  it('a domain with an address but no MX is risky, not invalid', () => {
    const r = judgeEmail('a@example.com', { state: 'ok', exists: true, mx: [], nullMx: false });
    expect(r).toMatchObject({ status: 'RISKY', reason: 'implicitMx' });
    expect(r.score).toBeLessThan(100);
  });

  it('disposable is risky; a role address stays valid but says so', () => {
    expect(judgeEmail('a@mailinator.com', mx('mx.mailinator.com'))).toMatchObject({ status: 'RISKY', reason: 'disposable' });
    expect(judgeEmail('info@example.com', mx('mx.example.com'))).toMatchObject({ status: 'VALID', reason: 'roleBased', score: 95 });
  });

  it('carries a typo suggestion with the original local part', () => {
    expect(judgeEmail('Ann@gmial.com', mx('mx.gmial.com')).suggestion).toBe('Ann@gmail.com');
  });
});

describe('extractEmails', () => {
  it('finds addresses in lists, CSV rows and prose, dropping duplicates', () => {
    const text = 'name,email\nAnn,"ann@example.com"\nBob,<bob@example.com>;\nAnn again,ANN@example.com\nmailto:cy@example.com. bad@@x';
    expect(extractEmails(text)).toEqual({
      emails: ['ann@example.com', 'bob@example.com', 'cy@example.com', 'bad@@x'],
      duplicates: 1,
    });
  });

  it('returns nothing for text without addresses', () => {
    expect(extractEmails('no addresses here @ all')).toEqual({ emails: [], duplicates: 0 });
  });
});

describe('validateEmails', () => {
  beforeEach(() => lookup.mockReset());

  it('looks each domain up once and reports progress', async () => {
    lookup.mockResolvedValue({ records: { MX: [{ value: 'mx.example.com', priority: 10 }] }, errors: {} });
    const progress: number[] = [];
    const results = await validateEmails(['a@example.com', 'b@example.com', 'nope'], {
      onProgress: (done) => progress.push(done),
    });
    expect(results.map((r) => r.status)).toEqual(['VALID', 'VALID', 'INVALID']);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(progress).toEqual([1, 2, 3]);
  });

  it('falls back to the A record, and reads a null MX', async () => {
    lookup.mockImplementation(async (domain: string, types: string[]) =>
      domain === 'null.example'
        ? { records: { MX: [{ value: '', priority: 0 }] }, errors: {} }
        : types[0] === 'MX'
          ? { records: { MX: [] }, errors: {} }
          : { records: { A: domain === 'web.example' ? [{ value: '1.2.3.4' }] : [] }, errors: {} },
    );
    const results = await validateEmails(['a@web.example', 'a@gone.example', 'a@null.example']);
    expect(results.map((r) => r.reason)).toEqual(['implicitMx', 'noDomain', 'noMail']);
  });

  it('marks failed lookups unknown and asks again on retry', async () => {
    lookup.mockRejectedValue(new Error('Network error'));
    const cache = new Map();
    expect((await validateEmails(['a@example.com'], { cache }))[0].status).toBe('UNKNOWN');
    lookup.mockResolvedValue({ records: { MX: [{ value: 'mx.example.com', priority: 10 }] }, errors: {} });
    expect((await validateEmails(['a@example.com'], { cache }))[0].status).toBe('VALID');
  });

  it('stops when aborted and returns what finished', async () => {
    lookup.mockResolvedValue({ records: { MX: [{ value: 'mx.example.com', priority: 10 }] }, errors: {} });
    const controller = new AbortController();
    const emails = Array.from({ length: 50 }, (_, i) => `a@d${i}.example`);
    const results = await validateEmails(emails, { signal: controller.signal, onProgress: (done) => done === 8 && controller.abort() });
    expect(results.length).toBeGreaterThanOrEqual(8);
    expect(results.length).toBeLessThan(50);
  });
});
