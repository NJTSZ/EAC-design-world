/**
 * Resolve Playwright's `chromium` with self-healing retry semantics.
 *
 * Why this exists: a top-level `import { chromium } from 'playwright'` makes a
 * transient failure permanent. Node caches a failed ESM module (and its
 * dependents) for the whole process lifetime, so if `node_modules/playwright`
 * was mid-install when the module was first evaluated, every later
 * render-template job re-throws the same error until the service restarts.
 *
 * We therefore retry through `import.meta.resolve` with a cache-busting query,
 * which makes Node evaluate a fresh module instance after the package is
 * repaired on disk, and cache only a value that is proven usable.
 */
let validated = null;

export async function loadChromium() {
  if (validated) return validated;
  const failures = [];

  try {
    const namespace = await import('playwright');
    const candidate = namespace?.chromium ?? namespace?.default?.chromium;
    if (typeof candidate?.launch === 'function') return (validated = candidate);
    failures.push(`ESM 导入未提供 chromium.launch（${describe(namespace)}）`);
  } catch (error) {
    failures.push(`ESM 导入失败：${message(error)}`);
  }

  try {
    const resolved = import.meta.resolve('playwright');
    const retry = await import(`${resolved}?eac-retry=${Date.now()}`);
    const candidate = retry?.chromium ?? retry?.default?.chromium;
    if (typeof candidate?.launch === 'function') return (validated = candidate);
    failures.push(`重试导入未提供 chromium.launch（${describe(retry)}）`);
  } catch (error) {
    failures.push(`重试导入失败：${message(error)}`);
  }

  throw new Error([
    '无法加载 Playwright（render-template 需要它逐帧驱动浏览器）。',
    ...failures.map(line => `  · ${line}`),
    `  · 解析路径：${resolvedPlaywrightPath()}`,
    '修复方式：在插件目录（EAC-design-world）执行 `npm ci`，然后重启 Harness 以清除进程内的模块缓存。',
    '若仅缺少浏览器可执行文件，可设置 EAC_BROWSER 指向 Chrome/Edge，或执行 `npx playwright install chromium`。',
  ].join('\n'));
}

function resolvedPlaywrightPath() {
  try { return import.meta.resolve('playwright'); }
  catch (error) { return `未解析到包（${message(error)}）`; }
}

function describe(value) {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  const keys = Object.keys(value).slice(0, 6);
  return `导出的键：${keys.length ? keys.join(', ') : '无'}`;
}

function message(error) {
  return error?.message || String(error);
}
