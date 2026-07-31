(function () {
  'use strict';

  const STORAGE_KEY = 'il-cloud-school-browser-acceptance-v3';
  const ANIMATION_KEY = 'il-animation-watch-browser-acceptance-v1';
  const frame = document.getElementById('school-frame');
  const logNode = document.getElementById('test-log');
  const passedNode = document.getElementById('passed-count');
  const failedNode = document.getElementById('failed-count');
  const statusNode = document.getElementById('test-status');
  let passed = 0;
  let failed = 0;

  function log(message, type = '') {
    const item = document.createElement('div');
    item.className = `item ${type}`;
    item.textContent = message;
    logNode.appendChild(item);
    logNode.scrollTop = logNode.scrollHeight;
  }
  function updateSummary() { passedNode.textContent = passed; failedNode.textContent = failed; }
  function assert(condition, message) {
    if (!condition) throw new Error(message);
    passed += 1; updateSummary(); log(`通过：${message}`, 'pass');
  }
  function waitFor(check, message, timeout = 20000) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        try {
          const value = check();
          if (value) { clearInterval(timer); resolve(value); return; }
        } catch { /* 页面仍在加载 */ }
        if (Date.now() - started > timeout) { clearInterval(timer); reject(new Error(`等待超时：${message}`)); }
      }, 80);
    });
  }
  function setInput(input, value) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
  function click(doc, selector) { const node = doc.querySelector(selector); if (!node) throw new Error(`找不到元素：${selector}`); node.click(); return node; }
  function testUrl() { return `../index.html?storageKey=${STORAGE_KEY}&animationStorageKey=${ANIMATION_KEY}&acceptance=1&reload=${Date.now()}`; }
  async function loadSchool() {
    frame.src = testUrl();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('页面加载超时')), 20000);
      frame.onload = () => { clearTimeout(timer); resolve(); };
    });
    const win = frame.contentWindow; const doc = frame.contentDocument;
    await waitFor(() => win.CloudSchoolLabDiagnostics, '学习诊断接口加载');
    await waitFor(() => doc.querySelector('#sql-db-status')?.textContent.includes('10,500'), '真实 SQLite 数据库连接', 30000);
    return { win, doc, diagnostics: win.CloudSchoolLabDiagnostics, engine: win.CloudSchoolEngine };
  }
  async function completeSqlLesson(context, id) {
    const { doc, diagnostics } = context; const questions = diagnostics.sqlLessons[id].questions;
    for (let index = 0; index < questions.length; index++) {
      if (index > 0) click(doc, `[data-question-kind="sql"][data-question-index="${index}"]`);
      setInput(doc.querySelector('#sql-editor'), questions[index].answer);
      click(doc, '#run-sql');
      await waitFor(() => diagnostics.getState().answers[`${id}-${index}`], `${id} 第 ${index + 1} 题通过`);
      assert(doc.querySelector('#sql-feedback').classList.contains('success'), `${id} 第 ${index + 1} 题保留绿色成功反馈`);
    }
  }
  async function completeExcelLesson(context, id) {
    const { doc, diagnostics } = context; const questions = diagnostics.excelLessons[id].questions;
    for (let index = 0; index < questions.length; index++) {
      if (index > 0) click(doc, `[data-question-kind="excel"][data-question-index="${index}"]`);
      if (questions[index].mode === 'formula') {
        setInput(doc.querySelector('#formula-input'), questions[index].answer);
        click(doc, '#validate-formula');
      } else {
        const answer = [...doc.querySelectorAll('[data-excel-choice]')].find(button => button.dataset.excelChoice === questions[index].answer);
        if (!answer) throw new Error(`找不到 E01 第 ${index + 1} 题标准答案按钮`);
        answer.click();
      }
      await waitFor(() => diagnostics.getState().answers[`${id}-${index}`], `${id} 第 ${index + 1} 题通过`);
      assert(doc.querySelector('.exercise-note').classList.contains('feedback-success'), `${id} 第 ${index + 1} 题保留完整成功反馈`);
    }
  }

  async function run() {
    passed = 0; failed = 0; updateSummary(); logNode.innerHTML = ''; statusNode.textContent = '运行中';
    localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(`${STORAGE_KEY}-backup`); localStorage.removeItem(ANIMATION_KEY);
    try {
      let context = await loadSchool();
      assert(location.protocol.startsWith('http'), '验收页通过 HTTP 运行');
      assert(context.diagnostics.storageKey === STORAGE_KEY, '测试进度与正式学习进度隔离');
      assert(context.engine.formulaValuesEqual(0.864, 0.8639, 'percent'), 'Excel 百分比容差覆盖 86.40% 与 86.39%');
      assert(context.engine.compareQueryResults({ columns: ['cnt', 'carrier'], values: [[2, 'DHL']] }, { columns: ['Carrier', 'ShipmentCount'], values: [['DHL', 2]] }), 'SQL 判题忽略无关别名与字段顺序');
      const sqlAudit = context.diagnostics.auditSqlStandardResults();
      assert(sqlAudit.length === 30 && sqlAudit.every(item => item.rows > 0 && item.columns > 0 && item.exportable), '30 道 SQL 标准答案均返回真实结果且可导出');
      let mutationBlocked = false;
      try { context.engine.assertReadonlySql('WITH x AS (SELECT 1) DELETE FROM shipments;'); } catch { mutationBlocked = true; }
      assert(mutationBlocked, 'SQL 只读保护阻断 WITH 包装的删除语句');

      const callsBefore = context.diagnostics.getMetrics().openLessonCalls;
      click(context.doc, '#course-list [data-open-lesson="S01"]');
      assert(context.diagnostics.getMetrics().openLessonCalls - callsBefore === 1, '一次点击只触发一次课程打开事件');
      await waitFor(() => !context.doc.querySelector('#animation-overlay').hidden, 'S01 首次进入显示动画教学');
      click(context.doc, '#anim-skip-btn');
      await waitFor(() => context.doc.querySelector('#view-sql').classList.contains('active'), '跳过 S01 动画后进入 SQL 实验室');
      assert(context.doc.querySelector('#sql-teaching').textContent.includes('本课目标'), 'S01 显示教学目标与知识讲解');
      setInput(context.doc.querySelector('#sql-editor'), 'SELECT ShipmentID FROM shipments LIMIT 1;');
      click(context.doc, '#run-sql');
      await waitFor(() => context.diagnostics.getState().attempts['S01-0'] === 1, 'SQL 业务结果不一致也计入一次尝试');
      assert(!context.doc.querySelector('#sql-feedback').textContent.includes(context.diagnostics.sqlLessons.S01.questions[0].answer), '前三次以内只给方向，不提前展开完整答案');
      await completeSqlLesson(context, 'S01');
      assert(context.diagnostics.lessonComplete('S01'), 'S01 三题完成后课程状态为已完成');
      assert(context.diagnostics.isLessonUnlocked('S02'), 'S01 完成后自动解锁 S02');
      assert(!context.doc.querySelector('#export-sql-csv').disabled && !context.doc.querySelector('#export-sql-excel').disabled, 'SQL 正确结果保留 CSV 与 Excel 导出入口');
      assert(context.doc.querySelector('#sql-results').textContent.trim().length > 0, 'SQL 正确结果在完成题目后仍保留在结果区');
      click(context.doc, '#retry-sql');
      await waitFor(() => !context.diagnostics.getState().answers['S01-2'], '已通过的 SQL 题可重新练习');
      assert(!context.doc.querySelector('#sql-editor').disabled && !context.doc.querySelector('#run-sql').disabled, '重新练习后 SQL 编辑器与执行按钮恢复可用');
      setInput(context.doc.querySelector('#sql-editor'), context.diagnostics.sqlLessons.S01.questions[2].answer);
      click(context.doc, '#run-sql');
      await waitFor(() => context.diagnostics.getState().answers['S01-2'], '重新作答后 SQL 题可再次通过');

      context = await loadSchool();
      assert(context.diagnostics.lessonComplete('S01'), '刷新后保留 S01 完成状态');
      assert(context.diagnostics.isLessonUnlocked('S02'), '刷新后保留 S02 解锁状态');

      click(context.doc, '#course-list [data-open-lesson="S02"]');
      const invalidSql = 'SELECT ShipmentID,Carrier FROM shipments GROUP BY Carrier ORDER BY ShipmentCount DESC';
      for (let attempt = 0; attempt < 3; attempt++) { setInput(context.doc.querySelector('#sql-editor'), invalidSql); click(context.doc, '#run-sql'); }
      await waitFor(() => context.diagnostics.getState().attempts['S02-0'] === 3, 'SQL 错误尝试记录 3 次');
      assert(context.doc.querySelector('#sql-feedback').textContent.includes(context.diagnostics.sqlLessons.S02.questions[0].answer), 'SQL 错误 3 次后显示标准答案');
      assert(!context.doc.querySelector('#retry-sql').classList.contains('hidden'), 'SQL 错误 3 次后显示重新练习入口');
      setInput(context.doc.querySelector('[data-knowledge-note="S02"][data-note-index="0"]'), 'COUNT(*) 需要起别名 ShipmentCount，才能在排序中引用。');
      assert(context.diagnostics.getState().knowledgeNotes['S02-0']?.content.includes('ShipmentCount'), '本题知识笔记可自动保存');

      context = await loadSchool();
      assert(context.diagnostics.getState().knowledgeNotes['S02-0']?.content.includes('ShipmentCount'), '刷新后保留知识笔记与学习档案');

      click(context.doc, '#course-list [data-open-lesson="E01"]');
      assert(context.doc.querySelector('#excel-teaching').textContent.includes('本课目标'), 'E01 显示教学目标与知识讲解');
      await completeExcelLesson(context, 'E01');
      assert(context.diagnostics.lessonComplete('E01'), 'E01 三题完成后课程状态为已完成');
      assert(context.diagnostics.isLessonUnlocked('E02'), 'E01 完成后自动解锁 E02');

      context = await loadSchool();
      assert(context.diagnostics.lessonComplete('E01'), '刷新后保留 E01 完成状态');
      assert(context.diagnostics.isLessonUnlocked('E02'), '刷新后保留 E02 解锁状态');

      click(context.doc, '#course-list [data-open-lesson="E02"]');
      const wrongFormula = '=COUNTIF(ClientName,"__不存在的客户__")';
      for (let attempt = 0; attempt < 3; attempt++) { setInput(context.doc.querySelector('#formula-input'), wrongFormula); click(context.doc, '#validate-formula'); }
      assert(context.diagnostics.getState().attempts['E02-0'] === 3, 'Excel 错误尝试严格记录为 3 次');
      assert(context.doc.querySelector('#validate-formula').disabled, 'Excel 第 3 次错误后禁止继续判题');
      assert(!context.doc.querySelector('#show-formula-answer').classList.contains('hidden'), 'Excel 第 3 次错误后显示参考答案入口');
      assert(!context.doc.querySelector('#retry-excel').classList.contains('hidden'), 'Excel 第 3 次错误后显示重新练习入口');

      statusNode.textContent = '全部通过'; log('底层学习引擎验收完成。', 'pass');
    } catch (error) {
      failed += 1; updateSummary(); statusNode.textContent = '存在失败'; log(`失败：${error.message}`, 'fail');
    }
  }

  document.getElementById('run-tests').addEventListener('click', run);
  window.addEventListener('load', run);
})();
