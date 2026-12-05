import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "../node_modules/typescript/lib/typescript.js";
import { createRequire } from "node:module";

const nativeRequire = createRequire(import.meta.url);
const sourceUrl = new URL("../src/app/api/projects/[projectId]/strategy/ideas/route.ts", import.meta.url);

async function loadRoute(stubs = {}) {
  const source = fs.readFileSync(sourceUrl, "utf8");
  const output = ts.transpile(source, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  });
  const exports = {};
  new Function("require", "exports", output)(
    (name) => {
      if (name.startsWith("node:") || name === "crypto") {
        const mod = nativeRequire(name);
        return { ...mod, default: mod };
      }
      return stubs[name] || {};
    },
    exports
  );
  return exports;
}

test("Strategy Ideas DELETE - resets all ideas for project", async () => {
  let executedSql = "";
  let executedParams = [];

  const mockDb = {
    prepare: (sql) => {
      executedSql = sql;
      return {
        run: (...params) => {
          executedParams = params;
          return { changes: 8 };
        },
      };
    },
  };

  const route = await loadRoute({
    "@/lib/server/database": { getDatabase: () => mockDb },
    "next/server": {
      NextResponse: {
        json: (data, init) => ({ body: data, status: init?.status || 200 }),
      },
    },
    "@/lib/server/strategy-generator": {},
  });

  const req = {
    url: "http://localhost:3000/api/projects/proj-123/strategy/ideas",
    json: async () => ({ scope: "all" }),
  };
  const params = Promise.resolve({ projectId: "proj-123" });

  const res = await route.DELETE(req, { params });
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.deletedCount, 8);
  assert.ok(executedSql.includes("DELETE FROM project_strategy_ideas WHERE project_id = ?"));
  assert.deepStrictEqual(executedParams, ["proj-123"]);
});

test("Strategy Ideas DELETE - resets single column", async () => {
  let executedSql = "";
  let executedParams = [];

  const mockDb = {
    prepare: (sql) => {
      executedSql = sql;
      return {
        run: (...params) => {
          executedParams = params;
          return { changes: 3 };
        },
      };
    },
  };

  const route = await loadRoute({
    "@/lib/server/database": { getDatabase: () => mockDb },
    "next/server": {
      NextResponse: {
        json: (data, init) => ({ body: data, status: init?.status || 200 }),
      },
    },
    "@/lib/server/strategy-generator": {},
  });

  const req = {
    url: "http://localhost:3000/api/projects/proj-123/strategy/ideas?scope=single_column&columnType=carousel",
    json: async () => ({}),
  };
  const params = Promise.resolve({ projectId: "proj-123" });

  const res = await route.DELETE(req, { params });
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(res.body.deletedCount, 3);
  assert.ok(executedSql.includes("DELETE FROM project_strategy_ideas WHERE project_id = ? AND column_type = ?"));
  assert.deepStrictEqual(executedParams, ["proj-123", "carousel"]);
});
