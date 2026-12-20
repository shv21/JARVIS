import {
  browserNavigate,
  browserScreenshot,
  clearConsoleErrors,
  getConsoleErrors,
  getPage,
} from '../browser';

/**
 * Browser smoke test for a running project: open it, let it settle, collect
 * console/page errors, inspect structure and capture a screenshot.
 */
export async function runBrowserTest({
  url,
  expectText,
}: {
  url: string;
  expectText?: string;
}): Promise<{
  ok: boolean;
  url: string;
  title: string;
  status: number | null;
  consoleErrors: string[];
  counts: { links: number; buttons: number; forms: number; inputs: number };
  expectTextFound: boolean | null;
  screenshot: string;
}> {
  await clearConsoleErrors();
  const nav = await browserNavigate(url);
  const page = await getPage();

  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});

  const title = await page.title();
  const counts = {
    links: await page.locator('a').count(),
    buttons: await page.locator('button').count(),
    forms: await page.locator('form').count(),
    inputs: await page.locator('input, textarea, select').count(),
  };
  const expectTextFound = expectText
    ? (await page.locator('body').innerText()).toLowerCase().includes(expectText.toLowerCase())
    : null;
  const consoleErrors = await getConsoleErrors();
  const shot = await browserScreenshot();

  const ok = (nav.status ?? 0) < 400 && consoleErrors.length === 0 && (expectTextFound === null || expectTextFound);

  return {
    ok,
    url: page.url(),
    title,
    status: nav.status,
    consoleErrors,
    counts,
    expectTextFound,
    screenshot: shot.path,
  };
}
