(() => {
  'use strict';
  const STORAGE_KEY = 'il-cloud-school-animation-acceptance-v1';
  const ANIMATION_KEY = 'il-animation-watch-acceptance-v1';
  const VOICE_KEY = 'il-animation-voice-acceptance-v1';
  const frame = document.querySelector('#school-frame');
  const logNode = document.querySelector('#test-log');
  const passedNode = document.querySelector('#passed-count');
  const failedNode = document.querySelector('#failed-count');
  const statusNode = document.querySelector('#test-status');
  let passed = 0; let failed = 0;

  const log = (message, type = '') => { const item = document.createElement('div'); item.className = `item ${type}`; item.textContent = message; logNode.appendChild(item); logNode.scrollTop = logNode.scrollHeight; };
  const update = () => { passedNode.textContent = passed; failedNode.textContent = failed; };
  const assert = (condition, message) => { if (!condition) throw new Error(message); passed += 1; update(); log(`通过：${message}`, 'pass'); };
  const waitFor = (check, message, timeout = 20000) => new Promise((resolve, reject) => {
    const started = Date.now(); const timer = setInterval(() => {
      try { const value = check(); if (value) { clearInterval(timer); resolve(value); return; } } catch { /* the page may still be loading */ }
      if (Date.now() - started > timeout) { clearInterval(timer); reject(new Error(`等待超时：${message}`)); }
    }, 80);
  });
  const click = (doc, selector) => { const node = doc.querySelector(selector); if (!node) throw new Error(`找不到元素：${selector}`); node.click(); return node; };
  const testUrl = () => `../index.html?storageKey=${STORAGE_KEY}&animationStorageKey=${ANIMATION_KEY}&voicePreferenceKey=${VOICE_KEY}&animationAcceptance=1&reload=${Date.now()}`;
  async function loadSchool() {
    frame.src = testUrl();
    await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('页面加载超时')), 20000); frame.onload = () => { clearTimeout(timer); resolve(); }; });
    const win = frame.contentWindow; const doc = frame.contentDocument;
    await waitFor(() => win.CloudSchoolLabDiagnostics && win.AnimationPlayer, '学习引擎和动画播放器加载');
    await waitFor(() => doc.querySelector('#sql-db-status')?.textContent.includes('10,500'), '真实 SQLite 数据库加载', 30000);
    return { win, doc, diagnostics: win.CloudSchoolLabDiagnostics };
  }
  async function run() {
    passed = 0; failed = 0; update(); logNode.innerHTML = ''; statusNode.textContent = '运行中';
    localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(ANIMATION_KEY); localStorage.removeItem(VOICE_KEY);
    try {
      let context = await loadSchool(); const { doc, diagnostics } = context;
      assert(location.protocol.startsWith('http'), '验收页通过 HTTP 运行');
      assert(diagnostics.animation.available('S01'), 'S01 已登记为可播放动画课程');
      assert(!diagnostics.animation.available('S02'), '试行范围只开放 S01，未误开放其余课程');

      click(doc, '#course-list [data-open-lesson="S01"]');
      await waitFor(() => !doc.querySelector('#animation-overlay').hidden, '首次进入 S01 时打开动画播放器');
      assert(doc.querySelector('#anim-title').textContent.includes('S01'), '播放器显示正确课程标识');
      assert(Boolean(doc.querySelector('#anim-play-btn')) && Boolean(doc.querySelector('#anim-replay-btn')) && Boolean(doc.querySelector('#anim-progress')) && Boolean(doc.querySelector('#anim-speed')) && Boolean(doc.querySelector('#anim-skip-btn')), '播放器具备播放、重播、进度、倍速和跳过控制');
      assert(Boolean(doc.querySelector('#anim-audio-btn')) && doc.querySelector('#anim-audio-btn').getAttribute('aria-pressed') === 'true', '播放器默认开启中文讲解声音，并提供静音控制');
      assert('speechSynthesis' in context.win && Boolean(context.win.animPlayer?.speechSupported), '当前浏览器支持系统语音讲解');
      assert(Boolean(doc.querySelector('#anim-voice')) && doc.querySelectorAll('[data-voice-style]').length === 3, '播放器提供系统语音选择和三种讲解风格');
      assert(doc.querySelector('[data-voice-style="lively"]')?.getAttribute('aria-pressed') === 'true', 'S01 默认使用活泼讲解风格');
      click(doc, '[data-voice-style="calm"]');
      assert(doc.querySelector('[data-voice-style="calm"]')?.getAttribute('aria-pressed') === 'true', '讲解风格可即时切换');
      click(doc, '#anim-play-btn'); assert(doc.querySelector('#anim-play-btn').getAttribute('aria-label').includes('播放'), '暂停控制生效');
      click(doc, '#anim-play-btn'); assert(doc.querySelector('#anim-play-btn').getAttribute('aria-label').includes('暂停'), '恢复播放控制生效');
      const progress = doc.querySelector('#anim-progress'); progress.value = '100'; progress.dispatchEvent(new context.win.Event('input', { bubbles: true }));
      await waitFor(() => !doc.querySelector('#anim-practice-btn').hidden, '动画结尾显示进入练习入口');
      click(doc, '#anim-practice-btn');
      await waitFor(() => doc.querySelector('#view-sql').classList.contains('active'), '动画完成后自动进入 SQL 实验室');
      assert(doc.querySelector('#sql-teaching').textContent.includes('本课目标'), '动画结束后保留完整教学与练习界面');
      assert(diagnostics.animation.watched().includes('S01'), '动画完成后写入独立观看记录');

      context = await loadSchool();
      click(context.doc, '#course-list [data-open-lesson="S01"]');
      await waitFor(() => context.doc.querySelector('#view-sql').classList.contains('active'), '刷新后已观看 S01 直接进入实验室');
      assert(context.doc.querySelector('#animation-overlay').hidden, '已观看课程不重复弹出动画');

      click(context.doc, '[data-view-link="path"]');
      await waitFor(() => context.doc.querySelector('#view-path').classList.contains('active'), '可回到课程路径');
      const cardAnimation = context.doc.querySelector('#course-list [data-watch-animation="S01"]');
      assert(cardAnimation?.tagName === 'BUTTON' && !cardAnimation.disabled, '课程卡上的动画演示是可点击按钮');
      cardAnimation.click();
      await waitFor(() => !context.doc.querySelector('#animation-overlay').hidden, '可通过课程卡动画按钮重看动画');
      assert(!context.doc.querySelector('#view-sql').classList.contains('active'), '动画按钮打开播放器，不会直接跳转到练习');
      click(context.doc, '#anim-skip-btn');
      await waitFor(() => context.doc.querySelector('#view-sql').classList.contains('active'), '跳过动画也能安全进入实验室');

      statusNode.textContent = '全部通过'; log('S01 动画教学验收完成。', 'pass');
    } catch (error) { failed += 1; update(); statusNode.textContent = '存在失败'; log(`失败：${error.message}`, 'fail'); }
  }
  document.querySelector('#run-tests').addEventListener('click', run);
  window.addEventListener('load', run);
})();
