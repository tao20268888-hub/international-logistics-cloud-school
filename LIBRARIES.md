# 轻量前端依赖清单

本项目保持原生 HTML、CSS、JavaScript 架构；不使用 React、Vue 或构建工具。

| 库 | 固定版本 | 引入方式 | 预计体积 | 用途 | 选择理由 |
|---|---:|---|---:|---|---|
| [sql.js](https://sql.js.org/) | 1.10.3 | cdnjs CDN | 约 0.8 MB（JS + WASM） | 浏览器内 SQLite 查询 | 无服务端、可直接加载项目 SQLite 数据库，适合 10,500 行本地教学数据。 |
| [Apache ECharts](https://echarts.apache.org/) | 5.5.1 | jsDelivr CDN | 约 1.1 MB（压缩版） | BI 图表与可交互看板 | 图表类型完备、体积可控、原生 JavaScript 即可调用。 |
| Web Animations API | 浏览器原生 | 无需下载 | 0 MB | 后续课程动画演示 | 用浏览器原生动画完成打字、点击与高亮，不引入额外动画库。 |
| 原生 JavaScript 公式解析 | 项目代码 | 无需下载 | 0 MB | Excel COUNTIFS/SUMIFS/AVERAGEIFS 判题 | 练习范围有限，原生实现更轻、可控，也便于将业务规则写清楚。 |

## 体积控制

外部依赖预计合计约 **1.9 MB**，低于 5 MB 限制。现有 Google 字体仅用于页面排版，不属于功能依赖。

## 最小验证

`library-check.js` 会在页面加载后自动执行：

1. 调用 `initSqlJs()`，创建临时内存数据库并执行 `SELECT 1`。
2. 初始化并销毁一张隐藏的 ECharts 柱状图。
3. 验证通过时，页头显示“引擎已就绪”；失败时显示“引擎校验未通过”，且不会影响已有页面浏览。

SQL 真实数据加载、公式判题和图表业务功能将在后续 Prompt 分别接入。
