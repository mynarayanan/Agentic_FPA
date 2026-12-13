import { expect, test } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

/**
 * These run against a local build (no database) or a deployed preview (BASE_URL).
 *
 * Without a database every screen shows the setup notice. With a database but no sign-in, every screen sends
 * the visitor to /login. To exercise the signed-in screens, provide an account through the environment:
 *   E2E_USER, E2E_PASSWORD   a finance user (for example a finance manager)
 *   E2E_ADMIN, E2E_ADMIN_PASSWORD   an administrator (optional)
 */
const SCREENS: Array<[string, RegExp]> = [
  ['/', /Finance cockpit/],
  ['/variance', /Variance investigation/],
  ['/forecast', /Forecast intelligence/],
  ['/actions', /Corrective actions/],
  ['/assistant', /Finance assistant/],
];

type Mode = 'no-db' | 'anonymous-ok';
async function mode(request: APIRequestContext): Promise<Mode> {
  // Ask a page, not the API: an anonymous API call is refused with 401 whether or not a database exists,
  // but a page says plainly when the database is missing.
  const html = await (await request.get('/variance')).text();
  return html.includes('The database is not connected') ? 'no-db' : 'anonymous-ok';
}

async function signIn(page: Page, user: string, password: string, next = '/') {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Username').fill(user);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const finance = { user: process.env.E2E_USER ?? '', password: process.env.E2E_PASSWORD ?? '' };
const admin = { user: process.env.E2E_ADMIN ?? '', password: process.env.E2E_ADMIN_PASSWORD ?? '' };

for (const [path, heading] of SCREENS) {
  test(`${path} shows the setup notice (no database) or sends an anonymous visitor to sign in`, async ({
    page,
    request,
  }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    if ((await mode(request)) === 'no-db')
      await expect(page.getByText('The database is not connected')).toBeVisible();
    else {
      await expect(page).toHaveURL(/\/login\?next=/);
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await expect(heading).toBeDefined();
    }
  });
}

test('the sign-in page stands alone and states that the data is synthetic', async ({
  page,
  request,
}) => {
  test.skip((await mode(request)) === 'no-db', 'needs a database');
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(
    page.getByText('Not connected to any financial system', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});

test('wrong credentials give one generic message and keep you on the sign-in page', async ({
  page,
  request,
}) => {
  test.skip((await mode(request)) === 'no-db', 'needs a database');
  await signIn(page, 'nobody-here', 'definitely-not-a-password');
  await expect(page.getByText('Invalid username or password')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('the API refuses anonymous callers and cross-site writes, and the health check stays public', async ({
  request,
}) => {
  expect((await request.get('/api/health')).ok()).toBe(true);
  for (const path of [
    '/api/variance',
    '/api/forecast',
    '/api/recommendations',
    '/api/audit/verify',
    '/api/scenario?volume=-5',
    '/api/auth/me',
    '/api/admin/users',
  ]) {
    expect([401, 503], path).toContain((await request.get(path)).status());
  }
  const anonymousWrite = await request.post('/api/recommendations/generate', { data: {} });
  expect([401, 503]).toContain(anonymousWrite.status());
  const crossSite = await request.post('/api/recommendations/generate', {
    data: {},
    headers: { origin: 'https://evil.example' },
  });
  expect([403, 503]).toContain(crossSite.status());
  const notJson = await request.post('/api/recommendations/generate', {
    data: 'x',
    headers: { 'content-type': 'text/plain' },
  });
  expect([415, 503]).toContain(notJson.status());
});

test.describe('signed in as a finance user', () => {
  test.skip(!finance.user, 'set E2E_USER and E2E_PASSWORD');

  test('sign-in lands on the cockpit with the person and role shown, and sign-out returns to the sign-in page', async ({
    page,
  }) => {
    await signIn(page, finance.user, finance.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Finance cockpit' })).toBeVisible();
    await expect(page.getByText('₹92.00 Cr').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Sign out/ })).toBeVisible();
    await page.getByRole('button', { name: /Sign out/ }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/variance');
    await expect(page).toHaveURL(/\/login\?next=%2Fvariance/);
  });

  test('a deep link survives sign-in', async ({ page }) => {
    await signIn(page, finance.user, finance.password, '/forecast');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Forecast intelligence' }),
    ).toBeVisible();
  });

  test('the variance screen shows the bridge', async ({ page }) => {
    await signIn(page, finance.user, finance.password, '/variance');
    await expect(page.getByRole('img', { name: /Revenue bridge for Nov 2026/ })).toBeVisible();
    await expect(page.getByRole('cell', { name: '-₹8.00 Cr' }).first()).toBeVisible();
  });

  test('moving a what-if slider recalculates through the engine', async ({ page }) => {
    await signIn(page, finance.user, finance.password, '/forecast');
    const row = page.getByRole('row', { name: /Operating profit \(EBITDA proxy\)/ });
    const before = await row.textContent();
    await page.getByRole('slider', { name: 'Sales volume' }).fill('-15');
    await expect.poll(async () => row.textContent()).not.toBe(before);
  });

  test('the revenue tree opens down to products', async ({ page }) => {
    await signIn(page, finance.user, finance.password, '/variance');
    const tree = page.locator('table.tree', { hasText: 'Delivered units' });
    await expect(tree.locator('tr.tree-grandchild')).toHaveCount(0);
    await page.getByRole('button', { name: 'Expand all' }).last().click();
    await expect(tree.getByText('Industrial Press 200').first()).toBeVisible();
    await page.getByRole('button', { name: 'Collapse all' }).last().click();
    await expect(tree.locator('tr.tree-grandchild')).toHaveCount(0);
  });

  test('the forecast screen shows the run-rate baseline check', async ({ page }) => {
    await signIn(page, finance.user, finance.password, '/forecast');
    await expect(page.getByText('Months still to come: run-rate baseline')).toBeVisible();
    await expect(
      page.getByText('not a forecast of orders, prices or exchange rates'),
    ).toBeVisible();
  });

  test('the assistant answers and shows its evidence', async ({ page }) => {
    await signIn(page, finance.user, finance.password, '/assistant');
    await page.getByRole('button', { name: 'Why is operating profit below budget?' }).click();
    await expect(page.getByText('Operating profit for the group was ₹8.00 Cr')).toBeVisible();
    await expect(page.getByText(/Evidence \(\d+ figures\)/)).toBeVisible();
  });

  test('a free-typed question is routed to a specialist agent and the agent is shown', async ({
    page,
  }) => {
    await signIn(page, finance.user, finance.password, '/assistant');
    await page
      .getByPlaceholder('e.g. Why is operating profit below budget?')
      .fill('How did the full-year forecast change?');
    await page.getByRole('button', { name: /^Ask/ }).click();
    await expect(page.getByText(/₹50\.00 Cr below the previous forecast/)).toBeVisible();
    await expect(page.getByText('Forecast intelligence').first()).toBeVisible();
  });

  test('a finance user does not see the Users screen, and the admin page refuses them', async ({
    page,
  }) => {
    await signIn(page, finance.user, finance.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Finance cockpit' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);
    await page.goto('/admin');
    await expect(page.getByText('Administrators only')).toBeVisible();
  });
});

test.describe('signed in as an administrator', () => {
  test.skip(!admin.user, 'set E2E_ADMIN and E2E_ADMIN_PASSWORD');

  test('sees the Users screen with the security log, and has no approval controls on recommendations', async ({
    page,
  }) => {
    await signIn(page, admin.user, admin.password);
    await expect(page.getByRole('heading', { level: 1, name: 'Finance cockpit' })).toBeVisible();
    await page.getByRole('link', { name: 'Users' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'User administration' }),
    ).toBeVisible();
    await expect(page.getByText('they cannot validate or authorise recommendations')).toBeVisible();
    await page.goto('/actions');
    await expect(page.getByRole('button', { name: /Validate|Authorise/ })).toHaveCount(0);
  });
});
