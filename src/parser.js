const CIRCLED_MAP = {
  '①': 1,
  '②': 2,
  '③': 3,
  '④': 4,
};

const LETTER_MAP = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeSafeEntities(text) {
  return String(text)
    .replace(/&#124;/g, '|')
    .replace(/&#x7c;/gi, '|')
    .replace(/&#40;/g, '(')
    .replace(/&#41;/g, ')');
}

/**
 * Safely renders a small subset of inline Markdown (`code`, `**bold**`, and
 * safe `<code>...</code>` tags such as `<code>&#124;&#124;</code>` from
 * Markdown tables) with HTML escaping against XSS.
 */
export function renderInlineMarkdown(text, options = {}) {
  const { preserveNewlines = false } = options;
  if (text == null) return '';

  const tokens = [];
  const tokenPrefix = '\uE000CBTTK';
  const tokenSuffix = '\uE001';
  const pushCodeToken = (rawInner) => {
    const decoded = decodeSafeEntities(rawInner);
    const id = tokens.length;
    tokens.push(`<code>${escapeHtml(decoded)}</code>`);
    return `${tokenPrefix}${id}${tokenSuffix}`;
  };

  let working = String(text);

  // 1. Tokenize backtick code spans first so ** and literal <code> tags inside backticks stay literal.
  working = working.replace(/`([^`\n]+)`/g, (_, inner) => pushCodeToken(inner));

  // 2. Tokenize explicit <code>...</code> tags outside backticks (safe inner escaping only).
  working = working.replace(/<code>([\s\S]*?)<\/code>/gi, (_, inner) => pushCodeToken(inner));

  // 3. Decode safe pipe/paren numeric entities used inside Markdown tables, then escape all HTML.
  working = decodeSafeEntities(working);
  working = escapeHtml(working);

  // 4. Convert **bold** (avoid empty matches).
  working = working.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');

  // 5. Optional line breaks for multi-line prompts.
  if (preserveNewlines) {
    working = working.replace(/\n/g, '<br>');
  }

  // 6. Restore safe code tokens.
  const tokenRegex = new RegExp(`${tokenPrefix}(\\d+)${tokenSuffix}`, 'g');
  working = working.replace(tokenRegex, (_, idx) => tokens[Number(idx)] ?? '');

  return working;
}

/**
 * Normalizes an answer token like "**④**", "④", "4", "4번", "D", "(D)" -> 1..4 | null
 */
export function normalizeAnswer(raw) {
  if (raw == null) return null;
  let cleaned = String(raw)
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/[\[\]()]/g, '')
    .trim()
    .replace(/번\.?$/g, '')
    .trim();

  if (!cleaned) return null;

  // Exact single circled digit
  if (CIRCLED_MAP[cleaned]) return CIRCLED_MAP[cleaned];

  // Circled digit at the start takes priority over references in parentheses
  const leadingCircled = cleaned.match(/^([①②③④])/);
  if (leadingCircled) return CIRCLED_MAP[leadingCircled[1]];

  // Circled digit anywhere in a short token
  for (const [symbol, num] of Object.entries(CIRCLED_MAP)) {
    if (cleaned.includes(symbol)) return num;
  }

  // Numeric 1..4
  const numMatch = cleaned.match(/^([1-4])$/);
  if (numMatch) return Number(numMatch[1]);

  // Letter A..D (case-insensitive)
  const letterMatch = cleaned.toUpperCase().match(/^([A-D])$/);
  if (letterMatch) return LETTER_MAP[letterMatch[1]];

  return null;
}

function hashString(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function parseFrontmatter(normalizedText) {
  const match = normalizedText.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) {
    return {
      frontmatter: {},
      body: normalizedText,
    };
  }

  const rawBlock = match[1];
  const body = normalizedText.slice(match[0].length);
  const frontmatter = {};

  for (const line of rawBlock.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const sepIdx = trimmed.indexOf(':');
    if (sepIdx === -1) continue;

    const key = trimmed.slice(0, sepIdx).trim();
    let val = trimmed.slice(sepIdx + 1).trim();

    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }

    frontmatter[key] = val;
  }

  return { frontmatter, body };
}

function splitMarkdownTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorRow(line) {
  const cells = splitMarkdownTableRow(line);
  if (cells.length === 0) return false;
  return cells.every((cell) => /^:?-{1,}:?$/.test(cell.trim()));
}

function getFenceLinesMask(lines) {
  const mask = new Array(lines.length).fill(false);
  let activeChar = null;
  let activeLen = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!activeChar) {
      const openMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (openMatch) {
        const marker = openMatch[1];
        const rest = openMatch[2];
        // Ignore single-line fenced snippets like ```echo```
        if (marker[0] === '`' && rest.includes(marker)) {
          mask[i] = true;
          continue;
        }
        activeChar = marker[0];
        activeLen = marker.length;
        mask[i] = true;
      }
    } else {
      mask[i] = true;
      const closeMatch = line.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === activeChar &&
        closeMatch[1].length >= activeLen
      ) {
        activeChar = null;
        activeLen = 0;
      }
    }
  }

  return mask;
}

function extractAnswerTables(lines, fenceMask) {
  const answerMap = new Map();
  const duplicateAnswerNumbers = new Set();
  const tableLineMask = new Array(lines.length).fill(false);

  let i = 0;
  while (i < lines.length) {
    if (fenceMask[i] || !lines[i].trim().startsWith('|')) {
      i += 1;
      continue;
    }

    const start = i;
    while (i < lines.length && !fenceMask[i] && lines[i].trim().startsWith('|')) {
      i += 1;
    }
    const end = i; // exclusive

    if (end - start < 3) continue;
    const headerCells = splitMarkdownTableRow(lines[start]).map((c) =>
      c.replace(/\*\*/g, '').trim().toLowerCase()
    );
    if (!isTableSeparatorRow(lines[start + 1])) continue;

    const numCol = headerCells.findIndex((h) =>
      /^(번호|문항|문항번호|no\.?|#|number)$/.test(h)
    );
    const ansCol = headerCells.findIndex((h) => /^(정답|답|answer|ans)$/.test(h));
    const expCol = headerCells.findIndex((h) =>
      /(해설|설명|풀이|explanation|note|remark)/.test(h)
    );

    if (numCol === -1 || ansCol === -1) continue;

    for (let k = start; k < end; k += 1) {
      tableLineMask[k] = true;
    }

    for (let r = start + 2; r < end; r += 1) {
      const rowCells = splitMarkdownTableRow(lines[r]);
      const rawNum = (rowCells[numCol] ?? '').replace(/\*\*/g, '').replace(/번$/g, '').trim();
      const numMatch = rawNum.match(/(\d+)/);
      if (!numMatch) continue;

      const qNumber = Number(numMatch[1]);
      const ans = normalizeAnswer(rowCells[ansCol]);
      const explanation = expCol !== -1 ? (rowCells[expCol] ?? '').trim() : '';

      if (qNumber > 0) {
        if (answerMap.has(qNumber)) {
          duplicateAnswerNumbers.add(qNumber);
        } else {
          answerMap.set(qNumber, {
            answer: ans,
            explanation,
          });
        }
      }
    }
  }

  return { answerMap, duplicateAnswerNumbers, tableLineMask };
}

function matchQuestionCandidate(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Style 2: **1.** 질문 내용 (check before Style 1 so inner ** doesn't confuse regex)
  let match = trimmed.match(/^\*\*(\d+)\.\*\*\s+(.+)$/);
  if (match) {
    return {
      number: Number(match[1]),
      text: match[2].trim(),
      strong: true,
    };
  }

  // Style 1: **1. 질문 내용** (require whitespace after period so **1.3** is ignored)
  match = trimmed.match(/^\*\*(\d+)\.\s+(.+)\*\*\s*$/);
  if (match) {
    const inner = match[2].trim();
    const fixedText = inner.includes('**') ? `**${inner}**` : inner;
    return {
      number: Number(match[1]),
      text: fixedText,
      strong: true,
    };
  }

  // Style 3: ### 1. 질문 내용 / ### 문제 1. 질문 내용 (require whitespace after period to avoid ### 1.3)
  match = trimmed.match(/^#{2,4}\s*(?:문제\s*)?(\d+)\.\s+(.+)$/);
  if (match) {
    return {
      number: Number(match[1]),
      text: match[2].replace(/\*\*/g, '').trim(),
      strong: true,
    };
  }

  // Style 4: 1. 질문 내용 (plain numbered item)
  match = trimmed.match(/^(\d+)\.\s+(.+)$/);
  if (match) {
    return {
      number: Number(match[1]),
      text: match[2].trim(),
      strong: false,
    };
  }

  return null;
}

function isBoundaryLine(line) {
  const trimmed = line.trim();
  if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) return true;
  if (/^#{1,4}\s+/.test(trimmed)) return true;
  return false;
}

function extractInlineAnswerAndExplanation(rawLines, blockFenceMask) {
  let inlineAnswer = null;
  let inlineExplanation = '';
  const bodyLines = [];
  const bodyFenceMask = [];
  let inExplanation = false;

  const ansRegex =
    /^(?:[-*>]\s*)?(?:\*\*)?(?:정답|Answer)(?:\s*[:：]\s*\*\*|\*\*\s*[:：]\s*|\s*[:：]\s*)(.+)$/i;
  const expRegex =
    /^(?:[-*>]\s*)?(?:\*\*)?(?:해설|Explanation)(?:\s*[:：]\s*\*\*|\*\*\s*[:：]\s*|\s*[:：]\s*)(.*)$/i;

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const line = rawLines[idx];
    const inFence = Boolean(blockFenceMask?.[idx]);
    const trimmed = line.trim();

    if (!inFence) {
      const ansMatch = trimmed.match(ansRegex);
      if (ansMatch) {
        inlineAnswer = normalizeAnswer(ansMatch[1]);
        inExplanation = false;
        continue;
      }

      const expMatch = trimmed.match(expRegex);
      if (expMatch) {
        inlineExplanation = expMatch[1].trim();
        inExplanation = true;
        continue;
      }

      if (inExplanation) {
        if (trimmed === '') {
          inExplanation = false;
        } else {
          inlineExplanation = inlineExplanation ? `${inlineExplanation}\n${trimmed}` : trimmed;
        }
        continue;
      }
    }

    bodyLines.push(line);
    bodyFenceMask.push(inFence);
  }

  return {
    bodyLines,
    bodyFenceMask,
    inlineAnswer,
    inlineExplanation: inlineExplanation.trim(),
  };
}

function extractChoicesByRegex(text, regex, parseLabel, searchOffset = 0) {
  const matches = [];
  regex.lastIndex = searchOffset;

  let m;
  while ((m = regex.exec(text)) !== null) {
    if (m.index < searchOffset) continue;
    const fullMatch = m[0];
    const leadingLen = m[1] ? m[1].length : 0;
    const markerStart = m.index + leadingLen;
    const contentStart = m.index + fullMatch.length;
    const label = parseLabel(m[2]);
    if (label != null) {
      matches.push({
        label,
        markerStart,
        contentStart,
      });
    }
  }

  // Evaluate every candidate starting at label 1 and prefer the longest sequence,
  // breaking ties in favor of the latest start (avoids false hits like "Class A." inside prompt).
  let bestSequence = null;
  for (let startIdx = 0; startIdx < matches.length; startIdx += 1) {
    if (matches[startIdx].label !== 1) continue;
    const sequence = [matches[startIdx]];
    for (let i = startIdx + 1; i < matches.length; i += 1) {
      const expected = sequence[sequence.length - 1].label + 1;
      if (matches[i].label === expected) {
        sequence.push(matches[i]);
      }
    }
    if (
      sequence.length >= 2 &&
      (!bestSequence || sequence.length >= bestSequence.length)
    ) {
      bestSequence = sequence;
    }
  }

  if (!bestSequence) return null;

  const extraPrompt = text.slice(0, bestSequence[0].markerStart).trim();
  const choices = bestSequence.map((item, idx) => {
    const end =
      idx + 1 < bestSequence.length ? bestSequence[idx + 1].markerStart : text.length;
    return text.slice(item.contentStart, end).trim().replace(/\s{2,}/g, ' ');
  });

  return { extraPrompt, choices };
}

function parseChoices(bodyLines, bodyFenceMask = []) {
  const joinedLines = bodyLines.map((l) => l.trimEnd());
  const joined = joinedLines.join('\n').trim();
  if (!joined) return { extraPrompt: '', choices: [] };

  // Start searching for choice markers AFTER the last fenced code line inside the prompt.
  let lastFenceIdx = -1;
  for (let i = 0; i < bodyFenceMask.length; i += 1) {
    if (bodyFenceMask[i]) lastFenceIdx = i;
  }

  let searchOffset = 0;
  if (lastFenceIdx >= 0) {
    const prefix = joinedLines.slice(0, lastFenceIdx + 1).join('\n');
    const trimmedLeading = joinedLines.join('\n').length - joinedLines.join('\n').trimStart().length;
    searchOffset = Math.max(0, prefix.length + 1 - trimmedLeading);
  }

  // 1) Circled ① ② ③ ④ (inline or multiline)
  const circledResult = extractChoicesByRegex(
    joined,
    /()([①②③④])\s*/g,
    (sym) => CIRCLED_MAP[sym] ?? null,
    searchOffset
  );
  if (circledResult) return circledResult;

  // 2) Numeric parenthesis 1) 2) 3) 4)
  const numParenResult = extractChoicesByRegex(
    joined,
    /(^|[\n\t ]{1,})([1-4])\)\s+/g,
    (d) => Number(d),
    searchOffset
  );
  if (numParenResult) return numParenResult;

  // 3) Letter dot or parenthesis A. B. C. D. / A) B) C) D)
  const letterResult = extractChoicesByRegex(
    joined,
    /(^|[\n\t ]{1,})([A-D])[.)]\s+/g,
    (ch) => LETTER_MAP[ch] ?? null,
    searchOffset
  );
  if (letterResult) return letterResult;

  return { extraPrompt: joined, choices: [] };
}

function extractDocumentTitle(lines, fenceMask) {
  for (let i = 0; i < lines.length; i += 1) {
    if (fenceMask[i]) continue;
    const match = lines[i].match(/^#\s+(.+)$/);
    if (match) return match[1].trim();
  }
  return null;
}

/**
 * Parses a universal CBT Markdown exam string.
 * Supports:
 * - Optional YAML frontmatter (`title`, `passScore`, `timeLimit`)
 * - Question headers (`**1. ...**`, `**1.** ...`, `### 1. ...`, `1. ...`)
 * - Choices (`①~④`, `1)~4)`, `A.~D.` / `A)~D)`) on single or multiple lines
 * - Method A: Separate answer/explanation Markdown table (`| 번호 | 정답 | 해설 |`)
 * - Method B: Inline `정답:` / `해설:` (or `Answer:` / `Explanation:`)
 */
export function parseExamMarkdown(markdownText, fallbackTitle = '모의고사') {
  const normalized = String(markdownText ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const { frontmatter, body } = parseFrontmatter(normalized);
  const lines = body.split('\n');
  const fenceMask = getFenceLinesMask(lines);
  const { answerMap, duplicateAnswerNumbers, tableLineMask } = extractAnswerTables(
    lines,
    fenceMask
  );

  const docTitle = extractDocumentTitle(lines, fenceMask);
  const title = frontmatter.title?.trim() || docTitle || fallbackTitle || '모의고사';

  let passScore = 60;
  if (frontmatter.passScore !== undefined && frontmatter.passScore !== '') {
    const parsedPass = Number(frontmatter.passScore);
    if (Number.isFinite(parsedPass) && parsedPass >= 0 && parsedPass <= 100) {
      passScore = parsedPass;
    }
  }

  let timeLimit = null;
  if (frontmatter.timeLimit !== undefined && frontmatter.timeLimit !== '') {
    const parsedTime = Number(frontmatter.timeLimit);
    if (Number.isFinite(parsedTime) && parsedTime > 0) {
      timeLimit = Math.max(1, Math.round(parsedTime));
    }
  }

  const questions = [];
  const warnings = [];
  const seenNumbers = new Set();

  for (const dupNum of duplicateAnswerNumbers) {
    warnings.push(`정답표에 ${dupNum}번 항목이 중복되어 첫 번째 정답표 값을 사용했습니다.`);
  }

  let i = 0;
  while (i < lines.length) {
    if (fenceMask[i] || tableLineMask[i]) {
      i += 1;
      continue;
    }

    const candidate = matchQuestionCandidate(lines[i]);
    if (!candidate) {
      i += 1;
      continue;
    }

    const blockLines = [];
    const blockFenceMask = [];
    let j = i + 1;
    while (j < lines.length) {
      if (tableLineMask[j]) break;
      if (!fenceMask[j]) {
        if (isBoundaryLine(lines[j])) break;
        const nextCandidate = matchQuestionCandidate(lines[j]);
        if (nextCandidate && (!candidate.strong || nextCandidate.strong)) {
          break;
        }
      }
      blockLines.push(lines[j]);
      blockFenceMask.push(fenceMask[j]);
      j += 1;
    }

    const { bodyLines, bodyFenceMask, inlineAnswer, inlineExplanation } =
      extractInlineAnswerAndExplanation(blockLines, blockFenceMask);
    const { extraPrompt, choices } = parseChoices(bodyLines, bodyFenceMask);

    // Filter out ordinary theory numbered lists that have fewer than 2 choices.
    if (choices.length >= 2) {
      const tableEntry = answerMap.get(candidate.number);
      const answer = inlineAnswer ?? tableEntry?.answer ?? null;
      const explanation = inlineExplanation || tableEntry?.explanation || '';
      const prompt = extraPrompt ? `${candidate.text}\n${extraPrompt}` : candidate.text;

      if (seenNumbers.has(candidate.number)) {
        warnings.push(`${candidate.number}번 문항 번호가 중복되었습니다.`);
      }
      seenNumbers.add(candidate.number);

      if (choices.length !== 4) {
        warnings.push(`${candidate.number}번 문항의 선지가 ${choices.length}개입니다 (4개 권장).`);
      }
      if (answer == null) {
        warnings.push(`${candidate.number}번 문항의 정답을 찾지 못했습니다.`);
      } else if (answer > choices.length) {
        warnings.push(`${candidate.number}번 문항의 정답(${answer})이 선지 수(${choices.length})를 초과합니다.`);
      }

      questions.push({
        number: candidate.number,
        prompt,
        choices,
        answer,
        explanation,
      });
    }

    i = j;
  }

  if (questions.length === 0) {
    warnings.push('파싱된 객관식 문항이 없습니다. 문항 번호와 4지선다 형식을 확인해 주세요.');
  }

  const promptDigest = questions.map((q) => `${q.number}:${q.prompt}`).join('\n');
  const id = `cbt_${hashString(`${title}|${questions.length}|${promptDigest}`)}`;

  return {
    meta: {
      id,
      title,
      passScore,
      timeLimit,
    },
    questions,
    warnings,
  };
}
