import { clearElement, createElement, qs, qsa } from '../core/dom.js';
import { installPreviewImageFallback } from '../preview/lightbox.js';
import { installPreviewVotePanels } from './vote.js';

/** 预览内容增强选项；`skipRemote` 用于跳过跨页只读内容。 */
interface PreviewContentOptions {
  skipRemote?: boolean;
}

/** ANSI 累积状态。 */
interface AnsiState {
  fg: string;
  bg: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  hidden: boolean;
  inverse: boolean;
}

/** 内容增强依赖；测试可注入替身。 */
interface ContentFeatureDeps {
  windowObj: Window & typeof globalThis;
  documentObj: Document;
  navigatorObj: Navigator;
  qs: typeof qs;
  qsa: typeof qsa;
  createElement: typeof createElement;
  clearElement: typeof clearElement;
  installPreviewImageFallback: (root: Element | null | undefined, options?: PreviewContentOptions) => void;
  installPreviewVotePanels: (root: Element | null | undefined, options?: PreviewContentOptions) => void;
}

// 预览内容增强：ANSI、官方魔法标签页、Markdown 标签页、图片和代码复制。
function createContentFeatures({
  windowObj,
  documentObj,
  navigatorObj,
  qs,
  qsa,
  createElement,
  clearElement,
  installPreviewImageFallback,
  installPreviewVotePanels,
}: ContentFeatureDeps) {
  const ANSI_COLORS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
  const NodeCtor = windowObj.Node;

  function createAnsiState(): AnsiState {
    return { fg: '', bg: '', bold: false, dim: false, italic: false, underline: false, strike: false, hidden: false, inverse: false };
  }

  function applyAnsiCodes(state: AnsiState, rawCodes: number[]): void {
    const codes = rawCodes.length ? rawCodes : [0];
    for (let index = 0; index < codes.length; index += 1) {
      const code = Number(codes[index]);
      if (!Number.isFinite(code)) continue;
      if (code === 0) Object.assign(state, createAnsiState());
      else if (code === 1) state.bold = true;
      else if (code === 2) state.dim = true;
      else if (code === 3) state.italic = true;
      else if (code === 4) state.underline = true;
      else if (code === 7) state.inverse = true;
      else if (code === 8) state.hidden = true;
      else if (code === 9) state.strike = true;
      else if (code === 22) { state.bold = false; state.dim = false; }
      else if (code === 23) state.italic = false;
      else if (code === 24) state.underline = false;
      else if (code === 27) state.inverse = false;
      else if (code === 28) state.hidden = false;
      else if (code === 29) state.strike = false;
      else if (code === 39) state.fg = '';
      else if (code === 49) state.bg = '';
      else if (code >= 30 && code <= 37) state.fg = ANSI_COLORS[code - 30];
      else if (code >= 40 && code <= 47) state.bg = ANSI_COLORS[code - 40];
      else if (code >= 90 && code <= 97) state.fg = `bright-${ANSI_COLORS[code - 90]}`;
      else if (code >= 100 && code <= 107) state.bg = `bright-${ANSI_COLORS[code - 100]}`;
      else if (code === 38 || code === 48) {
        const mode = Number(codes[index + 1]);
        index += mode === 5 ? 2 : mode === 2 ? 4 : 0;
      }
    }
  }

  function getAnsiClasses(state: AnsiState): string[] {
    return [
      state.fg && `xns-ansi-fg-${state.fg}`,
      state.bg && `xns-ansi-bg-${state.bg}`,
      state.bold && 'xns-ansi-bold',
      state.dim && 'xns-ansi-dim',
      state.italic && 'xns-ansi-italic',
      state.underline && 'xns-ansi-underline',
      state.strike && 'xns-ansi-strike',
      state.hidden && 'xns-ansi-hidden',
      state.inverse && 'xns-ansi-inverse',
    ].filter(Boolean) as string[];
  }

  function appendAnsiText(code: Element, text: string, state: AnsiState): void {
    if (!text) return;
    const classes = getAnsiClasses(state);
    if (!classes.length) {
      code.appendChild(documentObj.createTextNode(text));
      return;
    }
    const span = createElement('span', classes.join(' '));
    span.textContent = text;
    code.appendChild(span);
  }

  function isAnsiCodeBlock(pre: Element): boolean {
    const code = qs(pre, ':scope > code') || qs(pre, 'code');
    const className = `${String(pre.className || '')} ${String(code?.className || '')}`;
    return Boolean(code && /(?:^|\s)(?:language-ansi|lang-ansi|ansi)(?:\s|$)/i.test(className));
  }

  function serializeAnsiNode(node: Node): string {
    if (node.nodeType === NodeCtor.TEXT_NODE) return node.nodeValue || '';
    if (node.nodeType !== NodeCtor.ELEMENT_NODE) return '';
    let output = '';
    const element = node as Element;
    if (element.matches('span[data-ansicode]')) {
      const code = Number(element.getAttribute('data-ansicode'));
      if (Number.isInteger(code) && code >= 0 && code <= 127) output += String.fromCharCode(code);
    }
    Array.from(node.childNodes).forEach((child) => { output += serializeAnsiNode(child); });
    return output;
  }

  function renderAnsiCodeBlock(pre: Element): void {
    if (!isAnsiCodeBlock(pre)) return;
    const code = (qs(pre, ':scope > code') || qs(pre, 'code')) as HTMLElement | null;
    if (!code || code.dataset.xnsAnsiRendered === 'true') return;
    const source = serializeAnsiNode(code)
      .replace(/\u0008/g, '')
      .replace(/\u000d\u000a?/g, '\n')
      .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '');
    clearElement(code);
    const state = createAnsiState();
    const ansiPattern = /\u001b\[([0-9;]*)m/g;
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = ansiPattern.exec(source))) {
      appendAnsiText(code, source.slice(cursor, match.index), state);
      applyAnsiCodes(state, match[1].split(';').filter((value) => value !== '').map(Number));
      cursor = ansiPattern.lastIndex;
    }
    appendAnsiText(code, source.slice(cursor), state);
    code.dataset.xnsAnsiRendered = 'true';
  }

  function queryPreviewContent(root: Element | null | undefined, selector: string, options: PreviewContentOptions = {}): Element[] {
    if (!root) return [];
    const isPreviewRoot = root.matches?.('.xns-preview-content') || root.closest?.('.xns-preview-content');
    let querySelector = selector;
    if (isPreviewRoot) {
      querySelector = selector
        .split(',')
        .map((part) => part.trim().replace(/^\.xns-preview-content\s+/, ''))
        .join(', ');
    }
    const matches: Element[] = [];
    if (root.matches?.(selector)) matches.push(root);
    matches.push(...qsa(root, querySelector));
    const owner = root.matches?.('.content-item') ? root : null;
    return matches.filter((node) => {
      if (owner && node.closest?.('.content-item') !== owner) return false;
      if (options.skipRemote && (node.matches?.('[data-xns-remote]') || node.closest?.('[data-xns-remote]'))) return false;
      return true;
    });
  }

  function installPreviewMagicTabs(root: Element | null | undefined, options: PreviewContentOptions = {}): void {
    if (!root) return;
    if (!root.classList.contains('nsk-magic-tabs') && root.getElementsByClassName('nsk-magic-tabs').length === 0) return;
    queryPreviewContent(root, '.xns-preview-content .nsk-magic-tabs', options).forEach((tabs) => {
      const host = tabs as HTMLElement;
      if (host.dataset.xnsMagicTabsBound === 'true') return;
      const titles = qsa<HTMLElement>(tabs, ':scope > .nsk-magic-tab-title');
      const bodies = qsa<HTMLElement>(tabs, ':scope > .nsk-magic-tab-body');
      if (!titles.length || titles.length !== bodies.length) return;
      const activate = (selected: number): void => {
        titles.forEach((title, index) => {
          const active = index === selected;
          title.classList.toggle('xns-active', active);
          title.setAttribute('aria-selected', active ? 'true' : 'false');
          bodies[index].classList.toggle('xns-active', active);
          bodies[index].setAttribute('aria-hidden', active ? 'false' : 'true');
        });
      };
      titles.forEach((title, index) => {
        title.setAttribute('role', 'tab');
        title.setAttribute('tabindex', '0');
        title.addEventListener('click', () => activate(index));
        title.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate(index);
          }
        });
      });
      bodies.forEach((body) => body.setAttribute('role', 'tabpanel'));
      activate(0);
      host.dataset.xnsMagicTabsBound = 'true';
    });
  }

  function getDirectiveText(node: Element | null): string {
    if (!node || node.nodeType !== NodeCtor.ELEMENT_NODE || node.matches('pre, code')) return '';
    return (node.textContent || '').trim().replace(/\s+/g, ' ');
  }

  function getMarkdownTabLabel(text: string): string {
    const match = /^:::\s*tab-item(?:\s+(.+?))?\s*$/i.exec(text);
    return match?.[1]?.trim() || '标签页';
  }

  function installPreviewMarkdownTabs(root: Element | null | undefined, options: PreviewContentOptions = {}): void {
    if (!root || !(root.textContent || '').includes(':::: tabs')) return;
    const selector = '.xns-preview-content .post-content, .xns-preview-content article.post-content';
    const contents = queryPreviewContent(root, selector, options);
    contents.forEach((content) => {
      const host = content as HTMLElement;
      if (host.dataset.xnsTabsBound === 'true') return;
      const children = Array.from(content.children);
      const start = children.findIndex((node) => getDirectiveText(node) === ':::: tabs');
      if (start < 0) return;
      const tabs: Array<{ label: string; nodes: Element[] }> = [];
      const markers = [children[start]];
      let current: { label: string; nodes: Element[] } | null = null;
      let end = -1;
      for (let index = start + 1; index < children.length; index += 1) {
        const node = children[index];
        const text = getDirectiveText(node);
        const tabMatch = /^:::\s*tab-item(?:\s+(.+?))?\s*$/i.exec(text);
        if (tabMatch) {
          current = { label: getMarkdownTabLabel(text), nodes: [] };
          tabs.push(current);
          markers.push(node);
          continue;
        }
        if (text === ':::') {
          markers.push(node);
          current = null;
          continue;
        }
        if (text === '::::') {
          markers.push(node);
          end = index;
          break;
        }
        if (current) current.nodes.push(node);
      }
      if (end < 0 || !tabs.length) return;
      const wrapper = createElement('section', 'xns-markdown-tabs');
      const nav = createElement('div', 'xns-markdown-tabs-nav');
      nav.setAttribute('role', 'tablist');
      wrapper.appendChild(nav);
      content.insertBefore(wrapper, children[start]);
      tabs.forEach((tab, tabIndex) => {
        const button = createElement('button', 'xns-markdown-tab', tab.label) as HTMLButtonElement;
        const panel = createElement('div', 'xns-markdown-tab-panel');
        const active = tabIndex === 0;
        button.type = 'button';
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', active ? 'true' : 'false');
        panel.setAttribute('role', 'tabpanel');
        if (active) {
          button.classList.add('is-active');
          panel.classList.add('is-active');
        }
        tab.nodes.forEach((node) => panel.appendChild(node));
        button.addEventListener('click', () => {
          Array.from(nav.children).forEach((item, index) => {
            const selected = index === tabIndex;
            item.classList.toggle('is-active', selected);
            item.setAttribute('aria-selected', selected ? 'true' : 'false');
          });
          Array.from(wrapper.querySelectorAll('.xns-markdown-tab-panel')).forEach((item, index) => {
            item.classList.toggle('is-active', index === tabIndex);
          });
        });
        nav.appendChild(button);
        wrapper.appendChild(panel);
      });
      markers.forEach((node) => node.remove());
      host.dataset.xnsTabsBound = 'true';
    });
  }

  function fallbackCopyText(text: string): boolean {
    const textarea = createElement('textarea') as HTMLTextAreaElement;
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-10000px';
    textarea.style.left = '-10000px';
    textarea.style.opacity = '0';
    documentObj.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    let copied = false;
    try { copied = documentObj.execCommand('copy'); } catch { copied = false; }
    textarea.remove();
    return copied;
  }

  function copyText(text: string): Promise<void> {
    if (navigatorObj.clipboard?.writeText) {
      return navigatorObj.clipboard.writeText(text).catch(() => {
        if (!fallbackCopyText(text)) throw new Error('copy failed');
      });
    }
    return fallbackCopyText(text) ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  }

  function installPreviewCodeBlockElement(pre: Element): void {
    const host = pre as HTMLElement;
    if (host.dataset.xnsCodeBound === 'true') return;
    const code = qs(pre, ':scope > code') || qs(pre, 'code');
    if (!code) return;
    host.dataset.xnsCodeBound = 'true';
    host.classList.add('xns-code-block');
    const button = createElement('button', 'xns-code-copy-btn', '复制') as HTMLButtonElement;
    button.type = 'button';
    button.setAttribute('aria-label', '复制代码');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const text = (code as HTMLElement).innerText ?? code.textContent ?? '';
      button.disabled = true;
      void copyText(text).then(() => {
        button.textContent = '已复制';
        button.classList.remove('xns-copy-failed');
      }).catch(() => {
        button.textContent = '复制失败';
        button.classList.add('xns-copy-failed');
      }).finally(() => {
        windowObj.setTimeout(() => {
          if (!button.isConnected) return;
          button.disabled = false;
          button.textContent = '复制';
          button.classList.remove('xns-copy-failed');
        }, 2_000);
      });
    });
    host.appendChild(button);
  }

  function installPreviewCodeBlocks(root: Element | null | undefined, options: PreviewContentOptions = {}): void {
    if (!root) return;
    if (root.localName !== 'pre' && root.getElementsByTagName('pre').length === 0) return;
    queryPreviewContent(root, '.xns-preview-content pre', options).forEach(installPreviewCodeBlockElement);
  }

  function installPreviewFeatures(root: Element | null | undefined, options: PreviewContentOptions = {}): void {
    if (!root) return;
    installPreviewMagicTabs(root, options);
    installPreviewMarkdownTabs(root, options);
    // 合并 ANSI 与复制按钮的 <pre> 扫描：绝大多数评论不含代码块，O(1) 跳过。
    if (root.localName === 'pre' || root.getElementsByTagName('pre').length > 0) {
      const pres = queryPreviewContent(root, '.xns-preview-content pre', options);
      for (let i = 0; i < pres.length; i += 1) {
        renderAnsiCodeBlock(pres[i]);
        installPreviewCodeBlockElement(pres[i]);
      }
    }
    installPreviewImageFallback(root, options);
    installPreviewVotePanels(root, options);
  }

  return Object.freeze({ installPreviewFeatures, installPreviewCodeBlocks });
}

const xnsContentFeatures = createContentFeatures({
  windowObj: window,
  documentObj: document,
  navigatorObj: navigator,
  qs,
  qsa,
  createElement,
  clearElement,
  installPreviewImageFallback,
  installPreviewVotePanels,
});
const installPreviewFeatures = (root: Element | null | undefined, options?: PreviewContentOptions): void => xnsContentFeatures.installPreviewFeatures(root, options);

export { installPreviewFeatures };
