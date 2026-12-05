// Local quality gate (plan FG-08): run the CI checks plus a preview HTTP probe
// and write an archivable log under logs/. Usage: npm run gate
//
// Steps (in order): npm ci, typecheck, lint, test, data:check, build, preview.
// A failed step does not skip the rest; the process exits non-zero if any step
// failed. Build failure skips preview so a stale dist/ is not probed.
// Logs use「检查结果」and never claim 通过/验收.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PREVIEW_HOST = '127.0.0.1';
const PREVIEW_READY_MS = 30_000;
const FETCH_TIMEOUT_MS = 10_000;
const STEP_TIMEOUT_MS = 10 * 60 * 1000;
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const LOCAL_RE = /Local:\s+(https?:\/\/\S+)/i;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** pids of detached process-group leaders started by this script */
const groups = new Set();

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

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

const killGroup = (pid, signal = 'SIGTERM') => {
  if (!pid) return;
  try {
    process.kill(-pid, signal);
  } catch (err) {
    if (err.code === 'ESRCH') return;
    try {
      process.kill(pid, signal);
    } catch (err2) {
      if (err2.code !== 'ESRCH') {
        // last resort: ignore, process may already be gone
      }
    }
  }
};

const reapAll = (signal = 'SIGTERM') => {
  for (const pid of groups) killGroup(pid, signal);
};

const track = (child) => {
  if (child.pid) groups.add(child.pid);
  const drop = () => {
    if (child.pid) groups.delete(child.pid);
  };
  child.on('close', drop);
  child.on('error', drop);
  return child;
};

const runCapture = (command, args, { cwd = root, timeoutMs = STEP_TIMEOUT_MS, quiet = false } = {}) =>
  new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    track(child);
    let stdout = '';
    let stderr = '';
    const started = Date.now();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid, 'SIGTERM');
      setTimeout(() => killGroup(child.pid, 'SIGKILL'), 2000);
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
      // Reap any leftover grandchildren in the same group.
      killGroup(child.pid, 'SIGTERM');
      resolve({
        exitCode: signal || timedOut ? 1 : (exitCode ?? 1),
        signal: signal ?? null,
        durationMs: Date.now() - started,
        stdout,
        stderr,
        timedOut,
      });
    };
    child.on('error', (err) => {
      clearTimeout(timer);
      if (child.pid) groups.delete(child.pid);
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
  const line = text
    .split('\n')
    .reverse()
    .find((l) => /^\s*Tests\s+/.test(l) && /\d+\s+(passed|failed|skipped|todo)\b/.test(l));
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

const isLoopbackHost = (hostname) => LOOPBACK.has(String(hostname).replace(/^\[|\]$/g, ''));

const parseLocalUrl = (text) => {
  const m = text.match(LOCAL_RE);
  if (!m) return null;
  const raw = m[1].replace(/[),.;]+$/, '');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`无法解析 preview 打出的地址：${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`preview 地址协议不受理：${url.href}`);
  }
  if (!isLoopbackHost(url.hostname)) {
    throw new Error(`preview 地址不是回环地址：${url.href}`);
  }
  if (!url.port) {
    throw new Error(`preview 地址未给出端口：${url.href}`);
  }
  return url;
};

const fetchBody = async (url) => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: 'manual' });
    const buf = Buffer.from(await res.arrayBuffer());
    const ok = res.status >= 200 && res.status < 300;
    return { url, status: res.status, buf, ok };
  } catch (err) {
    const message = err.name === 'AbortError' ? `请求超时（${FETCH_TIMEOUT_MS}ms）` : err.message;
    return { url, status: null, buf: Buffer.alloc(0), ok: false, error: message };
  } finally {
    clearTimeout(timer);
  }
};

const assetRefsFromIndex = (html) => {
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)=["'](\/assets\/[^"'?#]+)["']/gi)) {
    refs.add(m[1]);
  }
  return [...refs].sort();
};

const stopPreview = async (child) => {
  if (!child || child.exitCode !== null || child.signalCode) {
    if (child?.pid) groups.delete(child.pid);
    return;
  }
  killGroup(child.pid, 'SIGTERM');
  const giveUp = setTimeout(() => killGroup(child.pid, 'SIGKILL'), 3000);
  await new Promise((resolve) => child.once('close', resolve));
  clearTimeout(giveUp);
  if (child.pid) groups.delete(child.pid);
};

const startPreview = () => {
  const viteJs = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(viteJs)) {
    throw new Error(`找不到 ${viteJs}，无法启动 preview`);
  }
  const child = spawn(process.execPath, [viteJs, 'preview', '--host', PREVIEW_HOST], {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  track(child);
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
  child.on('error', (err) => {
    output += `${err.message}\n`;
  });
  return { child, output: () => output };
};

const waitForLocalUrl = (child, getOutput, timeoutMs) =>
  new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      child.stdout.off('data', onData);
      child.stderr.off('data', onData);
      child.off('close', onClose);
      fn();
    };
    const deadline = setTimeout(() => {
      finish(() => reject(new Error(`preview 在 ${timeoutMs}ms 内未打出 Local 地址`)));
    }, timeoutMs);
    const onClose = (code, signal) => {
      finish(() => reject(new Error(`preview 进程在打出地址前退出，exit=${code} signal=${signal}`)));
    };
    const onData = () => {
      try {
        const url = parseLocalUrl(getOutput());
        if (url) finish(() => resolve(url));
      } catch (err) {
        finish(() => reject(err));
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('close', onClose);
    onData();
  });

const runPreviewStep = async () => {
  const started = Date.now();
  const lines = [];
  const distDir = join(root, 'dist');
  const indexPath = join(distDir, 'index.html');
  let preview;

  const fail = (message, extra = '') => ({
    exitCode: 1,
    durationMs: Date.now() - started,
    stdout: `${lines.join('\n')}\n`,
    stderr: `${message}${extra ? `\n${extra}` : ''}\n`,
  });

  try {
    if (!existsSync(indexPath)) {
      return fail('缺少 dist/index.html，无法做 preview 探测（通常是因为 build 未成功）');
    }
    const distIndex = readFileSync(indexPath);
    const distIndexHash = sha256(distIndex);
    lines.push(`dist/index.html sha256=${distIndexHash}`);
    const assetRefs = assetRefsFromIndex(distIndex.toString('utf8'));
    if (assetRefs.length === 0) {
      return fail('dist/index.html 未引用任何 /assets/*，无法做内容核对');
    }
    for (const ref of assetRefs) {
      const file = join(distDir, ref.slice(1));
      if (!existsSync(file)) {
        return fail(`index 引用了 ${ref}，但 dist 中没有对应文件`);
      }
    }

    lines.push(`启动 vite preview --host ${PREVIEW_HOST}（端口由 vite 选择并写入 stdout）`);
    preview = startPreview();
    const printed = await waitForLocalUrl(preview.child, preview.output, PREVIEW_READY_MS);
    const origin = printed.origin;
    const printedPort = printed.port;
    lines.push(`解析到 Local 地址：${printed.href}（端口 ${printedPort}）`);
    if (!isLoopbackHost(printed.hostname) || printed.port !== printedPort) {
      await stopPreview(preview.child);
      return fail(`preview 地址或端口与本次进程不符：${printed.href}`);
    }

    const checks = [];
    const indexUrls = [`${origin}/`, `${origin}/index.html`];
    for (const url of indexUrls) {
      const got = await fetchBody(url);
      const hash = got.buf.length ? sha256(got.buf) : null;
      const bytesEqual = got.ok && got.buf.equals(distIndex);
      const record = `fetch ${url}  ->  HTTP ${got.status ?? '无响应'}  sha256=${hash ?? 'n/a'}  与 dist/index.html ${bytesEqual ? '一致' : '不一致'}${got.error ? `  ${got.error}` : ''}`;
      lines.push(record);
      checks.push({ ok: bytesEqual, record });
      if (!got.ok) {
        checks[checks.length - 1].ok = false;
      }
    }

    for (const ref of assetRefs) {
      const file = join(distDir, ref.slice(1));
      const expected = sha256(readFileSync(file));
      const url = `${origin}${ref}`;
      const got = await fetchBody(url);
      const actual = got.buf.length ? sha256(got.buf) : null;
      const match = got.ok && actual === expected;
      const record = `fetch ${url}  ->  HTTP ${got.status ?? '无响应'}  sha256=${actual ?? 'n/a'}  dist=${expected}  ${match ? '哈希一致' : '哈希不一致'}${got.error ? `  ${got.error}` : ''}`;
      lines.push(record);
      checks.push({ ok: match, record });
    }

    const failed = checks.filter((c) => !c.ok).length;
    lines.push(`探测 ${checks.length} 项，其中一致：${checks.length - failed}，不一致或非 2xx：${failed}`);
    const previewOutput = preview.output();
    if (previewOutput) lines.push('--- preview 进程输出 ---', previewOutput.trimEnd(), '--- end ---');
    await stopPreview(preview.child);
    lines.push('已关闭 preview（进程组）');
    if (failed !== 0) {
      return fail(`有 ${failed} 项内容或状态不符合（要求 2xx 且与 dist 一致）`);
    }
    return {
      exitCode: 0,
      durationMs: Date.now() - started,
      stdout: `${lines.join('\n')}\n`,
      stderr: '',
    };
  } catch (err) {
    if (preview) {
      try {
        await stopPreview(preview.child);
        lines.push('已关闭 preview（进程组）');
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

const skippedPreviewResult = (buildExit) => ({
  step: { id: 'preview', kind: 'preview' },
  commandText: '（已跳过：build 失败，不对旧 dist 做探测）',
  skipped: true,
  exitCode: null,
  durationMs: 0,
  stdout: `preview skipped：build 退出码=${buildExit}，不对旧 dist 做探测\n`,
  stderr: '',
  timedOut: false,
  signal: null,
});

let exiting = false;
const requestExit = (code, reason) => {
  if (exiting) return;
  exiting = true;
  reapAll('SIGTERM');
  setTimeout(() => {
    reapAll('SIGKILL');
    process.exit(code);
  }, 2000);
  // If groups are already empty, still exit after the timer.
  if (reason) process.stderr.write(`${reason}\n`);
};

process.on('SIGINT', () => requestExit(130, '收到 SIGINT，正在回收子进程组'));
process.on('SIGTERM', () => requestExit(143, '收到 SIGTERM，正在回收子进程组'));
process.on('exit', () => {
  reapAll('SIGKILL');
});

const main = async () => {
  const when = nowShanghai();
  const commitRes = await git(['rev-parse', 'HEAD']);
  const shortRes = await git(['rev-parse', '--short', 'HEAD']);
  const branchRes = await git(['branch', '--show-current']);
  const dirtyRes = await git(['status', '--porcelain']);
  const node = (await runCapture(process.execPath, ['-v'], { timeoutMs: 10_000, quiet: true })).stdout.trim();
  const npmVersion = (await runCapture(npmBin, ['-v'], { timeoutMs: 10_000, quiet: true })).stdout.trim();
  const commit = commitRes.text || 'UNKNOWN';
  const short = shortRes.text || commit.slice(0, 7);
  const dirty = dirtyRes.text.length > 0;

  const steps = [
    { id: 'npm ci', command: npmBin, args: ['ci'] },
    { id: 'typecheck', command: npmBin, args: ['run', 'typecheck'] },
    { id: 'lint', command: npmBin, args: ['run', 'lint'] },
    { id: 'test', command: npmBin, args: ['test'] },
    { id: 'data:check', command: npmBin, args: ['run', 'data:check'] },
    { id: 'build', command: npmBin, args: ['run', 'build'] },
    { id: 'preview', kind: 'preview' },
  ];

  const results = [];
  let testCounts = null;
  let buildExit = 0;

  for (const step of steps) {
    if (exiting) break;
    process.stdout.write(`\n======== ${step.id} ========\n`);
    if (step.kind === 'preview' && buildExit !== 0) {
      const skipped = skippedPreviewResult(buildExit);
      results.push(skipped);
      process.stdout.write(skipped.stdout);
      process.stdout.write(`-------- ${step.id} skipped（因 build 失败） --------\n`);
      continue;
    }
    const result = step.kind === 'preview' ? await runPreviewStep() : await runCapture(step.command, step.args);
    const commandText =
      step.kind === 'preview'
        ? `vite preview --host ${PREVIEW_HOST}；解析 stdout 中的 Local 地址，fetch 核对 /、/index.html 与 index 引用的 /assets/*（2xx + 与 dist 哈希一致）`
        : [step.command, ...step.args].join(' ');
    if (step.id === 'test') {
      testCounts = parseTestCounts(`${result.stdout}\n${result.stderr}`);
    }
    if (step.id === 'build') buildExit = result.exitCode;
    results.push({ step, commandText, skipped: false, ...result });
    process.stdout.write(`-------- ${step.id} 退出码 ${result.exitCode}，耗时 ${formatDuration(result.durationMs)} --------\n`);
  }

  const failed = results.filter((r) => !r.skipped && r.exitCode !== 0);
  const finalExit = failed.length === 0 ? 0 : 1;

  const summaryLines = [
    '检查结果',
    ...results.map((r, i) => {
      if (r.skipped) {
        return `${String(i + 1).padStart(2, ' ')}. ${r.step.id.padEnd(12)}  skipped（因 build 失败，未探测旧 dist）`;
      }
      const testNote =
        r.step.id === 'test' && testCounts
          ? `  tests: ${testCounts.passed} passed / ${testCounts.skipped} skipped` +
            (testCounts.failed ? ` / ${testCounts.failed} failed` : '')
          : '';
      return `${String(i + 1).padStart(2, ' ')}. ${r.step.id.padEnd(12)}  退出码=${r.exitCode}  耗时=${formatDuration(r.durationMs)}${testNote}`;
    }),
    '',
    failed.length === 0
      ? `汇总：${results.filter((r) => !r.skipped).length} 个步骤退出码均为 0`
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
        r.skipped ? '退出码：skipped' : `退出码：${r.exitCode}`,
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
  const logPath = join(root, 'logs', `gate-${when.stamp}-${short}.log`);
  writeFileSync(logPath, logText);
  process.stdout.write(`\n${summaryLines.join('\n')}\n`);
  process.stdout.write(`日志：${logPath}\n`);
  process.exitCode = finalExit;
};

main().catch((err) => {
  console.error(err);
  reapAll('SIGTERM');
  setTimeout(() => {
    reapAll('SIGKILL');
    process.exit(1);
  }, 2000);
});
