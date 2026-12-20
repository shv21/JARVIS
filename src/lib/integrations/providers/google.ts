import { getCredentials, markIntegrationError, touchLastSync, updateTokens } from '../store';
import { refreshGoogleToken } from '../oauth';

/** Gmail, Calendar and Drive adapters over the official Google REST APIs. */

async function googleAccessToken(): Promise<string> {
  const creds = await getCredentials('google');
  if (!creds) {
    throw new Error('Google is not connected. Open the Integrations panel and click "Sign in with Google" (or connect it with an OAuth token).');
  }
  const expiring = creds.expiresAt && creds.expiresAt.getTime() < Date.now() + 60_000;
  if (expiring && creds.refreshToken) {
    try {
      const refreshed = await refreshGoogleToken(creds.refreshToken);
      await updateTokens('google', { accessToken: refreshed.accessToken, expiresAt: refreshed.expiresAt });
      return refreshed.accessToken;
    } catch (err) {
      await markIntegrationError('google', err instanceof Error ? err.message : 'Token refresh failed.');
      throw new Error('Google credentials expired and could not be refreshed. Reconnect Google in Integrations.');
    }
  }
  return creds.accessToken;
}

async function googleFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await googleAccessToken();
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string> | undefined) },
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 401) {
    await markIntegrationError('google', 'Google rejected the token (401).');
    throw new Error('Google credentials are invalid or expired. Reconnect Google in Integrations.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google API error (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  await touchLastSync('google');
  return res;
}

function headerValue(headers: Array<{ name: string; value: string }> | undefined, name: string): string {
  return (headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
}

function decodeBase64Url(data: string): string {
  return Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function extractGmailBody(payload: {
  mimeType?: string;
  body?: { data?: string };
  parts?: Array<{ mimeType?: string; body?: { data?: string }; parts?: unknown[] }>;
} | undefined): string {
  if (!payload) return '';
  if (payload.body?.data) return decodeBase64Url(payload.body.data);
  for (const part of payload.parts || []) {
    if (part.mimeType === 'text/plain' && part.body?.data) return decodeBase64Url(part.body.data);
  }
  for (const part of payload.parts || []) {
    if (part.mimeType === 'text/html' && part.body?.data) {
      return decodeBase64Url(part.body.data).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
  }
  return '';
}

function buildRawEmail({ to, subject, body }: { to: string; subject: string; body: string }): string {
  const message = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');
  return Buffer.from(message).toString('base64url');
}

// ---------- Gmail ----------

async function gmailSearch(query: string, limit = 8) {
  const listRes = await googleFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${limit}&q=${encodeURIComponent(query || '')}`
  );
  const list = await listRes.json();
  const ids: string[] = (list.messages || []).map((m: { id: string }) => m.id);
  const messages = [];
  for (const id of ids.slice(0, limit)) {
    const msgRes = await googleFetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`
    );
    const msg = await msgRes.json();
    const headers = msg.payload?.headers;
    messages.push({
      id,
      subject: headerValue(headers, 'Subject') || '(no subject)',
      from: headerValue(headers, 'From'),
      date: headerValue(headers, 'Date'),
      snippet: msg.snippet || '',
    });
  }
  return messages;
}

async function gmailRead(id: string) {
  const res = await googleFetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
  const msg = await res.json();
  return {
    id,
    subject: headerValue(msg.payload?.headers, 'Subject'),
    from: headerValue(msg.payload?.headers, 'From'),
    date: headerValue(msg.payload?.headers, 'Date'),
    body: extractGmailBody(msg.payload).slice(0, 6000),
  };
}

async function gmailDraft({ to, subject, body }: { to: string; subject: string; body: string }) {
  const res = await googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { raw: buildRawEmail({ to, subject, body }) } }),
  });
  const data = await res.json();
  return { draftId: data.id, messageId: data.message?.id, to, subject };
}

async function gmailSend({ to, subject, body }: { to: string; subject: string; body: string }) {
  const res = await googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: buildRawEmail({ to, subject, body }) }),
  });
  const data = await res.json();
  return { sentId: data.id, to, subject };
}

// ---------- Calendar ----------

type CalendarEvent = {
  id: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  htmlLink?: string;
};

async function calendarList({ from, to, limit = 10 }: { from?: string; to?: string; limit?: number }) {
  const timeMin = from ? new Date(from) : new Date();
  const timeMax = to ? new Date(to) : new Date(Date.now() + 7 * 86400000);
  const params = new URLSearchParams({
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: String(limit),
  });
  const res = await googleFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`);
  const data = await res.json();
  return (data.items || []).map((e: CalendarEvent) => ({
    id: e.id,
    summary: e.summary || '(untitled)',
    start: e.start?.dateTime || e.start?.date || '',
    end: e.end?.dateTime || e.end?.date || '',
    link: e.htmlLink || '',
  }));
}

async function calendarCreate({
  summary,
  start,
  end,
  description,
  location,
  force,
}: {
  summary: string;
  start: string;
  end?: string;
  description?: string;
  location?: string;
  force?: boolean;
}) {
  const startDate = new Date(start);
  if (Number.isNaN(startDate.getTime())) throw new Error('I need a valid start time, e.g. "tomorrow at 10:00".');
  const endDate = end ? new Date(end) : new Date(startDate.getTime() + 60 * 60 * 1000);

  // Conflict check: never double-book without explicit consent.
  if (!force) {
    const overlapping: Array<{ id: string; summary: string; start: string; end: string }> = await calendarList({
      from: startDate.toISOString(),
      to: endDate.toISOString(),
      limit: 5,
    });
    const conflict = overlapping.find((event) => {
      const s = event.start ? new Date(event.start) : null;
      const e = event.end ? new Date(event.end) : null;
      return s && e && s < endDate && e > startDate;
    });
    if (conflict) {
      return {
        conflict: true,
        conflictingEvent: conflict,
        message: `You already have "${conflict.summary}" from ${conflict.start} to ${conflict.end}. Say "schedule it anyway" if you want it anyway.`,
      };
    }
  }

  const res = await googleFetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      summary,
      description: description || '',
      location: location || '',
      start: { dateTime: startDate.toISOString() },
      end: { dateTime: endDate.toISOString() },
    }),
  });
  const event = await res.json();
  return { created: true, id: event.id, summary: event.summary, start: event.start?.dateTime, link: event.htmlLink };
}

async function calendarUpdate({ id, summary, start, end }: { id: string; summary?: string; start?: string; end?: string }) {
  const res = await googleFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...(summary ? { summary } : {}),
      ...(start ? { start: { dateTime: new Date(start).toISOString() } } : {}),
      ...(end ? { end: { dateTime: new Date(end).toISOString() } } : {}),
    }),
  });
  const event = await res.json();
  return { updated: true, id: event.id, summary: event.summary, start: event.start?.dateTime };
}

async function calendarCancel(id: string) {
  await googleFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return { cancelled: true, id };
}

// ---------- Drive ----------

type DriveFile = { id: string; name: string; mimeType: string; modifiedTime?: string; webViewLink?: string };

async function driveSearch(query: string, limit = 10) {
  const q = `(name contains '${String(query).replace(/'/g, "\\'")}') and trashed = false`;
  const params = new URLSearchParams({ q, pageSize: String(limit), fields: 'files(id,name,mimeType,modifiedTime,webViewLink)' });
  const res = await googleFetch(`https://www.googleapis.com/drive/v3/files?${params}`);
  const data = await res.json();
  return (data.files || []) as DriveFile[];
}

async function driveRead(fileId: string) {
  const metaRes = await googleFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType`);
  const meta = await metaRes.json();
  if (String(meta.mimeType).startsWith('application/vnd.google-apps')) {
    const exportRes = await googleFetch(`https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=text/plain`);
    return { name: meta.name, mimeType: meta.mimeType, text: (await exportRes.text()).slice(0, 8000) };
  }
  const res = await googleFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  return { name: meta.name, mimeType: meta.mimeType, text: (await res.text()).slice(0, 8000) };
}

async function driveUpload({ name, content, mimeType = 'text/plain' }: { name: string; content: string; mimeType?: string }) {
  const boundary = `jarvis${Date.now()}`;
  const metadata = JSON.stringify({ name });
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    `Content-Type: ${mimeType}`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');
  const res = await googleFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const data = await res.json();
  return { uploaded: true, id: data.id, name: data.name };
}

export const googleProvider = {
  gmail: async (action: string, args: Record<string, unknown>) => {
    switch (action) {
      case 'search':
      case 'list':
        return gmailSearch(String(args.query || ''), Number(args.limit) || 8);
      case 'read':
        return gmailRead(String(args.id || ''));
      case 'draft':
        return gmailDraft({ to: String(args.to || ''), subject: String(args.subject || ''), body: String(args.body || '') });
      case 'send':
        return gmailSend({ to: String(args.to || ''), subject: String(args.subject || ''), body: String(args.body || '') });
      default:
        throw new Error(`Unknown Gmail action "${action}". Use search, read, draft or send.`);
    }
  },
  calendar: async (action: string, args: Record<string, unknown>) => {
    switch (action) {
      case 'list':
        return calendarList({ from: args.from ? String(args.from) : undefined, to: args.to ? String(args.to) : undefined, limit: Number(args.limit) || 10 });
      case 'create':
        return calendarCreate({
          summary: String(args.summary || 'Untitled event'),
          start: String(args.start || ''),
          end: args.end ? String(args.end) : undefined,
          description: args.description ? String(args.description) : undefined,
          location: args.location ? String(args.location) : undefined,
          force: Boolean(args.force),
        });
      case 'update':
        return calendarUpdate({ id: String(args.id || ''), summary: args.summary ? String(args.summary) : undefined, start: args.start ? String(args.start) : undefined, end: args.end ? String(args.end) : undefined });
      case 'cancel':
        return calendarCancel(String(args.id || ''));
      default:
        throw new Error(`Unknown Calendar action "${action}". Use list, create, update or cancel.`);
    }
  },
  drive: async (action: string, args: Record<string, unknown>) => {
    switch (action) {
      case 'search':
        return driveSearch(String(args.query || ''));
      case 'read':
        return driveRead(String(args.id || ''));
      case 'upload':
        return driveUpload({ name: String(args.name || 'jarvis-note.txt'), content: String(args.content || ''), mimeType: args.mimeType ? String(args.mimeType) : undefined });
      default:
        throw new Error(`Unknown Drive action "${action}". Use search, read or upload.`);
    }
  },
};
