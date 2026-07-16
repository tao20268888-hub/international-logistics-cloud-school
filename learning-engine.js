(function () {
  'use strict';

  const DEFAULT_STATE_VERSION = 3;
  const MAP_FIELDS = ['answers', 'attempts', 'hints', 'biChecks', 'curriculumHints', 'mistakes', 'feedbacks', 'drafts', 'lessonCompletedAt'];

  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeState(raw, defaults, version) {
    const source = isRecord(raw) ? raw : {};
    const state = { ...clone(defaults), ...source, version };
    MAP_FIELDS.forEach(field => {
      state[field] = isRecord(source[field]) ? source[field] : clone(defaults[field] || {});
    });
    state.sqlQuestion = Number.isInteger(Number(state.sqlQuestion)) ? Math.max(0, Number(state.sqlQuestion)) : 0;
    state.excelQuestion = Number.isInteger(Number(state.excelQuestion)) ? Math.max(0, Number(state.excelQuestion)) : 0;
    state.currentView = ['home', 'path', 'sql', 'excel', 'bi', 'map', 'review'].includes(state.currentView) ? state.currentView : 'home';
    return state;
  }

  function createStateStore({ key, legacyKeys = [], defaults, version = DEFAULT_STATE_VERSION }) {
    function readKey(storageKey) {
      try {
        const text = localStorage.getItem(storageKey);
        return text ? JSON.parse(text) : null;
      } catch {
        return null;
      }
    }

    function load() {
      let raw = readKey(key);
      if (!raw) {
        for (const legacyKey of legacyKeys) {
          raw = readKey(legacyKey);
          if (raw) break;
        }
      }
      const state = normalizeState(raw, defaults, version);
      save(state);
      return state;
    }

    function save(state) {
      const normalized = normalizeState(state, defaults, version);
      try {
        localStorage.setItem(key, JSON.stringify(normalized));
      } catch {
        // 页面仍可继续使用；只在浏览器明确禁用存储时失去持久化能力。
      }
      return normalized;
    }

    return { key, load, save, normalize: state => normalizeState(state, defaults, version) };
  }

  function sqlWithoutCommentsAndLiterals(sql) {
    return String(sql || '')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/--[^\r\n]*/g, ' ')
      .replace(/'(?:''|[^'])*'/g, "''")
      .replace(/"(?:""|[^"])*"/g, '""')
      .replace(/`(?:``|[^`])*`/g, '``')
      .replace(/\[(?:[^\]]|\]\])*\]/g, '[]');
  }

  function assertReadonlySql(query) {
    const input = String(query || '').trim();
    if (!input) {
      const error = new Error('请先输入一条 SELECT 查询。');
      error.code = 'SQL_EMPTY';
      throw error;
    }

    const inspected = sqlWithoutCommentsAndLiterals(input).trim();
    const statements = inspected.split(';').map(item => item.trim()).filter(Boolean);
    if (statements.length !== 1) {
      const error = new Error('一次只能执行一条只读查询。');
      error.code = 'SQL_MULTI_STATEMENT';
      throw error;
    }
    if (!/^(SELECT|WITH)\b/i.test(statements[0])) {
      const error = new Error('实验室仅允许 SELECT 或以 WITH 开头的只读查询。');
      error.code = 'SQL_NOT_READONLY';
      throw error;
    }

    const forbidden = /\b(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|TRUNCATE|ATTACH|DETACH|VACUUM|REINDEX|ANALYZE|PRAGMA|TRIGGER|LOAD_EXTENSION)\b/i;
    if (forbidden.test(statements[0]) || (/^WITH\b/i.test(statements[0]) && !/\bSELECT\b/i.test(statements[0]))) {
      const error = new Error('检测到可能修改数据库的语句，本实验室只允许读取数据。');
      error.code = 'SQL_MUTATION_BLOCKED';
      throw error;
    }
    return input.replace(/;+\s*$/, '');
  }

  function normalizeCell(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Number(value.toFixed(8));
    return String(value).trim();
  }

  function resultShape(result) {
    const rows = Array.isArray(result?.values) ? result.values : [];
    const width = Array.isArray(result?.columns) ? result.columns.length : (rows[0]?.length || 0);
    return { rows, width };
  }

  function compareQueryResults(actual, expected, options = {}) {
    const actualShape = resultShape(actual);
    const expectedShape = resultShape(expected);
    if (actualShape.rows.length !== expectedShape.rows.length || actualShape.width !== expectedShape.width) return false;

    if (options.rowOrderMatters === false) {
      const rows = shape => shape.rows
        .map(row => JSON.stringify(row.map(normalizeCell).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))))
        .sort();
      return JSON.stringify(rows(actualShape)) === JSON.stringify(rows(expectedShape));
    }

    const columns = shape => Array.from({ length: shape.width }, (_, columnIndex) =>
      JSON.stringify(shape.rows.map(row => normalizeCell(row[columnIndex])))
    ).sort();
    return JSON.stringify(columns(actualShape)) === JSON.stringify(columns(expectedShape));
  }

  function formulaValuesEqual(actual, expected, format) {
    if (!Number.isFinite(actual) || !Number.isFinite(expected)) return false;
    const difference = Math.abs(actual - expected);
    if (format === 'percent') return difference <= 0.0001000001;
    if (format === 'currency') return difference <= 0.0100000001;
    return difference <= Math.max(0.000001, Math.abs(expected) * 0.0001);
  }

  window.CloudSchoolEngine = {
    DEFAULT_STATE_VERSION,
    assertReadonlySql,
    compareQueryResults,
    createStateStore,
    formulaValuesEqual,
    normalizeState,
    sqlWithoutCommentsAndLiterals
  };
})();
