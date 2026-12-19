import { expect, test } from '@playwright/test';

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
