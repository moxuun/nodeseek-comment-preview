import { ANSI_BG_HEX, ANSI_BRIGHT_HEX, ANSI_COLORS, ANSI_FG_HEX, STYLE_ID } from '../core/config.js';
import { XNS_PREVIEW_SHELL_STYLES } from './preview-shell-style.js';
import { XNS_SETTINGS_STYLES } from './settings-style.js';
import { XNS_STYLE_TOKENS } from './tokens.js';

/** 样式注入依赖；样式文本是构建期静态资源，运行时只负责一次性安装。 */
interface StyleInstallerDeps {
  documentObj: Document;
  styleId: string;
  ansiColors: readonly string[];
  ansiFgHex: readonly string[];
  ansiBgHex: readonly string[];
  ansiBrightHex: readonly string[];
  styleTokens: string;
  settingsStyles: string;
  previewShellStyles: string;
}

// 全局样式注入。样式是构建期静态资源，运行时只负责一次性安装。
function createStyleInstaller({ documentObj, styleId, ansiColors, ansiFgHex, ansiBgHex, ansiBrightHex, styleTokens, settingsStyles, previewShellStyles }: StyleInstallerDeps) {
function ansiRulesFor(prefix: string, property: string, hexes: readonly string[]): string {
  return ansiColors.map((name, index) => `.xns-preview-content .xns-ansi-${prefix}-${name} { ${property}:${hexes[index]}; }`).join(' ');
}

function installStyle(): void {
  if (documentObj.getElementById(styleId)) return;
  const style = documentObj.createElement('style');
  style.id = styleId;
  style.textContent = `
      ${styleTokens}
      ${settingsStyles}
      ${previewShellStyles}
      .xns-post-toolbar, .xns-post-toolbar * { box-sizing: border-box; }
      /* 右侧垂直居中停靠：右下角是站点自己的上下跳转按钮列（#fast-nav-button-group 固定在
         bottom:40px，三个按钮向上叠到约 160px），右上角是个人信息卡片，第三方插件也习惯往
         上下两个角堆控件。居中后两头都让开，只和右侧栏中段的卡片同高。 */
      .xns-post-toolbar { position:fixed; top:50%; right:14px; transform:translateY(-50%); z-index:1000; display:flex; align-items:center; flex-wrap:wrap; gap:7px; max-width:calc(100vw - 28px); margin:0; padding:6px 8px; border:1px solid var(--xns-divider); border-radius:12px; color:var(--xns-text); background:var(--xns-toolbar-bg); backdrop-filter:blur(12px) saturate(1.2); -webkit-backdrop-filter:blur(12px) saturate(1.2); font:12.5px/1.3 var(--xns-font-sans); box-shadow:var(--xns-float-shadow); transition:box-shadow .18s ease,border-color .18s ease; }
      .xns-post-toolbar button { padding:5px 10px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:transparent; cursor:pointer; font:500 12px/1.2 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,transform .1s ease; }
      .xns-post-toolbar button:hover, .xns-post-toolbar button:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-post-toolbar button:active { transform:scale(.97); }
      .xns-post-toolbar button[aria-pressed="true"] { color:var(--xns-accent-strong); border-color:var(--xns-accent-border); background:var(--xns-accent-tint); }
      .xns-post-mode-switch { display:inline-flex; gap:2px; padding:3px; border:1px solid var(--xns-divider); border-radius:9px; background:var(--xns-accent-soft); }
      .xns-post-mode-switch button { padding:4px 10px; border:0; border-radius:6px; color:var(--xns-muted); background:transparent; }
      .xns-post-mode-switch button:hover, .xns-post-mode-switch button:focus-visible { border-color:transparent; color:var(--xns-text); background:var(--xns-accent-soft); }
      .xns-post-mode-switch button[aria-pressed="true"] { border-color:transparent; color:var(--xns-accent-strong); background:var(--xns-surface); font-weight:600; box-shadow:0 1px 3px rgba(15,23,42,.12),0 0 0 .5px rgba(15,23,42,.05); }
      .xns-post-refresh:disabled { opacity:.55; cursor:default; }
      .xns-toolbar-status { display:inline-flex; align-items:center; gap:6px; max-width:min(62vw,720px); min-width:0; margin-left:auto; padding:0 4px; overflow:hidden; color:var(--xns-muted); font-size:12px; font-variant-numeric:tabular-nums; text-overflow:ellipsis; white-space:nowrap; }
      .xns-toolbar-status.is-loading::before { width:9px; height:9px; flex:0 0 9px; border:2px solid var(--xns-accent-border); border-top-color:var(--xns-accent); border-radius:50%; content:""; animation:xns-spin .85s linear infinite; }
      .xns-toolbar-status.is-failed { color:var(--xns-danger); }
      .xns-loading, .xns-status { margin:10px 0; padding:10px 14px; border:1px solid var(--xns-divider); border-radius:10px; color:var(--xns-muted); background:var(--xns-surface-muted); font:13px/1.45 var(--xns-font-sans); }
      .xns-comment-root[data-xns-floor], .xns-comment-child[data-xns-floor] { position:relative; }
      .xns-preview-thread .floor-link-wrapper, .xns-preview-content .floor-link-wrapper { position:absolute; top:9px; right:10px; }
      .xns-preview-thread .floor-link-wrapper .floor-link, .xns-preview-content .floor-link-wrapper .floor-link { display:inline-flex; align-items:center; padding:2px 7px; border-radius:999px; color:var(--xns-muted); background:var(--xns-accent-soft); font-size:12px; font-weight:500; font-variant-numeric:tabular-nums; line-height:18px; text-decoration:none; cursor:pointer; transition:color .14s ease,background-color .14s ease; }
      .xns-preview-thread .floor-link-wrapper .floor-link:hover, .xns-preview-thread .floor-link-wrapper .floor-link:focus-visible, .xns-preview-content .floor-link-wrapper .floor-link:hover, .xns-preview-content .floor-link-wrapper .floor-link:focus-visible { color:var(--xns-accent-strong); background:var(--xns-accent-tint); outline:none; }
      /* 楼中楼：每个子楼层都是一张和顶层楼层外观相同的卡片，
         整张卡片按层级右移 18px（margin-left = --xns-indent），层级一眼可见。
         关系线画在卡片左侧的空白里，由 ::before 覆盖层承载：覆盖层向左越出一整段缩进（再补回卡片边框宽度），
         于是它的左边缘与列表左边缘对齐，坐标仍与 JS（renderer.ts 的 applyThreadGeometry）一致：
         - 竖线逐层一条 3px 宽（x = 18k + 6，同官方 blockquote 竖线宽度），--xns-thread-columns 由 JS 按树结构生成：
           祖先里还有后续兄弟的层级贯穿整行（上下各溢出 3px 跨过 3px 条目间隙，同层竖线严丝合缝）；
         - 本层竖线不画在自己的卡片里（卡片不透底，画在本行会变成卡片内部的一条装饰线），它出现在子楼层的行上；
         - 9px 短横线从父层竖线右边缘（18(d-1) + 9）接到卡片左边缘，高度对准第一行（作者/时间）的垂直中心；
         - 本条是父层最后一条子楼层时，父层竖线不贯穿本行，只用 --xns-thread-stop-* 画到横线处（不空垂一条长线）；
         - content-visibility 必须回到 visible：外层卡片的 contain:paint 会把越出卡片左侧的竖线整体裁掉。 */
      .xns-preview-thread > .content-item.xns-comment-child { --xns-thread-elbow: 15px; position:relative; content-visibility:visible; margin:3px 0 0 var(--xns-indent, 0px); }
      .xns-preview-thread > .content-item.xns-comment-child::before { content:''; position:absolute; left:calc(-1 * var(--xns-indent, 0px) - var(--xns-card-border)); top:-3px; width:calc(100% + var(--xns-indent, 0px) + var(--xns-card-border)); height:calc(100% + 6px); pointer-events:none; background-image:var(--xns-thread-columns, none), linear-gradient(var(--xns-thread-line), var(--xns-thread-line)), linear-gradient(var(--xns-thread-line), var(--xns-thread-line)); background-repeat:no-repeat; background-size:100% 100%, 9px 3px, var(--xns-thread-stop-width, 0px) 21px; background-position:0 0, calc(var(--xns-indent, 0px) - 9px) var(--xns-thread-elbow), var(--xns-thread-stop-x, 0px) 0; }
      .xns-reply-list { margin:6px 0 0 !important; padding:0 !important; list-style:none !important; }
      .xns-floor-highlight { animation:xns-floor-highlight 1.8s ease both; }
      @keyframes xns-floor-highlight { 0%,100%{box-shadow:none} 20%{box-shadow:0 0 0 3px var(--xns-focus-ring),0 0 0 1px var(--xns-accent)} }
      .xns-preview-content { font-family:var(--xns-font-sans); font-size:14px; line-height:1.58; }
      .xns-preview-content pre { box-sizing:border-box; max-width:100%; overflow:auto; white-space:pre; }
      .xns-preview-content pre.xns-code-block { position:relative !important; margin:8px 0; padding:12px 68px 12px 14px; border:1px solid var(--xns-code-border); border-radius:9px; color:var(--xns-code-text); background:var(--xns-code-bg); font:12.5px/1.6 var(--xns-font-mono); }
      .xns-preview-content pre.xns-code-block code { font:inherit; background:transparent; }
      .xns-preview-content .xns-code-copy-btn { position:absolute; top:7px; right:8px; z-index:2; padding:3px 9px; border:1px solid var(--xns-divider); border-radius:6px; color:var(--xns-muted); background:var(--xns-surface); cursor:pointer; font:500 11.5px/1.25 var(--xns-font-sans); opacity:.92; transition:background-color .15s ease,color .15s ease,border-color .15s ease,opacity .15s ease; }
      .xns-preview-content .xns-code-copy-btn:hover, .xns-preview-content .xns-code-copy-btn:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent-strong); background:var(--xns-accent-tint); opacity:1; outline:none; }
      .xns-preview-content .xns-code-copy-btn.xns-copy-failed { border-color:transparent; color:#fff; background:var(--xns-danger); }
      ${ansiRulesFor('fg', 'color', ansiFgHex)}
      ${ansiRulesFor('fg-bright', 'color', ansiBrightHex)}
      ${ansiRulesFor('bg', 'background', ansiBgHex)}
      ${ansiRulesFor('bg-bright', 'background', ansiBrightHex)}
      .xns-preview-content .xns-ansi-bold { font-weight:700; } .xns-preview-content .xns-ansi-dim { opacity:.72; } .xns-preview-content .xns-ansi-italic { font-style:italic; } .xns-preview-content .xns-ansi-underline { text-decoration:underline; } .xns-preview-content .xns-ansi-strike { text-decoration:line-through; } .xns-preview-content .xns-ansi-hidden { visibility:hidden; } .xns-preview-content .xns-ansi-inverse { filter:invert(1); }
      .xns-preview-content .xns-markdown-tabs { margin:10px 0; overflow:hidden; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface-muted); }
      .xns-preview-content .xns-markdown-tabs-nav { display:flex; align-items:center; flex-wrap:wrap; gap:4px; padding:6px 8px; border-bottom:1px solid var(--xns-divider); background:var(--xns-accent-soft); }
      .xns-preview-content .xns-markdown-tab { padding:5px 11px; border:1px solid transparent; border-radius:7px; color:var(--xns-muted); background:transparent; cursor:pointer; font:500 12.5px/1.25 var(--xns-font-sans); transition:color .14s ease,background-color .14s ease,box-shadow .14s ease; }
      .xns-preview-content .xns-markdown-tab:hover, .xns-preview-content .xns-markdown-tab:focus-visible { color:var(--xns-text); background:var(--xns-accent-soft); outline:none; }
      .xns-preview-content .xns-markdown-tab.is-active { border-color:var(--xns-divider); color:var(--xns-accent-strong); background:var(--xns-surface); font-weight:600; box-shadow:0 1px 3px rgba(15,23,42,.08); }
      .xns-preview-content .xns-markdown-tab-panel { display:none; padding:10px 12px; }
      .xns-preview-content .xns-markdown-tab-panel.is-active { display:block; }
      .xns-preview-content .nsk-magic-tabs { margin:10px 0; overflow:hidden; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface-muted); }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title { display:inline-block; box-sizing:border-box; margin:0; padding:8px 14px; border:1px solid transparent; border-bottom:0; color:var(--xns-muted); background:transparent; cursor:pointer; font-size:13.5px; font-weight:500; line-height:1.3; vertical-align:bottom; transition:color .14s ease,background-color .14s ease; }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title:hover, .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title:focus-visible { color:var(--xns-accent); outline:none; }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title.xns-active { border-color:var(--xns-divider); border-radius:8px 8px 0 0; color:var(--xns-accent-strong); background:var(--xns-surface); font-weight:600; }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-body { display:none; clear:both; box-sizing:border-box; padding:10px 12px; border-top:1px solid var(--xns-divider); }
      .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-body.xns-active { display:block; }
      .xns-preview-content h1, .xns-preview-content h2, .xns-preview-content h3, .xns-preview-content p { line-height:1.58; }
      .xns-preview-content h1, .xns-preview-content h2, .xns-preview-content h3 { margin-top:0; }
      .xns-preview-content p { margin:4px 0 7px; }
      .xns-preview-post { margin:0 0 14px; padding:14px 16px; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface-muted); box-shadow:var(--xns-card-shadow); }
      .xns-preview-post h1, .xns-preview-post h1.post-title, .xns-preview-post .post-title { margin:0 0 6px; font-size:19px; font-weight:650; letter-spacing:-.015em; line-height:1.35; }
      .xns-preview-post h2 { margin:6px 0 4px; font-size:16.5px; font-weight:600; }
      .xns-preview-post .nsk-content-meta-info { display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; margin:0 0 8px; color:var(--xns-muted); font-size:12px; line-height:1.3; }
      .xns-preview-post .post-content, .xns-preview-post article.post-content { margin:0; line-height:1.6; }
      .xns-preview-post .post-content p, .xns-preview-post article.post-content p { margin:3px 0 7px; }
      .xns-preview-post .post-content > :first-child, .xns-preview-post article.post-content > :first-child { margin-top:0; }
      .xns-preview-post .post-content > :last-child, .xns-preview-post article.post-content > :last-child { margin-bottom:0; }
      .xns-preview-comments { margin-top:14px; padding-top:12px; border-top:1px solid var(--xns-divider); }
      .xns-preview-comments > h3 { margin:0 0 10px; font-size:14.5px; font-weight:650; letter-spacing:-.01em; line-height:1.3; color:var(--xns-text); }
      .xns-preview-thread { margin:0; padding:0; list-style:none; }
      .xns-virtual-list > .xns-virtual-spacer { display:block !important; height:0; margin:0 !important; padding:0 !important; border:0 !important; list-style:none !important; pointer-events:none; }
      .xns-preview-thread > .content-item { margin:5px 0; padding:9px 12px 8px 10px; border:var(--xns-card-border) solid var(--xns-border); border-radius:7px; background:var(--xns-surface-muted); box-shadow:var(--xns-card-shadow); content-visibility:auto; contain-intrinsic-size:150px; transition:border-color .15s ease,box-shadow .15s ease; }
      .xns-preview-thread > .content-item:hover { border-color:var(--xns-card-hover-border); box-shadow:var(--xns-card-hover-shadow); }
      .xns-preview-thread .nsk-content-meta-info { display:flex; align-items:center; flex-wrap:wrap; gap:4px 8px; margin:0 0 4px; color:var(--xns-muted); font-size:12px; line-height:1.3; }
      .xns-preview-content .nsk-content-meta-info .content-info, .xns-preview-content .nsk-content-meta-info .date-created { display:inline-flex; align-items:center; flex-wrap:wrap; gap:5px; margin:0 !important; line-height:1.3; }
      .xns-preview-content .nsk-content-meta-info .date-created time { display:inline; white-space:nowrap; }
      .xns-preview-content .user-info-display { position:static !important; display:inline-flex !important; align-items:center; transform:none !important; margin:0 !important; padding:0 !important; }
      .xns-preview-thread .post-content, .xns-preview-thread article.post-content { margin:0; line-height:1.55; }
      .xns-preview-thread .post-content p, .xns-preview-thread article.post-content p { margin:3px 0 5px; }
      .xns-preview-thread .post-content > :first-child, .xns-preview-thread article.post-content > :first-child { margin-top:0; }
      .xns-preview-thread .post-content > :last-child, .xns-preview-thread article.post-content > :last-child { margin-bottom:0; }
      .xns-preview-thread .comment-menu, .xns-preview-menu { display:flex; align-items:center; flex-wrap:wrap; gap:3px 4px; margin-top:8px; padding-top:6px; border-top:1px solid var(--xns-divider); color:var(--xns-muted); font:12px/1.2 var(--xns-font-sans); }
      .xns-preview-thread .comment-menu > .menu-item, .xns-preview-menu > .menu-item { display:inline-flex; align-items:center; gap:4px; min-height:24px; padding:2px 7px; border:0; border-radius:6px; color:inherit; background:transparent; cursor:pointer; text-decoration:none; transition:color .14s ease,background-color .14s ease,transform .1s ease; }
      .xns-preview-thread .comment-menu > .menu-item:hover, .xns-preview-thread .comment-menu > .menu-item:focus-visible, .xns-preview-menu > .menu-item:hover, .xns-preview-menu > .menu-item:focus-visible { color:var(--xns-accent-strong); background:var(--xns-accent-tint); outline:none; }
      .xns-preview-thread .comment-menu > .menu-item:active, .xns-preview-menu > .menu-item:active { transform:scale(.96); }
      .xns-preview-thread .comment-menu > .menu-item[data-xns-action="quote"], .xns-preview-thread .comment-menu > .menu-item[data-xns-action="reply"], .xns-preview-menu > .menu-item[data-xns-action="quote"], .xns-preview-menu > .menu-item[data-xns-action="reply"] { margin-left:4px; }
      .xns-preview-thread .xns-action-icon, .xns-preview-menu .xns-action-icon { display:inline-flex; min-width:14px; justify-content:center; color:inherit; font-size:13.5px; line-height:1; }
      .xns-preview-thread .xns-action-count, .xns-preview-menu .xns-action-count { font-variant-numeric:tabular-nums; font-weight:500; }
      .xns-preview-thread .comment-menu > .menu-item.xns-action-pending, .xns-preview-menu > .menu-item.xns-action-pending { opacity:.55; pointer-events:none; }
      .xns-preview-thread .comment-menu > .menu-item.xns-action-failed, .xns-preview-menu > .menu-item.xns-action-failed { color:var(--xns-danger); background:rgba(207,34,46,.08); }
      /* 已操作状态：对齐官方 .comment-menu .menu-item.clicked 的红色高亮。 */
      .xns-preview-thread .comment-menu > .menu-item.xns-action-done, .xns-preview-menu > .menu-item.xns-action-done { color:#e70606; background:rgba(231,6,6,.08); }
      /* 预览菜单不提供“收藏”，但不真删官方那条（切回原版要用），只隐藏；复原时去掉标记。 */
      .xns-preview-thread .comment-menu > .menu-item[data-xns-menu-hidden], .xns-preview-menu > .menu-item[data-xns-menu-hidden] { display:none; }
      .xns-action-state { font-size:11px; }
      .xns-preview-composer { margin-top:10px; padding:12px; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface); }
      .xns-preview-composer-title { margin:0 0 8px; font-size:13.5px; font-weight:600; color:var(--xns-text); }
      .xns-preview-composer textarea { display:block; box-sizing:border-box; width:100%; min-height:96px; resize:vertical; padding:9px 11px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); font:13.5px/1.55 var(--xns-font-sans); transition:border-color .15s ease,background-color .15s ease; }
      .xns-preview-composer textarea:focus { border-color:var(--xns-card-hover-border); background:var(--xns-surface); box-shadow:none; outline:none; }
      .xns-preview-composer-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px; }
      .xns-preview-composer button, .xns-preview-composer a { display:inline-flex; align-items:center; justify-content:center; height:32px; padding:0 12px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); cursor:pointer; text-decoration:none; font:500 12.5px/1 var(--xns-font-sans); transition:border-color .15s ease,color .15s ease,background-color .15s ease,transform .1s ease; }
      .xns-preview-composer-actions > button:first-child { border-color:transparent; color:#fff; background:var(--xns-accent-strong); font-weight:600; }
      .xns-preview-composer-actions > button:first-child:hover, .xns-preview-composer-actions > button:first-child:focus-visible { border-color:transparent; color:#fff; background:var(--xns-accent); filter:brightness(1.06); outline:none; }
      .xns-preview-composer button:hover, .xns-preview-composer button:focus-visible, .xns-preview-composer a:hover, .xns-preview-composer a:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-preview-composer button:active, .xns-preview-composer a:active { transform:scale(.97); }
      .xns-preview-composer-status { color:var(--xns-muted); font-size:12px; }
      .xns-image-error { display:block; margin-top:5px; color:var(--xns-danger); font:12px/1.4 var(--xns-font-sans); }
      .xns-preview-content .vote-panel { margin:10px 0; padding:14px 16px; border:1px solid var(--xns-divider); border-radius:10px; background:var(--xns-surface); }
      .xns-preview-content .vote-panel fieldset { margin:0; padding:0; border:0; }
      .xns-preview-content .vote-panel .xns-vote-title { margin:0 0 10px; font-size:15px !important; font-weight:650; text-align:left !important; color:var(--xns-text); }
      .xns-preview-content .vote-panel .xns-vote-note { margin-top:8px; color:var(--xns-subtle); font-size:11.5px; }
      .xns-preview-content .vote-panel .pure-form { padding:2px 0; }
      .xns-preview-content .vote-panel form { background:var(--xns-surface-muted); border:1px solid var(--xns-divider); border-radius:9px; padding:10px 12px; }
      .xns-preview-content .vote-panel .vote-stat { display:flex; align-items:center; gap:8px; margin:3px 0; padding:6px 10px; border:1px solid var(--xns-divider); border-radius:8px; background:var(--xns-surface-muted); transition:background-color .14s ease,border-color .14s ease; }
      .xns-preview-content .vote-panel .vote-stat:hover { border-color:var(--xns-accent-border); background:var(--xns-accent-tint); }
      .xns-preview-content .vote-panel .pure-checkbox { display:flex; align-items:center; gap:9px; width:100%; cursor:pointer; }
      .xns-preview-content .vote-panel input[type="radio"], .xns-preview-content .vote-panel input[type="checkbox"] { margin:0; flex:0 0 auto; accent-color:var(--xns-accent-strong); }
      .xns-preview-content .vote-panel button { margin-top:10px; padding:6px 16px; border:0; border-radius:8px; color:#fff; background:var(--xns-accent-strong); cursor:pointer; font:600 13px/1.3 var(--xns-font-sans); transition:filter .15s ease,transform .1s ease; }
      .xns-preview-content .vote-panel button:hover:not(:disabled) { filter:brightness(1.06); }
      .xns-preview-content .vote-panel button:disabled { opacity:.55; cursor:not-allowed; }
      .xns-vote-status { margin-top:6px; color:var(--xns-muted); font-size:12px; }
      .xns-vote-status:empty { display:none; }
      .xns-vote-results { display:flex; flex-direction:column; gap:8px; margin:6px 0 8px; }
      .xns-vote-results .xns-vote-result { display:flex; flex-direction:column; gap:4px; }
      .xns-vote-results .xns-vote-result-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
      .xns-vote-results .xns-vote-result-head .vote-item-text { min-width:0; }
      .xns-vote-results .xns-vote-result-head .xns-vote-result-meta { flex:0 0 auto; font-variant-numeric:tabular-nums; }
      .xns-vote-results .vote-item-text { font-size:13px; line-height:1.35; }
      .xns-vote-results .xns-vote-bar-wrap { height:18px; border:1px solid var(--xns-divider); border-radius:999px; background:var(--xns-accent-soft); overflow:hidden; }
      .xns-vote-results .xns-vote-bar { box-sizing:border-box; min-width:30px; height:100%; padding:0 8px; display:flex; align-items:center; justify-content:flex-end; color:#fff; background:linear-gradient(90deg,var(--xns-accent-strong),var(--xns-accent)); font:600 11px/18px var(--xns-font-sans); font-variant-numeric:tabular-nums; border-radius:999px; transition:width .25s ease; }
      /* min-width 是为了让极小占比也能容下百分比文字；0 票不该因此长出一条绿杠。 */
      .xns-vote-results .xns-vote-bar-empty { min-width:0; padding:0; background:transparent; }
      .xns-vote-results .xns-vote-mine .vote-item-text { color:var(--xns-accent-strong); font-weight:600; }
      .xns-vote-results .xns-vote-result-meta { color:var(--xns-muted); font-size:12px; }
      .xns-vote-total { margin-top:4px; color:var(--xns-muted); font-size:12px; }
      .xns-preview-content img { cursor:zoom-in; }
      .xns-lightbox { position:fixed; z-index:2147483500; inset:0; display:flex; align-items:center; justify-content:center; padding:24px; background:rgba(8,10,14,.86); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); animation:xns-fade-in .15s ease-out; }
      .xns-lightbox-stage { position:relative; display:flex; align-items:center; justify-content:center; width:100%; height:100%; overflow:hidden; cursor:grab; }
      .xns-lightbox-stage.xns-dragging { cursor:grabbing; }
      .xns-lightbox-image { max-width:calc(100vw - 48px); max-height:calc(100vh - 48px); border-radius:8px; box-shadow:0 20px 60px rgba(0,0,0,.55); object-fit:contain; user-select:none; -webkit-user-drag:none; transform-origin:center; cursor:grab; }
      .xns-lightbox-stage.xns-dragging .xns-lightbox-image { cursor:grabbing; }
      .xns-lightbox-close, .xns-lightbox-open { position:absolute; z-index:1; display:inline-flex; align-items:center; justify-content:center; padding:7px 14px; border:1px solid rgba(255,255,255,.18); border-radius:999px; color:#fff; background:rgba(20,24,32,.72); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px); cursor:pointer; text-decoration:none; font:500 13px/1.2 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,transform .12s ease; }
      .xns-lightbox-close { top:16px; right:16px; width:38px; height:38px; padding:0; font-size:21px; line-height:1; }
      .xns-lightbox-open { left:16px; bottom:16px; }
      .xns-lightbox-close:hover, .xns-lightbox-open:hover, .xns-lightbox-close:focus-visible, .xns-lightbox-open:focus-visible { border-color:rgba(255,255,255,.4); background:rgba(255,255,255,.18); outline:none; }
      .dark-layout .xns-preview-post, .dark-layout .xns-preview-thread > .content-item { color:var(--xns-text); background:var(--xns-surface); }
      .dark-layout .xns-preview-content a:not(.floor-link):not(.menu-item), .dark-layout .xns-preview-thread a:not(.floor-link):not(.menu-item) { color:#6cb6ff; }
      .dark-layout .xns-preview-content .vote-panel .vote-stat { background:var(--xns-surface); }
      .dark-layout .xns-preview-composer { background:var(--xns-surface-muted); }
      .dark-layout .xns-preview-composer-host > .xns-preview-composer { background:transparent; }
      .dark-layout .xns-preview-composer textarea { color:var(--xns-text); background:var(--xns-surface); }
      /* #2f2f2f = 官方暗色 --body-bg / --tab-active-bg（下面几处按下态沿用）。 */
      .dark-layout .xns-preview-content .xns-ansi-fg-black { color:var(--xns-code-text); } .dark-layout .xns-preview-content .xns-ansi-fg-white { color:#272727; }
      .dark-layout .xns-preview-content .xns-markdown-tabs { background:var(--xns-surface); } .dark-layout .xns-preview-content .xns-markdown-tabs-nav { background:var(--xns-surface-muted); } .dark-layout .xns-preview-content .xns-markdown-tab.is-active { color:var(--xns-accent); background:#2f2f2f; }
      .dark-layout .xns-preview-content .nsk-magic-tabs { background:var(--xns-surface); } .dark-layout .xns-preview-content .nsk-magic-tabs > .nsk-magic-tab-title.xns-active { color:var(--xns-accent); background:#2f2f2f; }
      .dark-layout .xns-post-toolbar { color:var(--xns-text); background:var(--xns-surface-muted); border-color:var(--xns-border); }
      .dark-layout .xns-post-toolbar button[aria-pressed="true"] { color:var(--xns-accent); border-color:var(--xns-accent-strong); background:#2f2f2f; }
      .dark-layout .xns-preview-content .vote-panel { background:var(--xns-surface-muted); }
      .dark-layout .xns-preview-content .vote-panel form { color:var(--xns-text); background:var(--xns-surface); border-color:var(--xns-border); }
      @media (max-width:640px) { .xns-preview-post { padding:10px 12px; } .xns-preview-post h1, .xns-preview-post h1.post-title, .xns-preview-post .post-title { font-size:17.5px; } .xns-lightbox { padding:10px; } .xns-lightbox-image { max-width:calc(100vw - 20px); max-height:calc(100vh - 20px); } .xns-toolbar-status { width:100%; max-width:none; margin-left:0; } }
    `;
  (documentObj.head || documentObj.documentElement || documentObj.body)?.appendChild(style);
}

  return Object.freeze({ ansiRulesFor, installStyle });
}

const xnsStyleInstaller = createStyleInstaller({
  documentObj: document,
  styleId: STYLE_ID,
  ansiColors: ANSI_COLORS,
  ansiFgHex: ANSI_FG_HEX,
  ansiBgHex: ANSI_BG_HEX,
  ansiBrightHex: ANSI_BRIGHT_HEX,
  styleTokens: XNS_STYLE_TOKENS,
  settingsStyles: XNS_SETTINGS_STYLES,
  previewShellStyles: XNS_PREVIEW_SHELL_STYLES,
});

const installStyle = (): void => xnsStyleInstaller.installStyle();

export { installStyle };
