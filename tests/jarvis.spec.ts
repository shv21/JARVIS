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
    await expect(page.locator('li', { hasText: key }).first()).toBeVisible();

    const row = page.locator('li', { hasText: key });
    await row.hover();
    await page.getByLabel(`Delete ${key}`).click();
    await expect(page.locator('li', { hasText: key })).toHaveCount(0);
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

test.describe('JARVIS memory system (V5)', () => {
  test('memory persists across a reload and is recalled by the assistant', async ({ page }) => {
    await page.goto('/');
    const key = `favorite-stack-${Date.now()}`;
    await page.getByLabel('Memory key').fill(key);
    await page.getByLabel('Memory value').fill('I love TypeScript and React');
    await page.getByLabel('Save memory').click();
    await expect(page.locator('li', { hasText: key }).first()).toBeVisible();

    await page.reload();
    await expect(page.locator('li', { hasText: key }).first()).toBeVisible();

    const input = page.getByTestId('assistant-input');
    await input.fill('what do you remember about me');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText(key, { timeout: 45000 });
  });

  test('assistant saves explicit memories once (duplicate detection)', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    const phrase = `remember that I prefer tabs over spaces ${Date.now()}`;
    await input.fill(phrase);
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Remembered', { timeout: 45000 });
    await input.fill(phrase);
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('(unchanged)', { timeout: 45000 });

    const res = await page.request.get('/api/memory?q=tabs');
    const data = await res.json();
    const matches = (data.items || []).filter((m: { value: string }) => m.value.includes('tabs over spaces'));
    expect(matches.length).toBe(1);
  });

  test('edits and deletes a memory, and deleted memories are no longer retrievable', async ({ page }) => {
    await page.goto('/');
    const key = `edit-target-${Date.now()}`;
    await page.getByLabel('Memory key').fill(key);
    await page.getByLabel('Memory value').fill('old value');
    await page.getByLabel('Save memory').click();
    await expect(page.locator('li', { hasText: key }).first()).toBeVisible();

    await page.getByLabel(`Edit ${key}`).click();
    const editInput = page.getByLabel(`New value for ${key}`);
    await editInput.fill('new improved value');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('li', { hasText: 'new improved value' }).first()).toBeVisible();

    await page.getByLabel(`Delete ${key}`).click();
    await expect(page.locator('li', { hasText: key })).toHaveCount(0);

    const res = await page.request.get(`/api/memory?q=${encodeURIComponent(key)}`);
    const data = await res.json();
    expect((data.items || []).length).toBe(0);
  });

  test('stores and lists project-specific memory separately', async ({ page }) => {
    const project = `demo-project-${Date.now()}`;
    const res = await page.request.post('/api/project-memory', {
      data: { project, field: 'stack', note: 'Next.js + Prisma + SQLite', category: 'stack' },
    });
    expect(res.ok()).toBe(true);

    await page.goto('/');
    await page.getByRole('button', { name: 'projects', exact: true }).click();
    await expect(page.getByText(project)).toBeVisible();
    await expect(page.getByText('Next.js + Prisma + SQLite')).toBeVisible();
  });
});


test('greets naturally without waiting for the model', async ({ page }) => {
  await page.goto('/');
  const input = page.getByTestId('assistant-input');
  const conversation = page.getByTestId('conversation');

  await input.fill('good morning');
  await input.press('Enter');
  await expect(conversation).toContainText(/Good morning/i);

  await input.fill('hii');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(conversation).toContainText(/Hey!|Hello!|Hi there!/);
});

test('learns and recalls the user name', async ({ page }) => {
  await page.goto('/');
  const input = page.getByTestId('assistant-input');
  await input.fill('my name is Shivraj');
  await input.press('Enter');
  await expect(page.getByTestId('conversation')).toContainText('Nice to meet you, Shivraj');

  await input.fill("what's my name");
  await input.press('Enter');
  await expect(page.getByTestId('conversation')).toContainText('user-name');
});

test.describe('JARVIS multi-agent orchestration (V6)', () => {
  test('coordinates multiple specialists for a compound request', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('research AI coding tools and draft an email to a recruiter');
    await input.press('Enter');

    const conversation = page.getByTestId('conversation');
    await expect(conversation).toContainText('Research Agent', { timeout: 60000 });
    await expect(conversation).toContainText('Writing Agent');
    await expect(conversation).toContainText(/coordinated \d+ agents/);
  });

  test('runs an explicitly named single agent', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('use the writing agent to write a short leave email');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Writing Agent', { timeout: 60000 });
  });

  test('agents panel lists agents and persists enable/disable', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('section[aria-label="Specialist agents"]');
    await expect(panel).toContainText('Research Agent');
    await expect(panel).toContainText('Memory Agent');

    const toggle = page.getByRole('switch', { name: 'Disable Research Agent' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(page.getByRole('switch', { name: 'Enable Research Agent' })).toHaveAttribute('aria-checked', 'false');

    await page.reload();
    await expect(page.getByRole('switch', { name: 'Enable Research Agent' })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('switch', { name: 'Enable Research Agent' }).click();
  });
});

test.describe('JARVIS proactive assistant (V7)', () => {
  test('adds a task in the dashboard and it persists', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('section[aria-label="Proactive assistant"]');
    await panel.getByRole('button', { name: /Tasks/ }).click();
    await page.getByLabel('Task title').fill('Review my portfolio');
    await page.getByLabel('Add task').click();
    await expect(panel).toContainText('Review my portfolio');

    await page.reload();
    await page.locator('section[aria-label="Proactive assistant"]').getByRole('button', { name: /Tasks/ }).click();
    await expect(page.locator('section[aria-label="Proactive assistant"]')).toContainText('Review my portfolio');
  });

  test('a due reminder becomes a notification after a scan', async ({ page, request }) => {
    const remind = await request.post('/api/reminders', { data: { message: 'Ping the recruiter', when: 'today' } });
    expect(remind.ok()).toBe(true);

    const tick = await request.post('/api/proactive');
    expect(tick.ok()).toBe(true);

    const notifications = await (await request.get('/api/notifications?unread=true')).json();
    expect(notifications.items.some((n: { body: string }) => n.body.includes('Ping the recruiter'))).toBe(true);

    await page.goto('/');
    const panel = page.locator('section[aria-label="Proactive assistant"]');
    await panel.getByRole('button', { name: /Alerts/ }).click();
    await expect(panel).toContainText('Ping the recruiter');
  });

  test('monitors run on demand and record their result', async ({ request }) => {
    const create = await request.post('/api/monitors', {
      data: { type: 'project', name: 'E2E workspace', config: { projectPath: '.' }, schedule: 'daily@9' },
    });
    expect(create.ok()).toBe(true);
    const { monitor } = await create.json();

    await request.patch(`/api/monitors/${monitor.id}`, { data: { run: true } });
    await request.post('/api/proactive');

    // The background scheduler also runs in the test server, so poll briefly
    // instead of assuming the explicit tick won the race.
    await expect
      .poll(
        async () => {
          const state = await (await request.get('/api/proactive')).json();
          return state.monitors.find((m: { id: string }) => m.id === monitor.id)?.lastStatus ?? null;
        },
        { timeout: 30_000 }
      )
      .toBe('ok');

    const state = await (await request.get('/api/proactive')).json();
    const rule = state.monitors.find((m: { id: string }) => m.id === monitor.id);
    expect(rule.lastResult).toContain('Project');

    await request.delete(`/api/monitors/${monitor.id}`);
  });

  test('generates a daily briefing', async ({ request }) => {
    const res = await request.post('/api/briefing');
    expect(res.ok()).toBe(true);
    const data = await res.json();
    expect(data.content).toContain('briefing for');
  });
});


test.describe('JARVIS integrations (V8)', () => {
  test('shows integration status and rejects an invalid credential', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('section[aria-label="Integrations"]');
    await expect(panel).toContainText('GitHub');
    await expect(panel).toContainText('Not connected');

    await page.getByLabel('GitHub token').fill('ghp_invalidTokenForTesting1234567890');
    await panel.locator('li', { hasText: 'GitHub' }).getByRole('button', { name: 'Connect' }).click();
    await expect(panel).toContainText(/rejected|Could not/i, { timeout: 20000 });
    await expect(page.getByLabel('Disconnect GitHub')).toHaveCount(0);
  });

  test('checks GitHub activity through the assistant without a token', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('check github activity for shv21');
    await input.press('Enter');
    const conversation = page.getByTestId('conversation');
    await expect(conversation).toContainText('JARVIS', { timeout: 60000 });
  });

  test('telegram webhook rejects unsigned requests', async ({ request }) => {
    const res = await request.post('/api/integrations/telegram/webhook', {
      data: { message: { text: '/status', chat: { id: 1 } } },
    });
    expect([401, 503]).toContain(res.status());
  });

  test('disconnect removes stored credentials', async ({ request }) => {
    const res = await request.post('/api/integrations/github/disconnect');
    expect(res.ok()).toBe(true);
    const list = await (await request.get('/api/integrations')).json();
    const github = list.items.find((i: { provider: string }) => i.provider === 'github');
    expect(github.status).toBe('not_connected');
  });
});

test.describe('JARVIS voice system (V9)', () => {
  test('voice controls render and preferences persist', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('section[aria-label="JARVIS assistant"]');
    await expect(panel.getByTestId('voice-state')).toHaveText('Idle');

    // Voice-first orb is the primary control, labelled to start a conversation.
    await expect(panel.getByTestId('voice-orb')).toBeVisible();
    await expect(panel.getByTestId('voice-orb')).toHaveAttribute('aria-label', 'Start voice conversation');
    await expect(panel.getByTestId('voice-status-text')).toHaveText('Tap to talk');

    await panel.getByLabel('Voice language').selectOption('hi');
    await panel.getByLabel('Voice settings').click();
    await page.locator('#voice-rate').fill('1.3');

    await page.reload();
    await expect(panel.getByLabel('Voice language')).toHaveValue('hi');
    await panel.getByLabel('Voice settings').click();
    await expect(page.locator('#voice-rate')).toHaveValue('1.3');
  });
});


test.describe('JARVIS task engine (V10)', () => {
  test('runs a multi-step task with dependencies and verifies the result', async ({ request }) => {
    const create = await request.post('/api/agent-tasks', {
      data: {
        plan: {
          goal: 'E2E multi-step task',
          steps: [
            { tool: 'folder_create', args: { path: 'e2e-task-folder' }, description: 'Create folder' },
            { tool: 'file_write', args: { path: 'e2e-task-folder/note.txt', content: 'hello from the task engine' }, description: 'Write file', dependsOn: [0] },
            { tool: 'file_read', args: { path: 'e2e-task-folder/note.txt' }, description: 'Read file back', dependsOn: [0, 1] },
          ],
        },
      },
    });
    expect(create.ok()).toBe(true);
    const { task } = await create.json();

    const run = await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'run' } });
    expect(run.ok()).toBe(true);

    const detail = await (await request.get(`/api/agent-tasks/${task.id}`)).json();
    expect(detail.task.status).toBe('completed');
    expect(detail.task.progress).toBe(100);
    expect(detail.steps.every((s: { status: string }) => s.status === 'done')).toBe(true);
    expect(detail.steps[2].result).toContain('hello from the task engine');

    fs.rmSync(path.join(process.env.USERPROFILE || '', 'JARVIS-Workspace', 'e2e-task-folder'), { recursive: true, force: true });
  });

  test('stops for approval and completes after it', async ({ request }) => {
    const create = await request.post('/api/agent-tasks', {
      data: {
        plan: {
          goal: 'E2E approval task',
          steps: [
            { tool: 'folder_create', args: { path: 'e2e-approval' }, description: 'Create folder' },
            { tool: 'terminal_execute', args: { command: 'node --version' }, description: 'Check node version' },
          ],
        },
      },
    });
    const { task } = await create.json();

    await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'run' } });
    let detail = await (await request.get(`/api/agent-tasks/${task.id}`)).json();
    expect(detail.task.status).toBe('awaiting_approval');

    await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'approve', stepIndex: 1 } });
    await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'run' } });
    detail = await (await request.get(`/api/agent-tasks/${task.id}`)).json();
    expect(detail.task.status).toBe('completed');

    fs.rmSync(path.join(process.env.USERPROFILE || '', 'JARVIS-Workspace', 'e2e-approval'), { recursive: true, force: true });
  });

  test('prevents duplicate execution', async ({ request }) => {
    const create = await request.post('/api/agent-tasks', {
      data: { plan: { goal: 'E2E duplicate guard', steps: [{ tool: 'window_list', args: {}, description: 'List windows' }] } },
    });
    const { task } = await create.json();
    const first = await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'run' } });
    expect(first.ok()).toBe(true);
    const second = await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'run' } });
    expect(second.status()).toBe(409);
  });

  test('fails honestly with bounded retries', async ({ request }) => {
    const create = await request.post('/api/agent-tasks', {
      data: {
        plan: {
          goal: 'E2E failing task',
          steps: [{ tool: 'file_read', args: { path: 'definitely-missing.txt' }, description: 'Read missing file' }],
        },
      },
    });
    const { task } = await create.json();
    await request.post(`/api/agent-tasks/${task.id}/action`, { data: { action: 'run' } });
    const detail = await (await request.get(`/api/agent-tasks/${task.id}`)).json();
    expect(detail.task.status).toBe('failed');
    expect(detail.steps[0].attempts).toBe(3);
  });

  test('creates a task from the dashboard UI', async ({ page }) => {
    await page.goto('/');
    const panel = page.locator('section[aria-label="Task engine"]');
    await page.getByLabel('Task goal').fill('create a folder called ui-task-folder');
    await page.getByLabel('Create task').click();
    await expect(panel).toContainText('ui-task-folder', { timeout: 45000 });
    fs.rmSync(path.join(process.env.USERPROFILE || '', 'JARVIS-Workspace', 'ui-task-folder'), { recursive: true, force: true });
  });
});

test.describe('JARVIS screenshot rendering (V10 polish)', () => {
  test('shows workspace screenshots inline and blocks path traversal', async ({ page, request }) => {
    await page.goto('/');
    const input = page.getByTestId('assistant-input');
    await input.fill('take a screenshot');
    await input.press('Enter');
    await expect(page.getByTestId('conversation')).toContainText('Screenshot saved', { timeout: 45000 });

    const src = await page.locator('img[alt="Screenshot captured by JARVIS"]').last().getAttribute('src');
    expect(src).toContain('/api/workspace-file?path=');

    const fileRes = await request.get(src as string);
    expect(fileRes.ok()).toBe(true);
    expect(fileRes.headers()['content-type']).toContain('image/png');

    const traversal = await request.get('/api/workspace-file?path=../.env');
    expect(traversal.status()).toBe(404);

    // Thumbnail is clickable and opens the full-screen lightbox.
    await page.getByTestId('screenshot-thumbnail').last().click();
    const lightbox = page.getByTestId('screenshot-lightbox');
    await expect(lightbox).toBeVisible();
    const fullSrc = await lightbox.locator('img').getAttribute('src');
    expect(fullSrc).toContain('/api/workspace-file?path=');
    await expect(lightbox.locator('img')).toBeVisible();

    // Escape closes it.
    await page.keyboard.press('Escape');
    await expect(lightbox).toHaveCount(0);
  });
});
