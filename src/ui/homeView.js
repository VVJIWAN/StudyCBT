import { parseExamMarkdown } from '../parser.js';
import {
  cacheExamMarkdown,
  deleteExamHistory,
  exportStoreJson,
  getCachedMarkdown,
  getExamRecord,
  importStoreJson,
  listExamRecords,
} from '../storage.js';
import {
  getState,
  navigateTo,
  setLoadedExam,
  startExam,
  updateSettings,
} from '../state.js';

const SAMPLE_URL = './samples/sample.md';

const AI_PROMPT_TEMPLATE = `아래 자료 또는 주제를 바탕으로 StudyCBT 웹앱에 바로 업로드할 수 있는 4지선다 객관식 문제집을 Markdown(.md)으로 만들어줘.

[출력 규칙]
1. 파일 맨 위에 YAML frontmatter를 작성해줘:
---
title: "과목명 / 모의고사 제목"
passScore: 60
timeLimit: 30
---
2. 각 문항은 "**1. 질문 내용**" 형식으로 번호를 1부터 중복 없이 매겨줘. (마침표 뒤 공백 필수)
3. 선지는 반드시 ① ② ③ ④ 4개로 작성해줘. (줄바꿈 또는 한 줄 나열)
4. 문항 목록이 끝난 뒤 아래 형식의 정답·해설 표를 붙여줘:
---

### 정답 및 해설

| 번호 | 정답 | 해설 |
| :---: | :---: | :--- |
| 1 | ② | 핵심 해설 내용 |

5. 주의사항:
- 정답표 해설 안에 파이프(|) 문자가 필요하면 <code>&#124;&#124;</code> 또는 \\| 로 이스케이프해줘.
- 코드·명령어는 백틱(\`...\`)이나 코드 블록으로 감싸줘.
- 설명 인사말 없이 완성된 Markdown 코드 블록 하나만 출력해줘.
- 문항 수: 20문항 (원하는 수로 변경)

[참고 자료 또는 원하는 주제]
- 자료가 있을 때: PDF를 첨부하거나 요약 노트를 붙여넣으세요.
- 자료가 없을 때: "주제: 리눅스마스터 2급 1차, 난이도: 보통, 20문항"처럼 적으세요.`;

let loadErrorMessage = '';
let backupNotice = null;
let loadRequestSeq = 0;

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ko-KR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function loadMarkdownText(markdownText, sourceLabel, { cache = true } = {}) {
  loadErrorMessage = '';
  const fallbackTitle = sourceLabel.replace(/\.md$/i, '') || '모의고사';
  const parsed = parseExamMarkdown(markdownText, fallbackTitle);

  if (cache && parsed.questions.length > 0) {
    cacheExamMarkdown(
      parsed.meta.id,
      parsed.meta.title,
      markdownText,
      parsed.questions.length
    );
  }

  setLoadedExam(parsed, markdownText, sourceLabel);
}

async function loadDefaultSample(rerender) {
  const reqId = ++loadRequestSeq;
  loadErrorMessage = '';
  try {
    const response = await fetch(SAMPLE_URL);
    if (!response.ok) {
      throw new Error(`샘플 파일을 불러오지 못했습니다 (HTTP ${response.status}).`);
    }
    const text = await response.text();
    if (reqId !== loadRequestSeq || getState().view !== 'home') return;
    loadMarkdownText(text, 'sample.md');
  } catch (err) {
    if (reqId !== loadRequestSeq || getState().view !== 'home') return;
    loadErrorMessage =
      err?.message ||
      '샘플 파일을 불러오지 못했습니다. 로컬 HTTP 서버(python3 -m http.server)로 실행했는지 확인해 주세요.';
    if (rerender) rerender();
  }
}

function readUploadedFile(file, rerender) {
  if (!file) return;
  const reqId = ++loadRequestSeq;
  loadErrorMessage = '';

  const reader = new FileReader();
  reader.onload = () => {
    if (reqId !== loadRequestSeq || getState().view !== 'home') return;
    const content = typeof reader.result === 'string' ? reader.result : '';
    loadMarkdownText(content, file.name);
  };
  reader.onerror = () => {
    if (reqId !== loadRequestSeq || getState().view !== 'home') return;
    loadErrorMessage = '파일을 읽는 중 오류가 발생했습니다.';
    if (rerender) rerender();
  };
  reader.readAsText(file, 'utf-8');
}

export function renderHomeView(container, state) {
  const { examData, sourceLabel, settings } = state;
  const currentRecord = examData ? getExamRecord(examData.meta.id) : null;
  const currentWrongCount = currentRecord?.wrongNumbers?.length ?? 0;
  const records = listExamRecords();

  const headerHtml = `
    <header class="brand-header">
      <div>
        <h1 class="brand-title">StudyCBT</h1>
        <p class="brand-subtitle">범용 Markdown 기반 CBT 모의고사 · 오답노트 (로컬 전용)</p>
      </div>
      <span class="badge badge-neutral">localStorage 자동 저장</span>
    </header>
  `;

  const uploadCardHtml = `
    <section class="card">
      <h2 class="card-title">1. 문제 파일 불러오기</h2>
      <div id="dropzone" class="dropzone">
        <p class="dropzone-title">Markdown (.md) 시험지를 드래그 앤 드롭하세요</p>
        <p class="dropzone-hint">정답표 분리형(표) 및 인라인(<code>정답:</code>/<code>해설:</code>) 형식을 자동 인식합니다.</p>
        <div class="dropzone-actions">
          <label class="btn btn-primary" for="md-file-input">파일 선택 (.md)</label>
          <input id="md-file-input" class="sr-only" type="file" accept=".md,.markdown,.txt">
          <button id="btn-load-sample" type="button" class="btn">
            기본 샘플 불러오기
          </button>
        </div>
      </div>
      ${
        loadErrorMessage
          ? `<div class="alert alert-danger" role="alert">${escapeAttr(loadErrorMessage)}</div>`
          : ''
      }
      <details class="prompt-helper">
        <summary>ChatGPT·Gemini·Claude로 문제집 만들기 (입력 양식)</summary>
        <div class="prompt-helper-body">
          <div class="toolbar-row" style="margin-bottom:8px;">
            <span class="prompt-helper-desc">아래 양식을 복사해 쓰는 AI 채팅창에 자료(PDF·노트)를 첨부하거나 원하는 주제를 적어 붙여넣고, 받은 내용을 <code>.md</code> 파일로 저장해 올리면 됩니다.</span>
            <button id="btn-copy-prompt" type="button" class="btn btn-sm btn-primary">프롬프트 복사</button>
          </div>
          <pre id="ai-prompt-text" class="prompt-box">${escapeAttr(AI_PROMPT_TEMPLATE)}</pre>
        </div>
      </details>
    </section>
  `;

  let loadedCardHtml = '';
  if (examData) {
    const validCount = examData.questions.length;
    const warningsHtml =
      examData.warnings.length > 0
        ? `
          <div class="alert alert-warning" role="alert">
            <strong>파싱 안내 (${examData.warnings.length}건)</strong>
            <ul>
              ${examData.warnings
                .slice(0, 8)
                .map((w) => `<li>${escapeAttr(w)}</li>`)
                .join('')}
              ${
                examData.warnings.length > 8
                  ? `<li>외 ${examData.warnings.length - 8}건</li>`
                  : ''
              }
            </ul>
          </div>
        `
        : '';

    loadedCardHtml = `
      <section class="card">
        <div class="loaded-summary">
          <div>
            <h2 class="loaded-title">${escapeAttr(examData.meta.title)}</h2>
            <div class="loaded-meta">
              <span class="badge badge-primary">총 ${validCount}문항</span>
              ${
                sourceLabel
                  ? `<span class="badge badge-neutral">${escapeAttr(sourceLabel)}</span>`
                  : ''
              }
              <span class="badge ${currentWrongCount > 0 ? 'badge-danger' : 'badge-success'}">
                누적 오답 ${currentWrongCount}개
              </span>
            </div>
          </div>
        </div>

        <div class="settings-grid">
          <div class="field">
            <label for="opt-use-timer">제한 시간 타이머</label>
            <div class="field-inline">
              <input id="opt-use-timer" type="checkbox" ${settings.useTimer ? 'checked' : ''}>
              <span>사용</span>
              <input
                id="opt-time-limit"
                type="number"
                aria-label="제한 시간(분)"
                min="1"
                max="300"
                value="${escapeAttr(settings.timeLimitMinutes)}"
                ${settings.useTimer ? '' : 'disabled'}
              >
              <span>분</span>
            </div>
          </div>

          <div class="field">
            <label for="opt-pass-score">합격 기준 점수</label>
            <div class="field-inline">
              <input
                id="opt-pass-score"
                type="number"
                min="0"
                max="100"
                value="${escapeAttr(settings.passScore)}"
              >
              <span>점 이상</span>
            </div>
          </div>

          <div class="field">
            <label for="opt-shuffle">출제 순서</label>
            <div class="field-inline">
              <input id="opt-shuffle" type="checkbox" ${settings.shuffle ? 'checked' : ''}>
              <span>문항 순서 무작위 섞기</span>
            </div>
          </div>
        </div>

        <div class="home-cta-row">
          <button
            id="btn-start-exam"
            type="button"
            class="btn btn-primary btn-lg"
            ${validCount === 0 ? 'disabled' : ''}
          >
            시험 시작 (${validCount}문항)
          </button>
          <button
            id="btn-open-wrong-note"
            type="button"
            class="btn btn-lg"
            ${currentWrongCount === 0 ? 'disabled' : ''}
          >
            오답노트 보기 (${currentWrongCount})
          </button>
          ${
            currentWrongCount > 0
              ? `
                <button id="btn-retry-wrong-home" type="button" class="btn btn-danger-outline btn-lg">
                  틀린 문제만 다시 풀기
                </button>
              `
              : ''
          }
        </div>
        ${warningsHtml}
      </section>
    `;
  }

  const historyItemsHtml =
    records.length === 0
      ? `<p style="margin:0;color:var(--text-muted);font-size:0.9rem;">아직 저장된 응시 기록이 없습니다. 샘플이나 Markdown 파일을 불러와 시험을 시작해 보세요.</p>`
      : `
        <div class="history-list">
          ${records
            .map((rec) => {
              const latest = rec.attempts?.[0] ?? null;
              const wrongCount = rec.wrongNumbers?.length ?? 0;
              const hasCache = Boolean(rec.cachedMarkdown);
              return `
                <div class="history-item">
                  <div class="history-info">
                    <p class="history-title">${escapeAttr(rec.title)}</p>
                    <div class="history-sub">
                      <span>총 ${rec.totalQuestions || '?'}문항</span>
                      <span>·</span>
                      <span>응시 ${rec.attempts?.length ?? 0}회</span>
                      ${
                        latest
                          ? `
                            <span>·</span>
                            <span class="badge ${latest.passed ? 'badge-success' : 'badge-danger'}">
                              최근 ${latest.score}점 (${latest.passed ? '합격' : '불합격'})
                            </span>
                            <span>${escapeAttr(formatDate(latest.date))}</span>
                          `
                          : ''
                      }
                      <span>·</span>
                      <span class="badge ${wrongCount > 0 ? 'badge-warning' : 'badge-success'}">
                        오답 ${wrongCount}개
                      </span>
                    </div>
                  </div>
                  <div class="history-actions">
                    ${
                      hasCache
                        ? `<button type="button" class="btn btn-sm" data-action="load-cached" data-exam-id="${escapeAttr(rec.id)}">불러오기</button>`
                        : ''
                    }
                    ${
                      hasCache && wrongCount > 0
                        ? `<button type="button" class="btn btn-sm btn-danger-outline" data-action="open-cached-wrong" data-exam-id="${escapeAttr(rec.id)}">오답노트</button>`
                        : ''
                    }
                    <button type="button" class="btn btn-sm btn-ghost" data-action="delete-history" data-exam-id="${escapeAttr(rec.id)}">삭제</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  const historyCardHtml = `
    <section class="card">
      <div class="toolbar-row" style="margin-bottom:12px;">
        <h2 class="card-title" style="margin:0;">저장된 응시 기록 · 오답노트</h2>
        <div class="toolbar-group">
          <button
            id="btn-export-backup"
            type="button"
            class="btn btn-sm"
            ${records.length === 0 ? 'disabled' : ''}
          >
            백업 (.json)
          </button>
          <label class="btn btn-sm" for="backup-file-input">복원 (.json)</label>
          <input id="backup-file-input" class="sr-only" type="file" accept=".json,application/json">
        </div>
      </div>
      ${
        backupNotice
          ? `<div class="alert ${
              backupNotice.type === 'danger' ? 'alert-danger' : 'alert-info'
            }" role="status" style="margin-top:0;margin-bottom:12px;">${escapeAttr(
              backupNotice.text
            )}</div>`
          : ''
      }
      ${historyItemsHtml}
    </section>
  `;

  container.innerHTML = `${headerHtml}${uploadCardHtml}${loadedCardHtml}${historyCardHtml}`;

  // Events
  const fileInput = container.querySelector('#md-file-input');
  const dropzone = container.querySelector('#dropzone');
  const sampleBtn = container.querySelector('#btn-load-sample');
  const rerender = () => renderHomeView(container, state);

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) readUploadedFile(file, rerender);
    fileInput.value = '';
  });

  sampleBtn?.addEventListener('click', () => loadDefaultSample(rerender));

  const copyPromptBtn = container.querySelector('#btn-copy-prompt');
  copyPromptBtn?.addEventListener('click', async () => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(AI_PROMPT_TEMPLATE);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const temp = document.createElement('textarea');
      temp.value = AI_PROMPT_TEMPLATE;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      temp.remove();
    }

    copyPromptBtn.textContent = copied ? '복사됨!' : '복사 실패 (직접 선택)';
    window.setTimeout(() => {
      if (copyPromptBtn.isConnected) {
        copyPromptBtn.textContent = '프롬프트 복사';
      }
    }, 1800);
  });

  if (dropzone) {
    ['dragenter', 'dragover'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evtName) => {
      dropzone.addEventListener(evtName, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) readUploadedFile(file, rerender);
    });
  }

  const useTimerInput = container.querySelector('#opt-use-timer');
  const timeLimitInput = container.querySelector('#opt-time-limit');
  const passScoreInput = container.querySelector('#opt-pass-score');
  const shuffleInput = container.querySelector('#opt-shuffle');

  useTimerInput?.addEventListener('change', () => {
    const checked = Boolean(useTimerInput.checked);
    updateSettings({ useTimer: checked });
    if (timeLimitInput) timeLimitInput.disabled = !checked;
  });

  timeLimitInput?.addEventListener('change', () => {
    const value = Math.max(1, Math.min(300, Number(timeLimitInput.value) || 30));
    timeLimitInput.value = String(value);
    updateSettings({ timeLimitMinutes: value });
  });

  passScoreInput?.addEventListener('change', () => {
    const trimmed = passScoreInput.value.trim();
    const raw = trimmed === '' ? NaN : Number(trimmed);
    const value = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 60;
    passScoreInput.value = String(value);
    updateSettings({ passScore: value });
  });

  shuffleInput?.addEventListener('change', () => {
    updateSettings({ shuffle: Boolean(shuffleInput.checked) });
  });

  container.querySelector('#btn-start-exam')?.addEventListener('click', () => {
    startExam({ mode: 'full' });
  });

  container.querySelector('#btn-open-wrong-note')?.addEventListener('click', () => {
    navigateTo('wrongNote');
  });

  container.querySelector('#btn-retry-wrong-home')?.addEventListener('click', () => {
    const rec = examData ? getExamRecord(examData.meta.id) : null;
    if (rec && rec.wrongNumbers.length > 0) {
      startExam({
        mode: 'wrong',
        questionNumbers: rec.wrongNumbers,
        useTimer: false,
      });
    }
  });

  container.querySelector('#btn-export-backup')?.addEventListener('click', () => {
    const jsonText = exportStoreJson();
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `studycbt-backup-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    backupNotice = { type: 'info', text: `백업 파일(${link.download})을 다운로드했습니다.` };
    rerender();
  });

  const backupFileInput = container.querySelector('#backup-file-input');
  backupFileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    backupFileInput.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      if (getState().view !== 'home') return;
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = importStoreJson(content);
      if (result.ok) {
        backupNotice = {
          type: 'info',
          text: `백업에서 과목 ${result.count}개의 기록을 복원(병합)했습니다.`,
        };
      } else {
        backupNotice = { type: 'danger', text: result.error };
      }
      rerender();
    };
    reader.onerror = () => {
      if (getState().view !== 'home') return;
      backupNotice = { type: 'danger', text: '백업 파일을 읽는 중 오류가 발생했습니다.' };
      rerender();
    };
    reader.readAsText(file, 'utf-8');
  });

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      const examId = btn.dataset.examId;
      if (!examId) return;

      if (action === 'load-cached') {
        const md = getCachedMarkdown(examId);
        const rec = getExamRecord(examId);
        if (md) {
          loadMarkdownText(md, rec?.title || '저장된 시험', { cache: false });
        }
      } else if (action === 'open-cached-wrong') {
        const md = getCachedMarkdown(examId);
        const rec = getExamRecord(examId);
        if (md) {
          loadErrorMessage = '';
          const parsed = parseExamMarkdown(md, rec?.title || '저장된 시험');
          setLoadedExam(parsed, md, rec?.title || '저장된 시험');
          navigateTo('wrongNote');
        }
      } else if (action === 'delete-history') {
        const ok = window.confirm('이 과목의 응시 기록과 오답노트를 모두 삭제할까요?');
        if (ok) {
          deleteExamHistory(examId);
          rerender();
        }
      }
    });
  });
}
