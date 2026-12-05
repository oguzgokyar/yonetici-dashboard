import { NextRequest, NextResponse } from 'next/server';
import { getDatabase } from '@/lib/server/database';
import { isCanvaStudioEnabled } from '@/lib/server/canva-config';
import { refineCanvaPrompt } from '@/lib/server/canva-prompt-refiner';
import type { CanvaContentType } from '@/lib/server/hermes-canva-task';

export const runtime = 'nodejs';

type Context = { params: Promise<{ projectId: string }> };

export async function POST(request: NextRequest, context: Context) {
  if (!isCanvaStudioEnabled()) {
    return NextResponse.json({ ok: false, message: 'Canva Studio devre dışı.' }, { status: 404 });
  }

  const { projectId } = await context.params;
  const database = getDatabase();

  const project = database.prepare('SELECT id, brand_concept_json FROM projects WHERE id=?').get(projectId) as
    | { id: string; brand_concept_json?: string }
    | undefined;

  if (!project) {
    return NextResponse.json({ ok: false, message: 'Proje bulunamadı.' }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    prompt?: string;
    contentType?: CanvaContentType;
    slideCount?: number;
    style?: string;
  };

  const rawPrompt = (body.prompt || '').trim();
  if (!rawPrompt) {
    return NextResponse.json(
      { ok: false, message: 'İyileştirilecek bir prompt metni girilmedi.' },
      { status: 400 }
    );
  }

  try {
    const result = await refineCanvaPrompt({
      prompt: rawPrompt,
      contentType: body.contentType || 'instagram_carousel',
      slideCount: Number(body.slideCount) || 5,
      style: body.style,
      brandConcept: project.brand_concept_json,
    });

    return NextResponse.json({
      ok: true,
      refinedPrompt: result.refinedPrompt,
      originalPrompt: result.originalPrompt,
      slideCount: result.slideCount,
      characterCount: result.characterCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Prompt iyileştirilemedi.';
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}
