import { TABLE_INFO, TABLE_NAMES, describeTable } from '@fpa/semantic';
import { DataLoader } from './DataLoader';
import { PageHeader, Section } from './ui';

export function DataView({ counts }: { counts: Record<string, number> }) {
  const tables = TABLE_NAMES.map((t) => ({
    table: t,
    ...TABLE_INFO[t],
    rows: counts[t] ?? 0,
    columns: describeTable(t),
  }));
  return (
    <>
      <PageHeader eyebrow="Finance / Data" title="Load data">
        Bring your own figures into the studio. Every file is checked first; nothing changes until
        you choose Load, and a load either completes fully or not at all.
      </PageHeader>
      <Section eyebrow="How it works" title="Four steps">
        <ol className="steps">
          <li>Download a template for the table, or the current data to edit and load back.</li>
          <li>
            Fill it in and save it as CSV. Use plain numbers: whole rupees, no commas or currency
            signs.
          </li>
          <li>
            Choose the file and a mode below, then press Check files. Problems are listed by line.
          </li>
          <li>
            When the check is clean, press Load. Each load is recorded in the security log with your
            name.
          </li>
        </ol>
        <p className="chart-note">
          Replace swaps the whole table for your file. Add or update keeps existing rows and only
          changes the ones whose key matches, plus any new ones. A table that other tables refer to
          (for example business units) cannot lose a row that is still in use.
        </p>
      </Section>
      <Section eyebrow="Tables" title="Templates and upload">
        <DataLoader tables={tables} />
      </Section>
    </>
  );
}
