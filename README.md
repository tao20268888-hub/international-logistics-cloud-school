# 国际物流数据分析云学堂

围绕同一份 10,500 条、50 字段（含 DeliveryTerm 交付条款）国际物流运单，学习并复现已完成的 Excel 与 BI 分析作品。

## 学习结构

- 30 节完整课程：SQL 10 节、Excel 10 节、BI/Tableau 10 节。
- 每节课程都有物流业务情境、练习任务、预期结果、三级提示，以及对应的最终作品模块。
- 课程中心把内容映射到 RawData、FilterConfig、MonthlyTrend、CarrierPerformance、ClientPerformance、RegionRisk、ActionPlan、Cover 等 Excel 工作表，以及 BI 驾驶舱模块。

## 当前可运行能力

- 30 课使用 `course-data.js` 中同一套统一模型，课程卡、实验室、解锁、知识图谱和作品检查点不再维护重复内容。
- SQL：S01–S10 全部通过真实 SQLite 结果判题，覆盖查询、聚合、HAVING、JOIN、窗口函数、CASE WHEN、CTE、日期、质量检查和综合底表。
- Excel：E01–E10 已按“清洗、查找、多条件汇总、成本、时效、透视、条件格式、图表、仪表板、自动化”对齐；公式在 200 行真实样本上计算，构建题提供自动反馈。
- BI：B01–B10 覆盖架构、字段模型、基础图表、复杂分析、计算字段/LOD、全局筛选、交互、驾驶舱、预警和发布。
- 每课 3 道可判题练习，三题全部通过后完成课程并解锁下一课；30 课均能计入总进度。
- 错误答案自动进入错题本，可从原课程原题重做，并按“待复习 → 复习中 → 已掌握”保存状态；重做会重新开放三次尝试机会。
- 六类徽章、连续学习天数、庆祝反馈、最近学习位置和 30 个知识图谱节点状态都会保存到当前浏览器。
- 首页会根据真实进度动态给出继续学习入口、错题数量、连续学习和徽章状态；30 课完成后入口自动切换到完整知识图谱。
- 首页、学习路径、SQL/Excel/BI 实验室、知识图谱和错题本均已通过 375px 移动端验收；SQL 编辑器支持复制、清空和全屏。

## 本地运行

真实 SQL 和 BI 图表需要通过 HTTP 读取 SQLite 文件。在项目目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\serve-school.ps1
```

然后打开 `http://localhost:4173/`。CDN 分析库会在页面主体加载后连接，网络异常不会再阻塞课程与错题本页面；SQL 数据计算仍需要依赖可用。直接双击 `index.html` 时，浏览器可能会阻止真实 SQLite 的本地文件读取。

## 校验

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\verify-training-data.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\verify-learning-labs.ps1
```

底层学习引擎的真实浏览器验收请在本地服务启动后打开：

`http://localhost:4173/tests/browser-acceptance.html`

该页面使用独立存储自动走通 S01 与 E01 的教学、练习、反馈、完成、刷新保留和下一课解锁，并验证 SQL 只读保护、业务结果判题、Excel 容差、三次尝试限制及事件单次绑定。

30 课全量浏览器验收：

`http://localhost:4173/tests/curriculum-acceptance.html`

该页面会使用独立存储自动完成 30 课共 90 道练习，并验证课程模型、逐课解锁、30/30 进度、作品检查点、错题重做、六类徽章、连续学习、刷新持久化、知识图谱和 375px 移动端宽度。

完整学习闭环与移动端专项验收：

`http://localhost:4173/tests/learning-loop-acceptance.html`

该页面使用独立存储验证错题三态、原题重做、连续三天学习、六类徽章、庆祝反馈、动态首页、30 节图谱和 7 个主要页面的 375px 可用性；不会修改正式学习进度。
