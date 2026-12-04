import './admin.css';

interface SessionState {
  authenticated: boolean;
  setupRequired: boolean;
}

interface AccessCode {
  id: string;
  maskedCode: string;
  orderId: string | null;
  createdAt: string;
  disabledAt: string | null;
  lastUsedAt: string | null;
  status: 'active' | 'disabled';
  replacedBy: string | null;
}

interface IssuedCode {
  id: string;
  code: string;
  orderId: string | null;
}

type Screen = 'checking' | 'offline' | 'setup' | 'login' | 'board';
type CodeAction = 'disable' | 'reissue';

const sessionEndpoint = '/api/admin/session';
const codesEndpoint = '/api/admin/codes';
const batchLimit = 50;
const rowsPerPage = 20;
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

class AdminRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error
      : response.status === 401 ? '后台会话已过期，请重新登录。' : '后台请求失败，请稍后重试。';
    throw new AdminRequestError(detail, response.status);
  }
  if (data === null) {
    throw new AdminRequestError('后台返回的内容无法读取，请确认服务已启动。', response.status);
  }
  return data as T;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function timeCell(timestamp: string | null): string {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return `<time datetime="${escapeHtml(timestamp)}">${dateFormat.format(date)}</time>`;
}

function setMessage(element: HTMLElement | null, copy: string, error = false): void {
  if (!element) return;
  element.textContent = copy;
  element.classList.toggle('admin-error', error);
}

function inputError(input: HTMLInputElement | HTMLTextAreaElement, status: HTMLElement | null, copy: string): void {
  setMessage(status, copy, true);
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

function textError(error: unknown): string {
  return error instanceof AdminRequestError ? error.message : '暂时连不上后台，请检查服务后重试。';
}

function authContent(setup: boolean): string {
  return `<section class="admin-auth" aria-labelledby="admin-title">
    <h1 id="admin-title" tabindex="-1">${setup ? '设置后台密码' : '登录发码后台'}</h1>
    <p>${setup ? '首次使用需要设置管理员密码。' : '输入管理员密码，查看订单访问码。'}</p>
    <form id="admin-auth-form" class="admin-form" novalidate>
      <div class="admin-field">
        <label for="admin-password">管理员密码</label>
        <input id="admin-password" name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}"
          aria-describedby="admin-auth-notice" maxlength="128" required />
      </div>
      ${setup ? `<div class="admin-field">
        <label for="admin-password-confirm">确认管理员密码</label>
        <input id="admin-password-confirm" name="password-confirm" type="password" autocomplete="new-password"
          aria-describedby="admin-auth-notice" maxlength="128" required />
      </div>` : ''}
      <p class="admin-feedback" id="admin-auth-notice" role="status">${setup ? '请使用至少 8 个字符。' : ''}</p>
      <button type="submit" class="primary-button">${setup ? '设置密码并登录' : '登录'}</button>
    </form>
  </section>`;
}

function workspaceContent(): string {
  return `<div class="admin-heading">
    <h1 id="admin-title" tabindex="-1">访问码管理</h1>
    <p>为订单发码、查询使用状态和补发。</p>
  </div>
  <div class="admin-columns">
    <section class="admin-issue" aria-labelledby="admin-issue-title">
      <h2 id="admin-issue-title">生成访问码</h2>
      <form id="admin-issue-form" class="admin-form" novalidate>
        <fieldset class="admin-mode">
          <legend>选择生成方式</legend>
          <label><input name="issue-mode" type="radio" value="orders" checked /> 按订单编号</label>
          <label><input name="issue-mode" type="radio" value="count" /> 按数量</label>
        </fieldset>
        <div class="admin-field" id="admin-order-field">
          <label for="admin-orders">订单编号</label>
          <textarea id="admin-orders" name="orders" rows="5" autocomplete="off" spellcheck="false"
            aria-describedby="admin-order-hint admin-issue-notice" placeholder="例如 202612030001…"></textarea>
          <p class="admin-note" id="admin-order-hint">每行一个编号，一次最多 ${batchLimit} 笔。</p>
        </div>
        <div class="admin-field" id="admin-count-field" hidden>
          <label for="admin-count">生成数量</label>
          <input id="admin-count" name="count" type="number" inputmode="numeric" min="1" max="${batchLimit}" step="1"
            value="1" autocomplete="off" aria-describedby="admin-count-hint admin-issue-notice" disabled />
          <p class="admin-note" id="admin-count-hint">生成不关联订单的访问码。</p>
        </div>
        <p class="admin-feedback" id="admin-issue-notice" role="status"></p>
        <button type="submit" class="primary-button">生成访问码</button>
      </form>
    </section>
    <section class="admin-codes" aria-labelledby="admin-codes-title">
      <div class="admin-codes-head">
        <h2 id="admin-codes-title">访问码记录</h2>
        <button type="button" class="secondary-button" data-action="refresh">刷新记录</button>
      </div>
      <p class="admin-feedback" id="admin-list-notice" role="status"></p>
      <div id="admin-list"><p class="admin-empty">正在读取访问码…</p></div>
    </section>
  </div>`;
}

function rowTemplate(row: AccessCode): string {
  const id = escapeHtml(row.id);
  const masked = escapeHtml(row.maskedCode);
  const order = row.orderId ? escapeHtml(row.orderId) : '—';
  const state = row.replacedBy ? '已补发' : row.status === 'active' ? '可用' : '已停用';
  const disable = row.status === 'active'
    ? `<button type="button" class="text-button" data-action="disable" data-id="${id}" aria-label="停用 ${masked}">停用</button>`
    : '';
  const reissue = row.replacedBy
    ? ''
    : `<button type="button" class="text-button" data-action="reissue" data-id="${id}" aria-label="补发 ${masked}">补发</button>`;
  return `<tr role="row">
    <td role="cell"><span class="admin-cell-label" aria-hidden="true">访问码</span><code>${masked}</code></td>
    <td role="cell"><span class="admin-cell-label" aria-hidden="true">订单编号</span>${order}</td>
    <td role="cell"><span class="admin-cell-label" aria-hidden="true">状态</span><span class="admin-state ${row.status === 'active' ? 'admin-active' : ''}">${state}</span></td>
    <td role="cell"><span class="admin-cell-label" aria-hidden="true">发码时间</span>${timeCell(row.createdAt)}</td>
    <td role="cell"><span class="admin-cell-label" aria-hidden="true">最近使用</span>${timeCell(row.lastUsedAt)}</td>
    <td role="cell"><span class="admin-cell-label" aria-hidden="true">操作</span><div class="admin-row-actions">${disable}${reissue || (!disable ? '<span>—</span>' : '')}</div></td>
  </tr>`;
}

export function mountAdmin(app: HTMLDivElement): void {
  const path = location.pathname.replace(/\/admin\/?$/, '/');
  const testUrl = new URL(path === location.pathname ? import.meta.env.BASE_URL : path, location.origin).href;
  let step: Screen = 'checking';
  let codes: AccessCode[] = [];
  let issued: IssuedCode[] = [];
  let pending = false;
  let page = 1;
  let confirming: { action: CodeAction; row: AccessCode } | null = null;

  const find = <T extends HTMLElement>(selector: string) => app.querySelector<T>(selector);
  const modal = () => find<HTMLDialogElement>('#admin-dialog');
  const listNotice = () => find('#admin-list-notice');
  const modalNotice = () => find('#admin-dialog-notice');

  function show(next: Screen, message = '', focus = true): void {
    step = next;
    const auth = step === 'setup' || step === 'login';
    const loading = step === 'checking';
    const fallback = `<section class="admin-auth">
      <h1 id="admin-title" tabindex="-1">${loading ? '正在打开后台…' : '暂时无法打开后台'}</h1>
      <p class="admin-feedback" role="status">${escapeHtml(message)}</p>
      ${loading ? '' : '<button type="button" class="secondary-button" data-action="connect">重试</button>'}
    </section>`;
    app.classList.add('admin-app');
    app.innerHTML = `<a class="admin-skip" href="#admin-main">跳到正文</a>
      <header class="site-header">
        <div class="header-inner admin-width">
          <a class="brand" href="${escapeHtml(testUrl)}" aria-label="古人同题测试页">
            <span class="brand-seal" aria-hidden="true">古</span><span class="brand-name">古人同题</span>
          </a>
          <div class="header-actions">
            <a class="text-button" href="${escapeHtml(testUrl)}">测试页</a>
            ${step === 'board' ? '<button type="button" class="text-button" data-action="logout">退出登录</button>' : ''}
          </div>
        </div>
      </header>
      <main id="admin-main" class="admin-width" tabindex="-1">${auth ? authContent(step === 'setup') : step === 'board' ? workspaceContent() : fallback}</main>
      <dialog class="dialog admin-dialog" id="admin-dialog" aria-labelledby="admin-dialog-title"></dialog>`;
    if (message && auth) setMessage(find('#admin-auth-notice'), message, true);
    if (focus) find('#admin-title')?.focus({ preventScroll: true });
    modal()?.addEventListener('close', event => {
      if (event.target instanceof HTMLDialogElement && !event.target.open) clearDialog();
    });
  }

  function clearDialog(): void {
    issued = [];
    confirming = null;
    modal()?.replaceChildren();
  }

  async function busy(button: HTMLButtonElement | null, label: string, work: () => Promise<void>): Promise<void> {
    if (pending) return;
    pending = true;
    const original = button?.textContent ?? '';
    if (button) {
      button.disabled = true;
      button.textContent = label;
    }
    try {
      await work();
    } finally {
      pending = false;
      if (button?.isConnected) {
        button.disabled = false;
        button.textContent = original;
      }
    }
  }

  function resetForLogin(message = ''): void {
    const dialog = modal();
    if (dialog?.open) dialog.close();
    clearDialog();
    codes = [];
    page = 1;
    show('login', message);
  }

  function handleError(error: unknown, element: HTMLElement | null, fallback = ''): void {
    if (step === 'board' && error instanceof AdminRequestError && error.status === 401) {
      resetForLogin(error.message);
      return;
    }
    setMessage(element, error instanceof AdminRequestError || !fallback ? textError(error) : fallback, true);
  }

  function showRows(focusList = false): void {
    const container = find('#admin-list');
    if (!container) return;
    const pageCount = Math.max(1, Math.ceil(codes.length / rowsPerPage));
    page = Math.min(page, pageCount);
    const start = (page - 1) * rowsPerPage;
    container.innerHTML = codes.length ? `
      <table class="admin-table" role="table">
        <caption class="sr-only">订单访问码记录</caption>
        <thead role="rowgroup"><tr role="row">
          <th scope="col" role="columnheader">访问码</th><th scope="col" role="columnheader">订单编号</th>
          <th scope="col" role="columnheader">状态</th><th scope="col" role="columnheader">发码时间</th>
          <th scope="col" role="columnheader">最近使用</th><th scope="col" role="columnheader">操作</th>
        </tr></thead>
        <tbody role="rowgroup">${codes.slice(start, start + rowsPerPage).map(rowTemplate).join('')}</tbody>
      </table>
      <div class="admin-page">
        <p class="admin-note">共 ${codes.length} 条 · 时间为本机时区</p>
        ${pageCount > 1 ? `<nav aria-label="访问码分页">
          <button type="button" class="text-button" data-action="page-back" ${page === 1 ? 'disabled' : ''}>上一页</button>
          <span>${page} / ${pageCount}</span>
          <button type="button" class="text-button" data-action="page-next" ${page === pageCount ? 'disabled' : ''}>下一页</button>
        </nav>` : ''}
      </div>` : '<p class="admin-empty">还没有访问码。生成后会显示在这里。</p>';
    if (focusList) {
      const heading = find('#admin-codes-title');
      heading?.setAttribute('tabindex', '-1');
      heading?.focus({ preventScroll: true });
    }
  }

  async function loadRows(announce = false): Promise<void> {
    if (announce) setMessage(listNotice(), '正在刷新…');
    try {
      const result = await request<{ codes: AccessCode[] }>(codesEndpoint);
      codes = result.codes;
      showRows();
      setMessage(listNotice(), announce ? '记录已更新。' : '');
    } catch (error) {
      if (!codes.length) {
        const container = find('#admin-list');
        if (container) container.replaceChildren();
      }
      handleError(error, listNotice());
    }
  }

  async function openSession(): Promise<void> {
    show('checking', '', false);
    try {
      const session = await request<SessionState>(sessionEndpoint);
      if (session.authenticated) {
        show('board');
        await loadRows();
      } else {
        show(session.setupRequired ? 'setup' : 'login');
      }
    } catch (error) {
      show('offline', textError(error));
    }
  }

  function showIssued(items: IssuedCode[], fromReissue: boolean): void {
    const dialog = modal();
    if (!dialog) return;
    issued = items;
    confirming = null;
    dialog.innerHTML = `<form method="dialog" class="dialog-close"><button class="icon-button" aria-label="关闭本次发码清单"></button></form>
      <div class="dialog-body">
        <h2 id="admin-dialog-title" tabindex="-1">${fromReissue ? '已补发访问码' : '访问码已生成'}</h2>
        <p>请先复制交付信息。关闭后，记录只显示掩码。</p>
        <ul class="admin-issued-list">
          ${items.map((item, index) => `<li>
            <div><span class="admin-note">${item.orderId ? escapeHtml(item.orderId) : '未关联订单'}</span><code>${escapeHtml(item.code)}</code></div>
            <button type="button" class="text-button" data-action="copy-delivery" data-id="${index}">复制交付信息</button>
          </li>`).join('')}
        </ul>
        <p class="admin-feedback" id="admin-dialog-notice" role="status"></p>
        <div class="admin-manual" id="admin-manual" hidden>
          <label for="admin-clipboard">手动复制交付信息</label>
          <textarea id="admin-clipboard" readonly rows="6"></textarea>
        </div>
        <div class="admin-dialog-actions">
          <button type="button" class="primary-button" data-action="copy-all">复制全部</button>
          <form method="dialog"><button class="secondary-button">完成</button></form>
        </div>
      </div>`;
    if (!dialog.open) dialog.showModal();
    find('#admin-dialog-title')?.focus({ preventScroll: true });
  }

  function confirmAction(action: CodeAction, row: AccessCode): void {
    const dialog = modal();
    if (!dialog) return;
    confirming = { action, row };
    const reissue = action === 'reissue';
    const detail = reissue
      ? '新访问码生成后请复制并发给买家，原码将无法继续使用。'
      : '停用后，这个访问码无法再次使用。需要继续交付时，可为该订单补发新码。';
    dialog.innerHTML = `<div class="dialog-body">
      <h2 id="admin-dialog-title">${reissue ? '补发访问码？' : '停用访问码？'}</h2>
      <p class="admin-confirm-code"><code>${escapeHtml(row.maskedCode)}</code>${row.orderId ? `<span>订单 ${escapeHtml(row.orderId)}</span>` : ''}</p>
      <p>${detail}</p>
      <p class="admin-feedback" id="admin-dialog-notice" role="status"></p>
      <div class="admin-dialog-actions">
        <form method="dialog"><button class="secondary-button" autofocus>取消</button></form>
        <button type="button" class="primary-button" data-action="confirm-code">${reissue ? '确认补发' : '确认停用'}</button>
      </div>
    </div>`;
    dialog.showModal();
  }

  function deliver(item: IssuedCode): string {
    return `古人同题 · 历史人物趣味测试\n${testUrl}\n访问码 ${item.code}\n请在同一浏览器内作答。完成后可下载分享卡和完整报告。若内置浏览器打不开，请用手机浏览器打开链接。`;
  }

  async function copyText(text: string): Promise<void> {
    if (!text) return;
    const manual = find('#admin-manual');
    const textarea = find<HTMLTextAreaElement>('#admin-clipboard');
    try {
      await navigator.clipboard.writeText(text);
      if (manual) manual.hidden = true;
      if (textarea) textarea.value = '';
      setMessage(modalNotice(), '已复制交付信息。');
    } catch {
      if (manual) manual.hidden = false;
      if (textarea) {
        textarea.value = text;
        textarea.focus();
        textarea.select();
      }
      setMessage(modalNotice(), '无法自动复制。已选中下方文字，请手动复制。', true);
    }
  }

  function submitAuth(form: HTMLFormElement, button: HTMLButtonElement | null): void {
    const settingUp = step === 'setup';
    const password = find<HTMLInputElement>('#admin-password')!;
    const confirmation = find<HTMLInputElement>('#admin-password-confirm');
    const status = find('#admin-auth-notice');
    if (!password.value.trim() || (settingUp && password.value.length < 8)) {
      inputError(password, status, settingUp ? '请设置至少 8 个字符的密码。' : '请输入管理员密码。');
      return;
    }
    if (confirmation && password.value !== confirmation.value) {
      inputError(confirmation, status, '两次输入的密码不同，请检查。');
      return;
    }
    void busy(button, settingUp ? '正在设置…' : '正在登录…', async () => {
      setMessage(status, '');
      try {
        await request<SessionState>(settingUp ? '/api/admin/setup' : sessionEndpoint, 'POST', { password: password.value });
        form.reset();
        show('board');
        await loadRows();
      } catch (error) {
        handleError(error, status);
        password.focus();
      }
    });
  }

  function submitIssue(form: HTMLFormElement, button: HTMLButtonElement | null): void {
    const orderMode = new FormData(form).get('issue-mode') === 'orders';
    const orders = find<HTMLTextAreaElement>('#admin-orders')!;
    const quantity = find<HTMLInputElement>('#admin-count')!;
    const status = find('#admin-issue-notice');
    const orderIds = orders.value.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    const count = quantity.valueAsNumber;
    if (orderMode) {
      if (orderIds.length < 1 || orderIds.length > batchLimit) {
        inputError(orders, status, `请填写 1 至 ${batchLimit} 个订单编号，每行一个。`);
        return;
      }
      if (new Set(orderIds).size !== orderIds.length || orderIds.some(id => id.length > 80)) {
        inputError(orders, status, '请检查订单编号。每个编号最多 80 个字符，同一编号只填一次。');
        return;
      }
    } else if (!Number.isInteger(count) || count < 1 || count > batchLimit) {
      inputError(quantity, status, `请输入 1 至 ${batchLimit} 之间的整数。`);
      return;
    }
    void busy(button, '正在生成…', async () => {
      setMessage(status, '');
      try {
        const response = await request<{ issued: IssuedCode[] }>(codesEndpoint, 'POST', orderMode ? { orderIds } : { count });
        if (orderMode) orders.value = '';
        showIssued(response.issued, false);
        page = 1;
        await loadRows();
      } catch (error) {
        handleError(error, status, '无法确认发码是否成功。请先刷新记录，再决定是否重试。');
      }
    });
  }

  function changeCode(button: HTMLButtonElement): void {
    if (!confirming) return;
    const { action, row } = confirming;
    const endpoint = `${codesEndpoint}/${encodeURIComponent(row.id)}/${action}`;
    void busy(button, action === 'disable' ? '正在停用…' : '正在补发…', async () => {
      setMessage(modalNotice(), '');
      try {
        if (action === 'disable') {
          const response = await request<{ code: AccessCode }>(endpoint, 'POST');
          modal()?.close();
          codes = codes.map(item => item.id === response.code.id ? response.code : item);
          showRows(true);
          setMessage(listNotice(), '访问码已停用。');
        } else {
          const response = await request<{ issued: IssuedCode[] }>(endpoint, 'POST');
          showIssued(response.issued, true);
          page = 1;
          await loadRows();
        }
      } catch (error) {
        handleError(error, modalNotice(), '无法确认操作是否成功。请先刷新记录，再决定是否重试。');
      }
    });
  }

  app.addEventListener('submit', event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.method === 'dialog') return;
    event.preventDefault();
    if (pending) return;
    const button = event.submitter instanceof HTMLButtonElement
      ? event.submitter
      : form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (form.id === 'admin-auth-form') submitAuth(form, button);
    if (form.id === 'admin-issue-form') submitIssue(form, button);
  });

  app.addEventListener('change', event => {
    const mode = event.target;
    if (!(mode instanceof HTMLInputElement) || mode.name !== 'issue-mode') return;
    const orderMode = mode.value === 'orders';
    const orders = find<HTMLTextAreaElement>('#admin-orders')!;
    const count = find<HTMLInputElement>('#admin-count')!;
    find('#admin-order-field')!.hidden = !orderMode;
    find('#admin-count-field')!.hidden = orderMode;
    orders.disabled = !orderMode;
    count.disabled = orderMode;
    orders.removeAttribute('aria-invalid');
    count.removeAttribute('aria-invalid');
    setMessage(find('#admin-issue-notice'), '');
  });

  app.addEventListener('input', event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    if (!field.hasAttribute('aria-invalid')) return;
    field.removeAttribute('aria-invalid');
    setMessage(field.form?.querySelector('.admin-feedback') ?? null, '');
  });

  app.addEventListener('click', event => {
    const button = event.target instanceof HTMLElement ? event.target.closest<HTMLButtonElement>('button[data-action]') : null;
    if (!button || pending) return;
    const action = button.dataset.action;
    switch (action) {
      case 'connect':
        void busy(button, '正在重试…', openSession);
        break;
      case 'refresh':
        void busy(button, '正在刷新…', () => loadRows(true));
        break;
      case 'logout':
        void busy(button, '正在退出…', async () => {
          try {
            await request<SessionState>(sessionEndpoint, 'DELETE');
            resetForLogin();
          } catch (error) {
            handleError(error, listNotice());
          }
        });
        break;
      case 'page-back':
      case 'page-next':
        page += action === 'page-back' ? -1 : 1;
        page = Math.max(1, page);
        showRows(true);
        break;
      case 'disable':
      case 'reissue': {
        const row = codes.find(item => item.id === button.dataset.id);
        if (row) confirmAction(action, row);
        break;
      }
      case 'confirm-code':
        changeCode(button);
        break;
      case 'copy-delivery': {
        const item = issued[Number(button.dataset.id)];
        if (item) void copyText(deliver(item));
        break;
      }
      case 'copy-all':
        void copyText(issued.map(item => (item.orderId ? `订单 ${item.orderId}\n` : '') + deliver(item)).join('\n\n'));
        break;
    }
  });

  window.addEventListener('pagehide', () => {
    if (modal()?.open) modal()?.close();
    clearDialog();
  });

  void openSession();
}
