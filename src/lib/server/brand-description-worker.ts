import 'server-only';
import { randomUUID } from 'node:crypto';
import { getDatabase } from './database';
import {
  BrandDescriptionStore,
  type BrandDescriptionRun,
} from './brand-description-store';
import type { BrandDescriptionContext } from './brand-description-context';
import { readBrandSite, type SiteReadResult } from './brand-site-reader';
import {
  generateBrandDescription,
  type BrandDescriptionGenerationResult,
} from './strategy-brand-generator';

export const DESCRIPTION_HEARTBEAT_INTERVAL_MS = 20_000;
export const DESCRIPTION_SITE_BUDGET_MS = 20_000;
export const DESCRIPTION_MODEL_BUDGET_MS = 180_000;

export type DescriptionWorkerDeps = {
  readSite?: (
    website: string,
    options?: { signal?: AbortSignal },
  ) => Promise<SiteReadResult>;
  generate?: (
    context: BrandDescriptionContext,
    siteReadResult?: SiteReadResult | null,
  ) => Promise<BrandDescriptionGenerationResult>;
  heartbeatIntervalMs?: number;
  siteBudgetMs?: number;
  modelBudgetMs?: number;
};

function runWithAbortAndTimeout<T>(
  work: () => Promise<T>,
  timeoutMs: number,
  signal: AbortSignal,
  timeoutMessage: string,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new Error('İşlem sahibi kaybedildi'));
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('İşlem sahibi kaybedildi'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    timer.unref?.();

    signal.addEventListener('abort', onAbort, { once: true });

    work().then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

export async function processDescriptionRun(
  store: BrandDescriptionStore,
  run: BrandDescriptionRun,
  owner: string,
  deps: DescriptionWorkerDeps = {},
  clock: () => number = Date.now,
): Promise<void> {
  const readSiteFn = deps.readSite ?? readBrandSite;
  const generateFn = deps.generate ?? generateBrandDescription;
  const heartbeatMs = deps.heartbeatIntervalMs ?? DESCRIPTION_HEARTBEAT_INTERVAL_MS;
  const siteBudgetMs = deps.siteBudgetMs ?? DESCRIPTION_SITE_BUDGET_MS;
  const modelBudgetMs = deps.modelBudgetMs ?? DESCRIPTION_MODEL_BUDGET_MS;

  const leaseController = new AbortController();
  let lost = false;

  const heartbeat = setInterval(() => {
    try {
      if (!store.heartbeat(run.id, owner, clock())) {
        lost = true;
        leaseController.abort(new Error('Lease lost'));
      }
    } catch {
      lost = true;
      leaseController.abort(new Error('Lease check failed'));
    }
  }, heartbeatMs);
  heartbeat.unref?.();

  try {
    if (lost || !store.heartbeat(run.id, owner, clock())) {
      lost = true;
      return;
    }

    let context: BrandDescriptionContext;
    try {
      context = JSON.parse(run.inputJson) as BrandDescriptionContext;
    } catch {
      store.fail(run.id, owner, 'İş girdi verisi bozuk', clock());
      return;
    }

    let siteResult: SiteReadResult = { pages: [], warnings: [] };
    const website = context.profile?.website?.trim();
    if (website) {
      const siteController = new AbortController();
      const onLeaseAbort = () => siteController.abort(leaseController.signal.reason);
      leaseController.signal.addEventListener('abort', onLeaseAbort, { once: true });

      try {
        siteResult = await runWithAbortAndTimeout(
          () => readSiteFn(website, { signal: siteController.signal }),
          siteBudgetMs,
          leaseController.signal,
          'Site okuma zaman aşımına uğradı',
        );
      } catch (err) {
        if (lost || leaseController.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Web sitesi okunamadı';
        siteResult = {
          pages: [],
          warnings: [message],
        };
      } finally {
        siteController.abort();
        leaseController.signal.removeEventListener('abort', onLeaseAbort);
      }
    }

    if (lost || leaseController.signal.aborted) return;

    let generated: BrandDescriptionGenerationResult;
    try {
      generated = await runWithAbortAndTimeout(
        () => generateFn(context, siteResult),
        modelBudgetMs,
        leaseController.signal,
        'Marka açıklaması model çağrısı zaman aşımına uğradı',
      );
    } catch (err) {
      if (!lost && !leaseController.signal.aborted) {
        const message = err instanceof Error ? err.message : 'Marka açıklaması üretilemedi';
        store.fail(run.id, owner, message, clock());
      }
      return;
    }

    if (lost || leaseController.signal.aborted) return;
    store.finish(run.id, owner, generated, clock());
  } finally {
    clearInterval(heartbeat);
  }
}

export async function drainBrandDescriptionJobs(
  store: BrandDescriptionStore,
  owner: string,
  deps: DescriptionWorkerDeps = {},
  clock: () => number = Date.now,
): Promise<void> {
  for (;;) {
    const run = store.claim(owner, clock());
    if (!run) break;
    await processDescriptionRun(store, run, owner, deps, clock);
  }
}

const workerGlobal = globalThis as typeof globalThis & {
  __brandDescriptionWorker?: {
    busy: boolean;
    timer: ReturnType<typeof setTimeout> | null;
    owner: string;
  };
};

export function triggerBrandDescriptionWorker(): void {
  const worker =
    workerGlobal.__brandDescriptionWorker ??
    (workerGlobal.__brandDescriptionWorker = {
      busy: false,
      timer: null,
      owner: randomUUID(),
    });

  if (worker.busy || worker.timer) return;

  worker.timer = setTimeout(() => {
    worker.timer = null;
    void drain();
  }, 10);
  worker.timer.unref?.();

  async function drain(): Promise<void> {
    if (worker.busy) return;
    worker.busy = true;
    try {
      const store = new BrandDescriptionStore(getDatabase());
      await drainBrandDescriptionJobs(store, worker.owner);
      const pending = store.db
        .prepare(
          "SELECT id FROM project_brand_description_runs WHERE status IN ('queued','running') LIMIT 1",
        )
        .get();
      if (pending) {
        worker.timer = setTimeout(() => {
          worker.timer = null;
          void drain();
        }, 30_000);
        worker.timer.unref?.();
      }
    } catch (err) {
      console.error('[Brand description worker]', err);
      worker.timer = setTimeout(() => {
        worker.timer = null;
        void drain();
      }, 30_000);
      worker.timer.unref?.();
    } finally {
      worker.busy = false;
    }
  }
}
