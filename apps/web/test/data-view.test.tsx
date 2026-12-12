import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TABLE_NAMES } from '@fpa/semantic';
import { DataView } from '../components/DataView';

describe('data screen', () => {
  const counts = Object.fromEntries(TABLE_NAMES.map((t) => [t, 7]));
  const html = renderToStaticMarkup(<DataView counts={counts} />);
  it('offers a template and the current data for all 19 tables', () => {
    for (const t of TABLE_NAMES) {
      expect(html).toContain(`/api/data/template/${t}"`);
      expect(html).toContain(`/api/data/template/${t}?current=1`);
    }
  });
  it('explains the columns and has a caption and labelled controls', () => {
    expect(html).toContain('<caption');
    expect(html).toContain('functional_currency');
    expect(html).toContain('INR, EUR, USD');
    expect(html).toContain('aria-label="CSV file for Legal entities"');
    expect(html).toContain('Check files');
  });
  it('shows no internal codes', () => {
    expect(html).not.toMatch(/VAR-|ACT-IMP|calc-registry/);
  });
});
