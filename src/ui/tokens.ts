// 共享视觉 token；组件样式只引用这些语义颜色，避免页面状态各自维护一套颜色。
// 亮色 token 取官方亮色主题的色值（官方定义在 :root / .nsk-magic-tabs 上）：
// --text-color / --tab-text / --disabled-text / --tab-active-bg / --tabs-bg / --main-color /
// --glass-color / --tabs-border 与亮色 markdown-alert 色，另加现代阴影、描边与代码底色。
const XNS_STYLE_TOKENS = `
      :root {
        --xns-text: #333;
        --xns-muted: #64748b;
        --xns-subtle: #94a3b8;
        --xns-surface: #fff;
        --xns-surface-muted: #f8fafc;
        --xns-accent: #2ea44f;
        --xns-accent-strong: #2ea44f;
        --xns-accent-soft: rgba(0,0,0,.05);
        --xns-border: #e5e7eb;
        /* 卡片边框宽度：楼层关系线覆盖层要按它做左移补偿，改粗细只改这里。 */
        --xns-card-border: 2px;
        --xns-danger: #cf222e;
        --xns-warning: #9a6700;
        --xns-success: #1a7f37;
        /* 官方亮色 blockquote 竖线是 rgba(0,0,0,.1)，太淡；关系线需要能看清层级，明确略微加深。 */
        --xns-thread-line: rgba(0,0,0,.18);
        --xns-code-bg: #f1f5f9;
        --xns-code-border: #e2e8f0;
        --xns-code-text: #1e293b;
        --xns-accent-tint: rgba(46,164,79,.1);
        --xns-accent-tint-hover: rgba(46,164,79,.16);
        --xns-accent-border: rgba(46,164,79,.28);
        --xns-focus-ring: rgba(46,164,79,.22);
        --xns-divider: rgba(15,23,42,.08);
        --xns-card-hover-border: #cbd5e1;
        --xns-card-shadow: 0 1px 2px rgba(15,23,42,.04);
        --xns-card-hover-shadow: 0 4px 14px -2px rgba(15,23,42,.08);
        --xns-float-shadow: 0 10px 30px -6px rgba(15,23,42,.16), 0 2px 6px rgba(15,23,42,.06);
        --xns-modal-shadow: 0 24px 64px -12px rgba(15,23,42,.28), 0 0 0 1px rgba(15,23,42,.06);
        --xns-backdrop: rgba(15,23,42,.52);
        --xns-toolbar-bg: rgba(248,250,252,.9);
        --xns-scroll-thumb: rgba(100,116,139,.28);
        --xns-scroll-thumb-hover: rgba(100,116,139,.48);
        --xns-font-sans: Inter,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
        --xns-font-mono: "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
      }
      /* 暗色 token 取官方暗色主题的色值（官方定义在 body.dark-layout 上）：
         --body-text / --text-color / --disabled-text / --bg-main-color / --bg-sub-color /
         --sub-color / --main-color / --glass-color / --tabs-border 与暗色 markdown-alert 色。
         刻意不写 var(--…)：官方在亮色页面同样定义了这些变量，引用会把亮色值带进来。 */
      .dark-layout {
        --xns-text: #f1f1f1;
        --xns-muted: #aaa;
        --xns-subtle: #8a8a8a;
        --xns-surface: #272727;
        --xns-surface-muted: #3b3b3b;
        --xns-accent: #45ca6b;
        --xns-accent-strong: #2ea44f;
        --xns-accent-soft: rgba(255,255,255,.05);
        --xns-border: #2c2c2c;
        --xns-danger: #da3633;
        --xns-warning: #9e6a03;
        --xns-success: #238636;
        /* 同亮色：官方暗色 blockquote 竖线 rgba(255,255,255,.1) 偏淡，关系线略微加深。 */
        --xns-thread-line: rgba(255,255,255,.22);
        --xns-code-bg: #1e2024;
        --xns-code-border: rgba(255,255,255,.09);
        --xns-code-text: #e2e8f0;
        --xns-accent-tint: rgba(69,202,107,.14);
        --xns-accent-tint-hover: rgba(69,202,107,.22);
        --xns-accent-border: rgba(69,202,107,.35);
        --xns-focus-ring: rgba(69,202,107,.28);
        --xns-divider: rgba(255,255,255,.08);
        --xns-card-hover-border: rgba(255,255,255,.18);
        --xns-card-shadow: 0 1px 2px rgba(0,0,0,.2);
        --xns-card-hover-shadow: 0 6px 18px -2px rgba(0,0,0,.35);
        --xns-float-shadow: 0 12px 32px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.08);
        --xns-modal-shadow: 0 28px 72px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08);
        --xns-backdrop: rgba(0,0,0,.68);
        --xns-toolbar-bg: #3b3b3b;
        --xns-scroll-thumb: rgba(255,255,255,.18);
        --xns-scroll-thumb-hover: rgba(255,255,255,.32);
      }
`;

export { XNS_STYLE_TOKENS };
