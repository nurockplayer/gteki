import { configDefaults, defineConfig } from "vitest/config";

const testRoots = ["packages/*/src", "stations/*", "apps/*/src"];

export default defineConfig(({ mode }) => {
  const heavy = mode === "heavy";
  const testPattern = heavy ? "*.heavy.test.ts" : "*.test.ts";
  return {
    test: {
      include: [
        ...testRoots.map((root) => `${root}/**/${testPattern}`),
        ...(heavy ? [] : ["tools/*.test.mjs", "tools/depato/*.test.mjs", "tools/map/*.test.ts", "tools/plan/*.test.ts", "tools/qa/*.test.ts", "tools/qa/capture-compare.test.mjs", "tools/qa/perf-replay.test.mjs", "tools/private-overlay/*.test.ts", "tools/data-age/*.test.ts", "tools/coverage-matrix/*.test.ts", "tools/field-ingest/*.test.ts", "tools/merchant-intake/*.test.ts", "tests/e2e/lib/*.test.ts"]),
      ],
      exclude: heavy ? configDefaults.exclude : [...configDefaults.exclude, "**/*.heavy.test.ts"],
      execArgv: [`--max-old-space-size=${process.env.GTEKI_TEST_HEAP_MB ?? process.env.ORB_TEST_HEAP_MB ?? "3072"}`],
    },
  };
});
