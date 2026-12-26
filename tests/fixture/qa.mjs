// Browser QA entry point. Host supplies env paths; nothing is installed or downloaded.
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser, loadEnvironment, startFixtureServer } from './browser.mjs';
import { registerRichTests } from './qa/rich.mjs';
import { registerNarrowTests } from './qa/narrow.mjs';
import { registerStateTests } from './qa/states.mjs';

async function main() {
  const cases = [];
  const register = (name, fn) => cases.push({ name, fn });
  registerRichTests(register);
  registerNarrowTests(register);
  registerStateTests(register);

  const startedAt = new Date().toISOString();
  const results = [];
  let envInfo = null;
  let server = null;
  let browser = null;
  let setupError = null;

  try {
    envInfo = loadEnvironment(process.env);
    fs.mkdirSync(envInfo.evidenceDir, { recursive: true });
    server = await startFixtureServer(envInfo);
    browser = await launchBrowser(envInfo);
    const session = {
      browser,
      baseUrl: server.url,
      evidenceDir: envInfo.evidenceDir,
      screenshots: [],
    };
    console.log(`Fixture server: ${server.url} (loopback only, ephemeral port)`);
    for (const item of cases) {
      const started = Date.now();
      try {
        await item.fn(session);
        const durationMs = Date.now() - started;
        results.push({ name: item.name, status: 'passed', durationMs });
        console.log(`PASS ${item.name} (${durationMs}ms)`);
      } catch (error) {
        const durationMs = Date.now() - started;
        const message = error && error.message ? error.message : String(error);
        results.push({ name: item.name, status: 'failed', durationMs, error: message });
        console.error(`FAIL ${item.name} (${durationMs}ms): ${message}`);
      }
    }
    const passed = results.filter((result) => result.status === 'passed').length;
    const failed = results.filter((result) => result.status === 'failed').length;
    const evidence = {
      startedAt,
      finishedAt: new Date().toISOString(),
      baseUrl: server.url,
      counts: { total: cases.length, passed, failed },
      results,
      screenshots: session.screenshots,
    };
    fs.writeFileSync(path.join(envInfo.evidenceDir, 'evidence.json'), JSON.stringify(evidence, null, 2));
    console.log(`Browser QA: ${passed}/${cases.length} passed, ${failed} failed. Evidence: ${envInfo.evidenceDir}`);
    if (failed > 0) process.exitCode = 1;
  } catch (error) {
    setupError = error;
    console.error(`Browser QA setup failed: ${error && error.stack ? error.stack : error}`);
    if (envInfo) {
      try {
        fs.mkdirSync(envInfo.evidenceDir, { recursive: true });
        fs.writeFileSync(path.join(envInfo.evidenceDir, 'evidence.json'), JSON.stringify({
          startedAt,
          finishedAt: new Date().toISOString(),
          error: error && error.stack ? error.stack : String(error),
          counts: { total: cases.length, passed: 0, failed: cases.length },
          results: cases.map((item) => ({ name: item.name, status: 'not-run' })),
          screenshots: [],
        }, null, 2));
      } catch { /* setup failure already reported */ }
    }
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await server.close().catch(() => {});
  }
  if (setupError) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
