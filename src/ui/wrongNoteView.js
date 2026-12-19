import { renderInlineMarkdown } from '../parser.js';
import {
  clearWrongNote,
  getExamRecord,
  removeWrongQuestion,
} from '../storage.js';
import { navigateTo, startExam } from '../state.js';

const CIRCLED_NUMS = ['①', '②', '③', '④'];
let showAnswers = true;

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderWrongNoteView(container, state) {
  const { examData } = state;
  if (!examData) {
    navigateTo('home');
    return;
  }

  const record = getExamRecord(examData.meta.id);
  const wrongSet = new Set(record?.wrongNumbers ?? []);
  const wrongQuestions = examData.questions.filter((q) => wrongSet.has(q.number));

  const bodyHtml =
    wrongQuestions.length === 0
      ? `
        <div class="empty-state">
          <p>저장된 오답이 없습니다! 모든 오답을 해소했거나 아직 틀린 문제가 없습니다.</p>
          <button id="btn-empty-start" type="button" class="btn btn-primary">전체 시험 풀기</button>
        </div>
      `
      : `
        <div class="review-list">
          ${wrongQuestions
            .map((q) => {
              const choicesHtml = q.choices
                .map((choiceText, idx) => {
                  const num = idx + 1;
                  const isAnswer = showAnswers && q.answer === num;
                  return `
                    <li class="review-choice ${isAnswer ? 'is-answer' : ''}">
                      <span style="font-weight:700;flex:0 0 auto;">${CIRCLED_NUMS[idx] || num}</span>
                      <span style="flex:1;">${renderInlineMarkdown(choiceText)}</span>
                      ${isAnswer ? '<span class="badge badge-success">정답</span>' : ''}
                    </li>
                  `;
                })
                .join('');

              return `
                <article class="review-card is-wrong">
                  <div class="review-head">
                    <span class="question-number-label">문제 ${q.number}</span>
                    <button
                      type="button"
                      class="btn btn-sm"
                      data-remove-number="${q.number}"
                    >
                      오답 해소(제거)
                    </button>
                  </div>
                  <p class="review-prompt">${renderInlineMarkdown(q.prompt, { preserveNewlines: true })}</p>
                  <ul class="review-choices">${choicesHtml}</ul>
                  ${
                    showAnswers && q.explanation
                      ? `
                        <div class="explanation-box">
                          <span class="explanation-label">해설</span>
                          <span>${renderInlineMarkdown(q.explanation, { preserveNewlines: true })}</span>
                        </div>
                      `
                      : ''
                  }
                </article>
              `;
            })
            .join('')}
        </div>
      `;

  container.innerHTML = `
    <header class="brand-header">
      <div>
        <h1 class="brand-title">오답노트</h1>
        <p class="brand-subtitle">${escapeText(examData.meta.title)} · 누적 오답 ${wrongQuestions.length}개</p>
      </div>
      <button id="btn-wrong-home" type="button" class="btn">← 홈으로</button>
    </header>

    <section class="card">
      <div class="toolbar-row">
        <div class="toolbar-group">
          <button
            id="btn-start-wrong-quiz"
            type="button"
            class="btn btn-primary"
            ${wrongQuestions.length === 0 ? 'disabled' : ''}
          >
            오답만 다시 풀기 (${wrongQuestions.length})
          </button>
          <button id="btn-toggle-answers" type="button" class="btn">
            ${showAnswers ? '정답/해설 숨기기' : '정답/해설 보기'}
          </button>
        </div>
        <button
          id="btn-clear-wrong"
          type="button"
          class="btn btn-danger-outline btn-sm"
          ${wrongQuestions.length === 0 ? 'disabled' : ''}
        >
          오답노트 초기화
        </button>
      </div>
      ${bodyHtml}
    </section>
  `;

  container.querySelector('#btn-wrong-home')?.addEventListener('click', () => {
    navigateTo('home');
  });

  container.querySelector('#btn-empty-start')?.addEventListener('click', () => {
    startExam({ mode: 'full' });
  });

  container.querySelector('#btn-start-wrong-quiz')?.addEventListener('click', () => {
    if (wrongQuestions.length === 0) return;
    startExam({
      mode: 'wrong',
      questionNumbers: wrongQuestions.map((q) => q.number),
      useTimer: false,
    });
  });

  container.querySelector('#btn-toggle-answers')?.addEventListener('click', () => {
    showAnswers = !showAnswers;
    renderWrongNoteView(container, state);
  });

  container.querySelector('#btn-clear-wrong')?.addEventListener('click', () => {
    const ok = window.confirm('이 시험의 오답노트를 모두 비울까요?');
    if (!ok) return;
    clearWrongNote(examData.meta.id);
    renderWrongNoteView(container, state);
  });

  container.querySelectorAll('[data-remove-number]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const num = Number(btn.dataset.removeNumber);
      removeWrongQuestion(examData.meta.id, num);
      renderWrongNoteView(container, state);
    });
  });
}
