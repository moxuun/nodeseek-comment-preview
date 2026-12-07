// 评论虚拟列表：保留完整评论记录，只把视口附近的楼层物化成 DOM。
// 它不读取网络，也不改变楼层关系；帖子页和预览弹窗共用同一套窗口模型。

import type { ThreadLines } from '../comments/thread.js';
import type { CommentRecord } from '../nodeseek/content-parser.js';

/** 虚拟列表自己要用到的记录字段：稳定 key 只看这两个。 */
interface VirtualEntryRecord {
  postId?: string | number | null;
  floor?: number | string | null;
}

/**
 * 虚拟列表条目：楼层记录 + 渲染层算好的布局信息。
 * `index` 由 `setEntries` 写入；`depth`/`thread` 来自 flattenReplyTree，虚拟列表只原样搬运，
 * 不认识关系线本身——布局怎么用，由渲染层在 `onUpdate` 里决定。
 */
interface CommentVirtualEntry extends VirtualEntryRecord {
  record?: CommentRecord | null;
  depth?: number;
  thread?: ThreadLines | null;
  index?: number;
}

type VirtualizerViewport = Element | Window;

type RenderItem = (entry: CommentVirtualEntry, index: number) => HTMLElement | null;
type MountHook = (node: HTMLElement, entry: CommentVirtualEntry, index: number) => void;
type UpdateHook = (node: HTMLElement, entry: CommentVirtualEntry, index: number) => void;
type PinnedHook = (node: HTMLElement, entry: CommentVirtualEntry, index: number) => boolean;
type GetViewport = () => VirtualizerViewport | null;

/** 挂载了虚拟列表实例的宿主元素。 */
type VirtualizerHost = HTMLElement & { __xnsVirtualizer?: CommentVirtualizer };

type CreateElement = (tagName: string, className?: string, text?: string) => HTMLElement;

/** 允许注入测试替身的最小 window 契约。 */
interface VirtualizerWindow extends Window {
  ResizeObserver?: typeof ResizeObserver;
}

interface VirtualizerOptions {
  windowObj: VirtualizerWindow;
  documentObj: Document;
  createElement: CreateElement;
  estimatedHeight?: number;
  overscanScreens?: number;
}

interface VirtualizerSetupOptions {
  renderItem?: RenderItem;
  onMount?: MountHook;
  onUnmount?: MountHook;
  /**
   * `setEntries` 之后仍被复用的已挂载节点：条目的布局信息可能已经变了（例如跨页补全后
   * 楼层关系线要改），虚拟列表不会重跑 renderItem，这里通知渲染层按新条目重写一遍布局。
   */
  onUpdate?: UpdateHook;
  isPinned?: PinnedHook;
  getViewport?: GetViewport;
}

interface CommentVirtualizer {
  mount(host: VirtualizerHost, options?: VirtualizerSetupOptions): CommentVirtualizer;
  setEntries(entries: CommentVirtualEntry[] | null | undefined, options?: VirtualizerSetupOptions): void;
  scrollToIndex(index: number, behavior?: ScrollBehavior): HTMLElement | null;
  scrollToFloor(floor: number | string): HTMLElement | null;
  destroy(): void;
}

function createCommentVirtualizer({
  windowObj,
  documentObj,
  createElement,
  estimatedHeight = 150,
  overscanScreens = 2,
}: VirtualizerOptions): CommentVirtualizer {
  const defaultHeight = Math.max(1, Number(estimatedHeight) || 1);
  let host: VirtualizerHost | null = null;
  let entries: CommentVirtualEntry[] = [];
  let entryKeys: string[] = [];
  let itemHeights = new Float64Array(0);
  // Fenwick Tree (Binary Indexed Tree)：让 sumHeights 和 findIndexAtOffset 从 O(N) 降到 O(log N)。
  let bit = new Float64Array(1);
  let bitMask = 1;
  let renderItem: RenderItem | null = null;
  let onMount: MountHook | null = null;
  let onUnmount: MountHook | null = null;
  let onUpdate: UpdateHook | null = null;
  let isPinned: PinnedHook | null = null;
  let getViewport: GetViewport | null = null;
  let viewport: VirtualizerViewport | null = null;
  let frame = 0;
  let destroyed = false;
  let forceIndex: number | null = null;
  const mounted = new Map<number, HTMLElement>();
  const nodeToIndex = new Map<HTMLElement, number>();
  const floorToIndex = new Map<string, number>();
  const heights = new Map<string, number>();
  const hasVideoNodes = new WeakSet<HTMLElement>();
  const spacerPool: Array<{ el: HTMLElement; px: number }> = [];
  let cachedMarginRootClass = '';
  let cachedRootMargin = -1;
  let cachedChildMargin = -1;

  const keyOf = (entry: CommentVirtualEntry | null | undefined): string => {
    const record = entry?.record || entry;
    return `${record?.postId || ''}:${record?.floor ?? ''}`;
  };

  const isWindowViewport = (value: VirtualizerViewport | null | undefined): value is Window =>
    !value || value === windowObj || value === windowObj.window;

  function rebuildFenwick(): void {
    const n = entries.length;
    itemHeights = new Float64Array(n);
    bit = new Float64Array(n + 1);
    for (let i = 0; i < n; i += 1) {
      const h = Math.max(1, heights.get(entryKeys[i]) || defaultHeight);
      itemHeights[i] = h;
      const bitIndex = i + 1;
      bit[bitIndex] += h;
      const parent = bitIndex + (bitIndex & -bitIndex);
      if (parent <= n) bit[parent] += bit[bitIndex];
    }
    bitMask = 1;
    while ((bitMask << 1) <= n) bitMask <<= 1;
  }

  function updateItemHeight(index: number, nextHeight: number): void {
    if (index < 0 || index >= itemHeights.length) return;
    const clamped = Math.max(1, nextHeight);
    const delta = clamped - itemHeights[index];
    if (delta === 0) return;
    itemHeights[index] = clamped;
    for (let i = index + 1; i < bit.length; i += i & -i) bit[i] += delta;
  }

  function prefixSum(count: number): number {
    let total = 0;
    let i = Math.min(entries.length, Math.max(0, count));
    for (; i > 0; i -= i & -i) total += bit[i];
    return total;
  }

  function sumHeights(start: number, end: number): number {
    if (end <= start || entries.length === 0) return 0;
    return prefixSum(end) - prefixSum(start);
  }

  function findIndexAtOffset(offset: number): number {
    const n = entries.length;
    if (n === 0) return 0;
    const target = Math.max(0, Number(offset) || 0);
    let idx = 0;
    let acc = 0;
    for (let step = bitMask; step > 0; step >>= 1) {
      const next = idx + step;
      if (next <= n && acc + bit[next] <= target) {
        acc += bit[next];
        idx = next;
      }
    }
    return idx;
  }

  function resolveViewport(): VirtualizerViewport {
    const next = typeof getViewport === 'function' ? getViewport() : viewport;
    return next || windowObj;
  }

  function getHostOffset(nextViewport: VirtualizerViewport): number {
    if (isWindowViewport(nextViewport)) {
      return (host?.getBoundingClientRect?.().top || 0) + (Number(windowObj.scrollY) || 0);
    }
    const scrollTop = Math.max(0, Number(nextViewport.scrollTop) || 0);
    const hostRect = host?.getBoundingClientRect?.();
    const viewportRect = nextViewport.getBoundingClientRect?.();
    if (!hostRect || !viewportRect) return Math.max(0, Number(host?.offsetTop) || 0);
    return Math.max(0, hostRect.top - viewportRect.top - (Number(nextViewport.clientTop) || 0) + scrollTop);
  }

  function getViewportMetrics(): { start: number; end: number; height: number } {
    const nextViewport = resolveViewport();
    if (nextViewport !== viewport) bindViewport(nextViewport);
    if (isWindowViewport(nextViewport)) {
      const scrollTop = Number(windowObj.scrollY) || 0;
      const hostTop = getHostOffset(nextViewport);
      const height = Math.max(1, Number(windowObj.innerHeight) || 800);
      return { start: Math.max(0, scrollTop - hostTop), end: Math.max(0, scrollTop - hostTop) + height, height };
    }
    const height = Math.max(1, Number(nextViewport.clientHeight) || 800);
    const scrollTop = Math.max(0, Number(nextViewport.scrollTop) || 0);
    const start = Math.max(0, scrollTop - getHostOffset(nextViewport));
    return { start, end: start + height, height };
  }

  function acquireSpacer(slot: number, height: number): HTMLElement {
    const px = Math.max(0, Math.round(height));
    let item = spacerPool[slot];
    if (!item) {
      const el = createElement('li', 'xns-virtual-spacer');
      el.setAttribute('aria-hidden', 'true');
      el.style.height = `${px}px`;
      item = { el, px };
      spacerPool[slot] = item;
    } else if (item.px !== px) {
      item.px = px;
      item.el.style.height = `${px}px`;
    }
    return item.el;
  }

  function defaultPinned(node: HTMLElement | null): boolean {
    if (!node) return false;
    if (node.hasAttribute('data-xns-pinned')) return true;
    // 快速检查：绝大多数楼层没有展开的编辑器，只有子元素或属性存在时才进一步查询。
    for (let child = node.firstElementChild; child; child = child.nextElementSibling) {
      if (child.classList.contains('xns-preview-composer')) return true;
    }
    if (node.querySelector('[aria-expanded="true"]')) return true;
    if (hasVideoNodes.has(node)) {
      const videos = node.getElementsByTagName('video');
      for (let i = 0; i < videos.length; i += 1) {
        if (!videos[i].paused) return true;
      }
    }
    return false;
  }

  function scheduleRender(): void {
    if (destroyed || frame) return;
    frame = windowObj.requestAnimationFrame(() => {
      frame = 0;
      renderWindow();
    });
  }

  function getVerticalMargin(node: HTMLElement): number {
    const rootClass = documentObj.documentElement?.className || '';
    if (rootClass !== cachedMarginRootClass) {
      cachedMarginRootClass = rootClass;
      cachedRootMargin = -1;
      cachedChildMargin = -1;
    }
    const isChild = node.classList.contains('xns-comment-child');
    const cached = isChild ? cachedChildMargin : cachedRootMargin;
    if (cached >= 0) return cached;
    let margin = 0;
    try {
      const style = windowObj.getComputedStyle(node);
      margin = (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0);
    } catch {
      // 测试替身可能没有 getComputedStyle；此时使用 border box 高度即可。
      return 0;
    }
    if (isChild) cachedChildMargin = margin;
    else cachedRootMargin = margin;
    return margin;
  }

  function measureNode(node: HTMLElement | null, borderBoxHeight?: number): number {
    if (!node) return 0;
    let height: number;
    if (typeof borderBoxHeight === 'number' && borderBoxHeight > 0) {
      height = borderBoxHeight;
    } else if (node.getBoundingClientRect) {
      height = node.getBoundingClientRect().height;
    } else {
      return 0;
    }
    return Math.max(1, height + getVerticalMargin(node));
  }

  const resizeObserver: ResizeObserver | null = typeof windowObj.ResizeObserver === 'function'
    ? new windowObj.ResizeObserver((observations) => {
      let changed = false;
      for (let i = 0; i < observations.length; i += 1) {
        const observation = observations[i];
        const target = observation.target as HTMLElement;
        const index = nodeToIndex.get(target);
        if (index === undefined) continue;
        const key = entryKeys[index];
        // 优先使用 ResizeObserverEntry 自带的 borderBoxSize，避免触发额外同步回流。
        const boxHeight = observation.borderBoxSize?.[0]?.blockSize;
        const height = measureNode(target, boxHeight);
        if (Math.abs((heights.get(key) || 0) - height) > 1) {
          heights.set(key, height);
          updateItemHeight(index, height);
          changed = true;
        }
      }
      if (changed) scheduleRender();
    })
    : null;

  function unmount(index: number): void {
    const node = mounted.get(index);
    if (!node) return;
    resizeObserver?.unobserve(node);
    mounted.delete(index);
    nodeToIndex.delete(node);
    onUnmount?.(node, entries[index], index);
  }

  function reconcileHostChildren(targetChildren: HTMLElement[]): void {
    if (!host) return;
    // 快速路径：DOM 子节点序列完全一致时直接返回，零 DOM 写入。
    const currentChildren = host.childNodes;
    if (currentChildren.length === targetChildren.length) {
      let identical = true;
      for (let i = 0; i < targetChildren.length; i += 1) {
        if (currentChildren[i] !== targetChildren[i]) {
          identical = false;
          break;
        }
      }
      if (identical) return;
    }

    // 增量差异更新：只移除离开窗口的节点，原地保留仍在窗口里的楼层节点，
    // 避免每帧 replaceChildren 把几十条未变评论整批卸载再重新挂载。
    const targetSet = new Set<Node>(targetChildren);
    let child = host.firstChild;
    while (child) {
      const next = child.nextSibling;
      if (!targetSet.has(child)) host.removeChild(child);
      child = next;
    }
    let cursorNode: ChildNode | null = host.firstChild;
    for (let i = 0; i < targetChildren.length; i += 1) {
      const wanted = targetChildren[i];
      if (cursorNode === wanted) {
        cursorNode = cursorNode.nextSibling;
      } else {
        host.insertBefore(wanted, cursorNode);
      }
    }
  }

  function renderWindow(): void {
    if (destroyed || !host) return;
    if (!entries.length) {
      if (mounted.size > 0) {
        for (const index of Array.from(mounted.keys())) unmount(index);
      }
      if (host.firstChild) host.replaceChildren();
      return;
    }
    const metrics = getViewportMetrics();
    const overscan = Math.max(metrics.height, metrics.height * Math.max(0, Number(overscanScreens) || 0));
    let start = findIndexAtOffset(metrics.start - overscan);
    let end = findIndexAtOffset(metrics.end + overscan) + 1;
    if (start >= entries.length) start = Math.max(0, entries.length - 1);
    end = Math.min(entries.length, Math.max(start + 1, end));
    const pin = typeof isPinned === 'function' ? isPinned : defaultPinned;

    // 收集窗口范围外的保留索引（楼层跳转目标或被固定节点）；绝大多数情况为空。
    let extras: number[] | null = null;
    if (forceIndex !== null && forceIndex >= 0 && forceIndex < entries.length && (forceIndex < start || forceIndex >= end)) {
      extras = [forceIndex];
    }
    const toUnmount: number[] = [];
    mounted.forEach((node, index) => {
      if (index >= start && index < end) return;
      if (index === forceIndex) return;
      if (pin(node, entries[index], index)) {
        if (!extras) extras = [index];
        else extras.push(index);
      } else {
        toUnmount.push(index);
      }
    });
    for (let i = 0; i < toUnmount.length; i += 1) unmount(toUnmount[i]);

    // 构造有序的 desired 列表（大多数情况下 extras 为空，直接按 [start, end) 线性构造，无需 Set 和排序）。
    let desiredList: number[];
    if (!extras) {
      const count = end - start;
      desiredList = new Array<number>(count);
      for (let i = 0; i < count; i += 1) desiredList[i] = start + i;
    } else {
      const desiredSet = new Set<number>(extras);
      for (let i = start; i < end; i += 1) desiredSet.add(i);
      desiredList = Array.from(desiredSet).sort((a, b) => a - b);
    }

    const newlyMounted: Array<{ index: number; node: HTMLElement }> = [];
    for (let i = 0; i < desiredList.length; i += 1) {
      const index = desiredList[i];
      if (mounted.has(index)) continue;
      const node = renderItem?.(entries[index], index);
      if (!node) continue;
      mounted.set(index, node);
      nodeToIndex.set(node, index);
      newlyMounted.push({ index, node });
    }

    const targetChildren: HTMLElement[] = [];
    let spacerSlot = 0;
    let cursor = 0;
    for (let i = 0; i < desiredList.length; i += 1) {
      const index = desiredList[i];
      if (index > cursor) {
        targetChildren.push(acquireSpacer(spacerSlot, sumHeights(cursor, index)));
        spacerSlot += 1;
      }
      const node = mounted.get(index);
      if (node) targetChildren.push(node);
      cursor = index + 1;
    }
    if (cursor < entries.length) {
      targetChildren.push(acquireSpacer(spacerSlot, sumHeights(cursor, entries.length)));
    }
    reconcileHostChildren(targetChildren);

    if (newlyMounted.length > 0) {
      // 读写分离：先完成所有 DOM 写入（onMount + observe）。
      // 存在 ResizeObserver 时由浏览器在自然布局阶段回调精确 borderBoxSize，彻底避免强制同步回流；
      // 无 ResizeObserver（测试替身）时退回一次集中批量测量。
      for (let i = 0; i < newlyMounted.length; i += 1) {
        const { index, node } = newlyMounted[i];
        resizeObserver?.observe(node);
        onMount?.(node, entries[index], index);
        if (node.getElementsByTagName('video').length > 0) hasVideoNodes.add(node);
      }
      if (!resizeObserver) {
        for (let i = 0; i < newlyMounted.length; i += 1) {
          const { index, node } = newlyMounted[i];
          const height = measureNode(node);
          const key = entryKeys[index];
          if (Math.abs((heights.get(key) || 0) - height) > 1) {
            heights.set(key, height);
            updateItemHeight(index, height);
          }
        }
      }
    }
  }

  function bindViewport(nextViewport: VirtualizerViewport): void {
    if (nextViewport === viewport) return;
    if (viewport?.removeEventListener) {
      viewport.removeEventListener('scroll', scheduleRender);
      viewport.removeEventListener('load', scheduleRender, true);
      viewport.removeEventListener('error', scheduleRender, true);
    }
    viewport = nextViewport || windowObj;
    viewport?.addEventListener?.('scroll', scheduleRender, { passive: true });
    // 预览正文位于虚拟列表之前。长图完成加载后列表的内容坐标会变化，
    // load/error 不冒泡，因此使用捕获阶段重新计算活动窗口。
    viewport?.addEventListener?.('load', scheduleRender, true);
    viewport?.addEventListener?.('error', scheduleRender, true);
  }

  function setEntries(nextEntries: CommentVirtualEntry[] | null | undefined, options: VirtualizerSetupOptions = {}): void {
    if (destroyed) return;
    if (typeof options.renderItem === 'function') renderItem = options.renderItem;
    if (typeof options.onMount === 'function') onMount = options.onMount;
    if (typeof options.onUnmount === 'function') onUnmount = options.onUnmount;
    if (typeof options.onUpdate === 'function') onUpdate = options.onUpdate;
    if (typeof options.isPinned === 'function') isPinned = options.isPinned;
    if (typeof options.getViewport === 'function') getViewport = options.getViewport;
    const rawList = Array.isArray(nextEntries) ? nextEntries : [];
    const n = rawList.length;
    const normalized = new Array<CommentVirtualEntry>(n);
    const nextEntryKeys = new Array<string>(n);
    const nextKeys = new Set<string>();
    floorToIndex.clear();
    for (let index = 0; index < n; index += 1) {
      const entry = rawList[index];
      const item: CommentVirtualEntry = { ...entry, index };
      normalized[index] = item;
      const key = keyOf(item);
      nextEntryKeys[index] = key;
      nextKeys.add(key);
      const floor = item.record?.floor;
      if (floor !== undefined && floor !== null) {
        const floorKey = String(floor);
        if (!floorToIndex.has(floorKey)) floorToIndex.set(floorKey, index);
      }
    }
    const staleIndices: number[] = [];
    mounted.forEach((_, index) => {
      const oldKey = entryKeys[index];
      const nextKey = nextEntryKeys[index];
      if (!nextKeys.has(oldKey) || oldKey !== nextKey) staleIndices.push(index);
    });
    for (let i = 0; i < staleIndices.length; i += 1) unmount(staleIndices[i]);
    entries = normalized;
    entryKeys = nextEntryKeys;
    rebuildFenwick();
    // 复用的节点不会重跑 renderItem：先让渲染层按新条目刷新一遍布局，再排窗口。
    mounted.forEach((node, index) => onUpdate?.(node, entries[index], index));
    host?.classList.add('xns-virtual-list');
    host?.setAttribute('data-xns-virtual-count', String(entries.length));
    renderWindow();
  }

  function mount(nextHost: VirtualizerHost, options: VirtualizerSetupOptions = {}): CommentVirtualizer {
    if (destroyed) return api;
    host = nextHost;
    if (typeof options.renderItem === 'function') renderItem = options.renderItem;
    if (typeof options.onMount === 'function') onMount = options.onMount;
    if (typeof options.onUnmount === 'function') onUnmount = options.onUnmount;
    if (typeof options.onUpdate === 'function') onUpdate = options.onUpdate;
    if (typeof options.isPinned === 'function') isPinned = options.isPinned;
    if (typeof options.getViewport === 'function') getViewport = options.getViewport;
    host?.classList.add('xns-virtual-list');
    host?.setAttribute('data-xns-virtual-count', String(entries.length));
    if (host) host.__xnsVirtualizer = api;
    renderWindow();
    return api;
  }

  function scrollToIndex(index: number, behavior: ScrollBehavior = 'smooth'): HTMLElement | null {
    if (!host || index < 0 || index >= entries.length) return null;
    forceIndex = index;
    renderWindow();
    const nextViewport = resolveViewport();
    const offset = sumHeights(0, index);
    if (isWindowViewport(nextViewport)) {
      const top = getHostOffset(nextViewport) + offset;
      windowObj.scrollTo?.({ top, behavior });
    } else {
      nextViewport.scrollTo?.({ top: getHostOffset(nextViewport) + offset, behavior });
    }
    forceIndex = null;
    scheduleRender();
    return mounted.get(index) || null;
  }

  function scrollToFloor(floor: number | string): HTMLElement | null {
    const index = floorToIndex.get(String(floor));
    // 先同步定位并物化目标，再由调用方负责高亮；否则平滑滚动尚未改变
    // scrollTop 时，下一帧可能把刚物化的目标误判为屏外节点。
    return index === undefined ? null : scrollToIndex(index, 'auto');
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    if (frame) windowObj.cancelAnimationFrame(frame);
    if (viewport?.removeEventListener) {
      viewport.removeEventListener('scroll', scheduleRender);
      viewport.removeEventListener('load', scheduleRender, true);
      viewport.removeEventListener('error', scheduleRender, true);
    }
    resizeObserver?.disconnect();
    for (const index of Array.from(mounted.keys())) unmount(index);
    mounted.clear();
    nodeToIndex.clear();
    floorToIndex.clear();
    spacerPool.length = 0;
    if (host?.__xnsVirtualizer === api) delete host.__xnsVirtualizer;
    host?.classList.remove('xns-virtual-list');
    host?.removeAttribute('data-xns-virtual-count');
    host?.replaceChildren();
  }

  const api: CommentVirtualizer = Object.freeze({ mount, setEntries, scrollToIndex, scrollToFloor, destroy });
  return api;
}

/**
 * 销毁 root 里仍在运行的虚拟列表。
 * 虚拟列表把实例写在自己的挂载目标上（目标带 .xns-virtual-list 类），正文整体换新或弹窗关闭时
 * 必须调用一次：它的 scroll/load/error 监听挂在长期存在的视口容器上，ResizeObserver 也还盯着旧节点，
 * 不销毁就会随每次刷新累积，之后每次滚动都白白重排一份已经脱离文档的列表。
 */
function destroyVirtualLists(root: ParentNode | null | undefined): void {
  if (!root) return;
  root.querySelectorAll<VirtualizerHost>('.xns-virtual-list').forEach((host) => {
    host.__xnsVirtualizer?.destroy();
  });
}

export { createCommentVirtualizer, destroyVirtualLists };
export type { CommentVirtualEntry, CommentVirtualizer, VirtualizerHost, VirtualizerSetupOptions, VirtualizerViewport };
