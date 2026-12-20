import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveInsideWorkspace } from '@/lib/agent/workspace';

export const dynamic = 'force-dynamic';

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/** Serves images from the JARVIS workspace (screenshots etc.) - sandboxed to the workspace. */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rel = searchParams.get('path') || '';
  try {
    const abs = resolveInsideWorkspace(rel);
    const mime = IMAGE_MIME[path.extname(abs).toLowerCase()];
    if (!mime) {
      return NextResponse.json({ error: { code: 'UNSUPPORTED', message: 'Only images can be served.' } }, { status: 400 });
    }
    const data = await fs.readFile(abs);
    return new NextResponse(new Uint8Array(data), {
      headers: { 'Content-Type': mime, 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'File not found.' } }, { status: 404 });
  }
}
