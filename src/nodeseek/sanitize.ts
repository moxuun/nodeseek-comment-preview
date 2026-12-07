import createDOMPurify from 'dompurify';
import { getSafeUrlAttribute } from '../core/dom.js';

interface SanitizeOptions {
  keepCommentMenu?: boolean;
  deferImages?: boolean;
}

const forbiddenTags = ['script', 'style', 'link', 'meta', 'base', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'select', 'option', 'button'];
const forbiddenTagSet = new Set(forbiddenTags);
const forbiddenAttributes = ['style', 'srcdoc', 'srcset', 'formaction', 'contenteditable', 'ping'];
const LOCAL_FRAGMENT_RE = /^#[\w:.-]+$/;

let fragmentPurifier: ReturnType<typeof createDOMPurify> | null = null;
let inPlacePurifier: ReturnType<typeof createDOMPurify> | null = null;

function getFragmentPurifier(): ReturnType<typeof createDOMPurify> {
  if (!fragmentPurifier) {
    fragmentPurifier = createDOMPurify(window);
    fragmentPurifier.setConfig({
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: forbiddenTags,
      ADD_FORBID_CONTENTS: forbiddenTags,
      FORBID_ATTR: forbiddenAttributes,
      // NodeSeek icons reference the page's SVG symbols. Below, <use> is limited
      // to local fragments; external references are never restored.
      ADD_TAGS: ['use'],
    });
  }
  return fragmentPurifier;
}

function getInPlacePurifier(): ReturnType<typeof createDOMPurify> {
  if (!inPlacePurifier) {
    inPlacePurifier = createDOMPurify(window);
    inPlacePurifier.setConfig({
      IN_PLACE: true,
      FORBID_TAGS: forbiddenTags,
      ADD_FORBID_CONTENTS: forbiddenTags,
      FORBID_ATTR: forbiddenAttributes,
      ADD_TAGS: ['use'],
    });
  }
  return inPlacePurifier;
}

/** 对已经过 DOMPurify 净化的独立节点应用 NodeSeek 链接、图片与属性策略。 */
export function applyNodeSeekSanitizePolicy(imported: Element, options: SanitizeOptions = {}): void {
  const keepCommentMenu = Boolean(options.keepCommentMenu);
  const deferImages = Boolean(options.deferImages);
  const descendants = imported.querySelectorAll('*');
  for (let i = -1; i < descendants.length; i += 1) {
    const node = i < 0 ? imported : descendants[i];
    if (i >= 0 && !keepCommentMenu && (node.classList.contains('comment-menu') || node.classList.contains('comment-actions'))) {
      node.remove();
      continue;
    }
    const tag = node.localName;
    let deferredImgSrc: string | null = null;
    let hasAnchorLink = false;
    if (node.hasAttributes()) {
      const attrs = node.attributes;
      for (let j = attrs.length - 1; j >= 0; j -= 1) {
        const attr = attrs[j];
        const name = attr.name;
        if (name.startsWith('data-xns-')) {
          node.removeAttribute(name);
          continue;
        }
        // Root floor IDs are needed by replies and navigation; child IDs collide
        // with the live page and must not survive cloning.
        if (i >= 0 && name === 'id') {
          node.removeAttribute('id');
          continue;
        }
        if (name === 'href' || name === 'src' || name === 'poster' || name === 'xlink:href') {
          const value = attr.value;
          const trimmed = value.trim();
          const localFragment = LOCAL_FRAGMENT_RE.test(trimmed);
          const safeValue = tag === 'use'
            ? (localFragment ? trimmed : null)
            : name === 'xlink:href' && localFragment ? trimmed
            : getSafeUrlAttribute(name === 'poster' ? 'src' : name === 'xlink:href' ? 'href' : name, value);
          if (!safeValue) {
            node.removeAttribute(name);
          } else if (deferImages && tag === 'img' && name === 'src') {
            // The input's deferred attribute was forbidden above. Only sanitized
            // image URLs can enter this internal channel and later become src.
            deferredImgSrc = safeValue;
            node.removeAttribute(name);
          } else {
            if (safeValue !== value) node.setAttribute(name, safeValue);
            if (tag === 'a' && (name === 'href' || name === 'xlink:href')) hasAnchorLink = true;
          }
        }
      }
    }
    if (deferredImgSrc !== null) {
      node.setAttribute('data-xns-deferred-src', deferredImgSrc);
    }
    if (hasAnchorLink) {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if (tag === 'img') {
      node.setAttribute('loading', 'lazy');
      node.setAttribute('decoding', 'async');
      node.setAttribute('referrerpolicy', 'origin');
    }
  }
}

/**
 * 对 DOMParser 生成的离线评论列表执行按页批量原地净化：
 * 整页只调用一次 DOMPurify，免去逐条 outerHTML 序列化、二次解析和 adoptNode。
 */
export function sanitizeDetachedCommentList(list: Element | null | undefined): void {
  if (!list || forbiddenTagSet.has(list.localName.toLowerCase())) return;
  getInPlacePurifier().sanitize(list);
}

// DOMPurify handles untrusted markup. The following pass only applies NodeSeek's
// layout, link and image policies to the sanitized, detached copy.
export function sanitizeImportedNode(sourceNode: Element | null | undefined, options: SanitizeOptions = {}): Element | null {
  if (!sourceNode || forbiddenTagSet.has(sourceNode.localName.toLowerCase())) return null;
  const fragment = getFragmentPurifier().sanitize(sourceNode) as unknown as DocumentFragment;
  const imported = fragment.firstElementChild;
  if (!imported) return null;
  applyNodeSeekSanitizePolicy(imported, options);
  return document.adoptNode(imported);
}
