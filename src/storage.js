const STORAGE_KEY = 'studycbt_v1';
const MAX_CACHED_MARKDOWN_BYTES = 500 * 1024;
const MAX_ATTEMPTS_PER_EXAM = 20;

function createEmptyStore() {
  return {
    version: 1,
    exams: {},
  };
}

function getSafeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadStore() {
  const storage = getSafeStorage();
  if (!storage) return createEmptyStore();

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyStore();
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.exams ||
      typeof parsed.exams !== 'object' ||
      Array.isArray(parsed.exams)
    ) {
      return createEmptyStore();
    }
    return {
      version: 1,
      exams: parsed.exams || {},
    };
  } catch {
    return createEmptyStore();
  }
}

function saveStore(store) {
  const storage = getSafeStorage();
  if (!storage) return false;

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

function ensureExamEntry(store, examId, meta = {}) {
  if (!store.exams[examId]) {
    store.exams[examId] = {
      id: examId,
      title: meta.title || '모의고사',
      totalQuestions: meta.totalQuestions ?? 0,
      wrongNumbers: [],
      attempts: [],
      cachedMarkdown: null,
      updatedAt: new Date().toISOString(),
    };
  } else {
    if (meta.title) store.exams[examId].title = meta.title;
    if (typeof meta.totalQuestions === 'number' && meta.totalQuestions > 0) {
      store.exams[examId].totalQuestions = meta.totalQuestions;
    }
    if (!Array.isArray(store.exams[examId].wrongNumbers)) {
      store.exams[examId].wrongNumbers = [];
    }
    if (!Array.isArray(store.exams[examId].attempts)) {
      store.exams[examId].attempts = [];
    }
  }
  return store.exams[examId];
}

export function getExamRecord(examId) {
  if (!examId) return null;
  const store = loadStore();
  return store.exams[examId] ?? null;
}

export function listExamRecords() {
  const store = loadStore();
  return Object.values(store.exams).sort((a, b) => {
    const timeA = Date.parse(a.updatedAt || 0) || 0;
    const timeB = Date.parse(b.updatedAt || 0) || 0;
    return timeB - timeA;
  });
}

export function saveExamAttempt(examData, attemptResult) {
  const store = loadStore();
  const examId = examData.meta.id;
  const entry = ensureExamEntry(store, examId, {
    title: examData.meta.title,
    totalQuestions: examData.questions.length,
  });

  const wrongSet = new Set(entry.wrongNumbers);
  let resolvedCount = 0;

  if (attemptResult.mode === 'wrong') {
    for (const item of attemptResult.items) {
      if (item.answer == null) continue;
      if (item.isCorrect) {
        if (wrongSet.delete(item.number)) {
          resolvedCount += 1;
        }
      } else {
        wrongSet.add(item.number);
      }
    }
  } else {
    for (const item of attemptResult.items) {
      if (item.answer == null) continue;
      if (!item.isCorrect) {
        wrongSet.add(item.number);
      }
    }
  }

  entry.wrongNumbers = Array.from(wrongSet).sort((a, b) => a - b);

  const attemptSummary = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: new Date().toISOString(),
    mode: attemptResult.mode,
    score: attemptResult.score,
    correctCount: attemptResult.correctCount,
    totalCount: attemptResult.totalCount,
    passed: attemptResult.passed,
    passScore: attemptResult.passScore,
    elapsedSeconds: attemptResult.elapsedSeconds,
    resolvedCount,
  };

  entry.attempts.unshift(attemptSummary);
  if (entry.attempts.length > MAX_ATTEMPTS_PER_EXAM) {
    entry.attempts = entry.attempts.slice(0, MAX_ATTEMPTS_PER_EXAM);
  }
  entry.updatedAt = attemptSummary.date;

  const saved = saveStore(store);
  return {
    saved,
    entry,
    resolvedCount,
  };
}

export function removeWrongQuestion(examId, qNumber) {
  const store = loadStore();
  const entry = store.exams[examId];
  if (!entry) return;

  entry.wrongNumbers = (entry.wrongNumbers || []).filter((n) => n !== qNumber);
  entry.updatedAt = new Date().toISOString();
  saveStore(store);
}

export function clearWrongNote(examId) {
  const store = loadStore();
  const entry = store.exams[examId];
  if (!entry) return;

  entry.wrongNumbers = [];
  entry.updatedAt = new Date().toISOString();
  saveStore(store);
}

export function deleteExamHistory(examId) {
  const store = loadStore();
  if (!store.exams[examId]) return;

  delete store.exams[examId];
  saveStore(store);
}

export function cacheExamMarkdown(examId, title, markdown, totalQuestions = 0) {
  if (!examId || typeof markdown !== 'string') return false;
  // Approximate UTF-16 storage size in localStorage
  if (markdown.length * 2 > MAX_CACHED_MARKDOWN_BYTES) return false;

  const store = loadStore();
  const entry = ensureExamEntry(store, examId, { title, totalQuestions });
  entry.cachedMarkdown = markdown;
  entry.updatedAt = new Date().toISOString();
  return saveStore(store);
}

export function getCachedMarkdown(examId) {
  const entry = getExamRecord(examId);
  return entry?.cachedMarkdown ?? null;
}

const VALID_EXAM_ID_RE = /^cbt_[0-9a-f]{8}$/;

function parseTimestamp(isoString) {
  const ts = Date.parse(isoString || '');
  return Number.isFinite(ts) ? ts : 0;
}

function sanitizeAttempt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  const dateTs = parseTimestamp(raw.date);
  if (!id || dateTs === 0) return null;

  const totalCount = Number.isFinite(Number(raw.totalCount))
    ? Math.max(0, Math.round(Number(raw.totalCount)))
    : 0;
  const correctCount = Number.isFinite(Number(raw.correctCount))
    ? Math.max(0, Math.round(Number(raw.correctCount)))
    : 0;
  const score = Number.isFinite(Number(raw.score))
    ? Math.max(0, Math.min(100, Math.round(Number(raw.score))))
    : 0;
  const passScore = Number.isFinite(Number(raw.passScore))
    ? Math.max(0, Math.min(100, Number(raw.passScore)))
    : 60;
  const elapsedSeconds = Number.isFinite(Number(raw.elapsedSeconds))
    ? Math.max(0, Math.round(Number(raw.elapsedSeconds)))
    : 0;
  const resolvedCount = Number.isFinite(Number(raw.resolvedCount))
    ? Math.max(0, Math.round(Number(raw.resolvedCount)))
    : 0;

  return {
    id,
    date: new Date(dateTs).toISOString(),
    mode: raw.mode === 'wrong' ? 'wrong' : 'full',
    score,
    correctCount,
    totalCount,
    passed: Boolean(raw.passed),
    passScore,
    elapsedSeconds,
    resolvedCount,
  };
}

function sanitizeExamEntry(examId, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const title =
    typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : '모의고사';
  const totalQuestions = Number.isFinite(Number(raw.totalQuestions))
    ? Math.max(0, Math.round(Number(raw.totalQuestions)))
    : 0;

  const wrongSet = new Set();
  if (Array.isArray(raw.wrongNumbers)) {
    for (const n of raw.wrongNumbers) {
      if (typeof n === 'number' && Number.isInteger(n) && n > 0) {
        wrongSet.add(n);
      }
    }
  }

  const attemptsById = new Map();
  if (Array.isArray(raw.attempts)) {
    for (const item of raw.attempts) {
      const clean = sanitizeAttempt(item);
      if (clean && !attemptsById.has(clean.id)) {
        attemptsById.set(clean.id, clean);
      }
    }
  }
  const attempts = Array.from(attemptsById.values())
    .sort((a, b) => parseTimestamp(b.date) - parseTimestamp(a.date))
    .slice(0, MAX_ATTEMPTS_PER_EXAM);

  const cachedMarkdown =
    typeof raw.cachedMarkdown === 'string' &&
    raw.cachedMarkdown.length * 2 <= MAX_CACHED_MARKDOWN_BYTES
      ? raw.cachedMarkdown
      : null;

  const updatedTs = parseTimestamp(raw.updatedAt);
  const fallbackTs = attempts[0] ? parseTimestamp(attempts[0].date) : Date.now();

  return {
    id: examId,
    title,
    totalQuestions,
    wrongNumbers: Array.from(wrongSet).sort((a, b) => a - b),
    attempts,
    cachedMarkdown,
    updatedAt: new Date(updatedTs || fallbackTs).toISOString(),
  };
}

export function exportStoreJson() {
  const store = loadStore();
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      exams: store.exams,
    },
    null,
    2
  );
}

export function importStoreJson(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText ?? ''));
  } catch {
    return { ok: false, error: '올바른 JSON 파일이 아닙니다.' };
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.exams ||
    typeof parsed.exams !== 'object' ||
    Array.isArray(parsed.exams)
  ) {
    return { ok: false, error: 'StudyCBT 백업 형식이 아닙니다.' };
  }

  const store = loadStore();
  let importedCount = 0;

  for (const [examId, rawEntry] of Object.entries(parsed.exams)) {
    if (!VALID_EXAM_ID_RE.test(examId)) continue;
    const incoming = sanitizeExamEntry(examId, rawEntry);
    if (!incoming) continue;

    const existing = store.exams[examId];
    if (!existing) {
      store.exams[examId] = incoming;
      importedCount += 1;
      continue;
    }

    const attemptMap = new Map();
    for (const a of existing.attempts || []) {
      const clean = sanitizeAttempt(a);
      if (clean && !attemptMap.has(clean.id)) attemptMap.set(clean.id, clean);
    }
    for (const a of incoming.attempts) {
      if (!attemptMap.has(a.id)) attemptMap.set(a.id, a);
    }
    const mergedAttempts = Array.from(attemptMap.values())
      .sort((a, b) => parseTimestamp(b.date) - parseTimestamp(a.date))
      .slice(0, MAX_ATTEMPTS_PER_EXAM);

    const existingIsNewer =
      parseTimestamp(existing.updatedAt) > parseTimestamp(incoming.updatedAt);

    store.exams[examId] = {
      id: examId,
      title: existingIsNewer ? existing.title || incoming.title : incoming.title,
      totalQuestions: Math.max(existing.totalQuestions || 0, incoming.totalQuestions || 0),
      wrongNumbers: existingIsNewer ? existing.wrongNumbers || [] : incoming.wrongNumbers,
      attempts: mergedAttempts,
      cachedMarkdown: existingIsNewer
        ? existing.cachedMarkdown ?? incoming.cachedMarkdown
        : incoming.cachedMarkdown ?? existing.cachedMarkdown,
      updatedAt: existingIsNewer ? existing.updatedAt : incoming.updatedAt,
    };
    importedCount += 1;
  }

  if (importedCount === 0) {
    return { ok: false, error: '가져올 수 있는 유효한 기록이 없습니다.' };
  }

  const saved = saveStore(store);
  if (!saved) {
    return {
      ok: false,
      error: '브라우저 저장소(localStorage) 한도 초과로 복원하지 못했습니다.',
    };
  }

  return { ok: true, count: importedCount };
}
