export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

const COMMON = new Set([
  'password1234',
  'password12345',
  'passw0rd1234',
  'qwertyuiop12',
  'qwerty123456',
  '123456789012',
  '1234567890123',
  'iloveyou1234',
  'welcome12345',
  'letmein12345',
  'administrator',
  'changeme1234',
  'financefinance',
  'financeadmin1',
  'abcdefghijkl',
  'password!234',
  'p@ssw0rd1234',
  'trustno1trustno1',
  'monkeymonkey1',
  'dragon123456',
]);

export interface PolicyContext {
  username?: string;
  displayName?: string;
}

/** Length first (NIST 800-63B guidance), plus a short denylist and obvious personal data. Returns the problems found. */
export function validatePassword(password: string, ctx: PolicyContext = {}): string[] {
  const problems: string[] = [];
  const pw = password.normalize('NFKC');
  if ([...pw].length < PASSWORD_MIN) problems.push(`Use at least ${PASSWORD_MIN} characters.`);
  if ([...pw].length > PASSWORD_MAX) problems.push(`Use at most ${PASSWORD_MAX} characters.`);
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) problems.push('That password is too common.');
  if (new Set([...lower]).size <= 3 && pw.length > 0)
    problems.push('That password repeats too few characters.');
  for (const personal of [ctx.username, ...(ctx.displayName?.split(/\s+/) ?? [])]) {
    if (personal && personal.length >= 3 && lower.includes(personal.toLowerCase())) {
      problems.push('Do not include your name or username in the password.');
      break;
    }
  }
  return problems;
}
