import { describe, expect, it } from 'vitest';
import { importBuild, exportBuild } from '../../src/schema/safeImport';
import { characterRecordSchema, isHttpUrl, provenanceSchema } from '../../src/schema/validate';
import { hero, input, mod, prov } from '../helpers/builders';

const withUrl = (url: string) => ({ ...prov, sources: [{ kind: 'wiki-crosscheck', accessedAt: '2026-11-28', url }] });

describe('source URL scheme allow-list (http and https only)', () => {
  it.each(['http://example.invalid/page', 'https://example.invalid/a?b=c#d', 'HTTPS://EXAMPLE.INVALID/'])(
    'accepts %s',
    (url) => {
      expect(isHttpUrl(url)).toBe(true);
      expect(provenanceSchema.safeParse(withUrl(url)).success).toBe(true);
    },
  );

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'ftp://example.invalid/',
    'blob:https://example.invalid/x',
    '//example.invalid/relative',
    '/relative/path',
    'not a url',
    '',
  ])('rejects %j', (url) => {
    expect(isHttpUrl(url)).toBe(false);
    expect(provenanceSchema.safeParse(withUrl(url)).success).toBe(false);
  });

  it('a source without url is still valid', () => {
    expect(provenanceSchema.safeParse(withUrl('https://example.invalid/')).success).toBe(true);
    expect(provenanceSchema.safeParse(prov).success).toBe(true);
  });

  it('data records with a javascript: source link are rejected', () => {
    const record = JSON.parse(JSON.stringify(hero())) as { provenance: { sources: { url?: string }[] } };
    record.provenance.sources[0]!.url = 'javascript:alert(1)';
    expect(characterRecordSchema.safeParse(record).success).toBe(false);
    record.provenance.sources[0]!.url = 'https://example.invalid/ok';
    expect(characterRecordSchema.safeParse(record).success).toBe(true);
  });

  it('an imported build whose modifier carries a javascript: link is rejected, https is accepted', () => {
    const make = (url: string) => {
      const m = mod('zone.bonus', 0.1);
      m.provenance = withUrl(url) as typeof m.provenance;
      return exportBuild(input({ customModifiers: [m] }));
    };
    const bad = importBuild(make('javascript:alert(1)'));
    expect(!bad.ok && bad.code).toBe('schema');
    expect(importBuild(make('https://example.invalid/ok')).ok).toBe(true);
  });
});
