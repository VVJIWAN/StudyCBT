import { renderInlineMarkdown } from '../parser.js';
import {
  formatDuration,
  goToQuestion,
  navigateTo,
  selectAnswer,
  submitExam,
  toggleFlag,
} from '../state.js';

const CIRCLED_NUMS = ['①', '②', '③', '④'];

function escapeText(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function updateExamTimerDisplay(container, session) {
  if (!session || !session.useTimer) return;
  const el = container.querySelector('#exam-timer-pill');
  if (!el) return;
  el.textContent = `남은 시간 ${formatDuration(session.remainingSeconds)}`;
  el.classList.toggle('is-urgent', session.remainingSeconds <= 60);
}

export function renderExamView(container, state) {
  const { examData, session } = state;
  if (!examData || !session) {
    navigateTo('home');
    return;
  }

  const total = session.questions.length;
  const currentIdx = session.currentIndex;
  const currentQ = session.questions[currentIdx];
  const answeredCount = session.questions.filter(
    (q) => session.answers[q.number] !== undefined
  ).length;
  const unansweredCount = total - answeredCount;
  const selectedChoice = session.answers[currentQ.number] ?? null;
  const isFlagged = session.flagged.has(currentQ.number);

  const timerHtml = session.useTimer
    ? `<span id="exam-timer-pill" class="timer-pill ${
        session.remainingSeconds <= 60 ? 'is-urgent' : ''
      }">남은 시간 ${formatDuration(session.remainingSeconds)}</span>`
    : `<span class="badge badge-neutral">타이머 없음</span>`;

  const choicesHtml = currentQ.choices
    .map((choiceText, idx) => {
      const choiceNum = idx + 1;
      const isSelected = selectedChoice === choiceNum;
      return `
        <button
          type="button"
          class="choice-btn ${isSelected ? 'is-selected' : ''}"
          data-choice="${choiceNum}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
        >
          <span class="choice-marker">${CIRCLED_NUMS[idx] || choiceNum}</span>
          <span class="choice-text">${renderInlineMarkdown(choiceText)}</span>
        </button>
      `;
    })
    .join('');

  const navCellsHtml = session.questions
    .map((q, idx) => {
      const classes = ['nav-cell'];
      if (idx === currentIdx) classes.push('is-current');
      else if (session.answers[q.number] !== undefined) classes.push('is-answered');
      if (session.flagged.has(q.number)) classes.push('is-flagged');
      return `
        <button
          type="button"
          class="${classes.join(' ')}"
          data-nav-index="${idx}"
          ${idx === currentIdx ? 'aria-current="step"' : ''}
          title="${q.number}번 문항으로 이동"
        >
          ${q.number}
        </button>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="exam-topbar">
      <div class="exam-topbar-left">
        <button id="btn-exam-home" type="button" class="btn btn-sm btn-ghost">← 홈</button>
        <h2 class="exam-title-compact" title="${escapeText(examData.meta.title)}">
          ${escapeText(examData.meta.title)}
        </h2>
        ${
          session.mode === 'wrong'
            ? `<span class="badge badge-danger">오답 재풀이</span>`
            : ''
        }
      </div>
      <div class="exam-topbar-right">
        <span class="badge badge-primary">진행 ${answeredCount} / ${total}</span>
        ${timerHtml}
      </div>
    </div>

    <div class="exam-layout">
      <section class="card question-card">
        <div class="question-meta-row">
          <span class="question-number-label">
            문제 ${currentQ.number}
            <span style="font-weight:500;color:var(--text-muted);font-size:0.86rem;">
              (${currentIdx + 1} / ${total})
            </span>
          </span>
          <button
            id="btn-toggle-flag"
            type="button"
            class="btn btn-sm ${isFlagged ? 'badge-warning' : ''}"
            aria-pressed="${isFlagged ? 'true' : 'false'}"
          >
            ${isFlagged ? '★ 검토 표시됨' : '☆ 검토 표시'}
          </button>
        </div>

        <p class="question-prompt">${renderInlineMarkdown(currentQ.prompt, { preserveNewlines: true })}</p>

        <div class="choices-list">
          ${choicesHtml}
        </div>

        <div class="question-footer">
          <button
            id="btn-prev-q"
            type="button"
            class="btn"
            ${currentIdx === 0 ? 'disabled' : ''}
          >
            ← 이전
          </button>
          <div style="display:flex;gap:8px;">
            ${
              currentIdx < total - 1
                ? `<button id="btn-next-q" type="button" class="btn btn-primary">다음 →</button>`
                : `<button id="btn-submit-inline" type="button" class="btn btn-success">시험 제출</button>`
            }
          </div>
        </div>
        <p class="shortcut-hint">단축키: 숫자 <code>1</code>~<code>4</code> 답안 선택 · <code>←</code>/<code>→</code> 문항 이동</p>
      </section>

      <aside class="card navigator-card">
        <h3 class="card-title" style="font-size:0.95rem;">문항 이동</h3>
        <div class="navigator-grid">
          ${navCellsHtml}
        </div>
        <div class="nav-legend">
          <span><span class="legend-dot" style="background:var(--primary);"></span>현재</span>
          <span><span class="legend-dot" style="background:var(--primary-soft);border:1px solid #93c5fd;"></span>응답</span>
          <span><span class="legend-dot" style="background:#fff;border:1px solid var(--border);"></span>미응답</span>
          <span><span class="legend-dot" style="background:#f59e0b;"></span>검토</span>
        </div>
        <button id="btn-submit-exam" type="button" class="btn btn-success" style="width:100%;">
          시험 제출 (${answeredCount}/${total})
        </button>
      </aside>
    </div>
  `;

  const handleSubmit = () => {
    if (unansweredCount > 0) {
      const ok = window.confirm(
        `아직 풀지 않은 문항이 ${unansweredCount}개 있습니다. 이대로 제출할까요?`
      );
      if (!ok) return;
    }
    submitExam({ autoSubmitted: false });
  };

  container.querySelector('#btn-exam-home')?.addEventListener('click', () => {
    const ok = window.confirm('진행 중인 시험이 저장되지 않습니다. 홈으로 돌아갈까요?');
    if (ok) navigateTo('home');
  });

  container.querySelector('#btn-toggle-flag')?.addEventListener('click', () => {
    toggleFlag(currentQ.number);
  });

  container.querySelectorAll('[data-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const choiceNum = Number(btn.dataset.choice);
      selectAnswer(currentQ.number, choiceNum);
    });
  });

  container.querySelectorAll('[data-nav-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      goToQuestion(Number(btn.dataset.navIndex));
    });
  });

  container.querySelector('#btn-prev-q')?.addEventListener('click', () => {
    goToQuestion(currentIdx - 1);
  });
  container.querySelector('#btn-next-q')?.addEventListener('click', () => {
    goToQuestion(currentIdx + 1);
  });
  container.querySelector('#btn-submit-inline')?.addEventListener('click', handleSubmit);
  container.querySelector('#btn-submit-exam')?.addEventListener('click', handleSubmit);
}
