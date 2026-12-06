import { NextRequest, NextResponse } from 'next/server';
import { getDatabase } from '@/lib/server/database';
import { generateBrandDocument } from '@/lib/server/strategy-brand-generator';
import { saveDocumentReceipt } from '@/lib/server/strategy-brand-store';
import { normalizeState, validateState } from '@/lib/strategy-brand-brief';

export const runtime = 'nodejs';
export const maxDuration = 300;

function safeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : 'Marka belgesi taslağı oluşturulamadı.';
  return raw.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 400);
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const db = getDatabase()!;

  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId) as
    | { id: string }
    | undefined;
  if (!project) {
    return NextResponse.json({ success: false, error: 'Proje bulunamadı.' }, { status: 404 });
  }

  const strategyRow = db
    .prepare('SELECT generation_status FROM project_brand_strategies WHERE project_id = ?')
    .get(projectId) as { generation_status?: string } | undefined;
  if (strategyRow?.generation_status === 'generating') {
    return NextResponse.json(
      { success: false, error: 'Strateji üretimi şu anda devam ediyor. Lütfen tamamlanmasını bekleyin.' },
      { status: 409 },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ success: false, error: 'Geçersiz istek gövdesi.' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: 'Geçersiz JSON gövdesi.' }, { status: 400 });
  }

  if (typeof body.brandName !== 'string' || !body.brandName.trim()) {
    return NextResponse.json({ success: false, error: 'Marka adı zorunludur.' }, { status: 400 });
  }
  const brandName = body.brandName.trim();

  let validatedBrief;
  try {
    const state = normalizeState({ brief: body.brief });
    validateState(state);
    if (!state.brief.offering || !state.brief.audience || !state.brief.transformation) {
      return NextResponse.json(
        { success: false, error: 'Ürün, hedef kitle ve dönüşüm alanları zorunludur.' },
        { status: 400 },
      );
    }
    validatedBrief = state.brief;
  } catch (err) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(err) },
      { status: 400 },
    );
  }

  let generated;
  try {
    generated = await generateBrandDocument(brandName, validatedBrief);
  } catch (err) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(err) },
      { status: 502 },
    );
  }

  try {
    const receipt = saveDocumentReceipt(db, projectId, generated.document, generated.provenance);
    return NextResponse.json({
      success: true,
      document: generated.document,
      provenance: generated.provenance,
      provenanceReceipt: receipt.receiptId,
    });
  } catch (err) {
    const msg = safeErrorMessage(err);
    const match = msg.match(/^(400|404)\s+(.+)$/);
    if (match) {
      return NextResponse.json({ success: false, error: match[2] }, { status: Number(match[1]) });
    }
    return NextResponse.json(
      { success: false, error: msg },
      { status: 500 },
    );
  }
}
