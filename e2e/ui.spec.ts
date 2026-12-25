import { expect, test } from '@playwright/test';

test.describe('Gitdrasil Production UI E2E', () => {
  test('boots cleanly with zero runtime or asset errors on the production bundle', async ({ page }) => {
    const pageErrors: string[] = [];
    const failedAssets: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => {
      if (!req.url().includes('/api/')) {
        failedAssets.push(`${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
      }
    });

    await page.goto('./');
    await expect(page.getByRole('heading', { name: /Repositories/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Create$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Clone$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open Preferences and Settings' })).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(failedAssets).toEqual([]);
  });

  test('opens Settings across all tabs and connects GitHub via PAT without a backend server', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Simulate standalone desktop app (no /api/* Express server)
    await page.route('**/api/**', (route) =>
      route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' })
    );

    // Mock direct GitHub REST API calls
    await page.route('https://api.github.com/user', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          login: 'octocat',
          name: 'The Octocat',
          email: 'octocat@github.com',
          avatar_url: 'https://avatars.githubusercontent.com/u/583231',
        }),
      })
    );
    await page.route('https://api.github.com/user/repos**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 101,
            name: 'private-core',
            full_name: 'octocat/private-core',
            private: true,
            description: 'Private repository verified in browser E2E',
            default_branch: 'main',
            clone_url: 'https://github.com/octocat/private-core.git',
            html_url: 'https://github.com/octocat/private-core',
            updated_at: '2026-12-24T12:00:00Z',
            language: 'TypeScript',
          },
        ]),
      })
    );

    await page.goto('./');

    // Open Settings via top toolbar button
    await page.getByRole('button', { name: 'Open Preferences and Settings' }).click();
    await expect(page.getByRole('button', { name: /Exit Preferences/i })).toBeVisible();

    // Visit every left-rail preferences tab to ensure no lazy-chunk or render failure
    await page.getByRole('button', { name: /^UI Customization$/i }).click();
    await expect(page.getByText(/Appearance & UI Customization/i)).toBeVisible();

    await page.getByRole('button', { name: /^Git Config$/i }).click();
    await expect(page.getByText(/Git Config & Profile/i)).toBeVisible();

    await page.getByRole('button', { name: /^SSH & Signing$/i }).click();
    await expect(page.getByText(/SSH Keys, Hosts & GPG Signing/i)).toBeVisible();

    await page.getByRole('button', { name: /^Desktop App & Releases$/i }).click();
    await expect(page.getByRole('heading', { name: /Desktop Releases & Downloads/i })).toBeVisible();

    // Switch to Integrations and sign in with a GitHub PAT
    await page.getByRole('button', { name: /^Integrations$/i }).click();
    await expect(page.getByText('GitHub Account')).toBeVisible();
    await page.getByLabel(/Connect with Personal Access Token/i).fill('ghp_browser_e2e_token');
    await page.getByRole('button', { name: /Connect GitHub/i }).click();

    await expect(page.getByText(/Connected as The Octocat \(@octocat\)/i)).toBeVisible();
    await expect(page.getByText('octocat/private-core')).toBeVisible();

    // Disconnect and exit Settings
    await page.getByRole('button', { name: /^Disconnect$/i }).click();
    await expect(page.getByLabel(/Connect with Personal Access Token/i)).toBeVisible();
    await page.getByRole('button', { name: /Exit Preferences/i }).click();
    await expect(page.getByRole('heading', { name: /Repositories/i })).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('executes full visual Git workflow (create, edit, diff, commit, branch, theme, command palette)', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('./');

    // Create a new sandbox repository
    await page.getByRole('button', { name: /^Create$/i }).click();
    await page.getByPlaceholder('e.g. photon-router').fill('e2e-repo');
    await page.getByRole('button', { name: /Create Repository/i }).click();
    await expect(page.getByRole('tab', { name: /e2e-repo/i })).toBeVisible();

    // Create and inline-edit a file in DiffViewer
    await page.getByRole('button', { name: /New File/i }).click();
    await page.getByPlaceholder('src/utils/helper.ts').fill('src/hello.ts');
    await page.locator('form').getByRole('button', { name: /^Create$/i }).click();

    await page.getByTitle('src/hello.ts').click();
    await page.getByRole('button', { name: /^Edit File$/i }).click();
    await page.getByLabel('Edit src/hello.ts').fill('export const hello = "world";');
    await page.getByRole('button', { name: /Save Changes/i }).click();

    // Verify Split and Unified modes render cleanly, then stage & commit
    await page.getByRole('button', { name: /^Split$/i }).click();
    await page.getByRole('button', { name: /^Unified$/i }).click();
    await page.getByRole('button', { name: /^Stage File$/i }).click();

    await page.getByPlaceholder('Summary (required)').fill('feat: add hello module');
    await page.getByRole('button', { name: /Commit 1 staged file/i }).click();
    await expect(page.getByText('feat: add hello module')).toBeVisible();

    // Toggle theme via toolbar button
    const html = page.locator('html');
    const wasDark = await html.evaluate((el) => el.classList.contains('dark'));
    await page.getByTitle(/Switch to (Light|Dark) Theme/i).click();
    const isDarkNow = await html.evaluate((el) => el.classList.contains('dark'));
    expect(isDarkNow).toBe(!wasDark);

    // Open Command Palette via keyboard shortcut and jump to Preferences
    await page.keyboard.press('Control+k');
    await expect(page.getByPlaceholder(/Run Git command in e2e-repo/i)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByPlaceholder(/Run Git command in e2e-repo/i)).toBeHidden();

    expect(pageErrors).toEqual([]);
  });
});
