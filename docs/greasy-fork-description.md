在 NodeSeek 主题列表页直接预览帖子评论，并按引用关系还原楼中楼。不离开当前页面，也能流畅查看长帖的评论上下文。

## 主要功能

- 列表页点击帖子标题直接打开悬浮预览弹窗，标题栏简洁紧凑。
- 自动读取后续评论页，并按引用关系重建评论树。
- 楼中楼按层级缩进：子楼层是与顶层同款的卡片，整张卡片按深度右移 18px，父子关系线画在卡片左侧空白里，最多 8 层缩进。
- 帖子详情页提供右侧悬浮分段开关，支持「楼中楼」与「原版」布局随时切换。
- 高性能虚拟楼层流与增量渲染，减少大量评论同时驻留 DOM 带来的内存与滚动压力；长帖短期 HTML 缓存支持短时重开快速呈现。
- 支持回复、引用、编辑、点赞、鸡腿、反对和收藏等评论操作。
- 支持图片灯箱、代码块复制、标签页、ANSI 彩色代码块和投票面板。
- 适配 NodeSeek 官方亮色与暗色模式。

## 设置

安装后，从油猴脚本菜单打开设置。

## 界面预览

![NodeSeek 预览弹窗](https://raw.githubusercontent.com/moxuun/nodeseek-comment-preview/main/docs/preview.jpg)

![NodeSeek 楼中楼评论树](https://raw.githubusercontent.com/moxuun/nodeseek-comment-preview/main/docs/tree-privew.jpg)

![NodeSeek 亮色模式](https://raw.githubusercontent.com/moxuun/nodeseek-comment-preview/main/docs/302.jpg)

![NodeSeek 暗色模式](https://raw.githubusercontent.com/moxuun/nodeseek-comment-preview/main/docs/dark_mode.jpg)

## 说明

- 默认自动读取帖子前 25 页评论，可在设置里调到最多 50 页。
- Cloudflare、网络或登录状态可能导致部分分页读取失败，支持只重试失败分页。
- 设置从油猴菜单进入，脚本不加载远程模块，也不执行远程代码。

[GitHub 源码与完整使用说明](https://github.com/moxuun/nodeseek-comment-preview)
