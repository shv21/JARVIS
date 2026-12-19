import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { prisma } from '@/lib/db';
import { createJobSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim();
  const status = (searchParams.get('status') || '').trim();
  const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit')) || 100));

  try {
    const jobs = await prisma.job.findMany({
      where: {
        ...(status && status !== 'all' ? { status } : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q } },
                { company: { contains: q } },
                { location: { contains: q } },
                { notes: { contains: q } },
              ],
            }
          : {}),
      },
      orderBy: { dateAdded: 'desc' },
      take: limit,
    });
    return NextResponse.json({ items: jobs });
  } catch (err) {
    console.error('GET /api/jobs failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not load jobs.' } },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = createJobSchema.parse(body);
    const job = await prisma.job.create({ data });
    return NextResponse.json({ job }, { status: 201 });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid job data.', details: err.issues } },
        { status: 400 }
      );
    }
    console.error('POST /api/jobs failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not create the job.' } },
      { status: 500 }
    );
  }
}
