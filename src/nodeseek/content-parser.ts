import { findCommentList, getAuthorName, getCommentId, getFloor, getPostContent, qs, qsa, safeCount, safePositiveInt } from '../core/dom.js';
import { SELECTORS } from '../core/config.js';
import { getCurrentUserUid } from './identity.js';
import { applyNodeSeekSanitizePolicy, sanitizeDetachedCommentList, sanitizeImportedNode } from './sanitize';
import type { SsrCommentEntry, SsrState } from './ssr-state.js';
import { getPostInfo, parseSameOriginUrl } from './url.js';

// NodeSeek 页面内容解析与安全克隆；输出供预览和帖子页共用的评论记录。

interface ReplyMetadata {
  targetFloor: number;
  targetUser: string;
}

interface SsrCommentCounts {
  like: number | null;
  chicken: number | null;
  dislike: number | null;
  liked: boolean;
  chickened: boolean;
  disliked: boolean;
  /** 收藏只存在于帖子级 SSR 数据，由内容解析后的调用方补写。 */
  favorite?: number | null;
  collected?: boolean;
}

export interface CommentRecord {
  floor: number;
  page: number;
  postId: string;
  index: number;
  current: boolean;
  isMine: boolean;
  pinned: boolean;
  author: string;
  reply: ReplyMetadata | null;
  counts: SsrCommentCounts | null;
  /** SSR 里保存的原始 markdown，供脚本内联编辑回填。 */
  markdown: string | null;
  node: Element | null;
  html: string | null;
  parent: CommentRecord | null;
  children: CommentRecord[];
}

export interface CommentRecordOptions {
  keepCommentMenu?: boolean;
  state?: SsrState | null;
  getCurrentUserUid?: () => string | null;
}

interface ContentParserDeps {
  documentObj: Document;
  qs: (root: ParentNode | null | undefined, selector: string) => Element | null;
  qsa: (root: ParentNode | null | undefined, selector: string) => Element[];
  parseSameOriginUrl: (rawUrl: string, base?: string) => URL | null;
  getPostInfo: (rawUrl: string) => { postId: string; page: number } | null;
  safePositiveInt: (value: unknown) => number | null;
  getFloor: (item: Element | null | undefined) => number | null;
  getCommentId: (item: Element | null | undefined) => number | null;
  getAuthorName: (item: Element) => string;
  getPostContent: (item: Element) => Element | null;
  getCurrentUserUid: () => string | null;
}

function createContentParser({
  documentObj,
  qs,
  qsa,
  parseSameOriginUrl,
  getPostInfo,
  safePositiveInt,
  getFloor,
  getCommentId,
  getAuthorName,
  getPostContent,
  getCurrentUserUid,
}: ContentParserDeps) {
const ssrCommentIndexes = new WeakMap<object, Map<string, SsrCommentEntry>>();

function findDirectCommentParts(item: Element): { meta: Element | null; content: Element | null; menu: Element | null } {
  let meta: Element | null = null;
  let content: Element | null = null;
  let menu: Element | null = null;
  for (let child = item.firstElementChild; child; child = child.nextElementSibling) {
    const cls = child.classList;
    if (!meta && cls.contains('nsk-content-meta-info')) meta = child;
    else if (!content && cls.contains('post-content')) content = child;
    else if (!menu && (cls.contains('comment-menu') || cls.contains('comment-actions'))) menu = child;
  }
  return { meta, content, menu };
}

function extractReplyMetadata(item: Element, postId: string, directContent?: Element | null): ReplyMetadata | null {
  const content = directContent !== undefined ? (directContent || getPostContent(item)) : getPostContent(item);
  const firstChild = content?.firstElementChild;
  const firstParagraph = firstChild && firstChild.localName === 'p' ? firstChild : null;
  if (!firstParagraph) return null;
  const firstText = firstParagraph.textContent?.trim() || '';
  if (firstText.charCodeAt(0) !== 64) return null; // '@'
  const match = /^@([^\s]+)\s+#([1-9]\d*)/.exec(firstText);
  if (!match) return null;
  const targetFloor = safePositiveInt(match[2]);
  if (targetFloor === null) return null;
  const links = firstParagraph.getElementsByTagName('a');
  let floorLink: Element | null = null;
  for (let i = 0; i < links.length; i += 1) {
    if (/^#\d+$/.test((links[i].textContent || '').trim())) {
      floorLink = links[i];
      break;
    }
  }
  if (floorLink) {
    const linkedUrl = parseSameOriginUrl(floorLink.getAttribute('href') || '');
    const linkedInfo = linkedUrl ? getPostInfo(linkedUrl.href) : null;
    if (linkedInfo && linkedInfo.postId !== String(postId)) return null;
  }
  return { targetFloor, targetUser: match[1].slice(0, 80) };
}

const PINNED_META_SELECTOR = '.hot-badge, .pined-comment-badge, [title="置顶"], [title*="HOT"], [class*="hot"]';

function isPinnedComment(item: Element, directMeta?: Element | null): boolean {
  if (directMeta !== undefined) {
    return Boolean(directMeta && directMeta.querySelector(PINNED_META_SELECTOR));
  }
  return Boolean(qs(item, '.nsk-content-meta-info .hot-badge, .nsk-content-meta-info .pined-comment-badge, .nsk-content-meta-info [title="置顶"], .nsk-content-meta-info [title*="HOT"], .nsk-content-meta-info [class*="hot"]'));
}

function hasOwnEditOption(item: Element | null | undefined, directMenu?: Element | null): boolean {
  if (directMenu !== undefined) {
    if (!directMenu) return false;
    for (let child = directMenu.firstElementChild; child; child = child.nextElementSibling) {
      if (child.classList.contains('menu-item') && (child.textContent || '').trim() === '编辑' && !child.getAttribute('data-xns-action')) {
        return true;
      }
    }
    return false;
  }
  if (!item?.querySelector) return false;
  return qsa(item, ':scope > .comment-menu > .menu-item, :scope > .comment-actions > .menu-item')
    .some((el) => (el.textContent || '').trim() === '编辑' && !el.getAttribute('data-xns-action'));
}

function extractAuthorInfo(item: Element, directMeta: Element | null): { author: string; authorUid: string | null } {
  if (directMeta) {
    const links = directMeta.getElementsByTagName('a');
    let authorLink: Element | null = null;
    let uid: string | null = null;
    for (let i = 0; i < links.length; i += 1) {
      const link = links[i];
      const href = link.getAttribute('href') || '';
      const isAuthor = link.classList.contains('author-name');
      const spaceIdx = href.indexOf('/space/');
      if (!authorLink && (isAuthor || spaceIdx >= 0)) authorLink = link;
      if (uid === null && spaceIdx >= 0) {
        const match = /\/space\/(\d+)/.exec(href);
        if (match) uid = match[1];
      }
      if (authorLink && uid !== null) break;
    }
    const profileName = authorLink?.textContent?.trim();
    if (profileName) return { author: profileName.slice(0, 80), authorUid: uid };
    const imgs = directMeta.getElementsByTagName('img');
    for (let i = 0; i < imgs.length; i += 1) {
      const alt = imgs[i].getAttribute('alt')?.trim();
      if (alt) return { author: alt.slice(0, 80), authorUid: uid };
    }
    return { author: '该用户', authorUid: uid };
  }
  return { author: getAuthorName(item), authorUid: getCommentAuthorUid(item) };
}

function getCommentAuthorUid(item: Element): string | null {
  try {
    const author = qs(item, '.nsk-content-meta-info a[href*="/space/"], .author-name, a[href*="/space/"]');
    const match = (author?.getAttribute('href') || '').match(/\/space\/(\d+)/);
    return match ? match[1] : null;
  } catch { return null; }
}

function getStateUserUid(state: SsrState | null | undefined): string | null {
  const user = state?.user;
  const value = user && (user.id ?? user.uid ?? user.userId ?? user.memberId ?? user.member_id);
  return value === undefined || value === null ? null : String(value);
}

function getCommentRecord(item: Element, postId: string, page: number, index: number, current: boolean, options: CommentRecordOptions = {}): CommentRecord | null {
  const floor = getFloor(item);
  if (floor === null) return null;
  const node = current ? item : sanitizeImportedNode(item, { keepCommentMenu: options.keepCommentMenu, deferImages: true });
  if (!node) return null;
  const commentId = getCommentId(item);
  const currentUserUid = (typeof options.getCurrentUserUid === 'function' ? options.getCurrentUserUid() : getCurrentUserUid())
    || getStateUserUid(options.state);
  const { meta, content, menu } = findDirectCommentParts(item);
  const { author, authorUid } = extractAuthorInfo(item, meta);
  return {
    floor, page, postId, index, current,
    isMine: hasOwnEditOption(item, menu) || (currentUserUid !== null && (authorUid ?? getCommentAuthorUid(item)) === currentUserUid),
    pinned: isPinnedComment(item, meta),
    author,
    reply: extractReplyMetadata(item, postId, content),
    counts: commentId !== null && options.state ? getSsrCommentCounts(options.state, commentId) : null,
    markdown: commentId !== null && options.state ? getSsrCommentMarkdown(options.state, commentId) : null,
    // 跨页评论在原版布局下不会展示；虚拟楼层流只保留经过清洗的 HTML，
    // 需要进入活动窗口时再物化成节点。
    node: current ? node : null,
    html: current ? null : node.outerHTML,
    parent: null, children: [],
  };
}

/**
 * 批量提取离线 DOMParser 文档中的远端评论记录：
 * 先提取每条评论的元数据，再整表只调用一次 DOMPurify（IN_PLACE）并逐条套用策略后序列化，
 * 免去逐条 outerHTML -> 二次 DOM 解析 -> adoptNode 开销。
 */
function collectDetachedPageRecords(
  root: Document,
  postId: string,
  page: number,
  options: CommentRecordOptions = {},
): CommentRecord[] {
  const list = findCommentList(root);
  if (!list) return [];
  const rawItems: Element[] = [];
  for (let child = list.firstElementChild; child; child = child.nextElementSibling) {
    if (child.matches?.(SELECTORS.commentItem)) rawItems.push(child);
  }
  if (rawItems.length === 0) return [];
  const currentUserUid = (typeof options.getCurrentUserUid === 'function' ? options.getCurrentUserUid() : getCurrentUserUid())
    || getStateUserUid(options.state);
  const metaList: Array<{
    item: Element;
    floor: number;
    index: number;
    isMine: boolean;
    pinned: boolean;
    author: string;
    reply: ReplyMetadata | null;
    counts: SsrCommentCounts | null;
    markdown: string | null;
  }> = [];
  for (let index = 0; index < rawItems.length; index += 1) {
    const item = rawItems[index];
    const floor = getFloor(item);
    if (floor === null) continue;
    const commentId = getCommentId(item);
    const { meta, content, menu } = findDirectCommentParts(item);
    const { author, authorUid } = extractAuthorInfo(item, meta);
    metaList.push({
      item,
      floor,
      index,
      isMine: hasOwnEditOption(item, menu) || (currentUserUid !== null && (authorUid ?? getCommentAuthorUid(item)) === currentUserUid),
      pinned: isPinnedComment(item, meta),
      author,
      reply: extractReplyMetadata(item, postId, content),
      counts: commentId !== null && options.state ? getSsrCommentCounts(options.state, commentId) : null,
      markdown: commentId !== null && options.state ? getSsrCommentMarkdown(options.state, commentId) : null,
    });
  }
  if (metaList.length === 0) return [];
  sanitizeDetachedCommentList(list);
  const sanitizeOptions = { keepCommentMenu: options.keepCommentMenu, deferImages: true };
  const records: CommentRecord[] = [];
  for (let i = 0; i < metaList.length; i += 1) {
    const m = metaList[i];
    if (m.item.parentNode !== list) continue;
    applyNodeSeekSanitizePolicy(m.item, sanitizeOptions);
    records.push({
      floor: m.floor,
      page,
      postId,
      index: m.index,
      current: false,
      isMine: m.isMine,
      pinned: m.pinned,
      author: m.author,
      reply: m.reply,
      counts: m.counts,
      markdown: m.markdown,
      node: null,
      html: m.item.outerHTML,
      parent: null,
      children: [],
    });
  }
  return records;
}

let scratchTemplate: HTMLTemplateElement | null = null;

function materializeCommentNode(record: CommentRecord | null | undefined): Element | null {
  if (record?.node) return record.node;
  if (typeof record?.html !== 'string' || !record.html) return null;
  if (!scratchTemplate) scratchTemplate = documentObj.createElement('template');
  scratchTemplate.innerHTML = record.html;
  const node = scratchTemplate.content.firstElementChild || null;
  if (node) node.remove();
  record.node = node;
  if (node && record.html.includes('data-xns-deferred-src')) {
    restoreDeferredImageSources(node);
  }
  return node;
}

// 远端评论进入活动窗口时必须先恢复图片源地址，再交给图片灯箱/内容增强绑定事件。
// 否则节点虽然已经物化，浏览器仍会把 data-xns-deferred-src 当作没有 src，显示破图占位。
function restoreDeferredImageSources(root: Element | null): void {
  if (!root) return;
  if (root.localName === 'img') {
    const source = root.getAttribute('data-xns-deferred-src');
    if (source !== null) {
      if (source && !root.getAttribute('src')) root.setAttribute('src', source);
      root.removeAttribute('data-xns-deferred-src');
    }
  }
  const images = root.getElementsByTagName('img');
  for (let i = 0; i < images.length; i += 1) {
    const image = images[i];
    const source = image.getAttribute('data-xns-deferred-src');
    if (source === null) continue;
    if (source && !image.getAttribute('src')) image.setAttribute('src', source);
    image.removeAttribute('data-xns-deferred-src');
  }
}

function releaseCommentNode(record: CommentRecord | null | undefined): void {
  if (record && !record.current) record.node = null;
}

function releaseCommentHtml(record: CommentRecord | null | undefined): void {
  if (record && !record.current && record.node) record.html = null;
}

function getSsrCommentEntry(stateValue: SsrState | null | undefined, commentId: number): SsrCommentEntry | null {
  if (!stateValue || typeof stateValue !== 'object') return null;
  let index = ssrCommentIndexes.get(stateValue);
  if (!index) {
    const built = new Map<string, SsrCommentEntry>();
    const comments = stateValue?.postData?.comments;
    if (Array.isArray(comments)) {
      comments.forEach((item) => {
        if (item?.commentId !== undefined && item?.commentId !== null && !built.has(String(item.commentId))) {
          built.set(String(item.commentId), item);
        }
      });
    }
    index = built;
    ssrCommentIndexes.set(stateValue, index);
  }
  return index.get(String(commentId)) || null;
}

function getSsrCommentCounts(stateValue: SsrState | null | undefined, commentId: number): SsrCommentCounts | null {
  const comment = getSsrCommentEntry(stateValue, commentId);
  if (!comment) return null;
  return {
    like: safeCount(comment.upvoteCount), chicken: safeCount(comment.likeCount), dislike: safeCount(comment.dislikeCount),
    liked: Boolean(comment.upvoted), chickened: Boolean(comment.liked), disliked: Boolean(comment.disliked),
  };
}

function getSsrCommentMarkdown(stateValue: SsrState | null | undefined, commentId: number): string | null {
  const comment = getSsrCommentEntry(stateValue, commentId);
  return typeof comment?.markdown === 'string' ? comment.markdown : null;
}

  return Object.freeze({
    sanitizeImportedNode,
    extractReplyMetadata,
    isPinnedComment,
    hasOwnEditOption,
    getCommentAuthorUid,
    getCommentRecord,
    collectDetachedPageRecords,
    materializeCommentNode,
    releaseCommentNode,
    releaseCommentHtml,
    getSsrCommentCounts,
  });
}

const xnsContentParser = createContentParser({
  documentObj: document,
  qs,
  qsa,
  parseSameOriginUrl,
  getPostInfo,
  safePositiveInt,
  getFloor,
  getCommentId,
  getAuthorName,
  getPostContent,
  getCurrentUserUid,
});
const { collectDetachedPageRecords, getCommentRecord, getSsrCommentCounts, materializeCommentNode, releaseCommentNode } = xnsContentParser;

export { collectDetachedPageRecords, getCommentRecord, getSsrCommentCounts, materializeCommentNode, releaseCommentNode, sanitizeImportedNode };
export type { SsrCommentCounts, SsrCommentEntry, SsrState };
