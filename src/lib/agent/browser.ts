import path from 'node:path';
import fs from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright';
import { ensureWorkspace } from './workspace';

/**
 * One shared headless browser session for the agent. Kept on globalThis so a
 * dev-server hot reload does not leak browser processes.
 */

type Session = { browser: Browser; page: Page; consoleErrors: string[] };

const globalForBrowser = globalThis as unknown as { __jarvisBrowserSession?: Promise<Session> };

async function getSession(): Promise<Session> {
  if (!globalForBrowser.__jarvisBrowserSession) {
    globalForBrowser.__jarvisBrowserSession = (async () => {
      const browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300));
        if (consoleErrors.length > 50) consoleErrors.shift();
      });
      page.on('pageerror', (err) => {
        consoleErrors.push(`Page error: ${err.message}`.slice(0, 300));
        if (consoleErrors.length > 50) consoleErrors.shift();
      });
      return { browser, page, consoleErrors };
    })();
  }
  return globalForBrowser.__jarvisBrowserSession;
}

export async function getPage(): Promise<Page> {
  const { page } = await getSession();
  return page;
}

export async function getConsoleErrors(): Promise<string[]> {
  const { consoleErrors } = await getSession();
  return [...consoleErrors];
}

export async function clearConsoleErrors(): Promise<void> {
  const { consoleErrors } = await getSession();
  consoleErrors.length = 0;
}

function normalizeUrl(url: string): string {
  const raw = String(url || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

export async function browserNavigate(url: string) {
  const { page } = await getSession();
  const target = normalizeUrl(url);
  const response = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 25000 });
  // JS-heavy pages (YouTube, LinkedIn, …) render after DOMContentLoaded:
  // let the network settle briefly so extracts/screenshots show real content.
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  return {
    url: page.url(),
    title: await page.title(),
    status: response?.status() ?? null,
  };
}

export async function browserExtract(selector?: string, maxChars = 6000) {
  const { page } = await getSession();
  const locator = selector ? page.locator(selector).first() : page.locator('body');
  const text = await locator.innerText({ timeout: 10000 });
  return {
    url: page.url(),
    title: await page.title(),
    text: text.slice(0, maxChars),
    truncated: text.length > maxChars,
  };
}

export async function browserClick(selector: string) {
  const { page } = await getSession();
  await page.locator(selector).first().click({ timeout: 10000 });
  await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
  return { url: page.url(), title: await page.title() };
}

export async function browserFill(selector: string, value: string) {
  const { page } = await getSession();
  await page.locator(selector).first().fill(value, { timeout: 10000 });
  return { url: page.url(), filled: selector };
}

export async function browserScreenshot() {
  const { page } = await getSession();
  const root = await ensureWorkspace();
  const dir = path.join(root, '.jarvis', 'screenshots');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `shot-${Date.now()}.png`);
  await page.screenshot({ path: file });
  return { path: file, url: page.url() };
}

/** Heuristic used to require confirmation before submit-like clicks. */
export function clickLooksSensitive(selector: string): boolean {
  return /submit|buy|pay|purchase|order|checkout|delete|remove|confirm|send|book|subscribe|unsubscribe|post/i.test(
    selector
  );
}
