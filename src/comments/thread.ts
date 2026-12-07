import type { CommentRecord } from '../nodeseek/content-parser.js';

// 纯评论关系模型：不访问 DOM、不发请求，只根据楼层引用建立树。
function buildReplyTree(records: CommentRecord[]): CommentRecord[] {
  const n = records.length;
  if (n === 0) return [];
  const floorToIdx = new Map<number, number>();
  for (let i = 0; i < n; i += 1) {
    const record = records[i];
    floorToIdx.set(record.floor, i);
    record.parent = null;
    record.children = [];
  }
  const parentIdx = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i += 1) {
    const record = records[i];
    if (record.pinned) continue;
    const targetFloor = record.reply?.targetFloor;
    if (!targetFloor) continue;
    const targetIdx = floorToIdx.get(targetFloor);
    if (targetIdx !== undefined && targetIdx !== i) {
      const target = records[targetIdx];
      record.parent = target;
      parentIdx[i] = targetIdx;
      target.children.push(record);
    }
  }
  // 异常数据（两条楼层互相引用、多楼层成环）会形成没有根的环：环里的楼层永远进不了展示结果。
  // 用整型时间戳表（-1 = 已证明无环，>0 = 当前遍历轮次）实现 O(N) 破环，
  // 且保持与按 records 顺序逐条回溯完全一致的破边语义，保证每条记录都能被渲染。
  const state = new Int32Array(n);
  const path = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    if (parentIdx[i] < 0) {
      state[i] = -1;
      continue;
    }
    if (state[i] === -1) continue;
    const passId = i + 1;
    let cur = i;
    let pathLen = 0;
    let cyclic = false;
    while (cur >= 0) {
      const st = state[cur];
      if (st === -1) break;
      if (st === passId) {
        cyclic = true;
        break;
      }
      state[cur] = passId;
      path[pathLen] = cur;
      pathLen += 1;
      cur = parentIdx[cur];
    }
    if (cyclic) {
      const record = records[i];
      const parent = record.parent;
      if (parent) {
        const index = parent.children.indexOf(record);
        if (index >= 0) parent.children.splice(index, 1);
      }
      record.parent = null;
      parentIdx[i] = -1;
      state[i] = -1;
    } else {
      for (let k = 0; k < pathLen; k += 1) state[path[k]] = -1;
    }
  }
  const compareOrder = (a: CommentRecord, b: CommentRecord): number => (
    (a.page * 100_000 + a.index) - (b.page * 100_000 + b.index)
  );
  const roots: CommentRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    const record = records[i];
    if (record.children.length > 1) record.children.sort(compareOrder);
    if (!record.parent) roots.push(record);
  }
  if (roots.length > 1) {
    roots.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return compareOrder(a, b);
    });
  }
  return roots;
}

/**
 * 楼层关系线几何：供 preview/renderer.ts 的 applyThreadGeometry 与 ui/style.ts 画线用。
 * 竖线层级 k 代表“深度 k 的祖先的子女流”（x = 18k + 6，宽 3px）。
 */
interface ThreadLines {
  /** 需要贯穿整行（含上下各 3px 桥接）的竖线层级。 */
  full: number[];
  /** 父层竖线需要在本条目横线处收口的层级（-1 表示不收口）；本条是父层最后一条子楼层时用它。 */
  stop: number;
}

/** 楼层缩进的最大层级：更深的楼层压平到这一层，卡片缩进与竖线坐标共用这套映射。 */
const THREAD_LEVEL_LIMIT = 8;
/** 竖线最多画到哪一层；必须比缩进上限小 1，否则最深层的竖线会落到自己的卡片里。 */
const THREAD_COLUMN_LIMIT = THREAD_LEVEL_LIMIT - 1;

/** 真实深度 → 卡片缩进层级。 */
function threadLevel(depth: number): number {
  return Math.min(depth, THREAD_LEVEL_LIMIT);
}

/** 真实深度 → 竖线层级（“该深度的祖先的子女流”所在的列）。 */
function threadColumn(depth: number): number {
  return Math.min(depth, THREAD_COLUMN_LIMIT);
}

/** 展平后的楼层条目，供虚拟列表逐层渲染。 */
interface FlatEntry {
  record: CommentRecord;
  depth: number;
  /** 关系线几何，见 ThreadLines。 */
  thread: ThreadLines;
}

const EMPTY_FULL: number[] = [];

function flattenReplyTree(records: CommentRecord[]): FlatEntry[] {
  const flat: FlatEntry[] = [];
  const roots = buildReplyTree(records);
  // 深度优先展平，同时按树结构算出每行的关系线几何：
  // 子楼层不是父层最后一条时，父层竖线要贯穿子楼层整行（后面还有兄弟）；
  // 是最后一条时父层竖线只在子楼层横线处收口，否则没有后续兄弟也会垂出一条长线。
  // 层级统一经过 threadLevel/threadColumn 映射：超过缩进上限的深楼层被压平，
  // 卡片缩进与竖线坐标用的是同一套层级，不会出现线跑到卡片外面的情况。
  const stack: FlatEntry[] = [];
  for (let i = roots.length - 1; i >= 0; i -= 1) {
    stack.push({ record: roots[i], depth: 0, thread: { full: EMPTY_FULL, stop: -1 } });
  }
  while (stack.length > 0) {
    const entry = stack.pop()!;
    flat.push(entry);
    const children = entry.record.children;
    const childCount = children.length;
    if (childCount === 0) continue;
    const nextDepth = entry.depth + 1;
    const col = threadColumn(entry.depth);
    const parentFull = entry.thread.full;
    // 最后一条子楼层（索引 childCount - 1）不追加本层竖线，只在本行收口。
    stack.push({
      record: children[childCount - 1],
      depth: nextDepth,
      thread: { full: parentFull, stop: col },
    });
    if (childCount > 1) {
      // 同父层的所有非末条子楼层共享同一份不可变的 full 数组，避免按兄弟数重复分配。
      const nonLastFull = parentFull.length ? parentFull.concat(col) : [col];
      const nonLastThread: ThreadLines = { full: nonLastFull, stop: -1 };
      for (let i = childCount - 2; i >= 0; i -= 1) {
        stack.push({
          record: children[i],
          depth: nextDepth,
          thread: nonLastThread,
        });
      }
    }
  }
  return flat;
}

/** 增量楼层合并器：O(C) 追加每页新评论，避免多页加载时每页 O(P*C) 全量重建 Map。 */
function createRecordMerger<T extends { floor: number; current?: boolean }>(
  initial?: ReadonlyArray<T | null | undefined> | null,
) {
  const byFloor = new Map<number, number>();
  const records: T[] = [];
  function add(group: ReadonlyArray<T | null | undefined> | null | undefined): T[] {
    if (!Array.isArray(group)) return records;
    for (let i = 0; i < group.length; i += 1) {
      const record = group[i];
      if (!record) continue;
      const key = record.floor;
      const existingIndex = byFloor.get(key);
      if (existingIndex === undefined) {
        byFloor.set(key, records.length);
        records.push(record);
      } else if (record.current) {
        records[existingIndex] = record;
      }
    }
    return records;
  }
  if (initial) add(initial);
  return { records, add };
}

function mergeCommentRecords<T extends { floor: number; current?: boolean }>(
  ...groups: Array<ReadonlyArray<T | null | undefined> | null | undefined>
): T[] {
  const merger = createRecordMerger<T>();
  for (let i = 0; i < groups.length; i += 1) merger.add(groups[i]);
  return merger.records;
}

export { createRecordMerger, flattenReplyTree, mergeCommentRecords, THREAD_COLUMN_LIMIT, threadLevel };
export type { FlatEntry, ThreadLines };
