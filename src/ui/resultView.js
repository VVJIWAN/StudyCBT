import { renderInlineMarkdown } from '../parser.js';
import { formatDuration, navigateTo, startExam } from '../state.js';

const CIRCLED_NUMS = ['①', '②', '③', '④'];
let currentFilter = 'all'; // 'all' | 'wrong'

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function resetResultFilter() {
  currentFilter = 'all';
}

export function renderResultView(container, state) {
  const { examData, lastResult } = state;
  if (!examData || !lastResult) {
    navigateTo('home');
    return;
  }

  const wrongItems = lastResult.items.filter((item) => !item.isCorrect);
  const filteredItems =
    currentFilter === 'wrong' ? wrongItems : lastResult.items;

  const listHtml =
    filteredItems.length === 0
      ? `<div class="empty-state"><p>틀린 문제가 없습니다. 모두 맞혔습니다!</p></div>`
      : filteredItems
          .map((item) => {
            const choicesHtml = item.choices
              .map((choiceText, idx) => {
                const num = idx + 1;
                const isAnswer = item.answer === num;
                const isUserChoice = item.selected === num;
                const classes = ['review-choice'];
                if (isAnswer) classes.push('is-answer');
                else if (isUserChoice && !item.isCorrect) classes.push('is-user-wrong');

                const tags = [];
                if (isAnswer) tags.push('<span class="badge badge-success">정답</span>');
                if (isUserChoice && !isAnswer) tags.push('<span class="badge badge-danger">내 선택</span>');
                if (isUserChoice && isAnswer) tags.push('<span class="badge badge-primary">내 선택</span>');

                return `
                  <li class="${classes.join(' ')}">
                    <span style="font-weight:700;flex:0 0 auto;">${CIRCLED_NUMS[idx] || num}</span>
                    <span style="flex:1;">${renderInlineMarkdown(choiceText)}</span>
                    ${tags.join(' ')}
                  </li>
                `;
              })
              .join('');

            return `
              <article class="review-card ${item.isCorrect ? 'is-correct' : 'is-wrong'}">
                <div class="review-head">
                  <span class="question-number-label">문제 ${item.number}</span>
                  <div style="display:flex;gap:6px;align-items:center;">
                    ${
                      item.selected === null
                        ? `<span class="badge badge-neutral">미응답</span>`
                        : ''
                    }
                    <span class="badge ${item.isCorrect ? 'badge-success' : 'badge-danger'}">
                      ${item.isCorrect ? '정답' : '오답'}
                    </span>
                  </div>
                </div>
                <p class="review-prompt">${renderInlineMarkdown(item.prompt, { preserveNewlines: true })}</p>
                <ul class="review-choices">${choicesHtml}</ul>
                ${
                  item.explanation
                    ? `
                      <div class="explanation-box">
                        <span class="explanation-label">해설</span>
                        <span>${renderInlineMarkdown(item.explanation, { preserveNewlines: true })}</span>
                      </div>
                    `
                    : ''
                }
              </article>
            `;
          })
          .join('');

  container.innerHTML = `
    <header class="brand-header">
      <div>
        <h1 class="brand-title">채점 결과</h1>
        <p class="brand-subtitle">${escapeText(examData.meta.title)}${
          lastResult.mode === 'wrong' ? ' · 오답 재풀이' : ''
        }</p>
      </div>
      <button id="btn-result-home" type="button" class="btn">← 홈으로</button>
    </header>

    <section class="card">
      ${
        lastResult.autoSubmitted
          ? `<div class="alert alert-warning" style="margin-top:0;margin-bottom:14px;">제한 시간이 종료되어 자동으로 제출되었습니다.</div>`
          : ''
      }
      <div class="result-hero">
        <div>
          <div class="score-block">
            <span class="score-value" style="color:${
              lastResult.passed ? 'var(--success)' : 'var(--danger)'
            };">${lastResult.score}</span>
            <span class="score-unit">점 / 100점</span>
          </div>
          <div class="stats-row">
            <span class="stat-chip">정답 <strong>${lastResult.correctCount}</strong> / ${lastResult.totalCount}</span>
            <span class="stat-chip">오답 <strong>${wrongItems.length}</strong>개</span>
            <span class="stat-chip">합격 기준 <strong>${lastResult.passScore}점</strong></span>
            <span class="stat-chip">소요 시간 <strong>${formatDuration(lastResult.elapsedSeconds)}</strong></span>
            ${
              lastResult.mode === 'wrong'
                ? `<span class="stat-chip" style="color:var(--success);">오답 해소 <strong>${lastResult.resolvedCount}</strong>개</span>`
                : ''
            }
          </div>
        </div>
        <span class="badge ${lastResult.passed ? 'badge-success' : 'badge-danger'}" style="font-size:1.05rem;padding:8px 16px;">
          ${lastResult.passed ? '합격' : '불합격'}
        </span>
      </div>

      <div class="result-actions">
        <button
          id="btn-retry-wrong"
          type="button"
          class="btn btn-danger-outline"
          ${wrongItems.length === 0 ? 'disabled' : ''}
        >
          틀린 문제만 다시 풀기 (${wrongItems.length})
        </button>
        <button id="btn-retry-all" type="button" class="btn btn-primary">
          전체 다시 풀기
        </button>
        <button id="btn-go-wrong-note" type="button" class="btn">
          오답노트 보기
        </button>
      </div>
    </section>

    <section class="card">
      <div class="toolbar-row">
        <div class="filter-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected="${currentFilter === 'all' ? 'true' : 'false'}"
            class="filter-tab ${currentFilter === 'all' ? 'is-active' : ''}"
            data-filter="all"
          >
            전체 보기 (${lastResult.totalCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected="${currentFilter === 'wrong' ? 'true' : 'false'}"
            class="filter-tab ${currentFilter === 'wrong' ? 'is-active' : ''}"
            data-filter="wrong"
          >
            오답만 보기 (${wrongItems.length})
          </button>
        </div>
      </div>

      <div class="review-list">
        ${listHtml}
      </div>
    </section>
  `;

  container.querySelector('#btn-result-home')?.addEventListener('click', () => {
    navigateTo('home');
  });

  container.querySelector('#btn-retry-wrong')?.addEventListener('click', () => {
    if (wrongItems.length === 0) return;
    startExam({
      mode: 'wrong',
      questionNumbers: wrongItems.map((i) => i.number),
      useTimer: false,
    });
  });

  container.querySelector('#btn-retry-all')?.addEventListener('click', () => {
    startExam({ mode: 'full' });
  });

  container.querySelector('#btn-go-wrong-note')?.addEventListener('click', () => {
    navigateTo('wrongNote');
  });

  container.querySelectorAll('[data-filter]').forEach((tab) => {
    tab.addEventListener('click', () => {
      currentFilter = tab.dataset.filter === 'wrong' ? 'wrong' : 'all';
      renderResultView(container, state);
    });
  });
}
