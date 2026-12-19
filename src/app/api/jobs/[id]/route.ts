import { NextRequest, NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { prisma } from '@/lib/db';
import { updateJobSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  const job = await prisma.job.findUnique({ where: { id } });
  if (!job) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Job not found.' } }, { status: 404 });
  }
  return NextResponse.json({ job });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    const body = await req.json();
    const data = updateJobSchema.parse(body);
    const job = await prisma.job.update({ where: { id }, data });
    return NextResponse.json({ job });
  } catch (err) {
    if (err instanceof ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid job data.', details: err.issues } },
        { status: 400 }
      );
    }
    console.error('PATCH /api/jobs/[id] failed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not update the job.' } },
      { status: 500 }
    );
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params;
  try {
    await prisma.job.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: { code: 'DB_ERROR', message: 'Could not delete the job.' } },
      { status: 500 }
    );
  }
}
