import '@fontsource-variable/noto-serif-sc';
import {
  currentQuizVersion, dimensions, figures, getQuestions, questions, scoreQuiz,
  type Answers, type QuizResult, type QuizVersion, type Scope,
} from './quiz';
import { createReportImage, type ReportImageKind } from './report-image';
import './style.css';

type Screen = 'access' | 'home' | 'setup' | 'quiz' | 'report';
type SavedAnswers = { scope: Scope; answers: Answers };
type ResultRecord = SavedAnswers & { version: QuizVersion };
type Draft = SavedAnswers & { index: number };

const DEMO_CODE = 'GT2026';
const showDemoCode = import.meta.env.DEV;
const keys = {
  page: 'guren-tongti:page:v1',
  draft: 'guren-tongti:draft:v1',
  result: 'guren-tongti:result:v1',
};
const scopeLabels: Record<Scope, string> = { all: '全部人物', female: '只看女性人物', male: '只看男性人物' };
const figureCount = (scope: Scope) => figures.filter(figure => scope === 'all' || figure.gender === scope).length;
const options = [
  { id: 'all', detail: `从全部 ${figureCount('all')} 位人物中匹配。` },
  { id: 'female', detail: `从 ${figureCount('female')} 位女性人物中匹配。` },
  { id: 'male', detail: `从 ${figureCount('male')} 位男性人物中匹配。` },
] as const;
const letters = ['A', 'B', 'C', 'D'];
const app = document.querySelector<HTMLDivElement>('#app')!;
const base = import.meta.env.BASE_URL;
const isAdminPage = location.pathname.replace(/\/$/, '').endsWith('/admin');

let isUnlocked = false;
let draft = readDraft();
let lastResult = readResult();
let scope: Scope = draft?.scope ?? 'all';
let report = lastResult ? scoreQuiz(lastResult.answers, lastResult.scope, lastResult.version) : null;
let screen: Screen = 'access';
let autoNext: number | undefined;
let sessionCheckPending = false;

function load(area: 'local' | 'session', key: string): unknown {
  try {
    const value = (area === 'local' ? localStorage : sessionStorage).getItem(key);
    return value === null ? null : JSON.parse(value);
  } catch {
    return null;
  }
}

function save(area: 'local' | 'session', key: string, value: unknown): void {
  try {
    const storage = area === 'local' ? localStorage : sessionStorage;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  } catch {
    // The current session remains usable when storage is unavailable.
  }
}

function readRecord(value: unknown, bank = questions): SavedAnswers | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Partial<SavedAnswers>;
  if (record.scope !== 'all' && record.scope !== 'female' && record.scope !== 'male') return null;
  if (!record.answers || typeof record.answers !== 'object') return null;
  const answers: Answers = {};
  for (const question of bank) {
    const selected = record.answers[question.id];
    if (question.choices.some(choice => choice.id === selected)) answers[question.id] = selected;
  }
  return { scope: record.scope, answers };
}

function readDraft(): Draft | null {
  const stored = load('local', keys.draft);
  const record = readRecord(stored);
  if (!record) return null;
  const index = (stored as { index?: number }).index;
  const firstMissing = questions.findIndex(question => !record.answers[question.id]);
  const lastAllowed = firstMissing < 0 ? questions.length - 1 : firstMissing;
  return {
    ...record,
    index: Number.isInteger(index) ? Math.max(0, Math.min(index!, lastAllowed)) : 0,
  };
}

function readResult(): ResultRecord | null {
  const raw = load('local', keys.result);
  if (!raw || typeof raw !== 'object') return null;
  const version = (raw as { version?: unknown }).version ?? 1;
  if (version !== 1 && version !== 2) return null;
  const bank = getQuestions(version);
  const record = readRecord(raw, bank);
  return record && bank.every(question => record.answers[question.id]) ? { ...record, version } : null;
}

function initialScreen(): Screen {
  if (!isUnlocked) return 'access';
  const previous = load('session', keys.page);
  if (previous === 'quiz' && draft) return 'quiz';
  if (previous === 'report' && report) return 'report';
  if (previous === 'setup') return 'setup';
  return 'home';
}

function setScreen(next: Screen): void {
  window.clearTimeout(autoNext);
  screen = next;
  if (isUnlocked) save('session', keys.page, next);
  render(true);
}

function portraitUrl(path: string): string {
  return base + path.replace(/^\//, '');
}

function header(): string {
  return `
    <header class="site-header">
      <div class="header-inner">
        <button type="button" class="brand" data-action="home" aria-label="古人同题首页">
          <span class="brand-seal" aria-hidden="true">古</span>
          <span class="brand-name">古人同题</span>
        </button>
        <div class="header-actions"><button type="button" class="text-button" data-action="help">玩法说明</button></div>
      </div>
    </header>`;
}

function hero(): string {
  const form = `
    <form class="access-form" id="access-form" novalidate>
      <label for="access-code">输入访问码</label>
      <div class="access-row">
        <input id="access-code" name="code" type="text" placeholder="访问码" maxlength="18"
          autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="access-message" required />
        <button class="primary-button" type="submit">解锁测试</button>
      </div>
      <p id="access-message" class="form-message" role="status"></p>
      ${showDemoCode ? `<p class="demo-hint">本地演示码 <button type="button" class="inline-button" data-action="fill-code" aria-label="填入演示码 ${DEMO_CODE}">${DEMO_CODE}</button></p>` : ''}
    </form>`;
  const actions = `
    <div class="hero-actions">
      <button type="button" class="primary-button" data-action="${draft ? 'resume' : 'setup'}">${draft ? '继续答题' : '开始测试'}</button>
      ${report ? '<button type="button" class="secondary-button" data-action="last-result">查看上次结果</button>' : ''}
    </div>`;
  return `
    <section class="screen hero layout-wide">
      <div class="hero-content">
        <h1 class="hero-title" tabindex="-1">若你生在古代，<br />会是谁？</h1>
        <p class="hero-intro">走进古代的日常情境，从你的选择里找一位处事方式相近的历史人物。</p>
        <p class="hero-meta"><span>${questions.length} 道情境题</span><span>${figures.length} 位候选人物</span></p>
        ${screen === 'access' ? form : actions}
      </div>
      <figure class="hero-art">
        <img src="${base}art/landscape.webp" alt="" width="1536" height="1024" fetchpriority="high" />
      </figure>
    </section>`;
}

function setup(): string {
  return `
    <section class="screen setup layout-reading">
      <h1 class="section-title" tabindex="-1">想和哪些古人比较？</h1>
      <p class="section-intro">你选的是候选人物范围。所有人都会做同一套题。</p>
      <div class="scope-list" role="group" aria-label="候选人物范围">
        ${options.map(option => `
          <button type="button" class="scope-option" data-action="scope" data-value="${option.id}" aria-pressed="${scope === option.id}">
            <strong>${scopeLabels[option.id]}</strong><small>${option.detail}</small>
          </button>`).join('')}
      </div>
      <div class="setup-actions">
        <button type="button" class="text-button" data-action="home">返回首页</button>
        <button type="button" class="primary-button" data-action="begin">进入情境测试</button>
      </div>
    </section>`;
}

function quiz(current: Draft): string {
  const question = questions[current.index];
  const number = current.index + 1;
  const isLast = number === questions.length;
  const answer = current.answers[question.id];
  return `
    <section class="screen quiz layout-reading">
      <div class="quiz-header">
        <div class="question-progress"><span>${question.chapter}</span><span aria-label="第 ${number} 题，共 ${questions.length} 题">${number} / ${questions.length}</span></div>
        <progress class="progress-track" value="${number}" max="${questions.length}" aria-label="答题进度"></progress>
      </div>
      <p class="question-chapter">${question.scenario}</p>
      <h1 class="question-title" tabindex="-1">${question.prompt}</h1>
      <div class="answer-list" role="group" aria-label="选择一个答案">
        ${question.choices.map((choice, index) => `
          <button type="button" class="answer-option" data-action="choose" data-value="${choice.id}" aria-pressed="${answer === choice.id}">
            <span class="option-letter" aria-hidden="true">${letters[index]}</span>
            <span class="option-text">${choice.text}</span>
            <span class="option-mark" aria-hidden="true"></span>
          </button>`).join('')}
      </div>
      <div class="quiz-nav">
        <button type="button" class="text-button" data-action="previous">${number === 1 ? '返回人物范围' : '上一题'}</button>
        <button id="next-question" type="button" class="primary-button" data-action="next" ${answer ? '' : 'disabled'}>${isLast ? '查看我的人物' : '下一题'}</button>
      </div>
      <p class="quiz-hint">${isLast ? '提交前仍可返回改答。' : '选中后自动前进，也可返回改答。'}</p>
    </section>`;
}

function result(resultData: QuizResult): string {
  const { figure, scores, explanations } = resultData;
  return `
    <section class="screen report layout-wide">
      <div class="report-hero">
        <div class="report-intro">
          <h1 class="report-name" tabindex="-1"><span>与你相近的古人</span>${figure.name}</h1>
          <p class="report-identity"><span class="report-dynasty">${figure.dynasty}</span><span>${figure.title}</span></p>
          <ul class="trait-list" aria-label="人物关键词">${figure.traits.map(trait => `<li>${trait}</li>`).join('')}</ul>
          <p class="report-summary">${explanations[0].explanation}</p>
          <div class="report-actions">
            <button type="button" class="primary-button" data-action="share-image">生成分享卡</button>
            <button type="button" class="secondary-button" data-action="full-image">保存完整报告</button>
          </div>
        </div>
        <figure class="report-portrait"><img src="${portraitUrl(figure.portrait)}" alt="${figure.name}的艺术演绎插画" width="880" height="1320" /></figure>
      </div>
      <div class="report-body layout-reading">
        <section class="report-section">
          <h2>这次作答的八维倾向</h2>
          <p class="notice-copy">各维按本套题的可得分范围计算，用于描述这次选择的侧重。</p>
          <ul class="score-list">
            ${dimensions.map(dimension => `
              <li class="score-row" aria-label="${dimension} ${scores[dimension]} 分">
                <span class="score-name">${dimension}</span>
                <span class="score-track" aria-hidden="true"><span class="score-fill" style="--score: ${scores[dimension]}%"></span></span>
                <span class="score-value" aria-hidden="true">${scores[dimension]}</span>
              </li>`).join('')}
          </ul>
        </section>
        <section class="report-section">
          <h2>你的三个选择</h2>
          <div class="evidence-list">
            ${explanations.map(item => `
              <article class="evidence-item">
                <h3 class="evidence-topic">${item.scenario}</h3>
                <p class="evidence-choice">${item.choice}</p>
                <p>${item.explanation}</p>
              </article>`).join('')}
          </div>
        </section>
        <section class="report-section">
          <h2>${figure.storyTitle}</h2>
          <p class="story-text">${figure.story}</p>
          <a class="story-source" href="${figure.source.url}" target="_blank" rel="noopener noreferrer">读原文 · ${figure.source.label}</a>
        </section>
        <div class="report-tail">
          <p class="notice-copy">人物匹配与肖像均为艺术演绎，结果仅供趣味探索。</p>
          <button type="button" class="text-button" data-action="retest">${draft ? '继续新的测试' : '重新测试'}</button>
        </div>
      </div>
    </section>`;
}

function render(focusHeading = false): void {
  const views = {
    access: hero,
    home: hero,
    setup,
    quiz: () => draft ? quiz(draft) : setup(),
    report: () => report ? result(report) : hero(),
  };
  app.innerHTML = `
    ${header()}
    <main id="main-content">
      <p id="page-message" class="layout-reading form-message" role="status"></p>
      ${views[screen]()}
    </main>
    <footer class="site-footer"><div class="footer-inner"><span>历史人物趣味测试</span><span>草稿和结果保存在当前浏览器</span></div></footer>
    <dialog class="dialog" id="site-dialog" aria-labelledby="dialog-title">
      <form method="dialog" class="dialog-close"><button class="icon-button" value="close" aria-label="关闭"></button></form>
      <div class="dialog-body"></div>
    </dialog>`;
  if (!focusHeading) return;
  window.scrollTo({ top: 0, behavior: 'instant' });
  app.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
}

async function activeSession(): Promise<boolean> {
  const response = await fetch('/api/session', { cache: 'no-store' });
  if (!response.ok) throw new Error('无法检查访问状态');
  return (await response.json()).authenticated === true;
}

function showNotice(text: string): void {
  const notice = app.querySelector('#page-message');
  if (notice) notice.textContent = text;
}

async function withSession(action: () => void): Promise<void> {
  if (sessionCheckPending) return;
  const activeScreen = screen;
  sessionCheckPending = true;
  try {
    const authenticated = await activeSession();
    if (screen !== activeScreen) return;
    if (!authenticated) {
      isUnlocked = false;
      setScreen('access');
      showNotice('访问已失效，请重新输入有效访问码。');
      return;
    }
    showNotice('');
    action();
  } catch {
    if (screen === activeScreen) showNotice('暂时无法验证访问权限，请稍后重试。');
  } finally {
    sessionCheckPending = false;
  }
}

async function checkCode(form: HTMLFormElement): Promise<void> {
  const input = form.querySelector<HTMLInputElement>('#access-code')!;
  const message = form.querySelector<HTMLElement>('#access-message')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  if (button.disabled) return;
  const code = input.value.trim().toUpperCase();
  if (!code) {
    input.setAttribute('aria-invalid', 'true');
    message.textContent = '请输入访问码。';
    input.focus();
    return;
  }
  button.disabled = true;
  input.readOnly = true;
  form.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!form.isConnected) return;
    if (response.ok && (await response.json()).authenticated === true) {
      isUnlocked = true;
      setScreen('home');
      return;
    }
    if ([400, 401, 403, 404].includes(response.status)) {
      input.setAttribute('aria-invalid', 'true');
      message.textContent = '访问码有误或已停用，请检查后重试。';
      input.focus();
    } else if (response.status === 429) {
      message.textContent = '尝试次数过多，请稍后再试。';
    } else {
      message.textContent = '暂时无法验证访问码，请稍后重试。';
    }
  } catch {
    if (form.isConnected) message.textContent = '暂时无法验证访问码，请稍后重试。';
  } finally {
    button.disabled = false;
    input.readOnly = false;
    form.removeAttribute('aria-busy');
  }
}

function updateDraft(next: Draft): void {
  draft = next;
  save('local', keys.draft, next);
}

function selectAnswer(choiceId: string): void {
  if (!draft || screen !== 'quiz') return;
  const index = draft.index;
  const question = questions[index];
  if (!question.choices.some(choice => choice.id === choiceId)) return;
  updateDraft({ ...draft, answers: { ...draft.answers, [question.id]: choiceId } });
  for (const button of app.querySelectorAll<HTMLButtonElement>('.answer-option')) {
    button.setAttribute('aria-pressed', String(button.dataset.value === choiceId));
  }
  app.querySelector<HTMLButtonElement>('#next-question')!.disabled = false;
  window.clearTimeout(autoNext);
  if (index < questions.length - 1) {
    autoNext = window.setTimeout(() => {
      if (screen === 'quiz' && draft?.index === index) nextQuestion();
    }, 280);
  }
}

function nextQuestion(): void {
  if (!draft || screen !== 'quiz' || !draft.answers[questions[draft.index].id]) return;
  if (draft.index < questions.length - 1) {
    updateDraft({ ...draft, index: draft.index + 1 });
    setScreen('quiz');
    return;
  }
  const completed = draft;
  void withSession(() => {
    if (draft === completed) completeQuiz(completed);
  });
}

function completeQuiz(completed: Draft): void {
  const missing = questions.findIndex(question => !completed.answers[question.id]);
  if (missing >= 0) {
    updateDraft({ ...completed, index: missing });
    setScreen('quiz');
    return;
  }
  lastResult = { scope: completed.scope, answers: completed.answers, version: currentQuizVersion };
  report = scoreQuiz(lastResult.answers, lastResult.scope, lastResult.version);
  save('local', keys.result, lastResult);
  draft = null;
  save('local', keys.draft, null);
  setScreen('report');
}

function previousQuestion(): void {
  if (!draft) return;
  if (!draft.index) {
    scope = draft.scope;
    setScreen('setup');
    return;
  }
  updateDraft({ ...draft, index: draft.index - 1 });
  setScreen('quiz');
}

function showHelp(): void {
  const dialog = app.querySelector<HTMLDialogElement>('#site-dialog')!;
  dialog.querySelector('.dialog-body')!.innerHTML = `
    <h2 id="dialog-title">怎么玩</h2>
    <ol class="help-steps">
      <li>选择想匹配的人物范围，再做 ${questions.length} 道古代情境题。</li>
      <li>按自己的直觉选择，也可以返回修改。</li>
      <li>读完报告后，可以保存完整长图或分享卡。</li>
    </ol>
    <p class="preview-note">答题草稿和最近一次报告保存在当前浏览器。</p>`;
  dialog.showModal();
}

async function showImage(kind: ReportImageKind): Promise<void> {
  if (!report) return;
  const { figure, scores, explanations } = report;
  const title = kind === 'share' ? '人物分享卡' : '完整报告';
  const dialog = app.querySelector<HTMLDialogElement>('#site-dialog')!;
  const content = dialog.querySelector<HTMLElement>('.dialog-body')!;
  content.innerHTML = `
    <h2 id="dialog-title">${title}</h2>
    <p class="preview-note" role="status">正在生成图片…</p>`;
  const progress = content.querySelector('[role="status"]')!;
  dialog.showModal();
  try {
    const blob = await createReportImage({
      personName: figure.name,
      dynasty: figure.dynasty,
      title: figure.title,
      portraitUrl: portraitUrl(figure.portrait),
      tags: figure.traits,
      summary: figure.tagline,
      scores: dimensions.map(label => ({ label, value: scores[label] })),
      evidence: explanations,
      storyTitle: figure.storyTitle,
      story: figure.story,
      sourceLabel: figure.source.label,
    }, kind);
    if (!dialog.open || !progress.isConnected) return;
    const filename = `古人同题-${figure.name}-${title}.png`;
    const file = new File([blob], filename, { type: 'image/png' });
    const supportsShare = typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    const objectUrl = URL.createObjectURL(blob);
    content.innerHTML = `
      <h2 id="dialog-title">${title}</h2>
      <div class="download-actions">
        <a class="primary-button" href="${objectUrl}" download="${filename}">下载 PNG</a>
        ${supportsShare ? '<button type="button" class="secondary-button" id="native-share">系统分享</button>' : ''}
      </div>
      <p class="preview-note">可以尝试长按图片保存。若当前 App 无法保存，可用手机浏览器打开交付链接，用原访问码重测后下载。</p>
      <p class="form-message" id="share-message" role="status"></p>
      <img class="image-preview" src="${objectUrl}" alt="${figure.name}的${title}预览" />`;
    content.querySelector('#native-share')?.addEventListener('click', async () => {
      try {
        await navigator.share({ files: [file], title: '古人同题' });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        const message = content.querySelector<HTMLElement>('#share-message');
        if (message) message.textContent = '系统分享未完成，请尝试下载图片。';
      }
    });
    dialog.addEventListener('close', () => URL.revokeObjectURL(objectUrl), { once: true });
  } catch {
    if (!dialog.open || !progress.isConnected) return;
    content.innerHTML = `
      <h2 id="dialog-title">${title}</h2>
      <p class="preview-note" role="status">图片生成失败。关闭此窗口后可以再试一次。</p>`;
  }
}

app.addEventListener('submit', event => {
  if (isAdminPage) return;
  if (!(event.target instanceof HTMLFormElement) || event.target.id !== 'access-form') return;
  event.preventDefault();
  void checkCode(event.target);
});

app.addEventListener('input', event => {
  if (isAdminPage) return;
  if (!(event.target instanceof HTMLInputElement) || event.target.id !== 'access-code') return;
  event.target.removeAttribute('aria-invalid');
  app.querySelector('#access-message')!.textContent = '';
});

app.addEventListener('click', event => {
  if (isAdminPage) return;
  const control = (event.target as Element).closest<HTMLButtonElement>('button[data-action]');
  if (!control) return;
  switch (control.dataset.action) {
    case 'home':
      setScreen(isUnlocked ? 'home' : 'access');
      break;
    case 'fill-code': {
      const input = app.querySelector<HTMLInputElement>('#access-code')!;
      input.value = DEMO_CODE;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      break;
    }
    case 'help':
      showHelp();
      break;
    case 'setup':
      scope = 'all';
      setScreen('setup');
      break;
    case 'retest':
      void withSession(() => {
        if (draft) setScreen('quiz');
        else {
          scope = 'all';
          setScreen('setup');
        }
      });
      break;
    case 'scope':
      scope = control.dataset.value as Scope;
      for (const button of app.querySelectorAll<HTMLButtonElement>('.scope-option')) {
        button.setAttribute('aria-pressed', String(button.dataset.value === scope));
      }
      break;
    case 'begin':
      void withSession(() => {
        if (draft) updateDraft({ ...draft, scope });
        else updateDraft({ scope, answers: {}, index: 0 });
        setScreen('quiz');
      });
      break;
    case 'resume':
      if (draft) void withSession(() => setScreen('quiz'));
      break;
    case 'choose':
      selectAnswer(control.dataset.value ?? '');
      break;
    case 'previous':
      previousQuestion();
      break;
    case 'next':
      nextQuestion();
      break;
    case 'last-result':
      if (report) void withSession(() => setScreen('report'));
      break;
    case 'share-image':
      void withSession(() => { void showImage('share'); });
      break;
    case 'full-image':
      void withSession(() => { void showImage('full'); });
      break;
  }
});

async function startQuiz(): Promise<void> {
  try {
    isUnlocked = await activeSession();
  } catch {
    isUnlocked = false;
  }
  screen = initialScreen();
  render();
}

if (isAdminPage) {
  void import('./admin').then(({ mountAdmin }) => mountAdmin(app));
} else {
  void startQuiz();
}
