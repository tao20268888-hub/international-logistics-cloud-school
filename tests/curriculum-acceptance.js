(function () {
  'use strict';

  const STORAGE_KEY = 'il-cloud-school-curriculum-acceptance-v2';
  const frame = document.getElementById('school-frame');
  const logNode = document.getElementById('test-log');
  const passedNode = document.getElementById('passed-count');
  const lessonNode = document.getElementById('lesson-count');
  const failedNode = document.getElementById('failed-count');
  const statusNode = document.getElementById('test-status');
  let passed = 0;
  let failed = 0;
  let errors = [];
  let reviewLoopVerified = false;

  function log(message, type = '') { const item = document.createElement('div'); item.className = `item ${type}`; item.textContent = message; logNode.appendChild(item); logNode.scrollTop = logNode.scrollHeight; }
  function updateSummary() { passedNode.textContent = passed; failedNode.textContent = failed; }
  function assert(condition, message) { if (!condition) throw new Error(message); passed += 1; updateSummary(); log(`通过：${message}`, 'pass'); }
  function waitFor(check, message, timeout = 30000) {
    const started = Date.now();
    return new Promise((resolve, reject) => { const timer = setInterval(() => { try { const value = check(); if (value) { clearInterval(timer); resolve(value); return; } } catch { /* 页面仍在更新 */ } if (Date.now() - started > timeout) { clearInterval(timer); reject(new Error(`等待超时：${message}`)); } }, 35); });
  }
  function setInput(input, value) { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
  function click(doc, selector) { const node = doc.querySelector(selector); if (!node) throw new Error(`找不到元素：${selector}`); node.click(); return node; }
  function clickAnswer(doc, kind, answer) { const node = [...doc.querySelectorAll(`[data-${kind}-choice]`)].find(button => button.dataset[`${kind}Choice`] === answer); if (!node) throw new Error(`${kind} 找不到标准答案按钮：${answer}`); node.click(); }
  function testUrl() { return `../index.html?storageKey=${STORAGE_KEY}&acceptance=curriculum&reload=${Date.now()}`; }
  async function loadSchool() {
    frame.src = testUrl();
    await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('页面加载超时')), 25000); frame.onload = () => { clearTimeout(timer); resolve(); }; });
    const win = frame.contentWindow; const doc = frame.contentDocument; errors = [];
    win.addEventListener('error', event => errors.push(event.message)); win.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
    await waitFor(() => win.CloudSchoolLabDiagnostics, '学习诊断接口加载'); await waitFor(() => doc.querySelector('#sql-db-status')?.textContent.includes('10,500'), '真实 SQLite 数据库连接', 35000);
    return { win, doc, diagnostics: win.CloudSchoolLabDiagnostics };
  }
  async function completeCourse(context, course) {
    const { doc, diagnostics } = context; click(doc, `[data-open-lesson="${course.id}"]`); const questions = course.practice.questions;
    for (let index = 0; index < 3; index++) {
      if (index > 0) click(doc, `[data-question-kind="${course.type}"][data-question-index="${index}"]`);
      const question = questions[index];
      if (course.id === 'E01' && index === 0 && !reviewLoopVerified) {
        setInput(doc.querySelector('#formula-input'), '=COUNTIF(ShipmentID,"<>")'); click(doc, '#validate-formula');
        await waitFor(() => diagnostics.getMistakes()['E01-0'], 'E01 错题进入错题本');
        assert(diagnostics.reviewStatus(diagnostics.getMistakes()['E01-0']) === 'pending', '错误答案自动记录为待复习');
        click(doc, '[data-view-link="review"]'); assert(doc.querySelector('#review-list').textContent.includes('统计样本中 ShipmentID 为空'), '错题本显示课程、题目和答案');
        assert(doc.querySelector('#knowledge-map-grid [data-open-lesson="E01"]').classList.contains('needs-review'), '知识图谱同步标记待复习课程');
        click(doc, '[data-review-key="E01-0"]'); await waitFor(() => diagnostics.reviewStatus(diagnostics.getMistakes()['E01-0']) === 'reviewing', '进入错题重做');
        assert(diagnostics.getState().attempts['E01-0'] === 0, '重做时重新开放三次尝试'); reviewLoopVerified = true;
      }
      if (course.type === 'sql') { setInput(doc.querySelector('#sql-editor'), question.answer); click(doc, '#run-sql'); }
      if (course.type === 'excel' && question.mode === 'formula') { setInput(doc.querySelector('#formula-input'), question.answer); click(doc, '#validate-formula'); }
      if (course.type === 'excel' && question.mode === 'choice') clickAnswer(doc, 'excel', question.answer);
      if (course.type === 'bi') clickAnswer(doc, 'bi', question.answer);
      await waitFor(() => diagnostics.getState().answers[`${course.id}-${index}`], `${course.id} 第 ${index + 1} 题通过`);
      if (course.id === 'E01' && index === 0) assert(diagnostics.reviewStatus(diagnostics.getMistakes()['E01-0']) === 'mastered', '错题重做正确后自动标记已掌握');
    }
    assert(diagnostics.lessonComplete(course.id), `${course.id} 三道真实练习全部完成`); lessonNode.textContent = `${Object.keys(diagnostics.getState().lessonCompletedAt).length} / 30`;
    const track = diagnostics.courseCatalog.filter(item => item.type === course.type); const next = track[course.order]; if (next) assert(diagnostics.isLessonUnlocked(next.id), `${course.id} 完成后解锁 ${next.id}`);
    if (course.id === 'S01') {
      assert(diagnostics.nextLessonId() === 'S02', '首页下一课动态推进到 S02'); click(doc, '[data-view-link="home"]');
      assert(doc.querySelector('#hero-continue-action').dataset.openLesson === 'S02', '首页继续学习入口同步指向 S02'); assert(diagnostics.getState().studyStreak.current === 3, '连续三天学习记录正确累计');
    }
  }

  function dateOffset(days) { const date = new Date(); date.setDate(date.getDate() + days); const pad = value => String(value).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
  async function verifyMobile(context) {
    const { doc } = context; frame.style.width = '375px'; await new Promise(resolve => setTimeout(resolve, 250));
    const views = [
      ['home', '#hero-continue-action'], ['path', '#course-list'], ['sql', '#sql-editor'], ['excel', '#formula-input'], ['bi', '#bi-choice-options'], ['map', '#knowledge-map-grid'], ['review', '#review-list']
    ];
    for (const [view, control] of views) {
      if (view === 'sql') click(doc, '[data-open-lesson="S01"]'); else if (view === 'excel') click(doc, '[data-open-lesson="E03"]'); else if (view === 'bi') click(doc, '[data-open-lesson="B01"]'); else click(doc, `[data-view-link="${view}"]`); await new Promise(resolve => setTimeout(resolve, 80));
      assert(doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 2, `375px ${view} 页面无横向溢出`);
      const node = doc.querySelector(control); const rect = node.getBoundingClientRect(); assert(rect.width > 0 && rect.right <= doc.documentElement.clientWidth + 2, `375px ${view} 关键操作可达`);
    }
    click(doc, '[data-open-lesson="S01"]'); click(doc, '#fullscreen-sql'); assert(doc.querySelector('.sql-workspace').classList.contains('is-fullscreen'), '375px SQL 编辑器可进入全屏'); click(doc, '#fullscreen-sql');
    click(doc, '#copy-sql'); await new Promise(resolve => setTimeout(resolve, 80)); assert(doc.querySelector('#copy-sql').textContent.includes('已复制'), '375px SQL 查询可复制');
    frame.style.width = '100%';
  }

  async function run() {
    passed = 0; failed = 0; reviewLoopVerified = false; updateSummary(); lessonNode.textContent = '0 / 30'; logNode.innerHTML = ''; statusNode.textContent = '运行中'; localStorage.removeItem(STORAGE_KEY);
    try {
      let context = await loadSchool(); const { diagnostics, doc } = context; const catalog = diagnostics.courseCatalog;
      assert(location.protocol.startsWith('http'), '验收页通过 HTTP 运行'); assert(catalog.length === 30, '统一课程模型包含 30 课'); assert(new Set(catalog.map(course => course.id)).size === 30, '30 个课程编号唯一');
      assert(catalog.every(course => course.practice.questions.length === 3), '每课恰好包含 3 道可判题练习'); assert(catalog.every(course => course.checkpoint.criteria.length === 3 && course.checkpoint.module), '每课包含作品模块和 3 个复现检查点');
      assert(catalog.filter(course => course.type === 'sql').length === 10 && catalog.filter(course => course.type === 'excel').length === 10 && catalog.filter(course => course.type === 'bi').length === 10, 'SQL、Excel、BI 各 10 课');
      assert(catalog.find(course => course.id === 'E04').title.includes('成本') && catalog.find(course => course.id === 'E07').title.includes('条件格式'), 'Excel 课程主题与练习顺序已纠正');
      assert(doc.querySelectorAll('#course-list .course-card').length === 30, '学习路径渲染全部 30 张课程卡'); assert(doc.querySelectorAll('#knowledge-map-grid .map-course-node').length === 30, '知识图谱渲染全部 30 个课程节点');
      diagnostics.recordStudyActivity(dateOffset(-2)); diagnostics.recordStudyActivity(dateOffset(-1)); assert(diagnostics.getState().studyStreak.current === 2, '连续学习支持跨日累计且持久化');

      for (const course of catalog) await completeCourse(context, course);

      assert(catalog.every(course => diagnostics.courseStatus(course.id) === 'done'), '全部课程状态均为已完成'); assert(diagnostics.nextLessonId() === null, '30 课完成后不存在未完成的下一课'); assert(doc.querySelector('#sidebar-progress-text').textContent.includes('30 / 30'), '侧栏进度显示 30 / 30'); assert(doc.querySelector('#home-percent').textContent === '100%', '首页总进度显示 100%'); assert(doc.querySelectorAll('#knowledge-map-grid .map-course-node.done').length === 30, '知识图谱 30 个节点全部同步完成');
      assert(Object.keys(diagnostics.getState().badges).length === 6, '六类徽章全部可通过真实学习条件解锁'); assert(doc.querySelectorAll('#badge-grid .badge-card.unlocked').length === 6, '首页动态展示六枚已解锁徽章'); assert(diagnostics.getMetrics().celebrations > 0, '课程完成与徽章解锁触发庆祝反馈');
      click(doc, '[data-view-link="review"]'); assert(doc.querySelector('#review-mastered-count').textContent === '1', '错题本统计已掌握复习记录');

      context = await loadSchool(); assert(context.diagnostics.courseCatalog.every(course => context.diagnostics.lessonComplete(course.id)), '刷新后保留全部 30 课完成状态'); assert(Object.keys(context.diagnostics.getState().lessonCompletedAt).length === 30, '刷新后保留 30 条课程完成时间'); assert(Object.keys(context.diagnostics.getState().badges).length === 6, '刷新后保留六类徽章'); assert(context.diagnostics.getState().studyStreak.current === 3, '刷新后保留连续学习天数'); assert(context.diagnostics.reviewStatus(context.diagnostics.getMistakes()['E01-0']) === 'mastered', '刷新后保留错题已掌握状态');
      await verifyMobile(context);
      assert(errors.length === 0, '全流程无未捕获浏览器错误');
      statusNode.textContent = '全部通过'; log('30 课全量验收完成。', 'pass');
    } catch (error) { failed += 1; updateSummary(); statusNode.textContent = '存在失败'; log(`失败：${error.message}`, 'fail'); }
  }

  document.getElementById('run-tests').addEventListener('click', run); window.addEventListener('load', run);
})();
