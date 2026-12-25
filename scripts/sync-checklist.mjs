import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const CHECKLIST_PATH = path.join(ROOT_DIR, 'homepage-checklist.json');
const HOMEPAGE_MD_PATH = path.join(ROOT_DIR, 'homepage.md');

const VALID_STATUSES = new Set(['done', 'pending', 'planned', 'tbd']);

const STATUS_LABELS = {
  done: '완료',
  pending: '구현/반영 필요',
  planned: '추후 고도화',
  tbd: '추후 확정',
};

const STATUS_ICONS = {
  done: '[x]',
  pending: '[ ]',
  planned: '[ ]',
  tbd: '[?]',
};

const START_MARKER = '<!-- CHECKLIST_STATUS_START -->';
const END_MARKER = '<!-- CHECKLIST_STATUS_END -->';
const INV_START_MARKER = '<!-- AUTO_INVENTORY_START -->';
const INV_END_MARKER = '<!-- AUTO_INVENTORY_END -->';

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function fileExists(relPath) {
  return fs.existsSync(path.join(ROOT_DIR, relPath));
}

function fileContains(relPath, pattern) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) return false;
  const content = fs.readFileSync(fullPath, 'utf8');
  return typeof pattern === 'string' ? content.includes(pattern) : pattern.test(content);
}

// 코드 기반으로 실제 구현 완료 여부를 안전하게 자동 판별하는 규칙
// (DB 실행/배포/사업자 심사 등 외부 작업은 수동 또는 커밋 태그 [done: ID]로 전환)
const CODE_CHECKS = {
  'UI-01': () => fileExists('src/App.tsx') && fileExists('src/data/catalog.ts'),
  'UI-02': () =>
    fileExists('src/components/ProductDetail.tsx') && fileExists('src/lib/reviewService.ts'),
  'UI-03': () => fileExists('src/components/SupportPage.tsx'),
  'UI-04': () =>
    fileContains('src/components/ShopModals.tsx', 'ShippingModal') &&
    fileExists('src/components/TossPaymentWidget.tsx'),
  'UI-05': () =>
    fileContains('src/components/ShopModals.tsx', 'MemberModal') &&
    fileExists('src/lib/memberService.ts'),
  'UI-06': () =>
    fileContains('src/lib/postcodeService.ts', 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js') &&
    fileContains('src/components/ShopModals.tsx', 'getPostcodeConstructor'),
  'UI-07': () =>
    fileContains('src/App.tsx', "navigate('/signup')") &&
    fileContains('src/components/AuthView.tsx', '01. 약관 동의') &&
    fileContains('src/components/AuthView.tsx', '02. 회원 정보 입력') &&
    fileContains('src/components/AuthView.tsx', 'items-stretch') &&
    fileContains('src/components/AuthView.tsx', 'socialLoginBlock') &&
    fileContains('src/components/AuthView.tsx', 'guestBrowseBlock'),
  'AUTH-01': () => fileExists('src/components/AuthView.tsx'),
  'AUTH-02': () =>
    fileExists('src/lib/googleAuth.ts') && fileContains('src/App.tsx', 'naver-auth'),
  'AUTH-03': () =>
    fileContains('src/components/AuthView.tsx', 'resetPasswordForEmail') &&
    fileContains('src/components/AuthView.tsx', 'updateUser') &&
    fileContains('src/App.tsx', '/reset-password'),
  'AUTH-04': () =>
    fileContains('src/components/ShopModals.tsx', 'updateUser') &&
    fileContains('src/components/ShopModals.tsx', /현재\s*비밀번호/),
  'AUTH-05': () =>
    fileContains('src/lib/memberService.ts', /withdraw_member_account|withdraw_member|delete_member_account/) &&
    fileContains('src/components/ShopModals.tsx', /회원\s*탈퇴/) &&
    fileExists('supabase/migrations/20261225_account_security_withdrawal.sql'),
  'AUTH-06': () =>
    fileContains('src/components/ShopModals.tsx', /진행\s*중인\s*주문/) &&
    fileContains('src/components/ShopModals.tsx', /탈퇴/),
  'AUTH-07': () =>
    fileContains('src/components/AuthView.tsx', /90일/) &&
    fileContains('src/lib/memberService.ts', /90|rejoin/i),
  'AUTH-08': () =>
    fileContains('src/lib/ageUtils.ts', 'verifyBirthDateAge14') &&
    fileContains('src/components/AuthView.tsx', 'verifyBirthDateAge14') &&
    fileContains('src/components/Age14GateModal.tsx', '만 14세 이상') &&
    fileExists('supabase/migrations/20261227_age_14_plus_policy.sql'),
  'LEGAL-01': () =>
    fileContains('src/components/ShopModals.tsx', 'PolicyModal') &&
    fileExists('functions/privacy.ts') &&
    fileExists('functions/terms.ts'),
  'LEGAL-02': () =>
    fileContains('src/components/ShopModals.tsx', '개인정보 처리 위탁') &&
    fileContains('src/components/ShopModals.tsx', '5년간 분리 보관'),
  'LEGAL-03': () =>
    fileContains('src/components/ShopModals.tsx', '임시 정지') &&
    fileContains('src/components/ShopModals.tsx', '소명 절차') &&
    fileContains('src/components/ShopModals.tsx', '90일간 재가입'),
  'PAY-01': () =>
    fileContains('src/lib/paymentService.ts', 'create_pending_order') &&
    fileContains('supabase/functions/toss-confirm/index.ts', 'totalAmount'),
  'PAY-02': () =>
    fileContains('supabase/functions/toss-confirm/index.ts', 'Idempotency-Key') &&
    fileContains('supabase/functions/toss-cancel/index.ts', 'Idempotency-Key'),
  'PAY-03': () =>
    fileExists('src/components/TossPaymentWidget.tsx') &&
    fileExists('src/components/PaymentResultPage.tsx'),
  'PAY-04': () =>
    fileContains('src/App.tsx', 'requestOrderAction') &&
    fileContains('src/components/ShopModals.tsx', '교환/반품 신청'),
  'PAY-08': () =>
    fileContains('src/lib/refundPolicy.ts', 'calculatePartialRefundBreakdown') &&
    fileContains('src/components/AdminPage.tsx', 'calculatePartialRefundBreakdown'),
  'PAY-09': () =>
    fileContains('src/lib/refundPolicy.ts', 'getPaymentFailureGuide') &&
    fileContains('src/components/PaymentResultPage.tsx', 'getPaymentFailureGuide') &&
    fileExists('supabase/migrations/20261226_payment_policy_refund_queue.sql'),
  'PAY-10': () =>
    fileContains('src/components/ShopModals.tsx', 'WITHDRAWAL_PERIOD_DAYS') &&
    fileContains('src/components/ShopModals.tsx', '청약철회·환불 규정'),
  'PAY-11': () =>
    fileContains('src/components/ShopModals.tsx', 'getRefundDeadlineInfo') &&
    fileContains('src/components/ShopModals.tsx', '부분 환불'),
  'ADM-01': () =>
    fileExists('src/components/AdminPage.tsx') &&
    fileContains('src/components/AdminPage.tsx', "'payments'") &&
    fileContains('src/components/AdminPage.tsx', "'orders'"),
  'ADM-02': () =>
    fileContains('src/components/AdminPage.tsx', '정말 결제를 취소하시겠습니까?') &&
    fileContains('src/components/AdminPage.tsx', 'cancelOrderWithPayment'),
  'ADM-03': () =>
    fileContains('src/components/AdminPage.tsx', /환불\s*대기함/) &&
    fileContains('src/components/AdminPage.tsx', /긴급/) &&
    fileExists('supabase/migrations/20261226_payment_policy_refund_queue.sql'),
  'ADM-04': () => fileContains('src/components/AdminPage.tsx', /결제방식별\s*통계/),
  'ADM-05': () =>
    fileContains('supabase/functions/toss-confirm/index.ts', 'payment_issuer') ||
    fileContains('supabase/functions/toss-confirm/index.ts', 'issuerCode'),
  'SEO-01': () =>
    fileExists('scripts/generate-seo-files.mjs') &&
    fileExists('public/sitemap.xml') &&
    fileExists('public/rss.xml') &&
    fileExists('public/_headers') &&
    fileExists('public/robots.txt'),
  'SEO-02': () => fileExists('src/lib/seo.ts') && fileExists('src/lib/imageUtils.ts'),
  'OPS-01': () =>
    fileExists('supabase/functions/_shared/cors.ts') && fileExists('.env.example'),
  'SEC-01': () =>
    fileContains('public/_headers', 'X-Content-Type-Options: nosniff') &&
    fileContains('public/_headers', 'Content-Security-Policy-Report-Only'),
  'SEC-02': () =>
    fileContains('src/App.tsx', 'if (!savedState || savedState !== state)'),
  'SEC-03': () =>
    fileExists('supabase/functions/_shared/cors.ts') &&
    !fileContains('supabase/functions/_shared/cors.ts', "endsWith('.run.app')"),
  'SEC-04': () =>
    fileContains('supabase/functions/toss-confirm/index.ts', 'attemptCompensatingCancel') &&
    fileContains('supabase/functions/toss-confirm/index.ts', 'markOrderFailed'),
};

function parseDoneIdsFromText(text) {
  const ids = new Set();
  if (!text) return ids;
  // 지원 형식: [done: AUTH-03, PAY-05] 또는 done: AUTH-03 PAY-05
  const regex = /(?:\[\s*done\s*:\s*([^\]]+)\]|(?:^|\n)\s*done\s*:\s*([^\n]+))/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[1] || match[2] || '';
    for (const token of raw.split(/[\s,]+/)) {
      const cleaned = token.trim().toUpperCase();
      if (/^[A-Z]+-\d+$/.test(cleaned)) {
        ids.add(cleaned);
      }
    }
  }
  return ids;
}

function parseArgs(argv) {
  const opts = {
    doneIds: new Set(),
    statusOverrides: new Map(),
    commitMsg: '',
    fromGit: false,
    stage: false,
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--done' && argv[i + 1]) {
      for (const token of argv[i + 1].split(/[\s,]+/)) {
        const id = token.trim().toUpperCase();
        if (id) opts.doneIds.add(id);
      }
      i += 1;
    } else if (arg === '--status' && argv[i + 1]) {
      const [rawId, rawStatus] = argv[i + 1].split('=');
      const id = (rawId || '').trim().toUpperCase();
      const status = (rawStatus || '').trim().toLowerCase();
      if (id && VALID_STATUSES.has(status)) {
        opts.statusOverrides.set(id, status);
      }
      i += 1;
    } else if (arg === '--commit-msg' && argv[i + 1]) {
      const target = argv[i + 1];
      opts.commitMsg = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : target;
      i += 1;
    } else if (arg === '--commit-msg-from-git') {
      opts.fromGit = true;
    } else if (arg === '--stage') {
      opts.stage = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    }
  }

  if (opts.fromGit) {
    try {
      opts.commitMsg = execSync('git log -1 --pretty=%B', {
        cwd: ROOT_DIR,
        encoding: 'utf8',
      });
    } catch {
      opts.commitMsg = '';
    }
  }

  for (const id of parseDoneIdsFromText(opts.commitMsg)) {
    opts.doneIds.add(id);
  }

  return opts;
}

function buildSummary(items) {
  const summary = {
    total: items.length,
    done: 0,
    pending: 0,
    planned: 0,
    tbd: 0,
    completionRate: 0,
  };
  for (const item of items) {
    if (item.status === 'done') summary.done += 1;
    else if (item.status === 'pending') summary.pending += 1;
    else if (item.status === 'planned') summary.planned += 1;
    else if (item.status === 'tbd') summary.tbd += 1;
  }
  summary.completionRate =
    summary.total > 0 ? Number(((summary.done / summary.total) * 100).toFixed(1)) : 0;
  return summary;
}

function buildHomepageStatusBlock(data) {
  const s = data.summary;
  const lines = [
    START_MARKER,
    '## 13. 구현 진행 현황 (자동 동기화)',
    '',
    `- **마지막 동기화**: ${data.lastSyncedAt || data.updatedAt}`,
    `- **진행률**: **${s.done} / ${s.total}건 완료 (${s.completionRate}%)**`,
    `- **세부 집계**: 완료 ${s.done} · 구현/반영 필요 ${s.pending} · 추후 고도화 ${s.planned} · 추후 확정 ${s.tbd}`,
    '',
    '| ID | 상태 | 항목 | 완료일 |',
    '| --- | --- | --- | --- |',
  ];

  for (const item of data.items) {
    const icon = STATUS_ICONS[item.status] || '[ ]';
    const label = item.statusLabel || STATUS_LABELS[item.status] || item.status;
    const completed = item.completedAt || '-';
    lines.push(`| \`${item.id}\` | ${icon} ${label} | ${item.title} | ${completed} |`);
  }

  lines.push('');
  lines.push('> 이 영역은 `scripts/sync-checklist.mjs` 및 Git 훅에 의해 자동 갱신됩니다.');
  lines.push(END_MARKER);
  return lines.join('\n');
}

function listMatchingFiles(relDir, predicate, recursive = false) {
  const absDir = path.join(ROOT_DIR, relDir);
  if (!fs.existsSync(absDir)) return [];
  const results = [];

  const walk = (dir, prefix) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = path.posix.join(prefix, entry.name);
      if (entry.isDirectory()) {
        if (recursive) walk(fullPath, relPath);
      } else if (predicate(relPath, entry.name)) {
        results.push(relPath);
      }
    }
  };

  walk(absDir, relDir);
  return results.sort((a, b) => a.localeCompare(b));
}

function scanProjectInventory() {
  return {
    components: listMatchingFiles('src/components', (_rel, name) => /\.(tsx|ts)$/.test(name)),
    lib: listMatchingFiles('src/lib', (_rel, name) => /\.(ts|tsx)$/.test(name)),
    data: listMatchingFiles('src/data', (_rel, name) => /\.(ts|tsx)$/.test(name)),
    migrations: listMatchingFiles('supabase/migrations', (_rel, name) => /\.sql$/.test(name)),
    edgeFunctions: listMatchingFiles(
      'supabase/functions',
      (rel, name) => name === 'index.ts' && !rel.includes('/_shared/'),
      true,
    ),
    scripts: listMatchingFiles('scripts', (_rel, name) => /\.(mjs|js|ts)$/.test(name)),
    pagesFunctions: listMatchingFiles('functions', (_rel, name) => /\.(ts|js)$/.test(name), true),
  };
}

function flattenInventory(inv) {
  return new Set([
    ...(inv?.components || []),
    ...(inv?.lib || []),
    ...(inv?.data || []),
    ...(inv?.migrations || []),
    ...(inv?.edgeFunctions || []),
    ...(inv?.scripts || []),
    ...(inv?.pagesFunctions || []),
  ]);
}

function buildInventoryBlock(data, addedFiles, removedFiles) {
  const inv = data.autoInventory || scanProjectInventory();
  const sections = [
    ['컴포넌트 (`src/components`)', inv.components || []],
    ['유틸·서비스 (`src/lib`)', inv.lib || []],
    ['데이터 (`src/data`)', inv.data || []],
    ['DB 마이그레이션 (`supabase/migrations`)', inv.migrations || []],
    ['Edge Functions (`supabase/functions`)', inv.edgeFunctions || []],
    ['스크립트 (`scripts`)', inv.scripts || []],
    ['Pages Functions (`functions`)', inv.pagesFunctions || []],
  ];

  const lines = [
    INV_START_MARKER,
    '## 14. 프로젝트 파일 현황 (자동 스캔)',
    '',
    `- **스캔 기준일**: ${data.lastSyncedAt || data.updatedAt}`,
    `- **추적 파일 수**: 총 ${flattenInventory(inv).size}개`,
  ];

  if (addedFiles.length > 0 || removedFiles.length > 0) {
    const parts = [];
    if (addedFiles.length > 0) parts.push(`추가 ${addedFiles.length}개`);
    if (removedFiles.length > 0) parts.push(`삭제 ${removedFiles.length}개`);
    lines.push(`- **직전 스캔 대비 변동**: ${parts.join(' · ')}`);
  }

  lines.push('');
  lines.push('| 영역 | 파일 수 | 파일 목록 |');
  lines.push('| --- | --- | --- |');

  for (const [label, files] of sections) {
    const listText =
      files.length > 0
        ? files
            .map((f) => {
              if (f.startsWith('supabase/functions/')) {
                return `\`${path.posix.basename(path.posix.dirname(f))}\``;
              }
              if (f.startsWith('functions/')) {
                return `\`${f.slice('functions/'.length)}\``;
              }
              return `\`${path.posix.basename(f)}\``;
            })
            .join(', ')
        : '-';
    lines.push(`| ${label} | ${files.length} | ${listText} |`);
  }

  lines.push('');
  lines.push('> 이 영역은 `scripts/sync-checklist.mjs`(빌드·Git 훅 연동)에 의해 자동 갱신됩니다.');
  lines.push(INV_END_MARKER);
  return lines.join('\n');
}

function replaceOrAppendMarkerBlock(content, startMarker, endMarker, block) {
  const startIdx = content.indexOf(startMarker);
  const endIdx = content.indexOf(endMarker);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      content.slice(0, startIdx) +
      block +
      content.slice(endIdx + endMarker.length)
    );
  }
  return `${content.trimEnd()}\n\n---\n\n${block}\n`;
}

function updateHomepageMd(data, addedFiles, removedFiles, dryRun) {
  if (!fs.existsSync(HOMEPAGE_MD_PATH)) return false;
  const original = fs.readFileSync(HOMEPAGE_MD_PATH, 'utf8');
  const statusBlock = buildHomepageStatusBlock(data);
  const inventoryBlock = buildInventoryBlock(data, addedFiles, removedFiles);

  let next = replaceOrAppendMarkerBlock(original, START_MARKER, END_MARKER, statusBlock);
  next = replaceOrAppendMarkerBlock(next, INV_START_MARKER, INV_END_MARKER, inventoryBlock);

  if (next === original) return false;
  if (!dryRun) {
    fs.writeFileSync(HOMEPAGE_MD_PATH, next, 'utf8');
  }
  return true;
}

function main() {
  if (!fs.existsSync(CHECKLIST_PATH)) {
    console.error('homepage-checklist.json 파일을 찾을 수 없습니다.');
    process.exit(1);
  }

  const opts = parseArgs(process.argv.slice(2));
  const today = todayIsoDate();
  const originalJson = fs.readFileSync(CHECKLIST_PATH, 'utf8');
  const data = JSON.parse(originalJson);
  const changes = [];

  for (const item of data.items) {
    const prevStatus = item.status;
    let nextStatus = prevStatus;

    // 1. 명시적 CLI/커밋 태그 지정 우선
    if (opts.statusOverrides.has(item.id)) {
      nextStatus = opts.statusOverrides.get(item.id);
    } else if (opts.doneIds.has(item.id)) {
      nextStatus = 'done';
    } else if (typeof CODE_CHECKS[item.id] === 'function' && prevStatus !== 'done') {
      // 2. 코드 마커 기반 자동 완료 탐지 (수동 done 항목은 되돌리지 않음)
      if (CODE_CHECKS[item.id]()) {
        nextStatus = 'done';
      }
    }

    if (nextStatus !== prevStatus) {
      item.status = nextStatus;
      changes.push(`${item.id}: ${prevStatus} -> ${nextStatus}`);
    }

    item.statusLabel = STATUS_LABELS[item.status] || item.status;
    if (item.status === 'done') {
      if (!item.completedAt) {
        item.completedAt = today;
      }
    } else if ('completedAt' in item) {
      delete item.completedAt;
    }
  }

  const nextSummary = buildSummary(data.items);
  const summaryChanged = JSON.stringify(data.summary) !== JSON.stringify(nextSummary);
  data.summary = nextSummary;

  const prevInventory = data.autoInventory || null;
  const nextInventory = scanProjectInventory();
  const prevFiles = flattenInventory(prevInventory);
  const nextFiles = flattenInventory(nextInventory);
  const addedFiles = prevInventory ? [...nextFiles].filter((f) => !prevFiles.has(f)) : [];
  const removedFiles = prevInventory ? [...prevFiles].filter((f) => !nextFiles.has(f)) : [];
  const inventoryChanged = JSON.stringify(prevInventory) !== JSON.stringify(nextInventory);
  data.autoInventory = nextInventory;

  const contentWouldChange = changes.length > 0 || summaryChanged || inventoryChanged;
  if (contentWouldChange || !data.lastSyncedAt) {
    data.lastSyncedAt = today;
    data.updatedAt = today;
  }

  const nextJson = `${JSON.stringify(data, null, 2)}\n`;
  const jsonChanged = nextJson !== originalJson;

  if (jsonChanged && !opts.dryRun) {
    fs.writeFileSync(CHECKLIST_PATH, nextJson, 'utf8');
  }

  const mdChanged = updateHomepageMd(data, addedFiles, removedFiles, opts.dryRun);

  if (changes.length > 0) {
    console.log(`[checklist-sync] 상태 변경: ${changes.join(', ')}`);
  }
  if (addedFiles.length > 0 || removedFiles.length > 0) {
    console.log(
      `[checklist-sync] 파일 변동 감지: +${addedFiles.length} / -${removedFiles.length}`,
    );
  }
  console.log(
    `[checklist-sync] 진행률 ${data.summary.done}/${data.summary.total} (${data.summary.completionRate}%)${
      opts.dryRun ? ' [dry-run]' : ''
    }`,
  );

  if (opts.stage && !opts.dryRun && (jsonChanged || mdChanged)) {
    try {
      execSync('git add homepage-checklist.json homepage.md', {
        cwd: ROOT_DIR,
        stdio: 'ignore',
      });
      console.log('[checklist-sync] 변경된 문서를 Git 스테이지에 자동 반영했습니다.');
    } catch {
      // Git 저장소가 없는 환경에서는 조용히 건너뜀
    }
  }
}

main();
