import { createElement, qs, qsa } from '../core/dom.js';
import { buildPostUrl } from '../nodeseek/url.js';
import type { CommentRecord } from '../nodeseek/content-parser.js';

/**
 * applyThreadGeometry（preview/renderer.ts）写进行内样式的楼层布局变量。
 * 清理路径必须逐个复位：少清一个，节点被复原成官方样式后仍会留着上一条楼层的关系线。
 */
const THREAD_LAYOUT_PROPERTIES = ['--xns-indent', '--xns-thread-columns', '--xns-thread-stop-x', '--xns-thread-stop-width'] as const;

/** 预览渲染辅助依赖；测试可注入替身。 */
interface PreviewRenderUtilsDeps {
  qs: typeof qs;
  qsa: typeof qsa;
  createElement: typeof createElement;
  buildPostUrl: typeof buildPostUrl;
}

// 预览渲染辅助：只处理克隆节点的清理和跨页来源楼层链接。
function createPreviewRenderUtils({ qs, qsa, createElement, buildPostUrl }: PreviewRenderUtilsDeps) {
  function stripRenderArtifacts(item: Element | null | undefined): void {
    if (!item?.classList) return;
    qsa(item, '.xns-reply-list, .xns-remote-floor-link').forEach((node) => node.remove());
    // 帖子页切回原版时复原的是官方节点本身，预览菜单在它身上留下的皮肤、动作标记、
    // 被隐藏的官方菜单项和我们补出来的菜单项，都得一并撤掉，否则官方 UI 仍是预览版样式。
    qsa(item, '.xns-preview-menu').forEach((menu) => {
      menu.classList.remove('xns-preview-menu');
      qsa(menu, '.menu-item').forEach((menuItem) => {
        menuItem.classList.remove('xns-action-done');
        menuItem.removeAttribute('data-xns-action');
        if (menuItem.classList.contains('xns-preview-menu-item')) menuItem.remove();
        else menuItem.removeAttribute('data-xns-menu-hidden');
      });
    });
    item.classList.remove('xns-comment-root', 'xns-comment-child', 'xns-comment-leaf', 'xns-floor-highlight');
    item.removeAttribute('data-xns-floor');
    item.removeAttribute('data-xns-depth');
    item.removeAttribute('data-xns-parent-floor');
    item.removeAttribute('data-xns-remote');
    item.removeAttribute('data-xns-source-page');
    THREAD_LAYOUT_PROPERTIES.forEach((property) => (item as HTMLElement).style.removeProperty(property));
  }

  const cachedOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const DIGITS_RE = /^\d{1,15}$/;

  function buildFloorHref(postId: string, page: number, floor: number): string | null {
    if (cachedOrigin && DIGITS_RE.test(postId) && Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(floor) && floor >= 0) {
      return `${cachedOrigin}/post-${postId}-${page}#${floor}`;
    }
    return buildPostUrl(postId, page, floor)?.href || null;
  }

  function setFloorLinkUrl(source: HTMLAnchorElement | null, record: CommentRecord, postId: string, href?: string | null): void {
    if (!source) return;
    const resolvedHref = href ?? buildFloorHref(postId, record.page, record.floor);
    if (!resolvedHref) return;
    source.href = resolvedHref;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    const label = `打开原楼层 #${record.floor}`;
    source.title = label;
    source.setAttribute('aria-label', label);
  }

  function addRemoteNote(record: CommentRecord, postId: string, remote: boolean = record.node?.hasAttribute('data-xns-remote') === true): void {
    const node = record.node;
    if (!node) return;
    const rawLinks = node.getElementsByClassName('floor-link');
    const floorLinks: HTMLAnchorElement[] = [];
    let existing: HTMLAnchorElement | null = null;
    let wrapper: Element | null = null;
    for (let i = 0; i < rawLinks.length; i += 1) {
      const link = rawLinks[i] as HTMLAnchorElement;
      const parent = link.parentElement;
      const inWrapper = Boolean(parent?.classList.contains('floor-link-wrapper'));
      if (inWrapper || link.closest('.nsk-content-meta-info')) {
        floorLinks.push(link);
        if (!existing || (inWrapper && !wrapper)) {
          existing = link;
          wrapper = inWrapper ? parent : null;
        }
      }
    }
    const href = buildFloorHref(postId, record.page, record.floor);
    if (!remote) {
      // 当前页评论保留官方楼号样式，但也必须绑定到原帖页，不能继续使用裸 #N。
      for (let i = 0; i < floorLinks.length; i += 1) setFloorLinkUrl(floorLinks[i], record, postId, href);
      return;
    }
    let source: HTMLAnchorElement | null = existing;
    if (!source) {
      let meta: Element | null = null;
      for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
        if (child.classList.contains('nsk-content-meta-info')) {
          meta = child;
          break;
        }
      }
      wrapper = createElement('div', 'floor-link-wrapper');
      source = createElement('a', 'floor-link', `#${record.floor}`) as HTMLAnchorElement;
      wrapper.appendChild(source);
      (meta || node).appendChild(wrapper);
      setFloorLinkUrl(source, record, postId, href);
    } else {
      source.textContent = `#${record.floor}`;
      if (!wrapper) {
        wrapper = source.closest('.floor-link-wrapper');
        if (!wrapper) {
          const created = createElement('div', 'floor-link-wrapper');
          source.replaceWith(created);
          created.appendChild(source);
          wrapper = created;
        }
      }
      for (let i = 0; i < floorLinks.length; i += 1) setFloorLinkUrl(floorLinks[i], record, postId, href);
    }
    wrapper?.classList.add('xns-remote-floor-link');
  }

  return Object.freeze({ stripRenderArtifacts, addRemoteNote });
}

const xnsPreviewRenderUtils = createPreviewRenderUtils({ qs, qsa, createElement, buildPostUrl });

const stripRenderArtifacts = (item: Element | null | undefined): void => xnsPreviewRenderUtils.stripRenderArtifacts(item);
const addRemoteNote = (record: CommentRecord, postId: string, remote?: boolean): void => xnsPreviewRenderUtils.addRemoteNote(record, postId, remote);

export { addRemoteNote, stripRenderArtifacts };
