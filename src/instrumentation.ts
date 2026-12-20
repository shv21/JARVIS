/**
 * Next.js instrumentation hook - runs once when the server starts.
 * Boots the persistent background scheduler outside the browser.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startScheduler } = await import('./lib/proactive/scheduler');
    startScheduler();
  }
}
