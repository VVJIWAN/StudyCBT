import { saveExamAttempt } from './storage.js';

const listeners = new Set();
let timerIntervalId = null;

const state = {
  view: 'home', // 'home' | 'exam' | 'result' | 'wrongNote'
  examData: null,
  rawMarkdown: '',
  sourceLabel: '',
  settings: {
    useTimer: false,
    timeLimitMinutes: 30,
    passScore: 60,
    shuffle: false,
  },
  session: null,
  lastResult: null,
};

function emit(reason = 'change') {
  for (const listener of listeners) {
    listener(state, reason);
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState() {
  return state;
}

export function stopTimer() {
  if (timerIntervalId !== null) {
    window.clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
}

function startTimer() {
  stopTimer();
  if (!state.session || !state.session.useTimer) return;

  timerIntervalId = window.setInterval(() => {
    if (!state.session || state.view !== 'exam') {
      stopTimer();
      return;
    }
    const elapsed = Math.floor((Date.now() - state.session.startedAt) / 1000);
    const remaining = Math.max(0, state.session.durationSeconds - elapsed);
    state.session.remainingSeconds = remaining;

    if (remaining <= 0) {
      stopTimer();
      submitExam({ autoSubmitted: true });
      return;
    }
    emit('timer');
  }, 1000);
}

export function setLoadedExam(examData, rawMarkdown, sourceLabel = '') {
  state.examData = examData;
  state.rawMarkdown = rawMarkdown;
  state.sourceLabel = sourceLabel;
  state.settings.passScore = examData?.meta?.passScore ?? 60;
  if (examData?.meta?.timeLimit) {
    state.settings.useTimer = true;
    state.settings.timeLimitMinutes = examData.meta.timeLimit;
  } else {
    state.settings.useTimer = false;
    state.settings.timeLimitMinutes = Math.max(10, Math.round((examData?.questions?.length ?? 30)));
  }
  emit();
}

export function updateSettings(partial) {
  state.settings = {
    ...state.settings,
    ...partial,
  };
}

export function navigateTo(view) {
  if (view !== 'exam') {
    stopTimer();
  }
  state.view = view;
  emit();
}

function shuffleArray(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function startExam(options = {}) {
  if (!state.examData || state.examData.questions.length === 0) return false;

  const mode = options.mode === 'wrong' ? 'wrong' : 'full';
  let questionPool = [...state.examData.questions];

  if (Array.isArray(options.questionNumbers)) {
    const allowed = new Set(options.questionNumbers);
    questionPool = questionPool.filter((q) => allowed.has(q.number));
  }

  if (questionPool.length === 0) return false;

  const shouldShuffle = options.shuffle ?? state.settings.shuffle;
  if (shouldShuffle) {
    questionPool = shuffleArray(questionPool);
  }

  const useTimer = options.useTimer ?? state.settings.useTimer;
  const minutes = Math.max(1, Number(options.timeLimitMinutes ?? state.settings.timeLimitMinutes) || 30);
  const rawPassScore = Number(options.passScore ?? state.settings.passScore);
  const passScore = Math.min(
    100,
    Math.max(0, Number.isFinite(rawPassScore) ? rawPassScore : 60)
  );
  const durationSeconds = useTimer ? Math.round(minutes * 60) : 0;

  state.session = {
    mode,
    questions: questionPool,
    answers: {},
    flagged: new Set(),
    currentIndex: 0,
    startedAt: Date.now(),
    useTimer,
    durationSeconds,
    remainingSeconds: durationSeconds,
    passScore,
  };
  state.lastResult = null;
  state.view = 'exam';

  emit();
  startTimer();
  return true;
}

export function selectAnswer(questionNumber, choiceIndex) {
  if (!state.session) return;
  state.session.answers[questionNumber] = choiceIndex;
  emit();
}

export function toggleFlag(questionNumber) {
  if (!state.session) return;
  if (state.session.flagged.has(questionNumber)) {
    state.session.flagged.delete(questionNumber);
  } else {
    state.session.flagged.add(questionNumber);
  }
  emit();
}

export function goToQuestion(index) {
  if (!state.session) return;
  const maxIdx = state.session.questions.length - 1;
  state.session.currentIndex = Math.max(0, Math.min(maxIdx, index));
  emit();
}

export function gradeSession(session, autoSubmitted = false) {
  const totalCount = session.questions.length;
  const elapsedSeconds = Math.max(0, Math.round((Date.now() - session.startedAt) / 1000));

  let correctCount = 0;
  const items = session.questions.map((q) => {
    const selected = session.answers[q.number] ?? null;
    const isCorrect = q.answer != null && selected === q.answer;
    if (isCorrect) correctCount += 1;

    return {
      number: q.number,
      prompt: q.prompt,
      choices: q.choices,
      selected,
      answer: q.answer,
      isCorrect,
      explanation: q.explanation || '',
    };
  });

  const score = totalCount === 0 ? 0 : Math.round((correctCount / totalCount) * 100);
  const passed = score >= session.passScore;

  return {
    mode: session.mode,
    score,
    correctCount,
    totalCount,
    passed,
    passScore: session.passScore,
    elapsedSeconds,
    autoSubmitted,
    items,
    wrongNumbers: items.filter((item) => !item.isCorrect).map((item) => item.number),
  };
}

export function submitExam({ autoSubmitted = false } = {}) {
  if (!state.session || !state.examData) return null;

  stopTimer();
  const result = gradeSession(state.session, autoSubmitted);
  const { resolvedCount } = saveExamAttempt(state.examData, result);

  state.lastResult = {
    ...result,
    resolvedCount,
  };
  state.session = null;
  state.view = 'result';
  emit();
  return state.lastResult;
}

export function formatDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
