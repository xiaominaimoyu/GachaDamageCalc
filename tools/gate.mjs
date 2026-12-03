// Local quality gate (plan FG-08): run the CI checks plus a preview HTTP probe
// and write an archivable log under logs/. Usage: npm run gate
//
// Steps (in order): npm ci, typecheck, lint, test, data:check, build, preview.
// A failed step does not skip the rest; the process exits non-zero if any step
// failed. Logs use「检查结果」and never claim 通过/验收.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_HOST = '127.0.0.1';
const PREVIEW_READY_MS = 30_000;
const CURL_TIMEOUT_S = 10;
const STEP_TIMEOUT_MS = 10 * 60 * 1000;

const nowShanghai = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const time = `${get('hour')}:${get('minute')}:${get('second')}`;
  return { date, time, stamp: `${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}${get('second')}` };
};

const runCapture = (command, args, { cwd = root, timeoutMs = STEP_TIMEOUT_MS, quiet = false } = {}) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const started = Date.now();
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 2000);
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      stdout += text;
      if (!quiet) process.stdout.write(text);
    });
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString();
      stderr += text;
      if (!quiet) process.stderr.write(text);
    });
    const finish = (exitCode, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode: signal ? 1 : (exitCode ?? 1),
        signal: signal ?? null,
        durationMs: Date.now() - started,
        stdout,
        stderr,
        timedOut: Date.now() - started >= timeoutMs,
      });
    };
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        exitCode: 1,
        signal: null,
        durationMs: Date.now() - started,
        stdout,
        stderr: `${stderr}${err.message}\n`,
        timedOut: false,
      });
    });
    child.on('close', finish);
  });

const git = async (args) => {
  const result = await runCapture('git', args, { timeoutMs: 30_000, quiet: true });
  return {
    text: `${result.stdout}${result.stderr}`.trim(),
    exitCode: result.exitCode,
  };
};

const formatDuration = (ms) => {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = (seconds % 60).toFixed(1);
  return `${minutes}m${rest}s`;
};

const parseTestCounts = (text) => {
  // Vitest summary, e.g. "Tests  340 passed | 10 skipped (350)"
  const line = text.split('\n').reverse().find((l) => /\bTests\b/.test(l) && /\bpassed\b|\bfailed\b|\bskipped\b/.test(l));
  if (!line) return null;
  const num = (label) => {
    const m = line.match(new RegExp(`(\\d+)\\s+${label}`));
    return m ? Number(m[1]) : 0;
  };
  return {
    passed: num('passed'),
    failed: num('failed'),
    skipped: num('skipped'),
    todo: num('todo'),
    raw: line.trim(),
  };
};

const listAssetFiles = (dir) => {
  const out = [];
  const walk = (current) => {
    for (const name of readdirSync(current).sort()) {
      const path = join(current, name);
      const st = statSync(path);
      if (st.isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk(dir);
  return out;
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, PREVIEW_HOST, () => {
      const { port } = server.address();
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });

const curlStatus = async (url) => {
  const result = await runCapture(
    'curl',
    ['-sS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', String(CURL_TIMEOUT_S), url],
    { timeoutMs: (CURL_TIMEOUT_S + 5) * 1000, quiet: true },
  );
  const status = Number.parseInt(result.stdout.trim(), 10);
  return {
    url,
    status: Number.isFinite(status) ? status : null,
    exitCode: result.exitCode,
    stderr: result.stderr.trim(),
    durationMs: result.durationMs,
  };
};

const waitForPreview = async (url, child, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode) {
      throw new Error(`preview 进程提前退出，exit=${child.exitCode} signal=${child.signalCode}`);
    }
    const probe = await curlStatus(url);
    if (probe.status && probe.status < 500) return probe;
    lastErr = probe.stderr || `HTTP ${probe.status ?? '无响应'}`;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`preview 在 ${timeoutMs}ms 内未就绪（${lastErr}）`);
};

const startPreview = async (port) => {
  const viteBin = join(root, 'node_modules', '.bin', 'vite');
  const child = spawn(viteBin, ['preview', '--host', PREVIEW_HOST, '--port', String(port), '--strictPort'], {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    const text = chunk.toString();
    output += text;
    process.stdout.write(text);
  });
  child.stderr.on('data', (chunk) => {
    const text = chunk.toString();
    output += text;
    process.stderr.write(text);
  });
  const exited = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
  return { child, output: () => output, exited };
};

const stopPreview = async (child) => {
  if (child.exitCode !== null || child.signalCode) return;
  child.kill('SIGTERM');
  const giveUp = setTimeout(() => {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
  }, 3000);
  await new Promise((resolve) => child.once('close', resolve));
  clearTimeout(giveUp);
};

const runPreviewStep = async () => {
  const started = Date.now();
  const lines = [];
  const distDir = join(root, 'dist');
  const indexPath = join(distDir, 'index.html');
  const assetsDir = join(distDir, 'assets');
  const probes = [];
  let port;
  let preview;

  const fail = (message, exitCode = 1) => ({
    exitCode,
    durationMs: Date.now() - started,
    stdout: `${lines.join('\n')}\n`,
    stderr: `${message}\n`,
    probes,
  });

  try {
    if (!statSync(indexPath, { throwIfNoEntry: false })?.isFile()) {
      return fail('缺少 dist/index.html，无法做 preview 探测（通常是因为 build 未成功）');
    }
    if (!statSync(assetsDir, { throwIfNoEntry: false })?.isDirectory()) {
      return fail('缺少 dist/assets，无法做 preview 探测');
    }
    const assets = listAssetFiles(assetsDir);
    if (assets.length === 0) return fail('dist/assets 为空，无法做 preview 探测');

    port = await freePort();
    lines.push(`启动 vite preview --host ${PREVIEW_HOST} --port ${port} --strictPort`);
    preview = await startPreview(port);
    const indexUrl = `http://${PREVIEW_HOST}:${port}/`;
    await waitForPreview(indexUrl, preview.child, PREVIEW_READY_MS);
    lines.push('preview 已就绪');

    const urls = [
      indexUrl,
      `http://${PREVIEW_HOST}:${port}/index.html`,
      ...assets.map((file) => {
        const rel = relative(distDir, file).split('\\').join('/');
        return `http://${PREVIEW_HOST}:${port}/${rel}`;
      }),
    ];

    let failed = 0;
    for (const url of urls) {
      const probe = await curlStatus(url);
      probes.push(probe);
      const ok = probe.exitCode === 0 && probe.status === 200;
      if (!ok) failed += 1;
      lines.push(`curl ${url}  ->  HTTP ${probe.status ?? '无响应'}  exit=${probe.exitCode}${probe.stderr ? `  ${probe.stderr}` : ''}`);
    }
    lines.push(`探测 ${urls.length} 个 URL，其中 HTTP 200：${urls.length - failed}，非 200：${failed}`);
    const previewOutput = preview.output();
    if (previewOutput) lines.push('--- preview 进程输出 ---', previewOutput.trimEnd(), '--- end ---');
    await stopPreview(preview.child);
    lines.push('已关闭 preview');
    return {
      exitCode: failed === 0 ? 0 : 1,
      durationMs: Date.now() - started,
      stdout: `${lines.join('\n')}\n`,
      stderr: failed === 0 ? '' : `有 ${failed} 个 URL 未返回 200\n`,
      probes,
    };
  } catch (err) {
    if (preview) {
      try {
        await stopPreview(preview.child);
        lines.push('已关闭 preview');
      } catch (stopErr) {
        lines.push(`关闭 preview 失败：${stopErr.message}`);
      }
    }
    return fail(err.message ?? String(err));
  }
};

const headerBlock = ({ when, commit, short, branch, dirty, dirtyDetail, node, npmVersion }) =>
  [
    'GachaDamageCalc 本地门禁日志',
    `时间：${when.date} ${when.time}（Asia/Shanghai，UTC+8）`,
    `commit：${commit}${short && short !== commit ? `（${short}）` : ''}`,
    `分支：${branch || '（未知）'}`,
    `工作区：${dirty ? '有未提交改动（dirty）' : '干净'}`,
    ...(dirtyDetail ? ['未提交改动：', dirtyDetail] : []),
    `Node：${node}`,
    `npm：${npmVersion}`,
    '',
  ].join('\n');

const main = async () => {
  const when = nowShanghai();
  const commitRes = await git(['rev-parse', 'HEAD']);
  const shortRes = await git(['rev-parse', '--short', 'HEAD']);
  const branchRes = await git(['branch', '--show-current']);
  const dirtyRes = await git(['status', '--porcelain']);
  const node = (await runCapture('node', ['-v'], { timeoutMs: 10_000, quiet: true })).stdout.trim();
  const npmVersion = (await runCapture('npm', ['-v'], { timeoutMs: 10_000, quiet: true })).stdout.trim();
  const commit = commitRes.text || 'UNKNOWN';
  const short = shortRes.text || commit.slice(0, 7);
  const dirty = dirtyRes.text.length > 0;

  const steps = [
    { id: 'npm ci', command: 'npm', args: ['ci'] },
    { id: 'typecheck', command: 'npm', args: ['run', 'typecheck'] },
    { id: 'lint', command: 'npm', args: ['run', 'lint'] },
    { id: 'test', command: 'npm', args: ['test'] },
    { id: 'data:check', command: 'npm', args: ['run', 'data:check'] },
    { id: 'build', command: 'npm', args: ['run', 'build'] },
    { id: 'preview', kind: 'preview' },
  ];

  const results = [];
  let testCounts = null;

  for (const step of steps) {
    process.stdout.write(`\n======== ${step.id} ========\n`);
    const startedLabel = new Date().toISOString();
    const result =
      step.kind === 'preview'
        ? await runPreviewStep()
        : await runCapture(step.command, step.args);
    const commandText =
      step.kind === 'preview'
        ? `vite preview --host ${PREVIEW_HOST} --strictPort；curl 检查 /、/index.html 与 dist/assets 下每个文件`
        : [step.command, ...step.args].join(' ');
    if (step.id === 'test') {
      testCounts = parseTestCounts(`${result.stdout}\n${result.stderr}`);
    }
    results.push({ step, commandText, startedLabel, ...result });
    process.stdout.write(`-------- ${step.id} 退出码 ${result.exitCode}，耗时 ${formatDuration(result.durationMs)} --------\n`);
  }

  const failed = results.filter((r) => r.exitCode !== 0);
  const finalExit = failed.length === 0 ? 0 : 1;

  const summaryLines = [
    '检查结果',
    ...results.map((r, i) => {
      const testNote =
        r.step.id === 'test' && testCounts
          ? `  tests: ${testCounts.passed} passed / ${testCounts.skipped} skipped` +
            (testCounts.failed ? ` / ${testCounts.failed} failed` : '')
          : '';
      return `${String(i + 1).padStart(2, ' ')}. ${r.step.id.padEnd(12)}  退出码=${r.exitCode}  耗时=${formatDuration(r.durationMs)}${testNote}`;
    }),
    '',
    failed.length === 0
      ? `汇总：${results.length} 个步骤退出码均为 0`
      : `汇总：${failed.length} 个步骤退出码非 0（${failed.map((r) => r.step.id).join('，')}）；本命令退出码=${finalExit}`,
    testCounts
      ? `test：${testCounts.raw}`
      : 'test：未能从输出中解析 passed/skipped 计数',
  ];

  const body = results
    .map((r, i) => {
      const chunks = [
        `## ${i + 1}. ${r.step.id}`,
        `命令：${r.commandText}`,
        `退出码：${r.exitCode}`,
        `耗时：${formatDuration(r.durationMs)}（${r.durationMs}ms）`,
      ];
      if (r.step.id === 'test' && testCounts) {
        chunks.push(
          `test 计数：passed=${testCounts.passed}  skipped=${testCounts.skipped}  failed=${testCounts.failed}  todo=${testCounts.todo}`,
        );
      }
      if (r.timedOut) chunks.push('注意：该步骤因超时被终止');
      if (r.signal) chunks.push(`信号：${r.signal}`);
      chunks.push('--- 输出 ---', (r.stdout || '').trimEnd(), (r.stderr || '').trimEnd(), '--- end ---', '');
      return chunks.join('\n');
    })
    .join('\n');

  const logText = [
    headerBlock({
      when,
      commit,
      short,
      branch: branchRes.text,
      dirty,
      dirtyDetail: dirty ? dirtyRes.text : '',
      node,
      npmVersion,
    }),
    body,
    summaryLines.join('\n'),
    '',
  ].join('\n');

  const logsDir = join(root, 'logs');
  mkdirSync(logsDir, { recursive: true });
  const logPath = join(logsDir, `gate-${when.stamp}-${short}.log`);
  writeFileSync(logPath, logText);
  process.stdout.write(`\n${summaryLines.join('\n')}\n`);
  process.stdout.write(`日志：${logPath}\n`);
  process.exitCode = finalExit;
};

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
