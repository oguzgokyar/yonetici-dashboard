import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

const makeResult = (runId = 'run-1', overrideIdea = null) => ({
  overview: {
    brandIdentity: {
      tone: 'Samimi',
      valueProposition: 'Yeni Değer Vaadi',
      positioning: 'Maker Nişi',
      keyMessaging: 'Üreterek öğren',
    },
    competitorAnalysis: {
      contentGaps: ['Boşluk'],
      viralPatternsToAdapt: ['Pattern'],
      differentiationAngle: 'Fark',
    },
    audienceVoc: {
      targetPersona: 'Ebeveyn',
      painPoints: ['Ekran süresi'],
      frequentQuestions: ['Kaç yaş?'],
      winningHooks: ['Evde 5 dakikada'],
    },
    growthStrategy: {
      primaryPillars: ['Maker'],
      weeklyPostingPlan: 'Haftada 3',
      channelPriorities: ['Instagram'],
      conversionFunnel: 'DM',
    },
  },
  ideas: {
    vertical_video: [
      overrideIdea || {
        columnType: 'vertical_video',
        title: 'Yeni Video Fikri',
        hook: 'Kanca',
        description: 'Açıklama',
        structure: ['Adım 1'],
        targetChannel: 'Instagram',
        ideaType: 'problem_solution',
        skillSource: 'marketing-tiktok-strategist',
      },
    ],
    carousel: [],
    single_post: [],
    engagement: [],
  },
  engineType: 'Hermes Agent (v1/runs)',
  runId,
  skillsUsed: [{ skill: 'specialized/business-strategist', role: 'Değer' }],
});

function seedGeneratingStructured(db, expectedRunId = 'pending:tok-1', pendingHash = 'ctx-hash-1') {
  const store = loader()('src/lib/server/strategy-brand-store.ts');
  const model = loader()('src/lib/strategy-brand-brief.ts');
  store.migrateBrandBriefs(db);

  const brief = {
    offering: 'Maker',
    audience: 'Çocuklar',
    transformation: 'Üretim',
    differentiation: '',
    valuesAndBoundaries: '',
    vision: '',
  };
  const doc = {
    valueProposition: 'VP',
    nicheAndPositioning: 'NP',
    brandDna: 'DNA',
    contentPillars: 'CP',
    slogans: 'SL',
  };
  const approved = model.approveState('Atölye Hanem', model.normalizeState({ brief, document: doc }));
  store.writeBrief(db, 'p', approved, 0);

  db.prepare(
    "UPDATE project_brand_strategies SET generation_status='generating', current_run_id=? WHERE project_id='p'",
  ).run(expectedRunId);
  db.prepare(
    "UPDATE project_brand_briefs SET pending_run_id=?, pending_context_hash=? WHERE project_id='p'",
  ).run(expectedRunId, pendingHash);
  return { store, approved };
}

test('finalizeStrategyResult is idempotent per run and preserves existing ideas', () => {
  const db = fixture();
  try {
    const { approved } = seedGeneratingStructured(db, 'hermes-run-1', 'hash-abc');
    const rs = loader()('src/lib/server/strategy-result-store.ts');

    const ok1 = rs.finalizeStrategyResult(db, 'p', 'hermes-run-1', makeResult('hermes-run-1'));
    assert.equal(ok1, true);

    const ideaIdsAfterFirst = db
      .prepare("SELECT id FROM project_strategy_ideas WHERE project_id='p' ORDER BY id")
      .all()
      .map((r) => r.id);
    assert.equal(ideaIdsAfterFirst.length, 2);
    assert.ok(ideaIdsAfterFirst.includes('keep'));

    const ok2 = rs.finalizeStrategyResult(db, 'p', 'hermes-run-1', makeResult('hermes-run-1'));
    assert.equal(ok2, false);

    const ideaIdsAfterSecond = db
      .prepare("SELECT id FROM project_strategy_ideas WHERE project_id='p' ORDER BY id")
      .all()
      .map((r) => r.id);
    assert.deepEqual(ideaIdsAfterSecond, ideaIdsAfterFirst);

    const briefRow = db.prepare("SELECT * FROM project_brand_briefs WHERE project_id='p'").get();
    assert.equal(briefRow.strategy_context_hash, 'hash-abc');
    assert.equal(briefRow.pending_context_hash, '');
    assert.equal(briefRow.pending_run_id, '');
    assert.deepEqual(JSON.parse(briefRow.state_json).approvedDocument, approved.approvedDocument);

    // Structured mode must NOT overwrite projects.brand_json
    const proj = db.prepare("SELECT brand_json FROM projects WHERE id='p'").get();
    assert.equal(JSON.parse(proj.brand_json).valueProposition, undefined);
  } finally {
    db.close();
  }
});

test('finalizeStrategyResult returns false when reset or runId mismatches', () => {
  const db = fixture();
  try {
    seedGeneratingStructured(db, 'pending:tok-1', 'hash-abc');
    const rs = loader()('src/lib/server/strategy-result-store.ts');

    assert.equal(rs.finalizeStrategyResult(db, 'p', 'wrong-run', makeResult('wrong-run')), false);
    assert.equal(
      db.prepare("SELECT generation_status FROM project_brand_strategies WHERE project_id='p'").get().generation_status,
      'generating',
    );

    db.prepare("UPDATE project_brand_strategies SET generation_status='idle', current_run_id='' WHERE project_id='p'").run();
    assert.equal(rs.finalizeStrategyResult(db, 'p', 'pending:tok-1', makeResult('pending:tok-1')), false);
    assert.equal(db.prepare("SELECT strategy_context_hash FROM project_brand_briefs WHERE project_id='p'").get().strategy_context_hash, '');
  } finally {
    db.close();
  }
});

test('finalizeStrategyResult rolls back overview, ideas, and hash on SQL error', () => {
  const db = fixture();
  try {
    seedGeneratingStructured(db, 'pending:tok-err', 'hash-err');
    const rs = loader()('src/lib/server/strategy-result-store.ts');

    const badIdea = {
      columnType: 'vertical_video',
      title: null, // violates NOT NULL constraint
      hook: '',
      description: '',
      structure: [],
      targetChannel: 'Instagram',
    };
    assert.throws(() => rs.finalizeStrategyResult(db, 'p', 'pending:tok-err', makeResult('pending:tok-err', badIdea)));

    const stratRow = db.prepare("SELECT * FROM project_brand_strategies WHERE project_id='p'").get();
    assert.equal(stratRow.generation_status, 'generating');
    assert.equal(stratRow.brand_identity_json, '{}');

    const briefRow = db.prepare("SELECT * FROM project_brand_briefs WHERE project_id='p'").get();
    assert.equal(briefRow.strategy_context_hash, '');
    assert.equal(briefRow.pending_context_hash, 'hash-err');

    const ideas = db.prepare("SELECT id FROM project_strategy_ideas WHERE project_id='p'").all();
    assert.deepEqual(ideas.map((r) => r.id), ['keep']);
  } finally {
    db.close();
  }
});

test('bindHermesRunId and markStrategyGenerationFailed respect run guard', () => {
  const db = fixture();
  try {
    seedGeneratingStructured(db, 'pending:tok-1', 'hash-1');
    const rs = loader()('src/lib/server/strategy-result-store.ts');

    assert.equal(rs.bindHermesRunId(db, 'p', 'pending:other', 'hermes-99'), false);
    assert.equal(rs.bindHermesRunId(db, 'p', 'pending:tok-1', 'hermes-1'), true);
    assert.equal(db.prepare("SELECT current_run_id FROM project_brand_strategies WHERE project_id='p'").get().current_run_id, 'hermes-1');
    assert.equal(db.prepare("SELECT pending_run_id FROM project_brand_briefs WHERE project_id='p'").get().pending_run_id, 'hermes-1');

    // Old run cannot mark new run as failed
    assert.equal(rs.markStrategyGenerationFailed(db, 'p', 'pending:tok-1'), false);
    assert.equal(db.prepare("SELECT generation_status FROM project_brand_strategies WHERE project_id='p'").get().generation_status, 'generating');

    assert.equal(rs.markStrategyGenerationFailed(db, 'p', 'hermes-1'), true);
    assert.equal(db.prepare("SELECT generation_status FROM project_brand_strategies WHERE project_id='p'").get().generation_status, 'failed');
    assert.equal(db.prepare("SELECT pending_run_id FROM project_brand_briefs WHERE project_id='p'").get().pending_run_id, '');
  } finally {
    db.close();
  }
});
