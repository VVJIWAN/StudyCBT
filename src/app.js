import { getState, goToQuestion, selectAnswer, subscribe } from './state.js';
import { renderHomeView } from './ui/homeView.js';
import { renderExamView, updateExamTimerDisplay } from './ui/examView.js';
import { renderResultView, resetResultFilter } from './ui/resultView.js';
import { renderWrongNoteView } from './ui/wrongNoteView.js';

const appEl = document.getElementById('app');
let previousView = null;

function render(state, reason = 'change') {
  if (!appEl) return;

  if (reason === 'timer' && state.view === 'exam') {
    updateExamTimerDisplay(appEl, state.session);
    return;
  }

  if (state.view === 'result' && previousView !== 'result') {
    resetResultFilter();
  }
  previousView = state.view;

  switch (state.view) {
    case 'exam':
      renderExamView(appEl, state);
      break;
    case 'result':
      renderResultView(appEl, state);
      break;
    case 'wrongNote':
      renderWrongNoteView(appEl, state);
      break;
    case 'home':
    default:
      renderHomeView(appEl, state);
      break;
  }
}

function handleGlobalKeydown(e) {
  const state = getState();
  if (state.view !== 'exam' || !state.session) return;

  const target = e.target;
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable)
  ) {
    return;
  }

  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const { session } = state;
  const currentQ = session.questions[session.currentIndex];
  if (!currentQ) return;

  if (['1', '2', '3', '4'].includes(e.key)) {
    const num = Number(e.key);
    if (num <= currentQ.choices.length) {
      e.preventDefault();
      selectAnswer(currentQ.number, num);
    }
    return;
  }

  if (e.key === 'ArrowLeft' && session.currentIndex > 0) {
    e.preventDefault();
    goToQuestion(session.currentIndex - 1);
    return;
  }

  if (e.key === 'ArrowRight' && session.currentIndex < session.questions.length - 1) {
    e.preventDefault();
    goToQuestion(session.currentIndex + 1);
  }
}

subscribe(render);
window.addEventListener('keydown', handleGlobalKeydown);
render(getState(), 'init');
