import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

/**
 * End-to-end coverage of the core JARVIS workflow.
 * Voice APIs are not available in headless Chromium, so the assistant is
 * driven through the text input - the exact same conversation pipeline.
 */

test.describe('JARVIS job assistant', () => {
  test('adds a job through the assistant conversation and shows it in the dashboard', async ({ page }) => {
    await page.goto('/');

    const input = page.getByTestId('assistant-input');
    const conversation = page.getByTestId('conversation');

    await input.fill('Add job');
    await input.press('Enter');
    await expect(conversation).toContainText('What is the job title and company name?');

    await input.fill('Junior Backend Developer at Google');
    await input.press('Enter');
    await expect(conversation).toContainText('What is the job location?');

    await input.fill('Remote');
    await input.press('Enter');
    await expect(conversation).toContainText('Do you have a job application link?');

    await input.fill('https://careers.google.com/jobs/123');
    await input.press('Enter');
    await expect(conversation).toContainText('What is the salary');

    await input.fill('skip');
    await input.press('Enter');
    await expect(conversation).toContainText('Should I save this job?');

    await input.fill('yes');
    await input.press('Enter');
    await expect(conversation).toContainText('Saved.');

    const jobList = page.getByTestId('job-list');
    await expect(jobList).toContainText('Junior Backend Developer');
    await expect(jobList).toContainText('Google');
  });

  test('saved job persists after a page reload', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('job-list')).toContainText('Junior Backend Developer');
  });

  test('supports listing jobs and statistics through the assistant', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    const conversation = page.getByTestId('conversation');

    await input.fill('show my jobs');
    await input.press('Enter');
    await expect(conversation).toContainText('Junior Backend Developer at Google');

    await input.fill('show my job statistics');
    await input.press('Enter');
    await expect(conversation).toContainText(/You have \d+ jobs:/);
  });

  test('adds and edits a job through the dashboard dialog', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('add-job-button').click();

    await page.getByLabel('Job title *').fill('Data Analyst Intern');
    await page.getByLabel('Company *').fill('Acme Analytics');
    await page.getByLabel('Location').fill('Pune');
    await page.getByRole('dialog').getByRole('button', { name: 'Add job' }).click();

    const jobList = page.getByTestId('job-list');
    await expect(jobList).toContainText('Data Analyst Intern');
    await expect(jobList).toContainText('Acme Analytics');

    // Edit: change status to applied
    await page.getByLabel('Edit Data Analyst Intern').click();
    await page.getByLabel('Application status').selectOption('applied');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('job-list').locator('li', { hasText: 'Data Analyst Intern' })).toContainText('Applied');

    // Search filters the list
    await page.getByTestId('job-search').fill('Acme');
    await expect(page.getByTestId('job-list')).toContainText('Data Analyst Intern');
    await expect(page.getByTestId('job-list')).not.toContainText('Junior Backend Developer');
  });
});

test.describe('JARVIS agent tools (fallback planner)', () => {
  test('creates a folder in the workspace from a natural instruction', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('create a folder called E2E Projects');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Folder ready');

    const folder = path.join(process.env.USERPROFILE || '', 'JARVIS-Workspace', 'E2E Projects');
    expect(fs.existsSync(folder)).toBe(true);
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test('requires approval before running code, then executes it', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('run console.log(6 * 7)');
    await input.press('Enter');
    await expect(page.getByText('Approval needed:')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('conversation')).toContainText('42');
  });

  test('remembers and forgets facts through the memory panel', async ({ page }) => {
    await page.goto('/');
    const key = `preferred-city-${Date.now()}`;
    await page.getByLabel('Memory key').fill(key);
    await page.getByLabel('Memory value').fill('Pune');
    await page.getByLabel('Save memory').click();
    await expect(page.getByText(key)).toBeVisible();

    const row = page.locator('li', { hasText: key });
    await row.hover();
    await page.getByLabel(`Forget ${key}`).click();
    await expect(page.getByText(key)).toHaveCount(0);
  });

  test('refuses to store secrets in memory', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Memory key').fill(`api-key-${Date.now()}`);
    await page.getByLabel('Memory value').fill('sk-abcdef1234567890abcdef');
    await page.getByLabel('Save memory').click();
    await expect(page.getByText(/won.t store credentials/i)).toBeVisible();
  });
});

test('reports where workspace files live', async ({ page }) => {
  await page.goto('/');
  const input = page.getByTestId('assistant-input');

  await input.fill('create a folder called Where Test');
  await input.press('Enter');
  await expect(page.getByTestId('conversation')).toContainText('Folder ready');

  await input.fill('give me location of the folder');
  await input.press('Enter');
  const conversation = page.getByTestId('conversation');
  await expect(conversation).toContainText('Workspace root:');
  await expect(conversation).toContainText('Where Test');

  fs.rmSync(path.join(process.env.USERPROFILE || '', 'JARVIS-Workspace', 'Where Test'), { recursive: true, force: true });
});

test.describe('JARVIS desktop automation (safe actions)', () => {
  test('captures a screenshot into the workspace', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('take a screenshot');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Screenshot saved', { timeout: 45000 });
  });

  test('lists open windows', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('list open windows');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('window_list', { timeout: 45000 });
  });
});

test.describe('JARVIS coding agent (fallback planner)', () => {
  test('inspects the workspace project', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('inspect project');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Stack:', { timeout: 45000 });
  });

  test('scaffolds a React app project', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('build me a react app called e2e-react-demo');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Project created', { timeout: 45000 });

    const dir = path.join(process.env.USERPROFILE || '', 'JARVIS-Workspace', 'e2e-react-demo');
    expect(fs.existsSync(path.join(dir, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'src', 'App.jsx'))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('browser-tests a running site', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('test website http://localhost:3100');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('HTTP 200', { timeout: 60000 });
  });
});
