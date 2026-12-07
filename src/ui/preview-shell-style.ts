// 预览弹窗壳层样式；评论卡片和内容增强样式继续由总样式管理。
const XNS_PREVIEW_SHELL_STYLES = `
      @keyframes xns-fade-in { from { opacity:0; } to { opacity:1; } }
      @keyframes xns-modal-in { from { opacity:0; transform:translateY(10px) scale(.985); } to { opacity:1; transform:none; } }
      @keyframes xns-spin { to { transform:rotate(360deg); } }
      .xns-overlay { position:fixed; z-index:2147483000; inset:0; display:flex; align-items:center; justify-content:center; padding:clamp(12px,2.4vh,26px) clamp(20px,4.5vw,96px); background:var(--xns-backdrop); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); animation:xns-fade-in .15s ease-out; }
      .xns-modal { position:relative; display:flex; flex-direction:column; width:min(1040px,100%); height:100%; max-height:100%; overflow:hidden; border-radius:14px; color:var(--xns-text); background:var(--xns-surface); box-shadow:var(--xns-modal-shadow); font-family:var(--xns-font-sans); animation:xns-modal-in .18s cubic-bezier(.16,1,.3,1); }
      .xns-modal-header { display:flex; align-items:center; gap:16px; padding:14px 20px 12px; border-bottom:1px solid var(--xns-divider); }
      .xns-modal-heading { flex:1; min-width:0; }
      .xns-modal-title { min-width:0; overflow:hidden; margin:0; font-size:17px; font-weight:650; line-height:1.35; letter-spacing:-.015em; text-overflow:ellipsis; white-space:nowrap; }
      .xns-modal-meta { display:flex; align-items:center; flex-wrap:wrap; gap:5px 8px; margin-top:6px; color:var(--xns-muted); font:11.5px/1.2 var(--xns-font-sans); }
      .xns-modal-meta-item { display:inline-flex; align-items:center; gap:4px; min-width:0; padding:2px 8px; border-radius:999px; background:var(--xns-accent-soft); }
      .xns-modal-meta-item[hidden] { display:none; }
      .xns-modal-meta-label { color:var(--xns-subtle); }
      .xns-modal-meta-value { max-width:22em; overflow:hidden; color:var(--xns-text); font-weight:500; text-overflow:ellipsis; white-space:nowrap; }
      .xns-modal-actions { display:flex; align-items:center; gap:6px; flex:0 0 auto; }
      .xns-modal-actions .xns-modal-tool { margin-left:0; }
      .xns-modal-header a, .xns-modal-header .xns-modal-reply, .xns-modal-close { display:inline-flex; align-items:center; justify-content:center; height:30px; padding:0 11px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); cursor:pointer; text-decoration:none; font:500 12px/1 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .1s ease; }
      .xns-modal-header .xns-modal-reply { border-color:var(--xns-accent-border); color:var(--xns-accent-strong); background:var(--xns-accent-tint); font-weight:600; }
      .xns-modal-header .xns-modal-reply:hover, .xns-modal-header .xns-modal-reply:focus-visible { border-color:var(--xns-accent-strong); color:#fff; background:var(--xns-accent-strong); outline:none; }
      .xns-modal-header a:hover, .xns-modal-header a:focus-visible, .xns-modal-close:hover, .xns-modal-close:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-soft); outline:none; }
      .xns-modal-header a:active, .xns-modal-header .xns-modal-reply:active, .xns-modal-close:active, .xns-modal-tool:active { transform:scale(.97); }
      .xns-modal-close { width:30px; padding:0; font-size:18px; font-weight:400; color:var(--xns-muted); }
      .xns-modal-close:hover, .xns-modal-close:focus-visible { color:var(--xns-danger); border-color:rgba(207,34,46,.3); background:rgba(207,34,46,.08); }
      .xns-modal-toolbar { display:flex; align-items:center; gap:10px; min-height:38px; padding:6px 20px; border-bottom:1px solid var(--xns-divider); color:var(--xns-muted); background:var(--xns-surface-muted); font:12px/1.3 var(--xns-font-sans); }
      .xns-modal-toolbar-status { display:inline-flex; flex:1 1 auto; align-items:center; min-width:0; gap:6px; overflow:hidden; color:var(--xns-muted); white-space:nowrap; text-overflow:ellipsis; }
      .xns-modal-toolbar-status > span { min-width:0; overflow:hidden; text-overflow:ellipsis; }
      .xns-preview-status.is-loading::before { width:9px; height:9px; flex:0 0 9px; border:2px solid var(--xns-accent-border); border-top-color:var(--xns-accent); border-radius:50%; content:""; animation:xns-spin .85s linear infinite; }
      .xns-preview-status.is-failed { color:var(--xns-danger); }
      .xns-preview-status.is-truncated { color:var(--xns-warning); }
      .xns-preview-status > span + span::before { margin:0 5px 0 2px; color:var(--xns-subtle); content:"·"; }
      .xns-inline-retry { padding:3px 9px; border:1px solid rgba(207,34,46,.35); border-radius:999px; color:var(--xns-danger); background:var(--xns-surface); cursor:pointer; font:500 11.5px/1.2 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease; }
      .xns-inline-retry:hover, .xns-inline-retry:focus-visible { border-color:var(--xns-danger); background:rgba(207,34,46,.08); outline:none; }
      .xns-modal-tool { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:30px; margin-left:auto; padding:0 10px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-muted); background:var(--xns-surface); cursor:pointer; font:500 12px/1 var(--xns-font-sans); transition:background-color .15s ease,border-color .15s ease,color .15s ease,transform .1s ease; }
      .xns-modal-toolbar .xns-modal-tool { height:26px; padding:0 9px; border-radius:7px; }
      .xns-modal-tool:hover, .xns-modal-tool:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-modal-tool svg { width:13.5px; height:13.5px; fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
      .xns-refresh-post.xns-action-pending svg { animation:xns-spin .85s linear infinite; }
      .xns-modal-body { flex:1 1 auto; min-height:0; overflow:auto; padding:clamp(12px,2vw,20px) clamp(14px,2.2vw,24px); color:var(--xns-text); scrollbar-width:thin; scrollbar-color:var(--xns-scroll-thumb) transparent; }
      .xns-modal-body::-webkit-scrollbar { width:7px; height:7px; }
      .xns-modal-body::-webkit-scrollbar-track { background:transparent; }
      .xns-modal-body::-webkit-scrollbar-thumb { border-radius:999px; background:var(--xns-scroll-thumb); }
      .xns-modal-body::-webkit-scrollbar-thumb:hover { background:var(--xns-scroll-thumb-hover); }
      .xns-preview-composer-host { flex:0 0 auto; padding:0 20px; border-bottom:1px solid var(--xns-divider); background:var(--xns-surface-muted); }
      .xns-preview-composer-host[hidden] { display:none; }
      .xns-preview-composer-host > .xns-preview-composer { margin:0; padding:12px 0; border:0; border-radius:0; background:transparent; }
      .xns-modal-body img { max-width:100%; height:auto; border-radius:6px; }
      .xns-preview-scroll-btns { position:absolute; top:50%; right:12px; bottom:auto; display:flex; flex-direction:column; gap:8px; z-index:3; transform:translateY(-50%); transition:opacity .25s ease; pointer-events:none; }
      .xns-scroll-btn { position:relative; box-sizing:border-box !important; width:36px !important; min-width:36px !important; max-width:36px !important; height:36px !important; min-height:36px !important; max-height:36px !important; flex:0 0 36px; padding:0 !important; border:1px solid var(--xns-divider); border-radius:50%; color:var(--xns-muted); background:var(--xns-toolbar-bg); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); display:flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:var(--xns-float-shadow); opacity:.92; line-height:1; transition:transform .16s ease,opacity .2s ease,border-color .15s ease,color .15s ease,background-color .15s ease; pointer-events:auto; }
      .xns-scroll-btn:hover, .xns-scroll-btn:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-surface); opacity:1; transform:translateY(-1px) scale(1.04); outline:none; }
      .xns-scroll-btn[data-xns-tip]::after { position:absolute; right:calc(100% + 9px); top:50%; padding:5px 9px; border:1px solid var(--xns-divider); border-radius:7px; color:var(--xns-text); background:var(--xns-surface); box-shadow:var(--xns-float-shadow); content:attr(data-xns-tip); font:500 11.5px/1.2 var(--xns-font-sans); opacity:0; pointer-events:none; transform:translateY(-50%) translateX(5px); transition:opacity .15s ease,transform .15s ease; white-space:nowrap; }
      .xns-scroll-btn:hover::after, .xns-scroll-btn:focus-visible::after { opacity:1; transform:translateY(-50%) translateX(0); }
      .xns-scroll-btn svg { width:14px; height:14px; fill:none; stroke:currentColor; stroke-width:2.1; stroke-linecap:round; stroke-linejoin:round; }
      .xns-scroll-btn.hidden { opacity:0; pointer-events:none; }
      .xns-scroll-btn.xns-action-pending { opacity:.45; pointer-events:none; }
      .dark-layout .xns-modal { color:var(--xns-text); background:var(--xns-surface-muted); }
      .dark-layout .xns-modal-meta { color:var(--xns-muted); }
      .dark-layout .xns-modal-meta-label { color:var(--xns-subtle); }
      .dark-layout .xns-modal-header a, .dark-layout .xns-modal-close { background:var(--xns-surface); }
      .dark-layout .xns-modal-header .xns-modal-reply { color:var(--xns-accent); }
      .dark-layout .xns-modal-toolbar { color:var(--xns-muted); background:var(--xns-surface); }
      .dark-layout .xns-preview-composer-host { background:var(--xns-surface); }
      .dark-layout .xns-scroll-btn { border-color:var(--xns-divider); color:var(--xns-muted); background:rgba(39,39,39,.9); }
      .dark-layout .xns-scroll-btn:hover, .dark-layout .xns-scroll-btn:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-surface-muted); }
      .dark-layout .xns-scroll-btn[data-xns-tip]::after { color:var(--xns-text); background:var(--xns-surface); border-color:var(--xns-divider); }
      .dark-layout .xns-inline-retry { color:var(--xns-danger); background:var(--xns-surface); border-color:rgba(218,54,51,.4); }
      @media (prefers-reduced-motion:reduce) { .xns-overlay, .xns-modal { animation:none; } }
      @media (max-width:800px) { .xns-preview-scroll-btns { right:8px; } .xns-scroll-btn { width:32px !important; min-width:32px !important; max-width:32px !important; height:32px !important; min-height:32px !important; max-height:32px !important; flex-basis:32px; } }
      @media (max-width:640px) { .xns-overlay { padding:0; } .xns-modal { width:100%; height:100vh; max-height:100vh; border-radius:0; } .xns-modal-header { gap:8px; padding:11px 12px; } .xns-modal-actions { gap:4px; } .xns-modal-header a, .xns-modal-header .xns-modal-reply { padding:0 8px; } .xns-modal-toolbar { padding:6px 12px; } .xns-preview-composer-host { padding:0 12px; } .xns-modal-body { padding:10px 11px; } .xns-preview-scroll-btns { right:6px; } .xns-scroll-btn { width:30px !important; min-width:30px !important; max-width:30px !important; height:30px !important; min-height:30px !important; max-height:30px !important; flex-basis:30px; } .xns-lightbox { padding:10px; } .xns-lightbox-image { max-width:calc(100vw - 20px); max-height:calc(100vh - 20px); } .xns-toolbar-status { width:100%; max-width:none; margin-left:0; } }
`;

export { XNS_PREVIEW_SHELL_STYLES };
