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
