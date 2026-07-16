(function () {
  'use strict';

  const STORAGE_KEY = 'il-cloud-school-loop-acceptance-v3';
  const frame = document.getElementById('school-frame');
  const logNode = document.getElementById('test-log');
  const passedNode = document.getElementById('passed-count');
  const failedNode = document.getElementById('failed-count');
  const mapNode = document.getElementById('map-count');
  const statusNode = document.getElementById('test-status');
  let passed = 0;
  let failed = 0;

  function log(message, type = '') { const item = document.createElement('div'); item.className = `item ${type}`; item.textContent = message; logNode.appendChild(item); logNode.scrollTop = logNode.scrollHeight; }
  function updateSummary() { passedNode.textContent = passed; failedNode.textContent = failed; }
  function assert(condition, message) { if (!condition) throw new Error(message); passed += 1; updateSummary(); log(`通过：${message}`, 'pass'); }
  function waitFor(check, message, timeout = 8000) {
    const started = Date.now();
    return new Promise((resolve, reject) => { const timer = setInterval(() => { try { const value = check(); if (value) { clearInterval(timer); resolve(value); return; } } catch { /* 页面仍在更新 */ } if (Date.now() - started > timeout) { clearInterval(timer); reject(new Error(`等待超时：${message}`)); } }, 40); });
  }
  function click(doc, selector) { const node = doc.querySelector(selector); if (!node) throw new Error(`找不到元素：${selector}`); node.click(); return node; }
  function setInput(input, value) { if (!input) throw new Error('找不到输入框'); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }
  function dateOffset(days) { const date = new Date(); date.setDate(date.getDate() + days); const pad = value => String(value).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
  function schoolUrl() { return `../index.html?storageKey=${STORAGE_KEY}&acceptance=learning-loop&reload=${Date.now()}`; }

  async function loadSchool() {
    frame.src = schoolUrl();
    await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('云学堂页面加载超时')), 12000); frame.onload = () => { clearTimeout(timer); resolve(); }; });
    const win = frame.contentWindow; const doc = frame.contentDocument;
    await waitFor(() => win.CloudSchoolLabDiagnostics && doc.querySelectorAll('#knowledge-map-grid .map-course-node').length === 30, '学习引擎和 30 节知识图谱加载');
    mapNode.textContent = `${doc.querySelectorAll('#knowledge-map-grid .map-course-node').length} / 30`;
    return { win, doc, diagnostics: win.CloudSchoolLabDiagnostics };
  }

  function writeState(context, mutate) {
    const state = context.diagnostics.getState(); mutate(state); context.win.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  async function verifyReviewLoop(context) {
    const { doc, diagnostics } = context;
    diagnostics.recordStudyActivity(dateOffset(-2)); diagnostics.recordStudyActivity(dateOffset(-1));
    click(doc, '[data-open-lesson="E01"]');
    setInput(doc.querySelector('#formula-input'), '=COUNTIF(ShipmentID,"<>")'); click(doc, '#validate-formula');
    await waitFor(() => diagnostics.getMistakes()['E01-0'], '错误答案写入错题本');
    assert(diagnostics.reviewStatus(diagnostics.getMistakes()['E01-0']) === 'pending', '错误答案自动进入待复习状态');
    assert(diagnostics.getState().attempts['E01-0'] === 1, '错误尝试次数被准确记录');
    click(doc, '[data-view-link="review"]');
    assert(doc.querySelector('#review-pending-count').textContent === '1', '错题本待复习计数实时更新');
    assert(doc.querySelector('#review-list').textContent.includes('统计样本中 ShipmentID 为空'), '错题卡保留业务题目与答案');
    assert(doc.querySelector('#knowledge-map-grid [data-open-lesson="E01"]').classList.contains('needs-review'), '知识图谱同步标出待复习课程');
    click(doc, '[data-review-key="E01-0"]');
    await waitFor(() => diagnostics.reviewStatus(diagnostics.getMistakes()['E01-0']) === 'reviewing', '错题进入重做状态');
    assert(diagnostics.getState().attempts['E01-0'] === 0, '重做后恢复三次尝试机会');
    assert(doc.querySelector('#view-excel').classList.contains('active'), '重做入口准确返回原课程原题');
    setInput(doc.querySelector('#formula-input'), diagnostics.excelLessons.E01.questions[0].answer); click(doc, '#validate-formula');
    await waitFor(() => diagnostics.reviewStatus(diagnostics.getMistakes()['E01-0']) === 'mastered', '错题重做正确并标记掌握');
    assert(diagnostics.getState().studyStreak.current === 3, '连续三天学习正确累计');
    assert(diagnostics.getMetrics().celebrations > 0, '错题掌握与徽章解锁触发庆祝反馈');
    assert(doc.querySelector('#celebration-banner').classList.contains('show'), '庆祝反馈在页面中可见');
    click(doc, '[data-view-link="review"]');
    assert(doc.querySelector('#review-mastered-count').textContent === '1', '错题本将重做结果归档为已掌握');
  }

  async function verifyMobile(context) {
    const { doc } = context; frame.style.width = '375px'; await new Promise(resolve => setTimeout(resolve, 180));
    const views = [
      ['home', '#hero-continue-action'], ['path', '#course-list'], ['sql', '#sql-editor'], ['excel', '#formula-input'], ['bi', '#bi-choice-options'], ['map', '#knowledge-map-grid'], ['review', '#review-list']
    ];
    for (const [view, control] of views) {
      if (view === 'sql') click(doc, '[data-open-lesson="S01"]'); else if (view === 'excel') click(doc, '[data-open-lesson="E03"]'); else if (view === 'bi') click(doc, '[data-open-lesson="B01"]'); else click(doc, `[data-view-link="${view}"]`);
      await new Promise(resolve => setTimeout(resolve, 60));
      assert(doc.documentElement.scrollWidth <= doc.documentElement.clientWidth + 2, `375px ${view} 页面无横向溢出`);
      const rect = doc.querySelector(control).getBoundingClientRect(); assert(rect.width > 0 && rect.right <= doc.documentElement.clientWidth + 2, `375px ${view} 关键内容可达`);
    }
    click(doc, '[data-open-lesson="S01"]'); click(doc, '#fullscreen-sql');
    assert(doc.querySelector('.sql-workspace').classList.contains('is-fullscreen'), '375px SQL 编辑器可进入全屏'); click(doc, '#fullscreen-sql');
    click(doc, '#copy-sql'); await new Promise(resolve => setTimeout(resolve, 60)); assert(doc.querySelector('#copy-sql').textContent.includes('已复制'), '375px SQL 查询可复制');
    frame.style.width = '100%';
  }

  async function run() {
    passed = 0; failed = 0; updateSummary(); logNode.innerHTML = ''; mapNode.textContent = '0 / 30'; statusNode.textContent = '运行中'; localStorage.removeItem(STORAGE_KEY);
    try {
      let context = await loadSchool(); const { diagnostics, doc } = context;
      assert(diagnostics.courseCatalog.length === 30, '动态知识图谱由统一的 30 课模型驱动');
      assert(doc.querySelectorAll('#knowledge-map-grid .map-track').length === 3, '知识图谱按 SQL、Excel、BI 三条能力链组织');
      assert(diagnostics.badgeDefinitions.length === 6 && new Set(diagnostics.badgeDefinitions.map(item => item.id)).size === 6, '六类徽章定义完整且唯一');
      assert(doc.querySelectorAll('#badge-grid .badge-card').length === 6, '动态首页渲染六枚徽章卡');
      assert(doc.querySelector('#hero-continue-action').dataset.openLesson === 'S01', '首次进入时继续学习入口指向 S01');
      await verifyReviewLoop(context);

      context = await loadSchool();
      assert(context.doc.querySelector('#view-review').classList.contains('active'), '刷新后保留错题本当前视图');
      assert(context.diagnostics.reviewStatus(context.diagnostics.getMistakes()['E01-0']) === 'mastered', '刷新后保留错题掌握状态');
      assert(context.diagnostics.getState().studyStreak.current === 3, '刷新后保留连续学习天数');

      writeState(context, state => {
        ['S01-0', 'S01-1', 'S01-2'].forEach(key => { state.answers[key] = true; });
        state.lessonCompletedAt.S01 = new Date().toISOString(); state.lastLesson = 'S01'; state.currentView = 'home';
      });
      context = await loadSchool();
      assert(context.diagnostics.nextLessonId() === 'S02', '完成 S01 后下一课动态推进到 S02');
      assert(context.doc.querySelector('#hero-continue-action').dataset.openLesson === 'S02', '首页继续学习入口同步指向 S02');
      assert(context.doc.querySelector('#streak-days').textContent === '3', '首页动态展示连续学习 3 天');

      writeState(context, state => {
        context.diagnostics.courseCatalog.forEach(course => {
          for (let index = 0; index < 3; index += 1) { state.answers[`${course.id}-${index}`] = true; state.drafts[`${course.id}-${index}`] = course.practice.questions[index].answer; }
          state.lessonCompletedAt[course.id] = new Date().toISOString();
        });
        state.currentView = 'home';
      });
      context = await loadSchool();
      assert(context.doc.querySelector('#home-percent').textContent === '100%', '首页总进度由 30 课状态动态计算为 100%');
      assert(context.doc.querySelectorAll('#knowledge-map-grid .map-course-node.done').length === 30, '30 节知识图谱节点全部同步完成状态');
      assert(Object.keys(context.diagnostics.getState().badges).length === 6, '六类徽章按真实完成条件全部解锁');
      assert(context.doc.querySelectorAll('#badge-grid .badge-card.unlocked').length === 6, '首页显示六枚已解锁徽章');
      assert(!context.diagnostics.nextLessonId(), '30 课完成后继续学习入口切换为知识图谱');
      assert(context.doc.querySelector('#hero-continue-action').dataset.viewLink === 'map', '动态首页完成态入口指向知识图谱');
      assert(context.doc.querySelector('#review-mastered-count').textContent === '1', '全量完成后仍保留已掌握错题记录');
      await verifyMobile(context);
      statusNode.textContent = '全部通过'; log('完整学习闭环与 375px 移动端验收完成。', 'pass');
    } catch (error) {
      failed += 1; updateSummary(); statusNode.textContent = '存在失败'; log(`失败：${error.message}`, 'fail');
    }
  }

  document.getElementById('run-tests').addEventListener('click', run);
  window.addEventListener('load', run);
})();
