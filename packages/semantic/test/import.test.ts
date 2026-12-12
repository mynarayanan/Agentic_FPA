import { describe, expect, it } from 'vitest';
import { describeTable, parseUpload, templateCsv, toCsv } from '../src';

describe('upload parsing', () => {
  it('template header parses to zero rows with no problems', () => {
    const r = parseUpload('dim_entity', templateCsv('dim_entity'));
    expect(r).toEqual({ rows: [], issues: [], truncated: false });
  });
  it('reads rows, tolerates a byte-order mark, blank lines and CRLF', () => {
    const csv = '﻿entity_id,name,country,functional_currency\r\nE-IN,India,IN,INR\r\n\r\n';
    const r = parseUpload('dim_entity', csv);
    expect(r.issues).toEqual([]);
    expect(r.rows).toEqual([
      { entity_id: 'E-IN', name: 'India', country: 'IN', functional_currency: 'INR' },
    ]);
  });
  it('reports every bad row with its line number instead of stopping at the first', () => {
    const csv =
      'entity_id,name,country,functional_currency\nX-IN,India,IN,INR\nE-EU,Europe,DE,GBP\nE-NA,NA\n';
    const r = parseUpload('dim_entity', csv);
    expect(r.rows).toEqual([]);
    expect(r.issues.map((i) => i.line)).toEqual([2, 3, 4]);
    expect(r.issues[1]?.message).toContain('INR, EUR, USD');
    expect(r.issues[2]?.message).toContain('2 cells');
  });
  it('explains a wrong header', () => {
    const r = parseUpload('dim_bu', 'bu,name\nBU-X,X\n');
    expect(r.issues[0]?.message).toContain('missing column(s): bu_id');
    expect(r.issues[0]?.message).toContain('unexpected column(s): bu');
  });
  it('rejects formatted numbers', () => {
    const r = parseUpload(
      'dim_product',
      'sku_id,name,bu_id,budget_list_price_inr,std_margin_bps\nS1,Pump,BU-IE,"1,000",1200\n',
    );
    expect(r.issues[0]?.column).toBe('budget_list_price_inr');
  });
  it('caps the list of problems', () => {
    const rows = Array.from({ length: 80 }, () => 'bad,x').join('\n');
    const r = parseUpload('dim_bu', `bu_id,name\n${rows}\n`);
    expect(r.issues).toHaveLength(50);
    expect(r.truncated).toBe(true);
  });
  it('round-trips through toCsv, including quoting and nulls', () => {
    const rows = [
      {
        version_id: 'ACT_FY26',
        name: 'Actual, "FY26"',
        kind: 'ACTUAL',
        fiscal_year: 'FY26',
        as_of_period: null,
      },
    ];
    const r = parseUpload('dim_version', toCsv('dim_version', rows));
    expect(r.issues).toEqual([]);
    expect(r.rows).toEqual(rows);
  });
  it('describes columns', () => {
    const c = describeTable('dim_entity');
    expect(c.find((x) => x.name === 'functional_currency')?.allowed).toEqual(['INR', 'EUR', 'USD']);
    expect(c.find((x) => x.name === 'name')?.required).toBe(true);
    expect(describeTable('dim_version').find((x) => x.name === 'as_of_period')?.required).toBe(
      false,
    );
  });
});
