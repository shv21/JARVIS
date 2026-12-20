import { NextRequest, NextResponse } from 'next/server';
import { listNotifications, markAllRead } from '@/lib/proactive/notifications';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const items = await listNotifications({
    unreadOnly: searchParams.get('unread') === 'true',
    limit: Number(searchParams.get('limit')) || 30,
  });
  return NextResponse.json({ items });
}

export async function PATCH() {
  await markAllRead();
  return NextResponse.json({ ok: true });
}
