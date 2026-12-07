import { NextRequest, NextResponse } from 'next/server';
import { getDatabase } from '@/lib/server/database';
import { readBrandDescriptionContext } from '@/lib/server/brand-description-context';
import {
  enqueueDescription,
  expireStaleDescriptionRuns,
  getDescriptionRun,
} from '@/lib/server/brand-description-store';
import { triggerBrandDescriptionWorker } from '@/lib/server/brand-description-worker';
import {
  deriveBrandDescriptionWorkspace,
  HttpError,
  mapHttpErrorResponse,
  readJsonBody,
  toPublicDescriptionRun,
} from '@/lib/server/brand-description-workspace';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ALLOWED_POST_KEYS = new Set(['mode', 'expectedRevision', 'retry']);

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const db = getDatabase()!;

  try {
    const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId) as
      | { id: string }
      | undefined;
    if (!project) {
      throw new HttpError(404, 'Proje bulunamadı.');
    }

    const runId = new URL(request.url).searchParams.get('runId')?.trim() || '';
    if (!runId) {
      throw new HttpError(400, 'runId parametresi zorunludur.');
    }

    expireStaleDescriptionRuns(db, Date.now());
    const run = getDescriptionRun(db, projectId, runId);
    if (!run) {
      throw new HttpError(404, 'Üretim kaydı bulunamadı.');
    }

    if (run.status === 'queued' || run.status === 'running') {
      triggerBrandDescriptionWorker();
    }

    return NextResponse.json({
      success: true,
      run: toPublicDescriptionRun(run),
      workspace: deriveBrandDescriptionWorkspace(db, projectId),
    });
  } catch (err) {
    return mapHttpErrorResponse(err, 500);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const db = getDatabase()!;

  try {
    const body = await readJsonBody(request);

    if ('brief' in body || 'brandName' in body) {
      throw new HttpError(
        400,
        'Bu işlem artık proje ve site bilgilerinden çalışır; sayfayı yenileyin.',
      );
    }

    for (const key of Object.keys(body)) {
      if (!ALLOWED_POST_KEYS.has(key)) {
        throw new HttpError(400, `İstek gövdesinde geçersiz alan: ${key}`);
      }
    }

    const mode = body.mode;
    if (mode !== 'ensure' && mode !== 'refresh') {
      throw new HttpError(400, 'Geçersiz üretim modu.');
    }

    const expectedRevision = body.expectedRevision;
    if (
      typeof expectedRevision !== 'number' ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0
    ) {
      throw new HttpError(400, 'Geçersiz revision değeri.');
    }

    if (body.retry !== undefined && typeof body.retry !== 'boolean') {
      throw new HttpError(400, 'retry değeri boolean olmalıdır.');
    }

    const context = readBrandDescriptionContext(db, projectId);
    const result = enqueueDescription(
      db,
      projectId,
      {
        mode,
        expectedRevision,
        retry: body.retry,
      },
      context,
    );

    const workspace = deriveBrandDescriptionWorkspace(db, projectId);

    if (result.reason === 'enqueued' || result.reason === 'active') {
      triggerBrandDescriptionWorker();
      return NextResponse.json(
        {
          success: true,
          created: result.created,
          reason: result.reason,
          runId: result.run!.id,
          run: toPublicDescriptionRun(result.run!),
          workspace,
        },
        { status: 202 },
      );
    }

    return NextResponse.json({
      success: true,
      created: false,
      reason: result.reason,
      runId: result.run ? result.run.id : null,
      run: result.run ? toPublicDescriptionRun(result.run) : null,
      workspace,
    });
  } catch (err) {
    return mapHttpErrorResponse(err, 500);
  }
}
