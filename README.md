# NodeSeek 楼中楼预览

[NodeSeek](https://www.nodeseek.com) 用户脚本：把平铺评论重建成楼中楼嵌套视图，并在列表页提供现代化的站内帖子预览。功能参考 [V2Next](https://github.com/zyronon/V2Next)。

## 功能特性

- **站内预览弹窗**：列表页点击帖子标题直接打开圆角磨砂弹窗预览，标题栏简洁紧凑，支持快捷回复、分享链接、一键刷新与上下跳转。
- **楼中楼评论树**：自动读取同帖分页并按引用关系重建嵌套树（最多 8 层缩进，子楼层卡片右移 18px，关系线画在卡片左侧空白并按末子收口）。
- **双布局切换**：帖子详情页右侧悬浮分段开关，可在「楼中楼」与「原版」布局间随时切换。
- **高性能虚拟楼层流**：基于树状数组 `O(log N)` 偏移索引、增量 DOM Diff 与读写分离测量，长帖最多可自动读取 50 页而不拖慢滚动；搭配 64 页 / 4 MB 短期 HTML 缓存，短时重开长帖秒级呈现。
- **轻量零框架启动**：零 UI 框架运行时开销，脚本单文件仅约 320 KB，不加载任何远程模块或外部脚本；远端 HTML 经 DOMPurify 按页批量净化。
- **完整内容与互动支持**：回复、引用、编辑、点赞、鸡腿、反对、收藏、图片灯箱、代码块复制、官方魔法标签页、Markdown 标签页、ANSI 彩色输出与投票面板。
- **亮 / 暗色自适应**：保留 NodeSeek 原生头像、等级与作者样式，自动跟随站点亮色与暗色主题。

## 效果预览

> 以下预览均由脚本在本地示例页面实拍生成，不含任何真实用户隐私信息。

### 预览弹窗（亮色）

![NodeSeek 帖子预览弹窗](docs/preview.jpg)

### 楼中楼评论树

![NodeSeek 楼中楼评论树](docs/tree-privew.jpg)

### 帖子页亮色模式

![NodeSeek 帖子页楼中楼亮色模式](docs/302.jpg)

### 暗色模式

![NodeSeek 帖子页楼中楼暗色模式](docs/dark_mode.jpg)

## 安装

1. 安装 Tampermonkey 或 Violentmonkey。
2. 推荐从 [Greasy Fork 安装脚本](https://greasyfork.org/zh-CN/scripts/593732)；它会负责自动版本更新。
3. 也可以直接安装仓库中的 [构建产物](outputs/nodeseek-comment-preview.user.js)。
4. 刷新 NodeSeek 页面即可生效。

设置从油猴脚本菜单打开，不加载远程模块，也不执行远程代码。

[GitHub 源码与问题反馈](https://github.com/moxuun/nodeseek-comment-preview) · [Greasy Fork 安装](https://greasyfork.org/zh-CN/scripts/593732)

## 限制

- 默认自动读取帖子前 25 页评论，可在设置里调到最多 50 页。
- 为避免触发站点限流，首次冷加载长帖分页会保持低并发与请求间隔。
- Stardust 收款码不显示，这是有意限制。
- Cloudflare、网络或登录状态可能导致部分分页读取失败，支持只重试失败分页。
- 内容含邮箱时可能触发 NodeSeek 的 email protect。

完整使用说明见 [outputs/README.md](outputs/README.md)；源码分层、构建方式和架构图见 [src/README.md](src/README.md)。

本项目采用 [MIT License](LICENSE)。
