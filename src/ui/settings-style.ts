// 设置中心的独立样式片段；由总样式安装器统一注入。
const XNS_SETTINGS_STYLES = `
      .xns-settings-overlay { position:fixed; z-index:2147483600; inset:0; display:flex; align-items:center; justify-content:center; padding:20px; background:var(--xns-backdrop); backdrop-filter:blur(6px); -webkit-backdrop-filter:blur(6px); animation:xns-fade-in .14s ease-out; }
      .xns-settings-panel { box-sizing:border-box; width:min(480px,100%); max-height:calc(100vh - 40px); overflow:auto; padding:20px 22px; border:1px solid var(--xns-divider); border-radius:14px; color:var(--xns-text); background:var(--xns-surface); box-shadow:var(--xns-modal-shadow); font:13.5px/1.45 var(--xns-font-sans); animation:xns-modal-in .18s cubic-bezier(.16,1,.3,1); }
      .xns-settings-header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid var(--xns-divider); }
      .xns-settings-header h2 { margin:0; font-size:17px; font-weight:650; letter-spacing:-.015em; line-height:1.3; }
      .xns-settings-close { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; padding:0; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-muted); background:var(--xns-surface-muted); cursor:pointer; font-size:18px; line-height:1; transition:border-color .15s ease,color .15s ease,background-color .15s ease; }
      .xns-settings-close:hover, .xns-settings-close:focus-visible { border-color:rgba(207,34,46,.3); color:var(--xns-danger); background:rgba(207,34,46,.08); outline:none; }
      .xns-settings-form { display:grid; gap:14px; }
      .xns-settings-field { display:grid; grid-template-columns:minmax(112px,1fr) minmax(160px,1.45fr); align-items:center; gap:5px 14px; }
      .xns-settings-label { color:var(--xns-text); font-size:13px; font-weight:600; }
      .xns-settings-field select { min-width:0; height:34px; padding:0 10px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); font:inherit; cursor:pointer; transition:border-color .15s ease,box-shadow .15s ease,background-color .15s ease; }
      .xns-settings-field select:hover { border-color:var(--xns-card-hover-border); }
      .xns-settings-field select:focus-visible { border-color:var(--xns-accent-strong); box-shadow:0 0 0 3px var(--xns-focus-ring); outline:none; }
      .xns-settings-note { grid-column:2; color:var(--xns-muted); font-size:11.5px; line-height:1.35; }
      .xns-settings-actions { display:flex; justify-content:flex-end; gap:8px; margin-top:18px; padding-top:14px; border-top:1px solid var(--xns-divider); }
      .xns-settings-actions button { height:34px; padding:0 14px; border:1px solid var(--xns-divider); border-radius:8px; color:var(--xns-text); background:var(--xns-surface-muted); cursor:pointer; font:500 13px/1 var(--xns-font-sans); transition:border-color .15s ease,color .15s ease,background-color .15s ease,transform .1s ease; }
      .xns-settings-actions button:hover, .xns-settings-actions button:focus-visible { border-color:var(--xns-accent-border); color:var(--xns-accent); background:var(--xns-accent-tint); outline:none; }
      .xns-settings-actions button:active { transform:scale(.97); }
      .xns-settings-actions .xns-settings-primary { color:#fff; border-color:transparent; background:var(--xns-accent-strong); font-weight:600; }
      .xns-settings-actions .xns-settings-primary:hover, .xns-settings-actions .xns-settings-primary:focus-visible { color:#fff; border-color:transparent; background:var(--xns-accent); filter:brightness(1.06); }
      .xns-density-compact .xns-preview-thread > .content-item { padding-top:5px; padding-bottom:4px; }
      .xns-density-compact .xns-preview-thread .xns-comment-child { padding-top:4px !important; padding-bottom:3px !important; }
      .xns-density-compact .xns-post-toolbar { padding:5px 7px; }
      .dark-layout .xns-settings-overlay { background:var(--xns-backdrop); }
      .dark-layout .xns-settings-panel { background:var(--xns-surface); }
      @media (prefers-reduced-motion:reduce) { .xns-settings-overlay, .xns-settings-panel { animation:none; } }
      @media (max-width:640px) {
        .xns-settings-overlay { padding:12px; }
        .xns-settings-panel { max-height:calc(100vh - 24px); padding:16px; border-radius:12px; }
        .xns-settings-field { grid-template-columns:1fr; gap:4px; }
        .xns-settings-note { grid-column:1; }
      }
`;

export { XNS_SETTINGS_STYLES };
