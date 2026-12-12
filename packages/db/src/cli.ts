import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createUser } from './accounts';
import { loadTables } from './loader';
import { createPgDb, migrateNode, readExpected, readFixtures } from './node';
import { resetAuditLog, verifyAudit } from './recommendations';
import { verifyLoad } from './verify';

/** Read a line without echoing it (falls back to a plain read when not a terminal). */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    let value = '';
    if (!stdin.isTTY) {
      stdin.setEncoding('utf8');
      stdin.once('data', (d) => resolve(String(d).replace(/\r?\n$/, '')));
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (ch: string) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        process.stdout.write('\n');
        resolve(value);
      } else if (ch === '\u0003') process.exit(130);
      else if (ch === '\u007f') value = value.slice(0, -1);
      else value += ch;
    };
    stdin.on('data', onData);
  });
}

const dataDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data');
const [cmd, ...flags] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Use the Neon connection string (sslmode=require).');
  process.exit(1);
}
const { db, close } = createPgDb(url);

async function main(): Promise<void> {
  if (cmd === 'migrate') {
    await migrateNode(db);
    console.log('Migrations applied.');
  } else if (cmd === 'load') {
    if (!flags.includes('--yes')) {
      console.error(
        'This TRUNCATES all 19 FP&A tables in the target database. Re-run with --yes to confirm.',
      );
      process.exitCode = 1;
      return;
    }
    await migrateNode(db);
    const counts = await loadTables(db, readFixtures(dataDir));
    console.log(
      'Loaded:',
      Object.entries(counts)
        .map(([t, n]) => `${t}=${n}`)
        .join(' '),
    );
    await verify();
  } else if (cmd === 'verify') {
    await verify();
    const audit = await verifyAudit(db);
    console.log(
      `audit log: ${audit.recommendations} recommendations, ${audit.events} events, ${audit.ok ? 'chains intact' : 'PROBLEMS FOUND'}`,
    );
    for (const p of audit.problems) console.error(`AUDIT ${p.recommendation_id}: ${p.problem}`);
    if (!audit.ok) process.exitCode = 1;
  } else if (cmd === 'create-user') {
    const flag = (name: string): string | undefined =>
      flags.includes(name) ? flags[flags.indexOf(name) + 1] : undefined;
    const id = flag('--id');
    const name = flag('--name');
    const role = flag('--role');
    if (!id || !name || !role) {
      console.error(
        'Usage: create-user --id <login> --name "<display name>" --role <VIEWER|FINANCE_BUSINESS_PARTNER|FINANCE_MANAGER|CONTROLLER|CFO|ADMIN>',
      );
      process.exitCode = 1;
      return;
    }
    await migrateNode(db);
    const password =
      process.env.NEW_USER_PASSWORD ?? (await promptHidden('Temporary password (not shown): '));
    const r = await createUser(
      db,
      {
        id,
        display_name: name,
        role,
        password,
        must_change_password: !flags.includes('--no-change'),
        created_by: 'cli',
      },
      new Date().toISOString(),
    );
    if (!r.ok) {
      console.error(`${r.message} ${(r.problems ?? []).join(' ')}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `Created ${r.user.id} (${r.user.role}).${r.user.must_change_password ? ' They must change the password at first sign-in.' : ''}`,
    );
  } else if (cmd === 'reset-audit') {
    if (!flags.includes('--i-understand-this-destroys-the-audit-log')) {
      console.error(
        'DEV ONLY. This permanently deletes all recommendations and approval history. Re-run with --i-understand-this-destroys-the-audit-log',
      );
      process.exitCode = 1;
      return;
    }
    await resetAuditLog(db);
    console.log('Audit log cleared.');
  } else {
    console.error(
      'Usage: cli.ts migrate | load --yes | verify | create-user | reset-audit --i-understand-this-destroys-the-audit-log',
    );
    process.exitCode = 1;
  }
}

async function verify(): Promise<void> {
  const checks = await verifyLoad(db, readExpected(dataDir));
  const failed = checks.filter((c) => !c.ok);
  for (const c of failed) console.error(`FAIL ${c.name}: expected ${c.expected}, got ${c.actual}`);
  console.log(`${checks.length - failed.length}/${checks.length} reconciliation checks passed.`);
  if (failed.length > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => close());
