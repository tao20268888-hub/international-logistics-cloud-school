/*
 * 依赖最小自检：不改动页面业务状态，只验证 CDN 库是否可以真正调用。
 * SQL 数据库将在数据准备阶段加载；此处仅创建临时内存库验证 sql.js 本身。
 */
(function () {
  const SQL_JS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';
  const SQL_JS_URL = `${SQL_JS_CDN}sql-wasm.min.js`;
  const ECHARTS_URL = 'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js';
  const status = document.getElementById('library-runtime-status');

  function setStatus(state, text) {
    if (!status) return;
    status.className = `library-status ${state}`;
    status.textContent = text;
  }

  function loadScript(src, ready, timeout = 9000) {
    if (ready()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timer = setTimeout(() => {
        script.remove();
        reject(new Error(`依赖加载超时：${src}`));
      }, timeout);
      script.async = true;
      script.src = src;
      script.onload = () => {
        clearTimeout(timer);
        ready() ? resolve() : reject(new Error(`依赖未暴露可用接口：${src}`));
      };
      script.onerror = () => {
        clearTimeout(timer);
        reject(new Error(`依赖加载失败：${src}`));
      };
      document.head.appendChild(script);
    });
  }

  async function verifySqlJs() {
    if (typeof window.initSqlJs !== 'function') {
      throw new Error('sql.js 加载失败');
    }
    const SQL = await window.initSqlJs({
      locateFile: file => `${SQL_JS_CDN}${file}`
    });
    const database = new SQL.Database();
    const result = database.exec('SELECT 1 AS library_ready;');
    database.close();
    if (!result[0] || result[0].values[0][0] !== 1) {
      throw new Error('sql.js 临时查询未通过');
    }
    return SQL;
  }

  function verifyECharts() {
    if (!window.echarts || typeof window.echarts.init !== 'function') {
      throw new Error('ECharts 加载失败');
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:120px;height:80px;';
    document.body.appendChild(probe);
    const chart = window.echarts.init(probe);
    chart.setOption({ xAxis: { type: 'category', data: ['验证'] }, yAxis: { type: 'value' }, series: [{ type: 'bar', data: [1] }] });
    chart.dispose();
    probe.remove();
  }

  window.addEventListener('load', async () => {
    try {
      setStatus('loading', '正在连接轻量分析引擎…');
      await Promise.all([
        loadScript(SQL_JS_URL, () => typeof window.initSqlJs === 'function'),
        loadScript(ECHARTS_URL, () => Boolean(window.echarts?.init))
      ]);
      verifyECharts();
      const SQL = await verifySqlJs();
      window.CloudSchoolLibraries = { SQL, echarts: window.echarts, verifiedAt: new Date().toISOString() };
      setStatus('ready', `引擎已就绪 · SQL.js ${SQL.version || '1.10.3'} / ECharts ${window.echarts.version}`);
      document.dispatchEvent(new CustomEvent('cloud-school:libraries-ready'));
      console.info('[国际物流云学堂] 轻量依赖自检通过：SQL.js、ECharts');
    } catch (error) {
      setStatus('failed', '引擎校验未通过');
      console.warn('[国际物流云学堂] 依赖自检失败：', error.message);
    }
  });
})();
