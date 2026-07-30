(() => {
  const sql = (task, answer, hints, checkpoint, rowOrderMatters = true) => ({ mode: 'sql', task, answer, hints, checkpoint, rowOrderMatters });
  const formula = (task, answer, hints, checkpoint, format = 'number') => ({ mode: 'formula', task, answer, hints, checkpoint, format });
  const choice = (task, answer, options, hints, checkpoint, explanation) => ({ mode: 'choice', task, answer, options, hints, checkpoint, explanation });
  const lesson = ({ id, title, skill, summary, scenario, objective, expected, module, concepts, cards, questions, animation = 'placeholder' }) => ({
    id,
    type: id.startsWith('S') ? 'sql' : id.startsWith('E') ? 'excel' : 'bi',
    order: Number(id.slice(1)),
    prerequisite: Number(id.slice(1)) === 1 ? null : `${id[0]}${String(Number(id.slice(1)) - 1).padStart(2, '0')}`,
    title,
    skill,
    summary,
    scenario,
    objective,
    expected,
    checkpoint: { module, deliverable: expected, criteria: questions.map(item => item.checkpoint) },
    teaching: { concepts, cards },
    practice: { questions },
    animation: { status: animation, script: `data/animations/${id}.json` }
  });

  const courses = [
    lesson({
      id: 'S01', title: '用查询定位延误运单', skill: 'SELECT / WHERE', summary: '从真实运单中筛选需要跟进的异常记录',
      scenario: '运营同事需要在晨会前找出所有需要催办的延误运单。', objective: '掌握 SELECT、WHERE、ORDER BY，把业务条件翻译成可复核查询。', expected: '得到可直接跟进的延误明细清单。', module: 'RawData 延误清单 / BI 异常明细',
      concepts: ['SELECT 决定带回哪些业务字段。', 'WHERE 把“需要跟进”翻译为筛选条件。', 'ORDER BY 与 LIMIT 让异常清单可直接使用。'], cards: ['IsDelayed = 1 代表延误。', 'Month 使用 yyyy-mm；文本条件要加引号。'], animation: 'ready',
      questions: [
        sql('找出延误运单，显示运单号、承运商和延误时长，按延误时长从高到低取前 20 条。', 'SELECT ShipmentID, Carrier, DelayHours FROM shipments WHERE IsDelayed = 1 ORDER BY DelayHours DESC LIMIT 20;', ['先限定延误状态。', '按 DelayHours 降序。', '使用 WHERE IsDelayed = 1 ORDER BY DelayHours DESC LIMIT 20。'], 'RawData 中能复现 Top 20 延误清单。'),
        sql('锁定 DHL 承运的延误运单，显示运单号、路线和延误时长。', "SELECT ShipmentID, Route, DelayHours FROM shipments WHERE Carrier = 'DHL' AND IsDelayed = 1 ORDER BY DelayHours DESC LIMIT 20;", ['先限定承运商。', '再追加 IsDelayed = 1。', "Carrier = 'DHL' AND IsDelayed = 1。"], '异常明细能定位到 DHL 与具体路线。'),
        sql('排查 2025-07 的延误运单，显示客户、承运商和延误时长。', "SELECT ClientName, Carrier, DelayHours FROM shipments WHERE Month = '2025-07' AND IsDelayed = 1 ORDER BY DelayHours DESC LIMIT 20;", ['同时限定月份与状态。', 'Month 是文本字段。', "Month = '2025-07' AND IsDelayed = 1。"], '月度异常入口能下钻到客户和承运商。')
      ]
    }),
    lesson({
      id: 'S02', title: '用 GROUP BY 汇总物流 KPI', skill: 'COUNT / SUM / AVG', summary: '按承运商、路线、月份做运营汇总',
      scenario: '管理层要求比较每家承运商的订单量、时效和运费规模。', objective: '把单票运单转换成承运商、路线和月度 KPI。', expected: '形成可用于绩效对标的聚合指标表。', module: 'CarrierPerformance / MonthlyTrend',
      concepts: ['GROUP BY 定义指标观察粒度。', 'COUNT、SUM、AVG 分别回答规模、金额和均值。', '聚合字段与非聚合字段必须匹配。'], cards: ['FreightCostUSD 是运费金额。', 'TotalTransitHours 是全程时效小时数。'], animation: 'ready',
      questions: [
        sql('按承运商统计运单量，并按运单量从高到低排序。', 'SELECT Carrier, COUNT(*) AS ShipmentCount FROM shipments GROUP BY Carrier ORDER BY ShipmentCount DESC;', ['分组维度是 Carrier。', '指标使用 COUNT(*)。', 'GROUP BY Carrier ORDER BY ShipmentCount DESC。'], 'CarrierPerformance 的订单量排名一致。'),
        sql('按路线统计运单量和平均全程时效，按运单量降序。', 'SELECT Route, COUNT(*) AS ShipmentCount, ROUND(AVG(TotalTransitHours), 2) AS AvgTransitHours FROM shipments GROUP BY Route ORDER BY ShipmentCount DESC;', ['Route 放入 GROUP BY。', '时效使用 AVG。', '对平均值 ROUND 到 2 位。'], 'Route 分析表同时包含订单量和平均时效。'),
        sql('按月份汇总运费金额，按月份升序。', 'SELECT Month, ROUND(SUM(FreightCostUSD), 2) AS TotalFreight FROM shipments GROUP BY Month ORDER BY Month;', ['时间粒度是 Month。', '金额使用 SUM。', '最后按 Month 排序。'], 'MonthlyTrend 的运费序列可直接绘图。')
      ]
    }),
    lesson({
      id: 'S03', title: '用 HAVING 发现异常', skill: 'GROUP BY / HAVING', summary: '从聚合结果中定位低 OTD 与高风险对象',
      scenario: '管理层不想看全部对象，只需要需要升级处理的低绩效承运商和路线。', objective: '区分 WHERE 与 HAVING，并在聚合后筛选风险对象。', expected: '输出需要升级处理的承运商、路线和客户清单。', module: 'CarrierPerformance / RegionRisk / ActionPlan',
      concepts: ['WHERE 在聚合前筛记录。', 'HAVING 在聚合后筛指标。', '风险阈值必须写在明确的 KPI 上。'], cards: ['OTD 可用 AVG(IsOnTime) 计算。', '聚合别名可用于排序，但筛选优先写完整表达式。'], animation: 'ready',
      questions: [
        sql('找出延误运单数超过 250 的承运商，按延误量降序。', 'SELECT Carrier, COUNT(*) AS DelayedCount FROM shipments WHERE IsDelayed = 1 GROUP BY Carrier HAVING COUNT(*) > 250 ORDER BY DelayedCount DESC;', ['先筛延误记录。', '再按承运商聚合。', 'HAVING COUNT(*) > 250。'], 'ActionPlan 只保留高延误量承运商。'),
        sql('找出平均全程时效超过 200 小时的路线。', 'SELECT Route, ROUND(AVG(TotalTransitHours), 2) AS AvgTransitHours FROM shipments GROUP BY Route HAVING AVG(TotalTransitHours) > 200 ORDER BY AvgTransitHours DESC;', ['先按路线聚合。', '平均值使用 AVG。', 'HAVING AVG(TotalTransitHours) > 200。'], 'RegionRisk 能识别慢时效路线。'),
        sql('找出运费总额超过 200 万美元的客户。', 'SELECT ClientName, ROUND(SUM(FreightCostUSD), 2) AS TotalFreight FROM shipments GROUP BY ClientName HAVING SUM(FreightCostUSD) > 2000000 ORDER BY TotalFreight DESC;', ['按客户汇总。', '金额使用 SUM。', 'HAVING SUM(FreightCostUSD) > 2000000。'], 'ClientPerformance 显示高成本客户。')
      ]
    }),
    lesson({
      id: 'S04', title: '拼接全链路运单数据', skill: 'JOIN / 多表关联', summary: '关联运单、客户、承运商和路线辅助表',
      scenario: '客户要求追溯问题运单的客户、承运商和路线责任。', objective: '理解主表与辅助表的连接键，并验证关联后行数。', expected: '得到一张责任归属清晰的全链路明细表。', module: 'ClientPerformance / CarrierPerformance / RegionRisk',
      concepts: ['shipments 是事实主表。', '辅助表提供稳定的聚合属性。', 'JOIN 后必须用行数检查是否发生重复放大。'], cards: ['连接键分别为 Carrier、ClientName、Route。', '优先使用明确的表别名。'],
      questions: [
        sql('关联 carriers 表，列出每个承运商的运单量与延误运单量。', 'SELECT s.Carrier, c.ShipmentCount, c.DelayedShipmentCount FROM (SELECT DISTINCT Carrier FROM shipments) s JOIN carriers c ON s.Carrier = c.Carrier ORDER BY c.ShipmentCount DESC;', ['先取得主表承运商。', '连接键是 Carrier。', '用 DISTINCT 避免重复显示辅助表指标。'], 'CarrierPerformance 的总量与延误量来自辅助表。'),
        sql('关联 clients 表，列出客户及其运费总额，按金额降序。', 'SELECT s.ClientName, c.ShipmentCount, ROUND(c.TotalFreightCostUSD, 2) AS TotalFreight FROM (SELECT DISTINCT ClientName FROM shipments) s JOIN clients c ON s.ClientName = c.ClientName ORDER BY TotalFreight DESC;', ['连接键是 ClientName。', '辅助表已有汇总金额。', '按 TotalFreight 降序。'], 'ClientPerformance 的客户金额排名一致。'),
        sql('关联 routes 表，列出路线、区域、运单量和平均时效。', 'SELECT r.Route, r.RouteRegion, r.ShipmentCount, ROUND(r.AverageTransitHours, 2) AS AvgTransitHours FROM routes r ORDER BY r.ShipmentCount DESC;', ['routes 已是路线粒度。', '选择区域与两个指标。', '按运单量降序。'], 'RegionRisk 使用统一路线维表。')
      ]
    }),
    lesson({
      id: 'S05', title: '识别绩效排名变化', skill: '窗口函数', summary: '比较承运商与路线的排名和趋势',
      scenario: '业务负责人希望知道承运商和路线表现是否正在恶化。', objective: '使用 RANK、LAG、ROW_NUMBER 保留明细同时计算相对位置。', expected: '得到排名、环比变化和组内 Top N。', module: 'MonthlyTrend / CarrierPerformance',
      concepts: ['窗口函数不会折叠明细行。', 'PARTITION BY 定义比较组。', 'ORDER BY 决定排名或前后期。'], cards: ['LAG 用于取上一期值。', 'ROW_NUMBER 可实现每组 Top N。'],
      questions: [
        sql('按运单量给承运商排名。', 'WITH carrier_kpi AS (SELECT Carrier, COUNT(*) AS ShipmentCount FROM shipments GROUP BY Carrier) SELECT Carrier, ShipmentCount, RANK() OVER (ORDER BY ShipmentCount DESC) AS ShipmentRank FROM carrier_kpi ORDER BY ShipmentRank, Carrier;', ['先聚合承运商指标。', '对 ShipmentCount 排名。', '使用 RANK() OVER (ORDER BY ... DESC)。'], 'CarrierPerformance 显示统一排名。'),
        sql('计算每月延误量及相对上月的变化。', 'WITH monthly AS (SELECT Month, COUNT(*) AS DelayedCount FROM shipments WHERE IsDelayed = 1 GROUP BY Month) SELECT Month, DelayedCount, DelayedCount - LAG(DelayedCount) OVER (ORDER BY Month) AS ChangeVsPrevMonth FROM monthly ORDER BY Month;', ['先生成月度延误量。', 'LAG 取上一月。', '当前值减上一月。'], 'MonthlyTrend 显示延误量环比变化。'),
        sql('找出每种运输方式运费最高的 3 票运单。', 'WITH ranked AS (SELECT ShipmentID, TransportMode, FreightCostUSD, ROW_NUMBER() OVER (PARTITION BY TransportMode ORDER BY FreightCostUSD DESC, ShipmentID) AS rn FROM shipments) SELECT ShipmentID, TransportMode, FreightCostUSD FROM ranked WHERE rn <= 3 ORDER BY TransportMode, FreightCostUSD DESC, ShipmentID;', ['按 TransportMode 分区。', '组内按运费降序。', '外层保留 rn <= 3。'], 'ModeAnalysis 可下钻到各方式 Top 3 高成本运单。')
      ]
    }),
    lesson({
      id: 'S06', title: '生成风险业务标签', skill: 'CASE WHEN', summary: '把延误、货损和成本转化为统一业务标签',
      scenario: '不同部门对风险严重程度说法不一，需要统一分层。', objective: '把业务阈值写成可复用的 CASE WHEN 标签。', expected: '形成正常、预警、严重三层风险标签。', module: 'RawData DelayCategory / ActionPlan',
      concepts: ['CASE WHEN 按顺序匹配条件。', '最严重规则应放在前面。', 'ELSE 为未命中记录提供明确默认值。'], cards: ['标签必须可解释。', '分类后要用 GROUP BY 检查分布。'],
      questions: [
        sql('按延误小时把运单分为严重(>72)、中度(>24)、轻微(>0)和准时，并统计数量。', "SELECT CASE WHEN DelayHours > 72 THEN '严重' WHEN DelayHours > 24 THEN '中度' WHEN DelayHours > 0 THEN '轻微' ELSE '准时' END AS DelayBand, COUNT(*) AS ShipmentCount FROM shipments GROUP BY DelayBand ORDER BY ShipmentCount DESC;", ['先写最严重条件。', '空值会进入 ELSE。', '按生成的 DelayBand 聚合。'], 'RawData 风险标签分布可复核。'),
        sql('按运费将运单分为高成本(>=50000)与常规，并统计数量。', "SELECT CASE WHEN FreightCostUSD >= 50000 THEN '高成本' ELSE '常规' END AS CostBand, COUNT(*) AS ShipmentCount FROM shipments GROUP BY CostBand ORDER BY CostBand;", ['阈值是 50000。', '使用 ELSE 覆盖其余记录。', 'GROUP BY CostBand。'], 'ActionPlan 具备高成本筛选标签。'),
        sql('延误、货损或异常成本任一命中时标记为需行动，并统计两类数量。', "SELECT CASE WHEN IsDelayed = 1 OR IsDamaged = 1 OR IsAbnormalCost = 1 THEN '需行动' ELSE '正常' END AS ActionFlag, COUNT(*) AS ShipmentCount FROM shipments GROUP BY ActionFlag ORDER BY ActionFlag;", ['三个风险条件用 OR。', '任一命中即需行动。', '统计标签分布。'], 'ActionPlan 的风险入口口径统一。')
      ]
    }),
    lesson({
      id: 'S07', title: '建立区域风险评分', skill: 'CTE / 子查询', summary: '组合延误、货损和成本形成区域风险视图',
      scenario: '运营总监希望识别高风险区域，而不是只看单笔异常。', objective: '用 CTE 拆分多步计算并输出可解释的风险排序。', expected: '得到按延误率、货损率和成本排序的区域清单。', module: 'RegionRisk / ActionPlan',
      concepts: ['CTE 把复杂查询拆成可验证步骤。', '先聚合，再计算比例。', '最终结果要保留样本量避免小样本误判。'], cards: ['比例分母使用 COUNT(*)。', '使用 100.0 避免整数除法。'],
      questions: [
        sql('用 CTE 计算各区域运单量和延误率，按延误率降序。', 'WITH region_kpi AS (SELECT RouteRegion, COUNT(*) AS ShipmentCount, SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END) AS DelayedCount FROM shipments GROUP BY RouteRegion) SELECT RouteRegion, ShipmentCount, ROUND(100.0 * DelayedCount / ShipmentCount, 2) AS DelayRate FROM region_kpi ORDER BY DelayRate DESC, RouteRegion;', ['CTE 先算分子分母。', '外层计算百分比。', '按 DelayRate 降序。'], 'RegionRisk 展示区域延误率。'),
        sql('用 CTE 计算各区域货损率，保留货损率大于 2.5% 的区域。', 'WITH region_damage AS (SELECT RouteRegion, COUNT(*) AS ShipmentCount, SUM(CASE WHEN IsDamaged = 1 THEN 1 ELSE 0 END) AS DamagedCount FROM shipments GROUP BY RouteRegion) SELECT RouteRegion, ShipmentCount, ROUND(100.0 * DamagedCount / ShipmentCount, 2) AS DamageRate FROM region_damage WHERE 100.0 * DamagedCount / ShipmentCount > 2.5 ORDER BY DamageRate DESC, RouteRegion;', ['先汇总货损数。', '外层筛比例。', '阈值为 2.5%。'], 'ActionPlan 只保留高货损区域。'),
        sql('用 CTE 找出总运费最高的 5 个客户。', 'WITH client_cost AS (SELECT ClientName, SUM(FreightCostUSD) AS TotalFreight FROM shipments GROUP BY ClientName) SELECT ClientName, ROUND(TotalFreight, 2) AS TotalFreight FROM client_cost ORDER BY TotalFreight DESC, ClientName LIMIT 5;', ['先按客户汇总。', '外层排序。', 'LIMIT 5。'], 'ClientPerformance 的重点客户清单一致。')
      ]
    }),
    lesson({
      id: 'S08', title: '处理物流时间序列', skill: '日期函数', summary: '按月、季度和履约周期分析业务变化',
      scenario: '团队要解释月度时效波动发生在哪个物流阶段。', objective: '掌握月份、季度与日期差计算，形成趋势数据。', expected: '形成可直接绘制趋势图的时间序列表。', module: 'MonthlyTrend / ModeAnalysis',
      concepts: ['日期字段先统一为 ISO 文本。', 'strftime 提取周期，julianday 计算日期差。', '时间序列必须按时间字段排序。'], cards: ['Month 已提供 yyyy-mm。', '日期差单位为天。'],
      questions: [
        sql('按订单日期月份统计运单量。', "SELECT strftime('%Y-%m', OrderDate) AS OrderMonth, COUNT(*) AS ShipmentCount FROM shipments GROUP BY OrderMonth ORDER BY OrderMonth;", ['从 OrderDate 提取年月。', '使用 strftime。', "strftime('%Y-%m', OrderDate)。"], 'MonthlyTrend 的订单量时间轴正确。'),
        sql('按季度统计平均全程时效。', 'SELECT Quarter, ROUND(AVG(TotalTransitHours), 2) AS AvgTransitHours FROM shipments GROUP BY Quarter ORDER BY Quarter;', ['使用现成 Quarter 字段。', '时效用 AVG。', '按 Quarter 排序。'], '季度时效趋势可复核。'),
        sql('计算实际送达日期与提货日期间隔天数，取耗时最长的 10 票。', 'SELECT ShipmentID, ROUND(julianday(ActualDeliveryDate) - julianday(PickupDate), 2) AS DeliveryDays FROM shipments WHERE ActualDeliveryDate IS NOT NULL AND PickupDate IS NOT NULL ORDER BY DeliveryDays DESC, ShipmentID LIMIT 10;', ['两个日期都需非空。', 'julianday 结果相减。', '按 DeliveryDays 降序取 10。'], 'ModeAnalysis 可下钻长周期运单。')
      ]
    }),
    lesson({
      id: 'S09', title: '检查数据质量', skill: 'NULL / 重复 / 逻辑校验', summary: '定位缺失、重复和业务逻辑冲突',
      scenario: '复现报表前必须确认数据能否安全进入分析。', objective: '建立不修改原始数据的数据质量检查查询。', expected: '产出带问题原因的数据质量清单。', module: 'RawData / FilterConfig / FormulaRef',
      concepts: ['NULL 使用 IS NULL。', '主键重复用 GROUP BY + HAVING 检查。', '业务状态与标志字段要交叉验证。'], cards: ['检查不等于删除。', '质量问题要保留原因和数量。'],
      questions: [
        sql('统计运单号、承运商、路线三个关键字段的缺失数量。', 'SELECT SUM(CASE WHEN ShipmentID IS NULL OR ShipmentID = \'\' THEN 1 ELSE 0 END) AS MissingShipmentID, SUM(CASE WHEN Carrier IS NULL OR Carrier = \'\' THEN 1 ELSE 0 END) AS MissingCarrier, SUM(CASE WHEN Route IS NULL OR Route = \'\' THEN 1 ELSE 0 END) AS MissingRoute FROM shipments;', ['每个字段单独计数。', '同时检查 NULL 和空文本。', '使用三个 SUM(CASE WHEN ...)。'], 'FormulaRef 记录关键字段缺失检查。'),
        sql('生成 ShipmentID 重复校验摘要，显示重复运单数和唯一性状态。', "SELECT COUNT(*) AS DuplicateShipmentCount, CASE WHEN COUNT(*) = 0 THEN '通过：无重复 ShipmentID' ELSE '需处理：存在重复 ShipmentID' END AS UniquenessCheck FROM (SELECT ShipmentID FROM shipments GROUP BY ShipmentID HAVING COUNT(*) > 1);", ['子查询先定位重复运单号。', '外层 COUNT(*) 汇总重复运单数。', '用 CASE WHEN 输出可读的唯一性状态。'], 'RawData 主键唯一性检查有明确、可导出的审计结论。'),
        sql('统计状态为 Delayed 但 IsDelayed 未标记为 1 的逻辑冲突数量。', "SELECT COUNT(*) AS ConflictCount FROM shipments WHERE Status = 'Delayed' AND COALESCE(IsDelayed, 0) <> 1;", ['对照文本状态和标志字段。', '空值用 COALESCE 转为 0。', "Status = 'Delayed' AND COALESCE(IsDelayed,0) <> 1。"], '数据质量报告记录状态冲突。')
      ]
    }),
    lesson({
      id: 'S10', title: '构建标准化分析底表', skill: '综合 SQL', summary: '整合质量规则和业务标签形成复用底表',
      scenario: '需要把前九课逻辑沉淀为 Excel 与 BI 共用的数据底座。', objective: '输出稳定字段、标准标签和可复核 KPI。', expected: '得到同时支撑 Excel 与 BI 的标准分析结果。', module: 'RawData / SQLite shipments / BI 数据模型',
      concepts: ['底表字段要服务下游分析。', '标签逻辑应集中维护。', '发布前用记录数与 KPI 做回归检查。'], cards: ['不改写原始表。', '用查询或视图表达标准化逻辑。'],
      questions: [
        sql('输出标准底表的前 20 行：运单号、月份、客户、承运商、路线、运输方式、运费和风险标签。', "SELECT ShipmentID, Month, ClientName, Carrier, Route, TransportMode, FreightCostUSD, CASE WHEN IsDelayed = 1 OR IsDamaged = 1 OR IsAbnormalCost = 1 THEN '需行动' ELSE '正常' END AS RiskFlag FROM shipments ORDER BY ShipmentID LIMIT 20;", ['选择下游需要的核心字段。', '统一风险标签。', '按 ShipmentID 取前 20 行。'], '标准底表字段与风险标签可被 Excel/BI 共用。'),
        sql('完成底表回归检查：总行数、唯一运单数、运费总额。', 'SELECT COUNT(*) AS RowCount, COUNT(DISTINCT ShipmentID) AS UniqueShipmentCount, ROUND(SUM(FreightCostUSD), 2) AS TotalFreight FROM shipments;', ['同时检查行数和唯一数。', '金额使用 SUM。', '三个指标放在一行。'], '发布检查能确认 10,500 行与金额口径。'),
        sql('输出月度标准 KPI：运单量、OTD、延误量和运费，按月份排序。', 'SELECT Month, COUNT(*) AS ShipmentCount, ROUND(100.0 * AVG(CASE WHEN IsOnTime = 1 THEN 1.0 ELSE 0 END), 2) AS OTD, SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END) AS DelayedCount, ROUND(SUM(FreightCostUSD), 2) AS TotalFreight FROM shipments GROUP BY Month ORDER BY Month;', ['Month 是输出粒度。', 'OTD 与延误量口径分开。', '结果按月份升序。'], 'MonthlyTrend 的全部核心指标来自同一底表。')
      ]
    }),

    lesson({
      id: 'E01', title: '清洗并保护原始运单数据', skill: '数据规范 / 质量检查', summary: '在 200 行真实样本上检查关键字段并保留原值',
      scenario: '原始数据若存在空主键、空月份或被覆盖，后续公式和图表都会失真。', objective: '先做质量检查，再在辅助列清洗，始终保护 RawData 原值。', expected: '得到可安全参与汇总的 RawData 与质量检查区。', module: 'RawData / FormulaRef',
      concepts: ['原始列只读，清洗值放辅助列。', 'COUNTIF 可快速检查空值。', '清洗前后都要核对记录数。'], cards: ['实验使用真实抽样 200 行。', '空文本条件写作 ""。'], animation: 'ready',
      questions: [
        formula('统计样本中 ShipmentID 为空的记录数。', '=COUNTIF(ShipmentID,"")', ['用 COUNTIF 检查一个字段。', '空文本条件写作 ""。', '=COUNTIF(ShipmentID,"")'], 'FormulaRef 记录主键空值数。'),
        formula('统计样本中 Month 为空的记录数。', '=COUNTIF(Month,"")', ['范围是 Month。', '条件仍为空文本。', '=COUNTIF(Month,"")'], 'FormulaRef 记录月份空值数。'),
        choice('发现文本空格时，哪种做法既能清洗又保护原始数据？', '新增辅助列用 TRIM，保留原列', ['直接覆盖原列', '新增辅助列用 TRIM，保留原列', '删除整行', '手工逐个修改'], ['原始数据必须可追溯。', '清洗值应写入辅助列。', '选择“新增辅助列用 TRIM，保留原列”。'], 'RawData 原列不被覆盖。', '辅助列让清洗过程可复核、可回退。')
      ]
    }),
    lesson({
      id: 'E02', title: '建立查找与筛选配置', skill: 'XLOOKUP / FilterConfig', summary: '用统一键值连接筛选条件与分析表',
      scenario: '月份、承运商、客户等筛选条件需要跨工作表保持一致。', objective: '识别查找键、筛选维度和配置表结构。', expected: 'FilterConfig 能稳定驱动后续分析工作表。', module: 'FilterConfig / Cover',
      concepts: ['查找键在源表和目标表中必须一致。', '配置表集中维护筛选输入。', '先验证单一条件，再扩展联动。'], cards: ['Carrier、ClientName、Month 是常用筛选维度。', 'XLOOKUP 比硬编码单元格更易维护。'], animation: 'ready',
      questions: [
        formula('统计样本中 Carrier 为 DHL 的记录数，验证筛选键。', '=COUNTIF(Carrier,"DHL")', ['范围是 Carrier。', '文本条件加双引号。', '=COUNTIF(Carrier,"DHL")'], 'FilterConfig 的 DHL 筛选返回正确记录数。'),
        formula('统计华为客户且区域为 Asia 的记录数。', '=COUNTIFS(ClientName,"C001_华为_Huawei",RouteRegion,"Asia")', ['需要两个条件。', 'COUNTIFS 参数成对出现。', '=COUNTIFS(ClientName,"C001_华为_Huawei",RouteRegion,"Asia")'], '客户与区域组合筛选可复核。'),
        choice('要把 Cover!B2 选择的承运商带到分析表，优先采用哪种结构？', 'FilterConfig 中维护键值并用 XLOOKUP 引用', ['每张表手工输入', 'FilterConfig 中维护键值并用 XLOOKUP 引用', '把承运商写死在公式里', '复制为图片'], ['筛选输入应集中维护。', '分析表只引用配置结果。', '选择 FilterConfig + XLOOKUP。'], 'Cover 与分析表共用同一筛选键。', '集中配置减少跨表条件错位。')
      ]
    }),
    lesson({
      id: 'E03', title: '用多条件公式汇总运营 KPI', skill: 'COUNTIFS', summary: '按承运商、月份和准时状态计算 KPI',
      scenario: '运营经理需要按月和承运商快速计算订单量、准时量与延误量。', objective: '掌握 COUNTIFS 的范围—条件配对和 OTD 分子分母。', expected: '得到可复用的月度与承运商 KPI。', module: 'MonthlyTrend / CarrierPerformance',
      concepts: ['COUNTIFS 可叠加多个筛选条件。', 'OTD 分子比分母多一个准时条件。', '同一 KPI 的业务范围必须一致。'], cards: ['IsOnTime = 1 为准时。', 'Month 格式为 yyyy-mm。'], animation: 'ready',
      questions: [
        formula('统计 DHL 在 2025-07 的运单量。', '=COUNTIFS(Carrier,"DHL",Month,"2025-07")', ['两个条件需要两组范围。', '月份是文本。', '=COUNTIFS(Carrier,"DHL",Month,"2025-07")'], 'CarrierPerformance 月度订单量正确。'),
        formula('计算 DHL 在 2025-07 的 OTD。', '=COUNTIFS(Carrier,"DHL",Month,"2025-07",IsOnTime,1)/COUNTIFS(Carrier,"DHL",Month,"2025-07")', ['分子增加 IsOnTime=1。', '分母保留同一承运商和月份。', '两个 COUNTIFS 相除。'], 'CarrierPerformance 的 OTD 与真实样本一致。', 'percent'),
        formula('统计 Asia 区域的延误运单量。', '=COUNTIFS(RouteRegion,"Asia",IsDelayed,1)', ['区域和延误是两个条件。', 'IsDelayed 条件为 1。', '=COUNTIFS(RouteRegion,"Asia",IsDelayed,1)'], 'RegionRisk 的延误量正确。')
      ]
    }),
    lesson({
      id: 'E04', title: '汇总运输与索赔成本', skill: 'SUMIFS', summary: '按承运商、方式和索赔状态汇总金额',
      scenario: '财务需要分清运费、燃油附加费和索赔金额由哪些对象产生。', objective: '掌握 SUMIFS 的求和范围与条件范围。', expected: '形成可按维度切换的成本汇总表。', module: 'ModeAnalysis / CarrierPerformance / ActionPlan',
      concepts: ['SUMIFS 第一个参数是求和范围。', '后续参数按条件范围与条件成对出现。', '金额结果使用统一币种与两位小数。'], cards: ['FreightCostUSD 是运费。', 'FuelSurcharge 和 ClaimAmount 是独立金额字段。'],
      questions: [
        formula('汇总 DHL 的 FreightCostUSD。', '=SUMIFS(FreightCostUSD,Carrier,"DHL")', ['先写求和字段。', '条件范围是 Carrier。', '=SUMIFS(FreightCostUSD,Carrier,"DHL")'], 'CarrierPerformance 的 DHL 运费一致。', 'currency'),
        formula('汇总 Air 运输方式的 FuelSurcharge。', '=SUMIFS(FuelSurcharge,TransportMode,"Air")', ['求和字段是 FuelSurcharge。', '方式字段是 TransportMode。', '=SUMIFS(FuelSurcharge,TransportMode,"Air")'], 'ModeAnalysis 的燃油附加费一致。', 'currency'),
        formula('汇总已索赔记录的 ClaimAmount。', '=SUMIFS(ClaimAmount,IsClaim,1)', ['求和字段是 ClaimAmount。', 'IsClaim=1 为已索赔。', '=SUMIFS(ClaimAmount,IsClaim,1)'], 'ActionPlan 的索赔金额一致。', 'currency')
      ]
    }),
    lesson({
      id: 'E05', title: '用平均值比较物流时效', skill: 'AVERAGEIFS', summary: '比较运输方式、延误运单和区域时效',
      scenario: '运营团队需要识别平均时效和平均延误最差的业务场景。', objective: '掌握条件平均并避免把求平均范围与条件范围颠倒。', expected: '得到运输方式与区域的可比时效指标。', module: 'ModeAnalysis / RegionRisk',
      concepts: ['AVERAGEIFS 第一个参数是平均范围。', '空值不参与数值平均。', '比较前要确保单位一致。'], cards: ['TotalTransitHours 是全程时效。', 'DelayHours 是延误小时数。'],
      questions: [
        formula('计算 Ocean 运单的平均 TotalTransitHours。', '=AVERAGEIFS(TotalTransitHours,TransportMode,"Ocean")', ['平均字段放第一位。', '条件为 TransportMode="Ocean"。', '=AVERAGEIFS(TotalTransitHours,TransportMode,"Ocean")'], 'ModeAnalysis 的海运平均时效一致。'),
        formula('计算延误运单的平均 DelayHours。', '=AVERAGEIFS(DelayHours,IsDelayed,1)', ['平均字段为 DelayHours。', '条件为 IsDelayed=1。', '=AVERAGEIFS(DelayHours,IsDelayed,1)'], 'ActionPlan 的平均延误时长一致。'),
        formula('计算 Asia 区域异常成本运单的平均 FreightCostUSD。', '=AVERAGEIFS(FreightCostUSD,RouteRegion,"Asia",IsAbnormalCost,1)', ['需要区域与异常成本两个条件。', '条件参数成对出现。', '=AVERAGEIFS(FreightCostUSD,RouteRegion,"Asia",IsAbnormalCost,1)'], 'RegionRisk 的异常成本均值一致。', 'currency')
      ]
    }),
    lesson({
      id: 'E06', title: '建立多维透视分析', skill: '数据透视表', summary: '把单票数据转成客户、区域和方式的交叉视图',
      scenario: '客户与区域表现需要从明细转换为管理层可读的交叉矩阵。', objective: '正确配置透视表的行、列、值与筛选器。', expected: '得到可钻取的客户 × 区域绩效矩阵。', module: 'ClientPerformance / RegionRisk',
      concepts: ['行列字段定义观察维度。', '值区域定义聚合口径。', '筛选器控制业务范围。'], cards: ['创建透视表前先把数据转换为表。', '刷新后检查记录数与字段。'],
      questions: [
        formula('统计 Asia 区域的样本运单量，作为透视表底数核对。', '=COUNTIF(RouteRegion,"Asia")', ['范围是 RouteRegion。', '条件为 Asia。', '=COUNTIF(RouteRegion,"Asia")'], '透视表 Asia 总计与公式一致。'),
        choice('要比较“各客户在各区域的运单量”，字段应如何摆放？', '行=ClientName；列=RouteRegion；值=ShipmentID计数', ['行=FreightCostUSD；值=ClientName', '行=ClientName；列=RouteRegion；值=ShipmentID计数', '行=Month；值=RouteRegion文本', '只放筛选器'], ['行与列放维度。', '值区域对运单号计数。', '选择客户行、区域列、运单计数。'], 'ClientPerformance 形成客户×区域矩阵。', '维度与度量分区正确才能得到可读矩阵。'),
        choice('源数据新增记录后，透视表发布前必须执行什么？', '刷新透视表并核对总计', ['直接截图', '刷新透视表并核对总计', '删除旧月份', '改写 RawData'], ['新增数据不会自动保证透视结果正确。', '刷新后还要核对底数。', '选择刷新并核对总计。'], '透视结果与 RawData 记录数一致。', '刷新和核对共同防止旧缓存进入作品。')
      ]
    }),
    lesson({
      id: 'E07', title: '用条件格式突出业务风险', skill: '条件格式', summary: '将延误、货损和异常成本转成可行动提示',
      scenario: '高风险运单不能藏在数字里，需要自动凸显给业务人员。', objective: '设计基于统一字段与阈值的红黄绿规则。', expected: '得到能定位风险行的条件格式清单。', module: 'RawData / ActionPlan / Cover',
      concepts: ['规则基于字段值而不是手工着色。', '公式规则要锁定列、放开行。', '颜色必须附带文字或图标含义。'], cards: ['红色代表需行动，黄色代表预警。', '避免仅靠颜色传达状态。'],
      questions: [
        formula('计算样本整体延误率，作为条件格式阈值参考。', '=COUNTIF(IsDelayed,1)/COUNTIF(ShipmentID,"<>")', ['分子是延误数。', '分母是非空运单号。', '两个 COUNTIF 相除。'], 'Cover 显示真实样本延误率。', 'percent'),
        choice('若 IsDelayed 位于 AB 列，从第2行开始整行标红，应使用哪条公式规则？', '=$AB2=1', ['=AB$2=1', '=$AB2=1', '=$AB$2=1', '=AB2="红"'], ['需要锁定列 AB。', '行号要随每行变化。', '选择 =$AB2=1。'], 'RawData 延误行能随记录自动变化。', '锁列不锁行是整行条件格式的关键。'),
        choice('为了无障碍和打印可读，颜色之外还应保留什么？', '风险标签文字或图标', ['只保留红色', '风险标签文字或图标', '删除数值', '隐藏表头'], ['颜色不能是唯一信息载体。', '保留可读标签。', '选择风险标签文字或图标。'], 'ActionPlan 在无颜色环境仍可识别风险。', '文字或图标可为颜色提供替代信息。')
      ]
    }),
    lesson({
      id: 'E08', title: '制作运营趋势与结构图', skill: '图表', summary: '呈现 OTD、订单量和成本结构',
      scenario: '管理层需要用趋势和结构图快速理解变化，而不是阅读长表。', objective: '根据业务问题选择折线、条形和组合图。', expected: '形成可解释月度变化和成本结构的图表组。', module: 'MonthlyTrend / ModeAnalysis',
      concepts: ['趋势用折线，对比用条形，构成用堆叠。', '金额与百分比不能共用不清晰的单轴。', '标题应直接说明指标、范围和单位。'], cards: ['每张图回答一个问题。', '图表数据必须来自公式或透视汇总。'],
      questions: [
        formula('统计 2025-07 的样本运单量，作为月度图表数据点。', '=COUNTIF(Month,"2025-07")', ['范围是 Month。', '条件为 2025-07。', '=COUNTIF(Month,"2025-07")'], 'MonthlyTrend 的 2025-07 订单量正确。'),
        choice('展示连续月份 OTD 变化，首选哪种图？', '折线图', ['饼图', '折线图', '雷达图', '散点图'], ['问题关注时间变化。', '横轴是连续月份。', '选择折线图。'], 'MonthlyTrend 使用折线表达趋势。', '折线图最适合连续时间序列。'),
        choice('同图展示订单量与 OTD，最清晰的做法是什么？', '柱线组合图，OTD 使用次坐标轴', ['两个指标堆叠面积', '柱线组合图，OTD 使用次坐标轴', '只画饼图', '把两个指标相加'], ['订单量与 OTD 单位不同。', '需要两种图形和双轴。', '选择柱线组合图。'], 'MonthlyTrend 同时可读规模与效率。', '组合图避免不同单位互相压缩。')
      ]
    }),
    lesson({
      id: 'E09', title: '设计管理层 Excel 仪表板', skill: 'Dashboard', summary: '把 KPI、趋势、风险和筛选器组织成决策首页',
      scenario: '管理层只需要先看关键风险与行动，不应被明细淹没。', objective: '设计结论优先、筛选统一、可下钻的 Cover。', expected: '得到可在会议中直接使用的 Excel 仪表板首页。', module: 'Cover / FilterConfig / ActionPlan',
      concepts: ['首屏先显示 KPI 与风险结论。', '筛选器位置保持固定。', '图表要能引导到明细或行动。'], cards: ['KPI 卡使用统一单位。', '高风险对象要有下钻入口。'],
      questions: [
        formula('计算样本整体 OTD，作为 Cover KPI 卡底数。', '=COUNTIF(IsOnTime,1)/COUNTIF(ShipmentID,"<>")', ['分子是准时数。', '分母是全部非空运单号。', 'COUNTIF 相除。'], 'Cover 的 OTD KPI 与样本一致。', 'percent'),
        choice('管理层 Cover 的首屏信息顺序应是什么？', 'KPI结论 → 趋势 → 风险对象 → 行动入口', ['明细表 → 装饰图 → KPI', 'KPI结论 → 趋势 → 风险对象 → 行动入口', '只展示 Logo', '先放全部筛选器再放结论'], ['先回答现状。', '再解释变化和风险。', '最后给行动入口。'], 'Cover 形成从结论到行动的阅读路径。', '结论优先降低会议中的查找成本。'),
        choice('Month、Carrier、Client 筛选器应如何布置？', '集中在固定筛选区并连接所有相关透视表', ['每张图旁随机摆放', '集中在固定筛选区并连接所有相关透视表', '写死在标题中', '只连接一张图'], ['筛选器要容易找到。', '筛选动作需要全局一致。', '选择集中筛选区并全局连接。'], 'Cover 的筛选联动覆盖所有分析模块。', '统一筛选区让用户明确当前分析范围。')
      ]
    }),
    lesson({
      id: 'E10', title: '自动刷新并复刻完整 Excel 作品', skill: '自动化 / 综合实战', summary: '串联工作表、刷新逻辑和发布检查',
      scenario: '源数据更新后，重复复制公式和图表会产生错漏。', objective: '建立可重复刷新、回归检查和作品演示流程。', expected: '完成能刷新、能复核、能讲解的 Excel 自动化作品。', module: 'Cover + 9 个分析工作表',
      concepts: ['数据表范围应自动扩展。', '刷新顺序从数据到透视再到图表。', '发布前检查行数、KPI、筛选和视觉。'], cards: ['FormulaRef 保存口径。', 'ActionPlan 保存业务结论。'],
      questions: [
        formula('统计样本非空 ShipmentID 数量，作为刷新后记录数检查。', '=COUNTIF(ShipmentID,"<>")', ['非空条件写作 "<>"。', '范围是 ShipmentID。', '=COUNTIF(ShipmentID,"<>")'], '刷新后样本记录数保持 200。'),
        choice('正确的一键刷新顺序是什么？', '更新数据表 → 刷新透视表/查询 → 重算公式 → 刷新图表 → 核对KPI', ['先截图再更新数据', '更新数据表 → 刷新透视表/查询 → 重算公式 → 刷新图表 → 核对KPI', '只刷新图表', '覆盖原始文件'], ['依赖链从数据开始。', '图表依赖汇总结果。', '最后必须核对 KPI。'], '全部工作表按依赖顺序更新。', '从上游到下游刷新可避免旧缓存。'),
        choice('最终作品发布前，哪组检查最完整？', '记录数、核心KPI、筛选联动、错误值、打印/演示视图', ['只看颜色', '记录数、核心KPI、筛选联动、错误值、打印/演示视图', '只看文件大小', '只打开 Cover'], ['数据、功能和展示都要验收。', '筛选联动必须实测。', '选择五项完整检查。'], 'Excel 作品具备数据、功能与展示三层验收。', '完整检查能证明作品可复现而不只是外观完成。')
      ]
    }),

    lesson({
      id: 'B01', title: '规划物流 BI 看板架构', skill: '决策问题 / 信息架构', summary: '把管理问题拆成 KPI、趋势、归因和行动模块',
      scenario: '搭建看板前，必须先明确使用者要做什么决策。', objective: '用决策问题而不是图表类型规划页面。', expected: '得到问题驱动的 BI 页面框架。', module: 'BI Dashboard 总体架构 / Cover',
      concepts: ['先定义使用者与决策。', '每个模块只回答一个问题。', '阅读路径从现状到原因再到行动。'], cards: ['KPI 是入口，不是全部。', '明细用于下钻而非占满首屏。'],
      questions: [
        choice('物流运营负责人打开看板后，第一屏应先回答什么？', '当前履约表现是否达标，主要风险在哪里', ['所有字段的数据类型', '当前履约表现是否达标，主要风险在哪里', '如何修改原始数据', '图表用了什么颜色'], ['先明确使用者要做的判断。', '第一屏应给现状和风险。', '选择履约表现与主要风险。'], '首屏明确 KPI 与风险结论。', '架构从决策问题出发。'),
        choice('九大模块最合理的阅读顺序是什么？', 'KPI → 趋势 → 对标/归因 → 风险明细 → 行动', ['明细 → Logo → KPI', 'KPI → 趋势 → 对标/归因 → 风险明细 → 行动', '筛选器 → 空白 → 图片', '随机排列'], ['先看现状。', '再看变化和原因。', '最后进入行动。'], '驾驶舱形成完整决策路径。', '顺序帮助使用者逐层缩小问题。'),
        choice('每个看板模块的标题应优先写什么？', '该模块回答的业务问题或指标含义', ['Sheet1', '该模块回答的业务问题或指标含义', '图表编号', '开发者姓名'], ['标题要帮助解读。', '使用业务语言。', '选择业务问题或指标含义。'], '所有模块标题可独立解释。', '业务标题比技术名称更适合决策场景。')
      ]
    }),
    lesson({
      id: 'B02', title: '配置 50 字段数据模型', skill: '字段角色 / 数据类型', summary: '识别主键、日期、维度和度量',
      scenario: '若直接拖字段，维度和指标口径会迅速失控。', objective: '建立可复用的物流 BI 数据模型并完成行数核对。', expected: '得到字段角色清晰的数据源模型。', module: 'RawData / BI 数据源模型',
      concepts: ['ShipmentID 是主键候选。', '日期、文本与数值要使用正确类型。', '维度用于切分，度量用于聚合。'], cards: ['真实主表为 10,500 行、50 字段（含 DeliveryTerm）。', '导入后先做总行数核对。'],
      questions: [
        choice('导入 shipments 后，首个数据完整性检查是什么？', '确认 10,500 行和 50 字段', ['先改颜色', '确认 10,500 行和 50 字段', '删除空值', '只看前10行'], ['数据模型先核对规模。', '源数据口径是 10,500×50。', '选择行数与字段数检查。'], 'BI 数据源显示 10,500 行、50 字段。', '规模核对防止导入截断。'),
        choice('Carrier、RouteRegion、Month 应被定义为什么？', '维度', ['度量', '维度', '固定常量', '图片'], ['这些字段用于切分数据。', '不会直接求和。', '选择维度。'], '字段模型正确区分分析维度。', '维度用于分类、筛选和分组。'),
        choice('FreightCostUSD、DelayHours、TotalTransitHours 应被定义为什么？', '数值度量', ['文本维度', '数值度量', '地理字段', '布尔标签'], ['这些字段可求和或平均。', '需要正确数值类型。', '选择数值度量。'], '成本和时效字段可正确聚合。', '数值度量支撑 KPI 计算。')
      ]
    }),
    lesson({
      id: 'B03', title: '绘制基础运营图表', skill: '趋势 / 对比 / 构成', summary: '用真实指标回答趋势、差异和结构问题',
      scenario: '非技术使用者需要快速看懂 OTD 趋势、承运商差异和运输方式结构。', objective: '为不同业务问题选择合适图表。', expected: '形成三张基础运营图表。', module: 'MonthlyTrend / CarrierPerformance / ModeAnalysis',
      concepts: ['趋势使用连续时间轴。', '排名使用排序条形图。', '构成图要限制类别数量。'], cards: ['比例使用百分比格式。', '金额和时效标清单位。'],
      questions: [
        choice('展示月度 OTD 变化，首选什么图？', '折线图', ['饼图', '折线图', '仪表盘', '词云'], ['横轴是连续月份。', '关注变化方向。', '选择折线图。'], 'MonthlyTrend 使用月度折线图。', '折线最适合时间趋势。'),
        choice('比较承运商 OTD 排名，首选什么图？', '按OTD排序的横向条形图', ['地图', '按OTD排序的横向条形图', '面积图', '甘特图'], ['类别名称较长。', '重点是差异和排名。', '选择横向条形图。'], 'CarrierPerformance 可直接比较排名。', '排序条形图便于识别高低表现。'),
        choice('展示运输方式运费占比，哪项设置最重要？', '使用真实运费汇总并标注金额/占比', ['手工写死百分比', '使用真实运费汇总并标注金额/占比', '隐藏图例', '随机配色'], ['数据必须来自同一事实表。', '金额和占比都要可读。', '选择真实汇总并标注。'], 'ModeAnalysis 的构成与真实数据一致。', '真实聚合和明确标注让结构图可复核。')
      ]
    }),
    lesson({
      id: 'B04', title: '分析复杂运营风险', skill: '热力图 / 散点图', summary: '从区域、客户、路线和阶段拆解风险组合',
      scenario: '延误通常不是单一原因，需要同时观察风险强度和业务规模。', objective: '用二维位置、颜色和大小表达多指标关系。', expected: '定位重点治理的区域、路线和客户。', module: 'RegionRisk / ClientPerformance',
      concepts: ['位置适合表达两个连续指标。', '颜色表达风险等级。', '大小表达业务规模。'], cards: ['必须保留明细下钻。', '避免颜色与大小重复表达同一指标。'],
      questions: [
        choice('要同时观察路线“平均时效”和“运费”，首选什么图？', '散点图', ['折线图', '散点图', '饼图', '文本表'], ['两个指标都是连续数值。', '每个点代表一条路线。', '选择散点图。'], 'RegionRisk 展示时效×成本散点。', '散点图能发现高时效高成本象限。'),
        choice('区域×运输方式的延误率矩阵，首选什么图？', '热力图', ['热力图', '仪表盘', '瀑布图', '词云'], ['两个轴都是分类维度。', '颜色表示延误率。', '选择热力图。'], 'RegionRisk 形成区域×方式矩阵。', '热力图适合二维分类交叉比较。'),
        choice('点击异常点后，最重要的下钻信息是什么？', '运单、客户、承运商和异常原因明细', ['只显示颜色值', '运单、客户、承运商和异常原因明细', 'Logo', '随机提示'], ['异常必须可追责。', '保留对象和原因。', '选择完整明细。'], '异常图可下钻到责任对象。', '可追溯明细把发现转化为行动。')
      ]
    }),
    lesson({
      id: 'B05', title: '建立物流指标口径', skill: '计算字段 / LOD', summary: '统一 OTD、延误率、货损率和成本口径',
      scenario: '相同 KPI 若在不同图表使用不同分母，决策会失真。', objective: '建立可跨工作表复用的计算字段并说明粒度。', expected: '得到统一的 BI KPI 字段库。', module: 'FormulaRef / BI KPI 字段库',
      concepts: ['先写人话定义再写公式。', '明确运单、客户或月份粒度。', '用小样本手工复核。'], cards: ['OTD 分子为准时运单。', '比例格式与空分母处理要统一。'],
      questions: [
        choice('OTD 的正确业务定义是什么？', '准时运单数 ÷ 全部运单数', ['延误小时 ÷ 运费', '准时运单数 ÷ 全部运单数', '客户数 ÷ 月份数', '运费 ÷ 重量'], ['先确定分子。', '分母是同一分析范围全部运单。', '选择准时数÷全部运单数。'], '所有图表共用同一 OTD 定义。', '统一分子分母消除指标歧义。'),
        choice('Tableau 中需要固定到客户粒度计算客户运费，可使用什么？', '{ FIXED [ClientName] : SUM([FreightCostUSD]) }', ['SUM([ClientName])', '{ FIXED [ClientName] : SUM([FreightCostUSD]) }', 'ATTR([Month])', 'COUNT([Route])'], ['固定粒度是 ClientName。', '度量为运费求和。', '选择 FIXED LOD 表达式。'], 'ClientPerformance 的客户总运费不受视图粒度干扰。', 'FIXED LOD 明确了客户粒度。'),
        choice('计算字段发布前最可靠的验证方法是什么？', '选取小样本手工计算并与视图结果对照', ['只看字段名称', '选取小样本手工计算并与视图结果对照', '更换颜色', '隐藏空值'], ['自动结果仍需独立复核。', '使用可解释小样本。', '选择手工对照。'], 'FormulaRef 保留 KPI 复核证据。', '小样本对照能发现粒度和分母错误。')
      ]
    }),
    lesson({
      id: 'B06', title: '实现五维全局筛选', skill: '筛选器联动', summary: '让月份、方式、承运商、客户和区域驱动全局',
      scenario: '筛选器应改变同一业务问题的所有视图，而不是只改变一张图。', objective: '配置全局筛选范围、默认值和联动测试。', expected: '一次筛选同步驱动全部关键图表。', module: 'FilterConfig / BI 全局筛选器',
      concepts: ['只保留高频业务维度。', '筛选器必须应用到目标工作表。', '默认状态要可解释且可重置。'], cards: ['五维：Month、Mode、Carrier、Client、Region。', '测试使用单一承运商与单月。'],
      questions: [
        choice('哪组是本项目的五维全局筛选？', 'Month、TransportMode、Carrier、ClientName、RouteRegion', ['颜色、字号、边框、Logo、标题', 'Month、TransportMode、Carrier、ClientName、RouteRegion', '运费、重量、时效、成本、索赔', '工作表1到5'], ['筛选器通常是业务维度。', '覆盖时间、方式和责任对象。', '选择五个维度字段。'], '全局筛选器字段与 FilterConfig 一致。', '五维覆盖最常见的运营切片。'),
        choice('配置筛选器后应怎样验证全局联动？', '选择单一承运商和月份，核对所有图表标题与数值', ['只看筛选器外观', '选择单一承运商和月份，核对所有图表标题与数值', '刷新浏览器', '删除其他工作表'], ['使用具体且容易核对的条件。', '所有视图都要变化。', '选择单一承运商+月份测试。'], '所有目标图表响应相同筛选条件。', '具体筛选案例能暴露漏联工作表。'),
        choice('“全部”默认状态最重要的配套是什么？', '清晰显示当前筛选范围并提供一键重置', ['隐藏当前条件', '清晰显示当前筛选范围并提供一键重置', '禁用筛选器', '自动删除数据'], ['用户要知道当前分析范围。', '还要能回到默认状态。', '选择范围提示+重置。'], '看板始终显示当前分析范围。', '范围提示避免把局部结果误读为全局。')
      ]
    }),
    lesson({
      id: 'B07', title: '添加参数与交互动作', skill: '参数 / 高亮 / 跳转', summary: '切换分析视角并从概览进入明细',
      scenario: '业务会议需要快速切换指标、区域和时间范围观察变化。', objective: '让每个交互动作改变一个明确的分析逻辑。', expected: '看板可按不同运营视角实时探索。', module: 'ModeAnalysis / MonthlyTrend 交互',
      concepts: ['参数用于切换逻辑。', '筛选动作缩小范围。', '高亮动作保留上下文。'], cards: ['每个交互要有默认状态。', '动作名称使用业务语言。'],
      questions: [
        choice('要在同一图表切换“OTD/运费/时效”，应使用什么？', '指标参数 + CASE 计算字段', ['复制三份看板', '指标参数 + CASE 计算字段', '手工改数据', '只用颜色图例'], ['切换的是度量逻辑。', '参数提供选择，CASE 返回对应指标。', '选择参数+CASE。'], 'MonthlyTrend 可切换三个指标。', '参数让一张图复用明确的度量逻辑。'),
        choice('点击承运商条形后只看该承运商明细，应配置什么？', '筛选动作', ['页面背景', '筛选动作', '固定图片', '数据源重命名'], ['点击对象应缩小其他视图范围。', '这是筛选交互。', '选择筛选动作。'], 'CarrierPerformance 点击后联动异常明细。', '筛选动作把概览选择传递到明细。'),
        choice('若只想强调同一承运商而保留其他对象作为背景，应使用什么？', '高亮动作', ['删除动作', '高亮动作', '数据提取', '自动刷新'], ['不希望过滤掉其他对象。', '只需要视觉强调。', '选择高亮动作。'], '对比视图保留上下文。', '高亮比筛选更适合保留整体参照。')
      ]
    }),
    lesson({
      id: 'B08', title: '整合全链路 BI 驾驶舱', skill: '仪表板布局', summary: '组织 KPI、趋势、归因、风险和明细',
      scenario: '最终驾驶舱必须形成一条从现状到行动的决策路径。', objective: '整合工作表、筛选器、说明和跳转动作。', expected: '完成九大模块的全链路驾驶舱。', module: 'BI Dashboard 九大模块',
      concepts: ['布局服从阅读顺序。', '筛选器与指标颜色保持一致。', '不同屏幕宽度都要可读。'], cards: ['容器帮助保持对齐。', '首屏避免信息过载。'],
      questions: [
        choice('驾驶舱首屏最合理的三层结构是什么？', '顶部KPI；中部趋势/对标；底部风险/行动', ['顶部明细；中部Logo；底部空白', '顶部KPI；中部趋势/对标；底部风险/行动', '全部图表等大随机排列', '只放一张表'], ['先现状。', '再解释。', '最后行动。'], '九大模块形成稳定阅读层级。', '三层结构匹配管理者的阅读路径。'),
        choice('多张工作表对齐和响应式调整，优先使用什么？', '水平/垂直布局容器', ['手工重叠浮动对象', '水平/垂直布局容器', '截图拼接', '隐藏工作表'], ['容器可维持相对结构。', '便于统一间距。', '选择布局容器。'], '桌面与窄屏布局保持可读。', '容器比任意浮动更稳定。'),
        choice('图表颜色规则应如何统一？', '同一 KPI 和风险等级跨图保持同色同义', ['每张图随机颜色', '同一 KPI 和风险等级跨图保持同色同义', '只用渐变不写图例', '按工作表编号配色'], ['颜色是语义。', '同一风险等级不能变色。', '选择跨图同色同义。'], '驾驶舱颜色可作为一致的风险语言。', '一致语义减少误读。')
      ]
    }),
    lesson({
      id: 'B09', title: '建立供应链异常预警', skill: '阈值 / 预警 / 行动', summary: '识别低 OTD、高货损和异常成本对象',
      scenario: '看板价值在于提前发现问题并分配责任。', objective: '把 KPI 阈值转成对象、原因、优先级和建议动作。', expected: '输出可执行的风险预警清单。', module: 'ActionPlan / RegionRisk / Smart Alert',
      concepts: ['阈值来自 SLA 或历史基线。', '预警必须指向责任对象。', '每条预警包含原因与动作。'], cards: ['避免无依据的红线。', '预警应支持确认和关闭。'],
      questions: [
        choice('低 OTD 预警阈值最合理的来源是什么？', '运营SLA或经验证的历史基线', ['随机选择', '运营SLA或经验证的历史基线', '图表颜色数量', '字段排序'], ['阈值需要业务依据。', '可使用目标或历史分布。', '选择 SLA/历史基线。'], 'Smart Alert 的阈值有可追溯依据。', '有依据的阈值才能支持升级决策。'),
        choice('一条可行动预警至少应包含什么？', '对象、异常指标、原因、优先级、责任人与建议动作', ['只有红点', '对象、异常指标、原因、优先级、责任人与建议动作', '只有金额', '只有月份'], ['发现问题后要能分工。', '保留原因与动作。', '选择完整预警字段。'], 'ActionPlan 可直接分配责任。', '完整字段把报警转化为任务。'),
        choice('同一对象连续多日命中阈值时，应如何避免告警风暴？', '合并同类告警并显示持续时间与最新状态', ['每天生成十条重复告警', '合并同类告警并显示持续时间与最新状态', '删除全部告警', '隐藏对象名称'], ['保留问题持续性。', '减少重复噪音。', '选择合并并显示状态。'], '预警列表既保留趋势又避免重复。', '合并策略提高告警信噪比。')
      ]
    }),
    lesson({
      id: 'B10', title: '发布并讲解最终 BI 作品', skill: '综合实战 / 发布', summary: '完成数据、交互、可访问性和故事线检查',
      scenario: '作品集展示时，需要让面试官在 3 分钟内理解你的数据能力和业务判断。', objective: '完成发布前验收并形成从 KPI 到行动的讲解路径。', expected: '交付可演示、可复现、可讲解的 BI 作品。', module: 'Portfolio BI Dashboard / ActionPlan',
      concepts: ['发布前核对数据源与刷新时间。', '演示从结论到原因再到行动。', '准备筛选互动和风险案例。'], cards: ['图表提供可读标题与替代说明。', '演示必须能回到默认筛选状态。'],
      questions: [
        choice('发布前的数据验收至少包括什么？', '行数、字段数、核心KPI、刷新时间和数据源路径', ['只看Logo', '行数、字段数、核心KPI、刷新时间和数据源路径', '只看颜色', '只检查一个图'], ['先证明数据可靠。', '还要知道何时刷新。', '选择完整数据检查。'], '作品可说明 10,500×50 数据口径和刷新状态。', '数据验收是发布可信度的基础。'),
        choice('3分钟作品讲解最有效的顺序是什么？', '核心KPI → 异常趋势 → 承运商/区域归因 → 行动建议', ['逐字段朗读', '核心KPI → 异常趋势 → 承运商/区域归因 → 行动建议', '先讲配色十分钟', '只展示明细表'], ['先给结论。', '再用图表定位原因。', '最后落到行动。'], '演示形成完整业务故事线。', '结论—归因—行动最符合决策沟通。'),
        choice('最终交互演示应至少包含什么？', '一次全局筛选、一次异常下钻和一次重置', ['只滚动页面', '一次全局筛选、一次异常下钻和一次重置', '关闭筛选器', '隐藏图表'], ['展示联动能力。', '还要证明能恢复默认状态。', '选择筛选、下钻、重置。'], '作品能现场证明交互闭环。', '三步演示覆盖探索与恢复。')
      ]
    })
  ];

  window.CloudSchoolCourseData = { version: 2, courses };
})();
