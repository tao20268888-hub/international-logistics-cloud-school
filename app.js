const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const ENGINE = window.CloudSchoolEngine;
const COURSE_SOURCE = window.CloudSchoolCourseData;
if (!ENGINE || !COURSE_SOURCE?.courses?.length) throw new Error('学习引擎或统一课程数据未加载。');

const DEFAULT_STORAGE_KEY = 'il-cloud-school-learning-v4';
const LEGACY_STORAGE_KEYS = ['il-cloud-school-learning-v3', 'il-cloud-school-learning-v2'];
const requestedStorageKey = new URLSearchParams(window.location.search).get('storageKey');
const STORAGE_KEY = requestedStorageKey && /^il-cloud-school-[a-z0-9-]+$/i.test(requestedStorageKey) ? requestedStorageKey : DEFAULT_STORAGE_KEY;
const SQL_DATA_URL = 'data/logistics_training.sqlite';
const SQL_WASM_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';
const NUMBER_FORMAT = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NOTE_ATTACHMENT_DB = 'il-cloud-school-note-attachments-v1';
const NOTE_ATTACHMENT_STORE = 'attachments';
const NOTE_ATTACHMENT_LIMIT = 5;
const NOTE_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
const NOTE_ATTACHMENT_ACCEPT = '.doc,.docx,.pdf,.xls,.xlsx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const NOTE_ATTACHMENT_EXTENSIONS = new Set(['doc', 'docx', 'pdf', 'xls', 'xlsx']);
const labels = { home: '首页 / 学习总览', path: '学习路径 / 30课', sql: '实验室 / SQL', excel: '实验室 / Excel', bi: '实验室 / BI', map: '知识图谱 / 30课', review: '学习闭环 / 错题复习', notes: '学习闭环 / 我的知识笔记' };
const rawHeaders = ['ShipmentID', 'ClientName', 'Route', 'RouteRegion', 'TransportMode', 'TransportModeZH', 'Status', 'Carrier', 'StatusZH', 'OrderDate', 'PickupDate', 'DepartureDate', 'TransitHubDate', 'ArrivalPortDate', 'CustomsClearanceDate', 'EstimatedDeliveryDate', 'ActualDeliveryDate', 'PODConfirmDate', 'FreightCostUSD', 'ChargeableWeightKG', 'DelayHours', 'TotalTransitHours', 'DelayCategory', 'Month', 'Quarter', 'IsHighValue', 'IsOnTime', 'IsDelayed', 'IsOutlier_3Sigma', 'CongestionIndex', 'RouteSaturation', 'FirstMileHours', 'LineHaulHours', 'CustomsHours', 'LastMileHours', 'DoD', 'BaseFreight', 'FuelSurcharge', 'DetentionFee', 'CustomsDuty', 'GrossWeightKG', 'WeightRatio', 'DamageLevel', 'IsDamaged', 'IsLost', 'ClaimStatus', 'IsClaim', 'ClaimAmount', 'IsAbnormalCost'];

const courseCatalog = COURSE_SOURCE.courses;
const courseById = Object.fromEntries(courseCatalog.map(course => [course.id, course]));
const courses = courseCatalog.map(course => [course.id, course.title, course.skill, course.summary, course.type]);
const curriculum = Object.fromEntries(courseCatalog.map(course => [course.id, {
  scenario: course.scenario,
  task: course.objective,
  expected: course.expected,
  module: course.checkpoint.module,
  hints: course.practice.questions[0].hints,
  checkpoint: course.checkpoint
}]));
const lessonAdapter = course => ({
  id: course.id,
  title: `${course.id} · ${course.title}`,
  subtitle: course.summary,
  objective: course.objective,
  syntax: course.teaching.concepts,
  cards: course.teaching.cards,
  questions: course.practice.questions,
  checkpoint: course.checkpoint
});
const sqlLessons = Object.fromEntries(courseCatalog.filter(course => course.type === 'sql').map(course => [course.id, lessonAdapter(course)]));
const excelLessons = Object.fromEntries(courseCatalog.filter(course => course.type === 'excel').map(course => [course.id, lessonAdapter(course)]));
const biLessons = Object.fromEntries(courseCatalog.filter(course => course.type === 'bi').map(course => [course.id, lessonAdapter(course)]));

const sqlRuntime = { db: null, dataReady: false, charts: [], lastResult: null, lastResultKey: null };
const runtimeMetrics = { openLessonCalls: 0, lastError: null, celebrations: 0 };
const excelSample = Array.isArray(window.EXCEL_MOCK_DATA) ? window.EXCEL_MOCK_DATA : [];
const BADGE_DEFINITIONS = [
  { id: 'first-step', icon: '✦', title: '启程者', description: '完成任意 1 节课程', condition: () => courseCatalog.some(course => lessonComplete(course.id)) },
  { id: 'sql-master', icon: '⌘', title: 'SQL 查询专家', description: '完成 SQL 10 课', condition: () => completedCourseCount('sql') === 10 },
  { id: 'excel-master', icon: '▦', title: 'Excel 自动化工匠', description: '完成 Excel 10 课', condition: () => completedCourseCount('excel') === 10 },
  { id: 'bi-master', icon: '◫', title: 'BI 决策导航员', description: '完成 BI 10 课', condition: () => completedCourseCount('bi') === 10 },
  { id: 'review-master', icon: '↻', title: '复盘达人', description: '重做并掌握 1 道错题', condition: () => mistakeEntries().some(([, item]) => reviewStatus(item) === 'mastered') },
  { id: 'portfolio-master', icon: '◆', title: '作品复现者', description: '完成全部 30 课', condition: () => courseCatalog.every(course => lessonComplete(course.id)) }
];

function newState() {
  return {
    version: ENGINE.DEFAULT_STATE_VERSION,
    answers: {}, attempts: {}, hints: {}, feedbacks: {}, mistakes: {}, drafts: {}, lessonCompletedAt: {}, curriculumHints: {}, knowledgeNotes: {},
    activeSql: 'S01', activeExcel: 'E01', activeBi: 'B01', sqlQuestion: 0, excelQuestion: 0, biQuestion: 0,
    currentView: 'home', lastLesson: 'S01', detailCourse: 'S01', badges: {}, reviewingKey: null,
    studyStreak: { current: 0, best: 0, lastDate: null, activeDates: [] }
  };
}
const stateStore = ENGINE.createStateStore({ key: STORAGE_KEY, legacyKeys: STORAGE_KEY === DEFAULT_STORAGE_KEY ? LEGACY_STORAGE_KEYS : [], defaults: newState() });
let state = stateStore.load();
let currentFilter = 'all';
let reviewFilter = 'all';
let detailCourseId = courseById[state.detailCourse] ? state.detailCourse : 'S01';

function saveState() { state = stateStore.save(state); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]); }
function colorFor(type) { return type === 'sql' ? 'var(--sql)' : type === 'excel' ? 'var(--excel)' : 'var(--bi)'; }
function toast(message, type = '') { const el = $('#toast'); el.textContent = message; el.className = `toast show ${type}`; clearTimeout(window.toastTimer); window.toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200); }
function setRuntimeStatus(id, text, type) { const node = $(id); if (!node) return; node.textContent = text; node.className = `library-status ${type}`; }
function lessonFor(id) { return sqlLessons[id] || excelLessons[id] || biLessons[id]; }
function answerKey(id, index) { return `${id}-${index}`; }
function noteFor(id, index) { return state.knowledgeNotes[answerKey(id, index)] || null; }
function saveKnowledgeNote(id, index, content) {
  const key = answerKey(id, index); const clean = String(content || '').trim();
  if (clean) state.knowledgeNotes[key] = { id, index, content: clean, updatedAt: new Date().toISOString() };
  else delete state.knowledgeNotes[key];
  saveState();
}
function formatNoteTime(value) {
  if (!value) return '尚未保存';
  const date = new Date(value); return Number.isNaN(date.getTime()) ? '已保存' : `更新于 ${date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
}
let noteAttachmentDbPromise;
function openNoteAttachmentDb() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('当前浏览器不支持本机附件保存'));
  if (!noteAttachmentDbPromise) noteAttachmentDbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(NOTE_ATTACHMENT_DB, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(NOTE_ATTACHMENT_STORE, { keyPath: 'id' });
      store.createIndex('noteKey', 'noteKey', { unique: false });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法打开本机附件库'));
  });
  return noteAttachmentDbPromise;
}
function attachmentFileLabel(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function isSupportedNoteFile(file) {
  const extension = String(file?.name || '').split('.').pop().toLowerCase();
  return NOTE_ATTACHMENT_EXTENSIONS.has(extension);
}
async function getNoteAttachments(id, index) {
  const db = await openNoteAttachmentDb(); const noteKey = answerKey(id, index);
  return new Promise((resolve, reject) => {
    const request = db.transaction(NOTE_ATTACHMENT_STORE, 'readonly').objectStore(NOTE_ATTACHMENT_STORE).index('noteKey').getAll(noteKey);
    request.onsuccess = () => resolve((request.result || []).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))));
    request.onerror = () => reject(request.error || new Error('无法读取附件'));
  });
}
async function saveNoteAttachments(id, index, files) {
  const selected = Array.from(files || []); const existing = await getNoteAttachments(id, index);
  if (!selected.length) return 0;
  if (existing.length + selected.length > NOTE_ATTACHMENT_LIMIT) throw new Error(`每题最多保留 ${NOTE_ATTACHMENT_LIMIT} 个附件`);
  selected.forEach(file => {
    if (!isSupportedNoteFile(file)) throw new Error('仅支持 Word、PDF 或 Excel 文件');
    if (file.size > NOTE_ATTACHMENT_MAX_BYTES) throw new Error('单个附件不能超过 10 MB');
  });
  const db = await openNoteAttachmentDb(); const noteKey = answerKey(id, index);
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(NOTE_ATTACHMENT_STORE, 'readwrite');
    selected.forEach(file => transaction.objectStore(NOTE_ATTACHMENT_STORE).put({ id: `${noteKey}-${window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`, noteKey, courseId: id, questionIndex: index, name: file.name, type: file.type, size: file.size, updatedAt: new Date().toISOString(), file }));
    transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error || new Error('附件保存失败')); transaction.onabort = () => reject(transaction.error || new Error('附件保存失败'));
  });
  return selected.length;
}
async function getNoteAttachment(attachmentId) {
  const db = await openNoteAttachmentDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(NOTE_ATTACHMENT_STORE, 'readonly').objectStore(NOTE_ATTACHMENT_STORE).get(attachmentId);
    request.onsuccess = () => resolve(request.result || null); request.onerror = () => reject(request.error || new Error('无法读取附件'));
  });
}
async function deleteNoteAttachment(attachmentId) {
  const db = await openNoteAttachmentDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(NOTE_ATTACHMENT_STORE, 'readwrite').objectStore(NOTE_ATTACHMENT_STORE).delete(attachmentId);
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error || new Error('附件删除失败'));
  });
}
async function downloadNoteAttachment(attachmentId) {
  const attachment = await getNoteAttachment(attachmentId); if (!attachment?.file) throw new Error('附件不存在或已被移除');
  const url = URL.createObjectURL(attachment.file); const link = document.createElement('a'); link.href = url; link.download = attachment.name; link.style.display = 'none'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function renderNoteAttachments(id, index, container) {
  if (!container) return;
  const key = answerKey(id, index); container.innerHTML = '<span class="note-attachment-loading">正在读取附件…</span>';
  try {
    const attachments = await getNoteAttachments(id, index); if (container.dataset.noteAttachmentKey !== key) return;
    container.innerHTML = attachments.length ? attachments.map(attachment => `<article class="note-attachment-row"><div class="note-attachment-info"><b title="${escapeHtml(attachment.name)}">${escapeHtml(attachment.name)}</b><span>${attachmentFileLabel(attachment.size)} · ${formatNoteTime(attachment.updatedAt)}</span></div><div class="note-attachment-actions"><button class="text-button" data-download-note-attachment="${escapeHtml(attachment.id)}" type="button">下载</button><button class="text-button note-attachment-remove" data-delete-note-attachment="${escapeHtml(attachment.id)}" data-note-id="${id}" data-note-index="${index}" type="button">移除</button></div></article>`).join('') : '<span class="note-attachment-empty">还没有上传参考资料。</span>';
  } catch (error) { container.innerHTML = `<span class="note-attachment-error">附件暂时无法读取：${escapeHtml(error.message || '请稍后重试')}</span>`; }
}
function renderPracticeNote(selector, id, index, type) {
  const node = $(selector); if (!node) return;
  const note = noteFor(id, index); const course = courseById[id];
  const key = answerKey(id, index);
  node.innerHTML = `<section class="knowledge-note knowledge-note-${type}"><header><div><span class="knowledge-note-kicker">KNOWLEDGE CAPTURE · ${id} / 练习 ${index + 1}</span><h3>本题知识笔记</h3></div><button class="outline-button" data-save-note="${id}" data-note-index="${index}" type="button">保存笔记</button></header><p>把 AI 的解释、自己的易错点或复现步骤记在这里。内容会和本题一起保存，可随时修改。</p><textarea data-knowledge-note="${id}" data-note-index="${index}" aria-label="${course.title} 练习 ${index + 1} 的知识笔记" placeholder="例如：COUNT(*) 统计的是分组后的运单数量；别名 ShipmentCount 才能用于排序。">${escapeHtml(note?.content || '')}</textarea><footer><span>${note?.content ? formatNoteTime(note.updatedAt) : '尚未记录：把本题的关键理解留在这里'}</span><button class="text-button ${note?.content ? '' : 'hidden'}" data-delete-note="${id}" data-note-index="${index}" type="button">清空本题笔记</button></footer><section class="note-attachments" aria-label="本题参考资料附件"><div class="note-attachments-head"><div><b>参考资料附件</b><small>支持 Word、PDF、Excel；单个不超过 10 MB</small></div><label class="note-upload-button">上传文件<input data-note-file-input="${id}" data-note-index="${index}" type="file" accept="${NOTE_ATTACHMENT_ACCEPT}" multiple></label></div><div class="note-attachment-list" data-note-attachment-key="${key}" aria-live="polite"></div><p class="note-attachment-local">附件仅保存在当前浏览器本机，不会上传到 GitHub 或公开网站。</p></section></section>`;
  renderNoteAttachments(id, index, node.querySelector('[data-note-attachment-key]'));
}
function lessonQuestionCount(id) { return lessonFor(id)?.questions.length || 0; }
function completedQuestions(id) { return Array.from({ length: lessonQuestionCount(id) }, (_, index) => state.answers[answerKey(id, index)] === true).filter(Boolean).length; }
function lessonComplete(id) { return lessonQuestionCount(id) === 3 && completedQuestions(id) === 3; }
function lessonStarted(id) { return Array.from({ length: lessonQuestionCount(id) }, (_, index) => Number(state.attempts[answerKey(id, index)] || 0) > 0).some(Boolean); }
function lessonType(id) { return courseById[id]?.type || (id.startsWith('S') ? 'sql' : id.startsWith('E') ? 'excel' : 'bi'); }
function trackFor(type) { return courseCatalog.filter(course => course.type === type).map(course => course.id); }
function isLessonUnlocked(id) {
  const course = courseById[id];
  if (!course) return false;
  return !course.prerequisite || lessonComplete(course.prerequisite);
}
function courseStatus(id) {
  if (lessonComplete(id)) return 'done';
  if (lessonStarted(id)) return 'progress';
  return isLessonUnlocked(id) ? 'available' : 'locked';
}
function completedCourseCount(type) { return trackFor(type).filter(lessonComplete).length; }
function attemptsFor(id, index) { return Number(state.attempts[answerKey(id, index)] || 0); }
function attemptsExhausted(id, index) { return !state.answers[answerKey(id, index)] && attemptsFor(id, index) >= 3; }
function saveDraft(id, index, value) { state.drafts[answerKey(id, index)] = String(value ?? ''); saveState(); }
function resetPractice(kind) {
  const stateId = `active${kind[0].toUpperCase()}${kind.slice(1)}`; const indexKey = `${kind}Question`; const id = state[stateId]; const index = state[indexKey]; const key = answerKey(id, index);
  if (!state.answers[key] && !attemptsExhausted(id, index)) return;
  delete state.answers[key]; delete state.attempts[key]; delete state.hints[`hint-${id}-${index}`]; delete state.feedbacks[key]; delete state.drafts[key];
  if (!lessonComplete(id)) delete state.lessonCompletedAt[id];
  if (kind === 'sql') { sqlRuntime.lastResult = null; sqlRuntime.lastResultKey = null; }
  saveState();
  if (kind === 'sql') renderSqlLab(); else if (kind === 'excel') renderExcelLab(); else renderBiLab();
  updateProgress(); refreshLearningSurfaces();
  toast('本题已重新开放，可以再次完成练习。', 'success');
}
function saveFeedback(id, index, feedback) {
  const question = lessonFor(id)?.questions[index];
  const normalized = feedback?.type === 'warning' && !feedback.solution && question ? { ...feedback, solution: question.answer } : feedback;
  state.feedbacks[answerKey(id, index)] = normalized; saveState();
}
function reviewStatus(item) { return item?.status || (item?.reviewed ? 'mastered' : 'pending'); }
function mistakeEntries() { return Object.entries(state.mistakes || {}).sort((a, b) => String(b[1].updatedAt || '').localeCompare(String(a[1].updatedAt || ''))); }
function recordMistake(id, index, kind, input, expected, message) {
  const key = answerKey(id, index); const previous = state.mistakes[key] || {};
  state.mistakes[key] = { ...previous, id, index, kind, input: String(input ?? ''), expected: String(expected ?? ''), message, reviewed: false, status: 'pending', createdAt: previous.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(), attempts: Number(previous.attempts || 0) + 1 };
}
function markMistakeReviewed(id, index) {
  const key = answerKey(id, index); const item = state.mistakes[key]; if (!item) return false;
  item.reviewed = true; item.status = 'mastered'; item.masteredAt = new Date().toISOString(); item.updatedAt = item.masteredAt; if (state.reviewingKey === key) state.reviewingKey = null; return true;
}
function registerQuestionSuccess(id, index) {
  const mastered = markMistakeReviewed(id, index); recordStudyActivity();
  if (mastered) celebrate('错题已掌握', `${id} · 练习 ${index + 1} 已通过重做验证。`, 'review');
  return mastered;
}
function refreshLearningSurfaces() { renderReviewBook(); renderKnowledgeNotes(); renderLearningLoop(); renderKnowledgeMap(); }

function localDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(`${value}T12:00:00`); const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function dayDistance(from, to) { return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000); }
function recordStudyActivity(date = new Date()) {
  const today = localDateKey(date); const streak = state.studyStreak || { current: 0, best: 0, lastDate: null, activeDates: [] };
  if (streak.lastDate === today) return false;
  streak.current = streak.lastDate && dayDistance(streak.lastDate, today) === 1 ? Number(streak.current || 0) + 1 : 1;
  streak.best = Math.max(Number(streak.best || 0), streak.current); streak.lastDate = today; streak.activeDates = [...new Set([...(streak.activeDates || []), today])].sort().slice(-60); state.studyStreak = streak; return true;
}
function celebrate(title, message, tone = 'lesson') {
  runtimeMetrics.celebrations += 1; const layer = $('#celebration-layer'); const banner = $('#celebration-banner'); if (!layer || !banner) return;
  layer.innerHTML = Array.from({ length: 24 }, (_, index) => `<i style="--x:${(index * 37) % 100}%;--d:${(index % 6) * .08}s;--c:${index % 3}"></i>`).join('');
  $('#celebration-title').textContent = title; $('#celebration-message').textContent = message; banner.dataset.tone = tone; banner.classList.add('show'); layer.classList.add('show');
  clearTimeout(window.celebrationTimer); window.celebrationTimer = setTimeout(() => { banner.classList.remove('show'); layer.classList.remove('show'); layer.innerHTML = ''; }, 2800);
}
function syncBadges(announce = true) {
  state.badges = state.badges && typeof state.badges === 'object' ? state.badges : {}; const unlocked = [];
  BADGE_DEFINITIONS.forEach(badge => { if (badge.condition() && !state.badges[badge.id]) { state.badges[badge.id] = { unlockedAt: new Date().toISOString() }; unlocked.push(badge); } });
  if (announce && unlocked.length) { const badge = unlocked[unlocked.length - 1]; celebrate(`徽章解锁：${badge.title}`, badge.description, 'badge'); }
  return unlocked;
}

function nextLessonId() {
  if (state.lastLesson && !lessonComplete(state.lastLesson) && isLessonUnlocked(state.lastLesson)) return state.lastLesson;
  return courseCatalog.find(course => courseStatus(course.id) === 'available' || courseStatus(course.id) === 'progress')?.id || null;
}
function syncLessonCompletion(id) {
  if (!lessonComplete(id) || state.lessonCompletedAt[id]) return false;
  state.lessonCompletedAt[id] = new Date().toISOString();
  const next = courseById[id].prerequisite === undefined ? null : trackFor(lessonType(id))[courseById[id].order];
  toast(next ? `${id} 已完成，${next} 已自动解锁。` : `${id} 已完成，本模块 10 课全部通过。`, 'success');
  celebrate(`${id} 课程完成`, next ? `${next} 已解锁，作品复现能力继续推进。` : `${lessonType(id).toUpperCase()} 10 课全部完成。`, 'lesson');
  return true;
}

function renderNextLesson() {
  const id = nextLessonId();
  if (!id) {
    $('#next-lesson-title').textContent = '30 课全部完成';
    $('#next-lesson-card-title').textContent = '你已具备复现完整作品的课程记录';
    $('#next-lesson-description').textContent = '可回到知识图谱复习任意课程与作品检查点。';
    delete $('#next-lesson-action').dataset.openLesson; $('#next-lesson-action').dataset.viewLink = 'map';
    delete $('#hero-continue-action').dataset.openLesson; $('#hero-continue-action').dataset.viewLink = 'map'; $('#hero-continue-action').innerHTML = '查看完整知识图谱 <span>→</span>';
    return;
  }
  const course = courseById[id];
  const typeLabel = { sql: 'SQL', excel: 'Excel', bi: 'BI' }[course.type];
  const icon = { sql: '⌘', excel: '▦', bi: '◫' }[course.type];
  $('#next-lesson-title').textContent = lessonStarted(id) ? `继续 ${id}` : `下一课：${id}`;
  $('#next-lesson-card-title').textContent = `${id} · ${course.title}`;
  $('#next-lesson-description').textContent = course.objective;
  $('#next-lesson-tag').textContent = `${typeLabel} · 第 ${course.order} / 10 课`;
  $('#next-lesson-tag').className = `tag ${course.type}`;
  $('#next-lesson-icon').className = `module-icon ${course.type}`; $('#next-lesson-icon').textContent = icon;
  $('#next-lesson-meta').innerHTML = `<span>◷ 25 分钟</span><span>▤ 3 道练习</span><span>◉ ${escapeHtml(course.checkpoint.module)}</span>`;
  delete $('#next-lesson-action').dataset.viewLink; $('#next-lesson-action').dataset.openLesson = id;
  delete $('#hero-continue-action').dataset.viewLink; $('#hero-continue-action').dataset.openLesson = id; $('#hero-continue-action').innerHTML = `${lessonStarted(id) ? '继续学习' : '开始学习'} ${id} <span>→</span>`;
}

function renderLearningLoop() {
  const entries = mistakeEntries(); const pending = entries.filter(([, item]) => reviewStatus(item) === 'pending').length; const reviewing = entries.filter(([, item]) => reviewStatus(item) === 'reviewing').length; const mastered = entries.filter(([, item]) => reviewStatus(item) === 'mastered').length;
  $('#review-nav-count').textContent = pending + reviewing; $('#hero-review-count').textContent = pending + reviewing; $('#review-open-count').textContent = pending + reviewing;
  $('#notes-nav-count').textContent = Object.values(state.knowledgeNotes || {}).filter(note => note?.content).length;
  $('#review-home-copy').textContent = entries.length ? `共 ${entries.length} 道错题，已掌握 ${mastered} 道；${pending + reviewing} 道等待继续复习。` : '完成练习后，错误答案会自动进入错题本。';
  const streak = state.studyStreak || { current: 0, best: 0, activeDates: [] }; $('#streak-days').textContent = streak.current || 0; $('#streak-copy').textContent = streak.current ? `最佳连续 ${streak.best || streak.current} 天。今天已完成学习记录。` : '完成一道练习，点亮今天的学习记录。';
  const today = new Date(); const active = new Set(streak.activeDates || []); $('#streak-week').innerHTML = Array.from({ length: 7 }, (_, offset) => { const date = new Date(today); date.setDate(today.getDate() - (6 - offset)); const key = localDateKey(date); return `<span class="${active.has(key) ? 'active' : ''}" title="${key}"><i></i><small>${['日','一','二','三','四','五','六'][date.getDay()]}</small></span>`; }).join('');
  const unlocked = BADGE_DEFINITIONS.filter(badge => state.badges?.[badge.id]); $('#badge-progress').textContent = `${unlocked.length} / 6 已解锁`;
  $('#badge-grid').innerHTML = BADGE_DEFINITIONS.map(badge => { const achieved = state.badges?.[badge.id]; return `<article class="badge-card ${achieved ? 'unlocked' : 'locked'}"><div>${badge.icon}</div><span>${achieved ? '已解锁' : '未解锁'}</span><h3>${badge.title}</h3><p>${badge.description}</p>${achieved ? `<small>${new Date(achieved.unlockedAt).toLocaleDateString('zh-CN')}</small>` : '<small>继续完成学习闭环</small>'}</article>`; }).join('');
}

function renderCurriculumDetail() {
  const course = courseById[detailCourseId]; if (!course) return;
  const opened = state.curriculumHints?.[course.id] || 0; const status = courseStatus(course.id);
  const animationReady = Boolean(course.animation?.status === 'ready' && window.AnimationPlayer?.isScriptAvailable(course.id));
  const animationWatched = animationReady && window.AnimationPlayer.hasWatched(course.id);
  const hints = course.practice.questions[0].hints.slice(0, opened).map((hint, index) => `<p class="detail-hint"><b>Level ${index + 1}</b>${escapeHtml(hint)}</p>`).join('');
  const criteria = course.checkpoint.criteria.map((item, index) => `<li><b>练习 ${index + 1}</b>${escapeHtml(item)}</li>`).join('');
  const action = `<button class="primary-button detail-start" data-course-start="${course.id}" ${isLessonUnlocked(course.id) || lessonComplete(course.id) ? '' : 'disabled'}>${isLessonUnlocked(course.id) || lessonComplete(course.id) ? '进入真实练习' : `完成 ${course.prerequisite} 后解锁`}</button>`;
  const animationAction = animationReady ? `<button class="secondary-button detail-animation" data-watch-animation="${course.id}" type="button">${animationWatched ? '重看动画演示' : '观看动画演示'}</button>` : '';
  const animationLabel = animationReady ? (animationWatched ? '已观看，可随时重看' : 'S01 动画教学试行版已就绪') : (course.animation.status === 'ready' ? '动画脚本制作中' : '后续动画步骤已预留统一脚本位置');
  $('#curriculum-detail').innerHTML = `<div class="curriculum-heading"><div><p class="eyebrow">UNIFIED COURSE MODEL · V2</p><h2>${course.id} · ${escapeHtml(course.title)}</h2><p>${escapeHtml(course.skill)} · ${status === 'done' ? '已完成 3/3' : '三题通过后计入进度'}</p></div><span class="tag ${course.type}">作品映射</span></div><div class="curriculum-grid"><article><span>物流业务情境</span><p>${escapeHtml(course.scenario)}</p></article><article><span>学习目标</span><p>${escapeHtml(course.objective)}</p></article><article><span>预期结果</span><p>${escapeHtml(course.expected)}</p></article><article class="module-map"><span>最终作品模块</span><p>${escapeHtml(course.checkpoint.module)}</p></article></div><div class="reproduction-checkpoint"><span>作品复现检查点</span><ol>${criteria}</ol></div><div class="curriculum-hints"><div><span>分级提示 · 练习 1</span>${hints || '<p class="hint-placeholder">先自己拆解业务目标；需要时再逐级展开提示。</p>'}</div><button class="hint-button" data-curriculum-hint="${course.id}" type="button">${opened < 3 ? `查看 Level ${opened + 1} 提示` : '已展示全部提示'}</button></div><div class="curriculum-action">${action}${animationAction}<small>动画：${animationLabel}</small></div>`;
}
function showCourseDetail(id, scroll = false) { if (!courseById[id]) return; detailCourseId = id; state.detailCourse = id; saveState(); renderCurriculumDetail(); if (scroll) $('#curriculum-detail').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function renderCourses() {
  const visible = courseCatalog.filter(course => currentFilter === 'all' || course.type === currentFilter);
  $('#course-count').textContent = `显示 ${visible.length} 节课程 · 已完成 ${courseCatalog.filter(course => lessonComplete(course.id)).length} 节`;
  $('#course-list').innerHTML = visible.map(course => {
    const status = courseStatus(course.id);
    const statusLabel = { done: '✓ 已完成 3/3', progress: `◐ ${completedQuestions(course.id)}/3 已通过`, available: '实验室可进入', locked: `🔒 完成 ${course.prerequisite} 后解锁` }[status];
    const animationBadge = course.animation?.status === 'ready' && window.AnimationPlayer?.isScriptAvailable(course.id) ? `<button class="course-animation-badge" data-watch-animation="${course.id}" type="button" aria-label="${window.AnimationPlayer.hasWatched(course.id) ? '重看' : '观看'} ${course.id} 动画演示" ${status === 'locked' ? 'disabled' : ''}>${window.AnimationPlayer.hasWatched(course.id) ? '◉ 动画已观看' : '▶ 动画演示'}</button>` : '';
    return `<article class="course-card ${course.type} ${status}" style="--card-color:${colorFor(course.type)}"><span class="course-code">${course.id} · ${escapeHtml(course.skill)}</span><h3>${escapeHtml(course.title)}</h3><p>${escapeHtml(course.scenario)}</p><small class="course-output">作品：${escapeHtml(course.checkpoint.module)}</small>${animationBadge}<footer><span>${statusLabel}</span><div><button data-show-course="${course.id}">课程卡</button><button data-open-lesson="${course.id}" ${status === 'locked' ? 'disabled' : ''}>练习 →</button></div></footer></article>`;
  }).join('');
  renderCurriculumDetail();
}
function renderKnowledgeMap() {
  const map = $('#knowledge-map-grid'); if (!map) return;
  const pendingByCourse = Object.fromEntries(trackFor('sql').concat(trackFor('excel'), trackFor('bi')).map(id => [id, mistakeEntries().filter(([, item]) => item.id === id && reviewStatus(item) !== 'mastered').length]));
  map.innerHTML = ['sql', 'excel', 'bi'].map(type => {
    const name = { sql: 'SQL 查询能力', excel: 'Excel 作品能力', bi: 'BI 决策能力' }[type];
    const nodes = courseCatalog.filter(course => course.type === type).map(course => `<button class="map-course-node ${type} ${courseStatus(course.id)} ${pendingByCourse[course.id] ? 'needs-review' : ''}" data-open-lesson="${course.id}" ${courseStatus(course.id) === 'locked' ? 'disabled' : ''}><span>${course.id}</span><b>${escapeHtml(course.skill)}</b><small>${pendingByCourse[course.id] ? `${pendingByCourse[course.id]} 道待复习` : lessonComplete(course.id) ? '已完成' : isLessonUnlocked(course.id) ? `${completedQuestions(course.id)}/3` : '未解锁'}</small></button>`).join('');
    return `<section class="map-track"><header><span class="dot ${type}"></span><h3>${name}</h3><small>${completedCourseCount(type)} / 10</small></header><div>${nodes}</div></section>`;
  }).join('');
  const total = courseCatalog.filter(course => lessonComplete(course.id)).length; const active = courseCatalog.filter(course => courseStatus(course.id) === 'progress').length; const review = mistakeEntries().filter(([, item]) => reviewStatus(item) !== 'mastered').length;
  $('#map-summary').innerHTML = `<span><b>${total}</b> 已完成</span><span><b>${active}</b> 进行中</span><span><b>${review}</b> 待复习</span><span><b>${30 - total - active}</b> 待推进</span>`;
}
function renderReviewBook() {
  const entries = mistakeEntries(); const counts = { pending: 0, reviewing: 0, mastered: 0 }; entries.forEach(([, item]) => { counts[reviewStatus(item)] += 1; });
  $('#review-pending-count').textContent = counts.pending; $('#review-active-count').textContent = counts.reviewing; $('#review-mastered-count').textContent = counts.mastered;
  const visible = entries.filter(([, item]) => reviewFilter === 'all' || reviewStatus(item) === reviewFilter); $('#review-list-count').textContent = `${visible.length} 道错题`;
  $('#review-list').innerHTML = visible.length ? visible.map(([key, item]) => { const course = courseById[item.id]; const question = lessonFor(item.id)?.questions[item.index]; const status = reviewStatus(item); const label = { pending: '待复习', reviewing: '复习中', mastered: '已掌握' }[status]; return `<article class="review-card ${status}"><header><div><span class="tag ${course.type}">${item.id} · 练习 ${item.index + 1}</span><h3>${escapeHtml(question?.task || '课程练习')}</h3></div><strong>${label}</strong></header><div class="review-answers"><section><span>你的错误答案</span><pre>${escapeHtml(item.input || '—')}</pre></section><section><span>标准答案</span><pre>${escapeHtml(item.expected || question?.answer || '—')}</pre></section></div><p>${escapeHtml(item.message || '重新完成本题以验证掌握状态。')}</p><footer><small>错误记录 ${item.attempts || 1} 次 · ${escapeHtml(course.checkpoint.module)}</small><button class="${status === 'mastered' ? 'ghost-button' : 'primary-button'}" data-review-key="${key}" type="button">${status === 'mastered' ? '再次查看课程' : status === 'reviewing' ? '继续重做' : '开始重做'}</button></footer></article>`; }).join('') : `<div class="review-empty"><span>✓</span><h3>${entries.length ? '当前筛选下没有错题' : '还没有错题记录'}</h3><p>${entries.length ? '切换筛选状态查看其他复习记录。' : '做错的题会自动进入这里，并保留你的答案和标准答案。'}</p><button class="primary-button" data-view-link="path">继续学习</button></div>`;
}
function renderKnowledgeNotes() {
  const list = $('#knowledge-notes-list'); if (!list) return;
  const entries = Object.entries(state.knowledgeNotes || {}).filter(([, note]) => note?.content && courseById[note.id]).sort((a, b) => String(b[1].updatedAt || '').localeCompare(String(a[1].updatedAt || '')));
  $('#knowledge-note-count').textContent = `${entries.length} 条已保存`;
  $('#knowledge-note-storage').textContent = `当前学习档案保存在此浏览器（${STORAGE_KEY}）。同一浏览器访问 GitHub Pages 后刷新会保留；更换设备或无痕窗口时需要重新开始。`;
  list.innerHTML = entries.length ? entries.map(([key, note]) => {
    const course = courseById[note.id]; const question = lessonFor(note.id)?.questions[note.index];
    return `<article class="knowledge-note-card ${course.type}"><header><span class="tag ${course.type}">${note.id} · 练习 ${note.index + 1}</span><small>${formatNoteTime(note.updatedAt)}</small></header><h3>${escapeHtml(question?.task || course.title)}</h3><p>${escapeHtml(note.content)}</p><footer><span>${escapeHtml(course.checkpoint.module)}</span><div><button class="text-button" data-open-note="${key}" type="button">打开并修改 →</button><button class="text-button note-delete" data-delete-note="${note.id}" data-note-index="${note.index}" type="button">删除</button></div></footer></article>`;
  }).join('') : `<div class="notes-empty"><span>✦</span><h3>还没有保存的知识笔记</h3><p>在任意 SQL、Excel 或 BI 练习下方写入 AI 解答或自己的理解，它会自动归档到这里。</p><button class="primary-button" data-view-link="path" type="button">去选择一节课程</button></div>`;
}
function updateProgress(options = {}) {
  const sql = completedCourseCount('sql'); const excel = completedCourseCount('excel'); const bi = completedCourseCount('bi'); const total = sql + excel + bi; const percent = Math.round(total / 30 * 100);
  syncBadges(options.announceBadges !== false);
  $('#completed-count').textContent = total; $('#home-percent').textContent = `${percent}%`; $('#progress-ring').style.setProperty('--p', `${percent}%`); $('#sidebar-progress').style.width = `${percent}%`;
  $('#sidebar-progress-text').textContent = `已完成 ${total} / 30 课`; $('#sql-progress').textContent = `${sql} / 10`; $('#excel-progress').textContent = `${excel} / 10`; $('#bi-progress').textContent = `${bi} / 10`;
  $('#motivation-copy').textContent = total === 30 ? '30课全部完成，你已跑通作品复现路径。' : total < 6 ? `已完成 ${total} 课，稳步推进。` : total < 20 ? `已完成 ${total}/30 课，作品能力正在成形。` : `已完成 ${total}/30 课，距离完整复现只差 ${30 - total} 课。`;
  renderNextLesson(); renderCourses(); renderKnowledgeMap(); renderReviewBook(); renderKnowledgeNotes(); renderLearningLoop(); saveState();
}

function openView(view, options = {}) {
  $$('.view').forEach(node => node.classList.toggle('active', node.id === `view-${view}`));
  $$('.nav-item').forEach(node => node.classList.toggle('active', node.dataset.viewLink === view));
  $('#breadcrumb').innerHTML = (labels[view] || view).replace(' / ', ' <span>/</span> '); $('.sidebar').classList.remove('open'); window.scrollTo({ top: 0, behavior: 'smooth' });
  if (view === 'bi') setTimeout(renderBiCharts, 30);
  if (view === 'review') renderReviewBook();
  if (view === 'notes') renderKnowledgeNotes();
  if (options.persist !== false) { state.currentView = view; saveState(); }
}
function enterLesson(id, questionIndex = 0, options = {}) {
  const course = courseById[id]; if (!course) return;
  if (course.type === 'sql') { state.activeSql = id; state.sqlQuestion = questionIndex; openView('sql'); renderSqlLab(); }
  if (course.type === 'excel') { state.activeExcel = id; state.excelQuestion = questionIndex; openView('excel'); renderExcelLab(); }
  if (course.type === 'bi') { state.activeBi = id; state.biQuestion = questionIndex; openView('bi'); renderBiLab(); }
  state.lastLesson = id; saveState();
  if (options.fromAnimation) window.animPlayer?.armPracticeReminder(() => toast('如果筛选逻辑还不清楚，可以重看本课动画演示。', 'warning'));
}
function playLessonAnimation(id, questionIndex = 0) {
  const course = courseById[id]; if (!course) return false;
  if (!isLessonUnlocked(id) && !lessonComplete(id)) { toast(`请先完成 ${course.prerequisite} 的 3 道练习。`, 'warning'); return false; }
  const animationReady = Boolean(course.animation?.status === 'ready' && window.AnimationPlayer?.isScriptAvailable(id));
  if (!animationReady) { toast('本课动画仍在制作中，请先进入练习。', 'warning'); return false; }
  window.animPlayer = window.animPlayer || new window.AnimationPlayer();
  window.animPlayer.play(id, () => enterLesson(id, questionIndex, { fromAnimation: true }));
  return true;
}
function openLesson(id, questionIndex = 0, options = {}) {
  const course = courseById[id]; if (!course) return;
  runtimeMetrics.openLessonCalls += 1;
  if (!isLessonUnlocked(id) && !lessonComplete(id)) { toast(`请先完成 ${course.prerequisite} 的 3 道练习。`, 'warning'); return; }
  const animationReady = Boolean(course.animation?.status === 'ready' && window.AnimationPlayer?.isScriptAvailable(id));
  const shouldWatch = animationReady && (options.forceAnimation || !window.AnimationPlayer.hasWatched(id));
  if (shouldWatch) {
    playLessonAnimation(id, questionIndex);
    return;
  }
  enterLesson(id, questionIndex, options);
}
function startMistakeReview(key) {
  const item = state.mistakes[key]; if (!item) return;
  if (reviewStatus(item) === 'mastered') { openLesson(item.id, item.index); return; }
  item.status = 'reviewing'; item.reviewed = false; item.reviewStartedAt = new Date().toISOString(); item.reviewCount = Number(item.reviewCount || 0) + 1; state.reviewingKey = key; state.attempts[key] = 0; state.drafts[key] = ''; delete state.feedbacks[key]; delete state.answers[key]; saveState(); renderReviewBook(); renderLearningLoop(); renderKnowledgeMap(); openLesson(item.id, item.index); toast('已进入错题重做；答对后会自动标记为已掌握。', 'success');
}
function nextTrackLesson(type, current) {
  const track = trackFor(type); const next = track[(track.indexOf(current) + 1) % track.length];
  if (isLessonUnlocked(next) || lessonComplete(next)) openLesson(next); else toast('请先完成当前课的 3 道练习。', 'warning');
}

function teachingHtml(id, type) {
  const lesson = lessonFor(id); const status = lessonComplete(id) ? '已完成 ✓' : `${completedQuestions(id)} / 3 题已通过`;
  return `<div class="lesson-side-section"><span class="teaching-kicker">本课目标</span><b>${escapeHtml(lesson.objective)}</b></div><div class="lesson-side-section syntax-explain"><span class="teaching-kicker">学习要点</span>${lesson.syntax.map((text, index) => `<p><b>${index + 1}.</b> ${escapeHtml(text)}</p>`).join('')}</div><div class="lesson-side-section"><span class="teaching-kicker">知识卡片</span><ul>${lesson.cards.map(card => `<li>${escapeHtml(card)}</li>`).join('')}</ul></div><div class="lesson-completion ${lessonComplete(id) ? 'is-complete' : ''}"><b>${status}</b><small>${type === 'sql' ? '查询业务结果一致时自动通过。' : type === 'excel' ? '基于真实样本的公式或构建选择自动判题。' : '完成三个可验证构建决策后计入进度。'}</small></div><div class="lesson-side-section checkpoint-mini"><span class="teaching-kicker">作品检查点</span><b>${escapeHtml(lesson.checkpoint.module)}</b><small>${escapeHtml(lesson.checkpoint.deliverable)}</small></div>`;
}
function renderQuestionTabs(id, kind) {
  const lesson = lessonFor(id); const stateKey = `${kind}Question`; const selector = `#${kind}-question-tabs`;
  $(selector).innerHTML = lesson.questions.map((_, index) => `<button class="question-tab ${index === state[stateKey] ? 'active' : ''} ${state.answers[answerKey(id, index)] ? 'done' : ''}" data-question-kind="${kind}" data-question-index="${index}" type="button">练习 ${index + 1}${state.answers[answerKey(id, index)] ? ' ✓' : ''}</button>`).join('');
}
function renderHintSection(id, index, question, kind) {
  const key = `hint-${id}-${index}`; const opened = state.hints[key] || 0;
  const hintHtml = question.hints.slice(0, opened).map((hint, hintIndex) => `<p class="hint-level"><b>Level ${hintIndex + 1}</b>${escapeHtml(hint)}</p>`).join('');
  return `<div class="question-hints">${hintHtml || '<p class="hint-placeholder">卡住时可逐级查看提示；三次错误后自动展开完整提示。</p>'}<button class="hint-button" data-hint-id="${id}" data-hint-index="${index}" data-hint-kind="${kind}" type="button">${opened < 3 ? `查看 Level ${opened + 1} 提示` : '已展示全部提示'}</button></div>`;
}

function applyFeedback(id, index, selector) {
  const feedback = state.feedbacks[answerKey(id, index)]; const node = $(selector); if (!node) return;
  node.className = feedback ? `feedback-state ${feedback.type}` : 'feedback-state';
  node.innerHTML = feedback ? `<span>${escapeHtml(feedback.message || '')}</span>${feedback.solution ? `<div class="feedback-solution"><b>参考解法</b><code>${escapeHtml(feedback.solution)}</code></div>` : ''}` : '';
}
function renderSqlLab() {
  const id = state.activeSql; const lesson = sqlLessons[id]; const index = Math.min(state.sqlQuestion, 2); const question = lesson.questions[index]; const key = answerKey(id, index);
  state.sqlQuestion = index; $('#sql-lesson-title').textContent = lesson.title; $('#sql-lesson-subtitle').textContent = lesson.subtitle; $('#sql-teaching').innerHTML = teachingHtml(id, 'sql');
  $('#sql-lesson-tag').textContent = `SQL · ${completedQuestions(id)}/3 题`; renderQuestionTabs(id, 'sql');
  $('#sql-question-card').innerHTML = `<span class="question-label">练习 ${index + 1} / 3 · 尝试 ${attemptsFor(id, index)} / 3 ${state.answers[key] ? '· 已通过 ✓' : attemptsExhausted(id, index) ? '· 已达上限' : ''}</span><h3>${escapeHtml(question.task)}</h3><p class="practice-checkpoint"><b>作品检查点：</b>${escapeHtml(question.checkpoint)}</p>${renderHintSection(id, index, question, 'sql')}`;
  $('#sql-editor').value = state.drafts[key] || ''; $('#sql-editor').disabled = Boolean(state.answers[key] || attemptsExhausted(id, index)); $('#sql-editor').placeholder = '在这里输入 SQL 查询…';
  if (sqlRuntime.lastResultKey === key && sqlRuntime.lastResult) {
    renderSqlResult(sqlRuntime.lastResult);
  } else if (state.answers[key] && sqlRuntime.db) {
    // A completed answer must remain useful after refresh: recreate its real, exportable result.
    try { renderSqlResult(runSql(question.answer)); } catch { $('#result-summary').textContent = '结果恢复失败'; clearSqlResults(); }
  } else { $('#result-summary').textContent = '等待执行'; clearSqlResults(); }
  if (attemptsExhausted(id, index) && !state.feedbacks[key]?.solution) {
    let expected = null;
    try { if (sqlRuntime.db) expected = runSql(question.answer); } catch { /* 标准答案不依赖结果计算也可展示 */ }
    saveFeedback(id, index, { type: 'warning', message: '本题已达到 3 次尝试上限，下面是可直接复现的参考解法。', solution: sqlReferenceSolution(question, expected) });
  }
  $('#retry-sql').classList.toggle('hidden', !(state.answers[key] || attemptsExhausted(id, index)));
  applyFeedback(id, index, '#sql-feedback');
  renderPracticeNote('#sql-practice-note', id, index, 'sql');
  $('#run-sql').disabled = Boolean(state.answers[key] || attemptsExhausted(id, index)); $('#run-sql').textContent = state.answers[key] ? '✓ 本题已通过' : attemptsExhausted(id, index) ? '已达 3 次上限' : '▶ 执行查询';
  $('#complete-sql').textContent = lessonComplete(id) ? '本课已完成 ✓' : `完成本课 (${completedQuestions(id)}/3)`;
}
function setSqlExportEnabled(enabled) { ['#export-sql-csv', '#export-sql-excel'].forEach(selector => { const button = $(selector); if (button) button.disabled = !enabled; }); }
function clearSqlResults() { sqlRuntime.lastResult = null; sqlRuntime.lastResultKey = null; $('#sql-result-table thead').innerHTML = ''; $('#sql-results').innerHTML = '<tr class="empty-row"><td>运行查询后，在这里查看真实结果。</td></tr>'; $('#expand-sql-results').classList.add('hidden'); setSqlExportEnabled(false); }
function formatCell(value) { if (value === null || value === undefined || value === '') return '—'; if (typeof value === 'number') return NUMBER_FORMAT.format(value); return String(value); }
function friendlySqlError(error, query) {
  if (error?.code?.startsWith('SQL_')) return error.message;
  const message = String(error?.message || error);
  if (/near "FORM"|near "FROM"|syntax error/i.test(message) || /\bform\b/i.test(query)) return '检查 SELECT、FROM、WHERE、GROUP BY 的顺序和拼写。';
  if (/no such table/i.test(message)) return '表名不存在。可查询 shipments、carriers、clients、routes。';
  if (/no such column/i.test(message)) return '字段名不存在，请对照本课提示或字段速查。';
  return '查询暂时无法执行，请检查语法并逐级查看提示。';
}
function runSql(query) { if (!sqlRuntime.db) throw new Error('database unavailable'); const clean = ENGINE.assertReadonlySql(query); return sqlRuntime.db.exec(clean)[0] || { columns: [], values: [] }; }
function renderSqlResult(result, expanded = false) {
  sqlRuntime.lastResult = result; sqlRuntime.lastResultKey = answerKey(state.activeSql, state.sqlQuestion); setSqlExportEnabled(Boolean(result?.columns?.length && result?.values?.length));
  const values = result.values || []; const limit = 500; const visible = expanded ? values.slice(0, limit) : values.slice(0, 20);
  $('#sql-result-table thead').innerHTML = result.columns?.length ? `<tr>${result.columns.map(column => `<th>${escapeHtml(column)}</th>`).join('')}</tr>` : '';
  $('#sql-results').innerHTML = values.length ? visible.map(row => `<tr>${row.map(value => `<td>${escapeHtml(formatCell(value))}</td>`).join('')}</tr>`).join('') : `<tr class="empty-row"><td colspan="${Math.max(1, result.columns?.length || 1)}">查询成功，没有符合条件的记录。</td></tr>`;
  const expand = $('#expand-sql-results'); expand.classList.toggle('hidden', values.length <= 20 || expanded); if (values.length > 20 && !expanded) { expand.textContent = values.length > limit ? `展开前 ${limit} 行（共 ${values.length} 行）` : `展开全部 ${values.length} 行`; expand.onclick = () => renderSqlResult(result, true); }
  $('#result-summary').textContent = values.length ? `返回 ${values.length.toLocaleString('zh-CN')} 行真实结果` : '0 行';
}
function sqlReferenceSolution(question, expected = null) { return `${question.answer}\n\n解题逻辑：${question.hints.join(' ')}${expected ? `\n目标结果：${expected.values.length} 行、${expected.columns.length} 列。` : ''}`; }
function csvCell(value) { const text = value === null || value === undefined ? '' : String(value); const safe = /^[=+\-@]/.test(text) ? `'${text}` : text; return `"${safe.replace(/"/g, '""')}"`; }
function xmlCell(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
function downloadSqlResult(format) {
  const result = sqlRuntime.lastResult; if (!result?.columns?.length || !result?.values?.length) { toast('当前查询没有可导出的记录，请执行会返回真实数据的查询。', 'warning'); return; }
  const safeName = `${state.activeSql}-练习${state.sqlQuestion + 1}-查询结果`; const rows = [result.columns, ...(result.values || [])]; let content; let type; let extension;
  if (format === 'csv') { content = '\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'); type = 'text/csv;charset=utf-8'; extension = 'csv'; }
  else { const body = rows.map((row, rowIndex) => `<Row>${row.map(value => `<Cell><Data ss:Type="${rowIndex || typeof value !== 'number' || !Number.isFinite(value) ? 'String' : 'Number'}">${xmlCell(value)}</Data></Cell>`).join('')}</Row>`).join(''); content = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="查询结果"><Table>${body}</Table></Worksheet></Workbook>`; type = 'application/vnd.ms-excel;charset=utf-8'; extension = 'xls'; }
  const url = URL.createObjectURL(new Blob([content], { type })); const link = document.createElement('a'); link.href = url; link.download = `${safeName}.${extension}`; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url); toast(`已导出 ${result.values?.length || 0} 行查询结果（${extension.toUpperCase()}）。`, 'success');
}
function markSqlAttempt(result) {
  const id = state.activeSql; const index = state.sqlQuestion; const question = sqlLessons[id].questions[index]; const key = answerKey(id, index);
  if (state.answers[key]) return true;
  const expected = runSql(question.answer); const solution = sqlReferenceSolution(question, expected);
  if (attemptsExhausted(id, index)) { saveFeedback(id, index, { type: 'warning', message: '本题已达到 3 次尝试上限，下面是可直接复现的参考解法。', solution }); renderSqlLab(); return false; }
  state.attempts[key] = attemptsFor(id, index) + 1;
  const correct = ENGINE.compareQueryResults(result, expected, { rowOrderMatters: question.rowOrderMatters !== false });
  if (correct) {
    state.answers[key] = true; registerQuestionSuccess(id, index); saveFeedback(id, index, { type: 'success', message: `✓ 业务结果正确：${expected.values.length} 行、${expected.columns.length} 列与目标一致。作品检查点已记录。` });
    syncLessonCompletion(id); saveState(); renderSqlLab(); updateProgress(); return true;
  }
  const exhausted = state.attempts[key] >= 3; if (exhausted) state.hints[`hint-${id}-${index}`] = 3;
  const message = exhausted ? '3 次尝试已用完，下面给出完整参考解法；请比较字段、条件、聚合和排序。' : `业务结果与目标不同，这是第 ${state.attempts[key]} 次尝试；还可尝试 ${3 - state.attempts[key]} 次。`;
  recordMistake(id, index, 'sql', $('#sql-editor').value, question.answer, message); saveFeedback(id, index, { type: exhausted ? 'warning' : 'error', message, solution: exhausted ? solution : '' }); saveState(); renderSqlLab(); refreshLearningSurfaces(); return false;
}

function markSqlErrorAttempt(error, query) {
  const id = state.activeSql; const index = state.sqlQuestion; const question = sqlLessons[id].questions[index]; const key = answerKey(id, index);
  if (state.answers[key] || attemptsExhausted(id, index)) { renderSqlLab(); return false; }
  state.attempts[key] = attemptsFor(id, index) + 1; saveDraft(id, index, query);
  const exhausted = state.attempts[key] >= 3; if (exhausted) state.hints[`hint-${id}-${index}`] = 3;
  const detail = friendlySqlError(error, query); const message = exhausted ? `${detail} 本题已达到 3 次尝试上限，下面给出完整参考解法。` : `${detail} 这是第 ${state.attempts[key]} 次尝试，还可尝试 ${3 - state.attempts[key]} 次。`;
  recordMistake(id, index, 'sql', query, question.answer, message); saveFeedback(id, index, { type: exhausted ? 'warning' : 'error', title: exhausted ? '已达到尝试上限' : '查询未执行', message, solution: exhausted ? question.answer : '' });
  clearSqlResults(); saveState(); renderSqlLab(); refreshLearningSurfaces(); return false;
}

function executeSqlPractice() {
  const query = $('#sql-editor').value;
  if (!sqlRuntime.db) { toast('真实数据库尚未连接。', 'warning'); return; }
  try {
    const result = runSql(query); renderSqlResult(result); markSqlAttempt(result);
  } catch (error) {
    runtimeMetrics.lastError = String(error?.stack || error); markSqlErrorAttempt(error, query);
  }
}

function columnNumber(letter) { return letter.toUpperCase().split('').reduce((total, character) => total * 26 + character.charCodeAt(0) - 64, 0); }
function normalizeRange(range) {
  const cleaned = String(range).trim().replace(/^'?RawData'?!/i, '').replace(/\$/g, '').trim(); const match = cleaned.match(/^([A-Z]+)(?::[A-Z]+)?$/i);
  if (match && match[1].length <= 3 && columnNumber(match[1]) <= rawHeaders.length) return rawHeaders[columnNumber(match[1]) - 1];
  return rawHeaders.find(header => header.toLowerCase() === cleaned.toLowerCase()) || cleaned;
}
function splitFormulaArgs(input) {
  const args = []; let current = ''; let depth = 0; let quote = null;
  for (const character of input) { if ((character === '"' || character === "'") && (!quote || quote === character)) quote = quote ? null : character; if (!quote && character === '(') depth++; if (!quote && character === ')') depth--; if (!quote && depth === 0 && character === ',') { args.push(current.trim()); current = ''; } else current += character; }
  if (current.trim()) args.push(current.trim()); return args;
}
function topLevelOperator(input) {
  let depth = 0; let quote = null;
  for (let index = input.length - 1; index >= 0; index--) { const character = input[index]; if ((character === '"' || character === "'") && (!quote || quote === character)) quote = quote ? null : character; if (!quote && character === ')') depth++; if (!quote && character === '(') depth--; if (!quote && depth === 0 && ['/', '+', '*'].includes(character)) return { index, operator: character }; }
  return null;
}
function unquote(value) { const trimmed = String(value).trim(); return /^(['"]).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed; }
function criterionMatches(value, criterion) {
  const raw = unquote(criterion); const actual = value === null || value === undefined ? '' : value; const comparison = raw.match(/^(>=|<=|<>|>|<|=)(.*)$/);
  if (comparison) { const target = comparison[2]; const numericActual = Number(actual); const numericTarget = Number(target); const bothNumbers = target !== '' && Number.isFinite(numericActual) && Number.isFinite(numericTarget); const left = bothNumbers ? numericActual : String(actual); const right = bothNumbers ? numericTarget : String(target); return ({ '>': left > right, '<': left < right, '>=': left >= right, '<=': left <= right, '<>': left !== right, '=': left === right })[comparison[1]]; }
  if (raw === '') return actual === ''; const numeric = Number(raw); if (raw !== '' && Number.isFinite(numeric) && Number.isFinite(Number(actual))) return Number(actual) === numeric;
  return String(actual).toLowerCase() === raw.toLowerCase();
}
function parseFunction(expression) {
  const match = expression.trim().match(/^(COUNTIFS|COUNTIF|SUMIFS|AVERAGEIFS)\s*\((.*)\)$/i); if (!match) throw new Error('当前公式实验支持 COUNTIF(S)、SUMIFS、AVERAGEIFS 及简单除法。');
  const fn = match[1].toUpperCase(); const args = splitFormulaArgs(match[2]); const pairs = start => { const output = []; for (let index = start; index < args.length; index += 2) { if (!args[index + 1]) throw new Error('条件范围和条件必须成对出现。'); output.push([normalizeRange(args[index]), args[index + 1]]); } return output; };
  if (fn === 'COUNTIF') { if (args.length !== 2) throw new Error('COUNTIF 需要范围和条件两个参数。'); return excelSample.filter(row => criterionMatches(row[normalizeRange(args[0])], args[1])).length; }
  if (fn === 'COUNTIFS') { if (args.length < 2 || args.length % 2) throw new Error('COUNTIFS 参数需要范围、条件成对出现。'); return excelSample.filter(row => pairs(0).every(([field, criterion]) => criterionMatches(row[field], criterion))).length; }
  const measure = normalizeRange(args[0]); if (args.length < 3 || (args.length - 1) % 2) throw new Error(`${fn} 需要数值范围和至少一组条件。`);
  const matches = excelSample.filter(row => pairs(1).every(([field, criterion]) => criterionMatches(row[field], criterion))).map(row => Number(row[measure])).filter(Number.isFinite);
  if (fn === 'SUMIFS') return matches.reduce((total, value) => total + value, 0); if (!matches.length) throw new Error('没有可用于平均的数值记录。'); return matches.reduce((total, value) => total + value, 0) / matches.length;
}
function evaluateFormula(formula) {
  let expression = String(formula).trim(); if (!expression.startsWith('=')) throw new Error('Excel 公式需要以 = 开头。'); expression = expression.slice(1).trim(); const operator = topLevelOperator(expression);
  if (operator) { const left = evaluateFormula(`=${expression.slice(0, operator.index)}`); const right = evaluateFormula(`=${expression.slice(operator.index + 1)}`); if (operator.operator === '/' && right === 0) throw new Error('除数不能为 0。'); return ({ '/': left / right, '+': left + right, '*': left * right })[operator.operator]; }
  return parseFunction(expression);
}
function formatFormulaValue(value, format) { return format === 'percent' ? `${(value * 100).toFixed(2)}%` : format === 'currency' ? `$${NUMBER_FORMAT.format(value)}` : NUMBER_FORMAT.format(value); }
function renderExcelPreview() {
  const fields = ['ShipmentID', 'Carrier', 'Month', 'TransportMode', 'IsOnTime', 'FreightCostUSD', 'TotalTransitHours']; const rows = excelSample.slice(0, 6);
  $('#excel-preview-table thead').innerHTML = `<tr><th>#</th>${fields.map(field => `<th>${field}</th>`).join('')}</tr>`; $('#excel-preview-table tbody').innerHTML = rows.map((row, index) => `<tr><th>${index + 1}</th>${fields.map(field => `<td>${escapeHtml(formatCell(row[field]))}</td>`).join('')}</tr>`).join('');
}
function applyExcelFeedback(id, index) {
  const feedback = state.feedbacks[answerKey(id, index)]; const panel = $('.exercise-note'); panel.classList.remove('feedback-success', 'feedback-error', 'feedback-warning');
  let solution = panel.querySelector('.excel-feedback-solution');
  if (!solution) { solution = document.createElement('div'); solution.className = 'feedback-solution excel-feedback-solution'; panel.insertBefore(solution, panel.querySelector('#show-formula-answer') || null); }
  if (!feedback) { solution.classList.add('hidden'); return; }
  panel.classList.add(`feedback-${feedback.type}`); $('#formula-feedback-title').textContent = feedback.title; $('#formula-feedback').textContent = feedback.message; $('#formula-result').textContent = feedback.resultText || '';
  solution.classList.toggle('hidden', !feedback.solution); solution.innerHTML = feedback.solution ? `<b>参考答案</b><code>${escapeHtml(feedback.solution)}</code>` : '';
}
function renderChoiceOptions(question, kind, disabled) {
  return question.options.map(option => `<button class="answer-option" data-${kind}-choice="${escapeHtml(option)}" ${disabled ? 'disabled' : ''}>${escapeHtml(option)}</button>`).join('');
}
function renderExcelLab() {
  const id = state.activeExcel; const lesson = excelLessons[id]; const index = Math.min(state.excelQuestion, 2); const question = lesson.questions[index]; const key = answerKey(id, index); state.excelQuestion = index;
  $('#excel-lesson-title').textContent = lesson.title; $('#excel-lesson-subtitle').textContent = lesson.subtitle; $('#excel-teaching').innerHTML = teachingHtml(id, 'excel'); renderQuestionTabs(id, 'excel');
  const exhausted = attemptsExhausted(id, index); const done = Boolean(state.answers[key]); const revealable = attemptsFor(id, index) > 0;
  $('#excel-question-card').innerHTML = `<span class="question-label">练习 ${index + 1} / 3 · 尝试 ${attemptsFor(id, index)} / 3 ${done ? '· 已通过 ✓' : exhausted ? '· 已达上限' : ''}</span><h3>${escapeHtml(question.task)}</h3><p class="practice-checkpoint"><b>作品检查点：</b>${escapeHtml(question.checkpoint)}</p>${renderHintSection(id, index, question, 'excel')}`;
  const isFormula = question.mode === 'formula'; $('.formula-bar').classList.toggle('hidden', !isFormula); $('#excel-choice-options').classList.toggle('hidden', isFormula); $('#excel-choice-options').innerHTML = isFormula ? '' : renderChoiceOptions(question, 'excel', done || exhausted);
  $('#formula-input').value = state.drafts[key] || ''; $('#formula-input').disabled = done || exhausted; $('#formula-input').placeholder = '输入以 = 开头的 Excel 公式'; $('#validate-formula').disabled = done || exhausted; $('#validate-formula').textContent = done ? '本题已通过' : exhausted ? '已达 3 次上限' : '验证公式';
  $('#formula-result').textContent = isFormula ? '输入公式后，系统将基于 200 行真实样本计算。' : '请选择最符合真实作品复现要求的答案。'; $('#formula-feedback-title').textContent = isFormula ? '公式反馈' : '构建反馈'; $('#formula-feedback').textContent = isFormula ? '支持 COUNTIF(S)、SUMIFS、AVERAGEIFS；按真实样本结果判题。' : '选择后会显示你的答案、标准答案、判断依据和作品检查点。';
  if (exhausted && !state.feedbacks[key]?.solution) saveFeedback(id, index, { type: 'warning', title: '已达到尝试上限', message: '本题已达到 3 次尝试上限，下面给出可直接复现的参考答案。', resultText: `解题思路：${question.hints.join(' ')}`, solution: question.answer });
  $('.exercise-note').classList.remove('feedback-success', 'feedback-error', 'feedback-warning'); $('#show-formula-answer').classList.toggle('hidden', !revealable); $('#show-formula-answer').textContent = isFormula ? '查看参考公式' : '查看标准答案'; $('#retry-excel').classList.toggle('hidden', !(done || exhausted));
  $('#complete-excel').textContent = lessonComplete(id) ? '本课已完成 ✓' : `完成本课 (${completedQuestions(id)}/3)`; renderExcelPreview(); applyExcelFeedback(id, index); renderPracticeNote('#excel-practice-note', id, index, 'excel');
}
function markExcelAttempt(actual, inputFormula) {
  const id = state.activeExcel; const index = state.excelQuestion; const question = excelLessons[id].questions[index]; const key = answerKey(id, index); const expected = evaluateFormula(question.answer);
  if (state.answers[key] || attemptsExhausted(id, index)) return false;
  state.attempts[key] = attemptsFor(id, index) + 1; saveDraft(id, index, inputFormula); const correct = ENGINE.formulaValuesEqual(actual, expected, question.format);
  if (correct) {
    state.answers[key] = true; registerQuestionSuccess(id, index); saveFeedback(id, index, { type: 'success', title: '✓ 公式验证通过', message: `你的公式：${inputFormula}；你的结果：${formatFormulaValue(actual, question.format)}；标准结果：${formatFormulaValue(expected, question.format)}；参考公式：${question.answer}。解题思路：${question.hints[0]}`, resultText: `作品检查点：${question.checkpoint}` });
    syncLessonCompletion(id); saveState(); renderExcelLab(); updateProgress(); return true;
  }
  const exhausted = state.attempts[key] >= 3; if (exhausted) state.hints[`hint-${id}-${index}`] = 3; const message = `你的公式：${inputFormula}；你的结果：${formatFormulaValue(actual, question.format)}；标准结果：${formatFormulaValue(expected, question.format)}；参考公式：${question.answer}。${exhausted ? '已达到 3 次上限。' : `还可尝试 ${3 - state.attempts[key]} 次。`}`;
  recordMistake(id, index, 'excel-formula', inputFormula, question.answer, message); saveFeedback(id, index, { type: exhausted ? 'warning' : 'error', title: exhausted ? '已达到尝试上限' : '需要调整公式', message, resultText: `解题思路：${question.hints.join(' ')}` }); saveState(); renderExcelLab(); refreshLearningSurfaces(); return false;
}
function markExcelFormulaError(error, inputFormula) {
  const id = state.activeExcel; const index = state.excelQuestion; const question = excelLessons[id].questions[index]; const key = answerKey(id, index); if (state.answers[key] || attemptsExhausted(id, index)) return false;
  state.attempts[key] = attemptsFor(id, index) + 1; saveDraft(id, index, inputFormula); const exhausted = state.attempts[key] >= 3; if (exhausted) state.hints[`hint-${id}-${index}`] = 3;
  const message = `${error.message}${exhausted ? ' 已达到 3 次上限。' : ` 还可尝试 ${3 - state.attempts[key]} 次。`} 参考公式：${question.answer}。`; recordMistake(id, index, 'excel-formula', inputFormula, question.answer, message); saveFeedback(id, index, { type: exhausted ? 'warning' : 'error', title: '公式无法计算', message, resultText: `解题思路：${question.hints.join(' ')}` }); saveState(); renderExcelLab(); refreshLearningSurfaces(); return false;
}
function markGuidedAttempt(kind, input) {
  const stateId = `active${kind[0].toUpperCase()}${kind.slice(1)}`; const indexKey = `${kind}Question`; const id = state[stateId]; const index = state[indexKey]; const lesson = kind === 'excel' ? excelLessons[id] : biLessons[id]; const question = lesson.questions[index]; const key = answerKey(id, index);
  if (state.answers[key] || attemptsExhausted(id, index)) return false;
  state.attempts[key] = attemptsFor(id, index) + 1; saveDraft(id, index, input); const correct = String(input) === String(question.answer);
  if (correct) {
    state.answers[key] = true; registerQuestionSuccess(id, index); saveFeedback(id, index, { type: 'success', title: '✓ 构建决策正确', message: `你的答案：${input}；标准答案：${question.answer}。判断依据：${question.explanation}`, resultText: `作品检查点：${question.checkpoint}` }); syncLessonCompletion(id); saveState(); kind === 'excel' ? renderExcelLab() : renderBiLab(); updateProgress(); return true;
  }
  const exhausted = state.attempts[key] >= 3; if (exhausted) state.hints[`hint-${id}-${index}`] = 3; const message = `你的答案：${input}；标准答案：${question.answer}。${exhausted ? '已达到 3 次上限。' : `还可尝试 ${3 - state.attempts[key]} 次。`}`;
  recordMistake(id, index, `${kind}-choice`, input, question.answer, message); saveFeedback(id, index, { type: exhausted ? 'warning' : 'error', title: exhausted ? '已达到尝试上限' : '构建决策需要调整', message, resultText: `判断依据：${question.explanation}` }); saveState(); kind === 'excel' ? renderExcelLab() : renderBiLab(); refreshLearningSurfaces(); return false;
}

function applyBiFeedback(id, index) {
  const feedback = state.feedbacks[answerKey(id, index)]; const node = $('#bi-feedback'); node.className = feedback ? `feedback-state ${feedback.type}` : 'feedback-state'; node.innerHTML = feedback ? `<b>${escapeHtml(feedback.title)}</b><p>${escapeHtml(feedback.message)}</p><small>${escapeHtml(feedback.resultText || '')}</small>${feedback.solution ? `<div class="feedback-solution"><b>参考答案</b><code>${escapeHtml(feedback.solution)}</code></div>` : ''}` : '完成选择后，这里会显示判断依据与作品检查点。';
}
function renderBiLab() {
  const id = state.activeBi; const lesson = biLessons[id]; const index = Math.min(state.biQuestion, 2); const question = lesson.questions[index]; const key = answerKey(id, index); state.biQuestion = index;
  $('#bi-lesson-title').textContent = lesson.title; $('#bi-lesson-subtitle').textContent = lesson.subtitle; $('#bi-lesson-tag').textContent = `BI · ${completedQuestions(id)}/3 题`; $('#bi-teaching').innerHTML = teachingHtml(id, 'bi'); renderQuestionTabs(id, 'bi');
  const exhausted = attemptsExhausted(id, index); const done = Boolean(state.answers[key]);
  if (exhausted && !state.feedbacks[key]?.solution) saveFeedback(id, index, { type: 'warning', title: '已达到尝试上限', message: '本题已达到 3 次尝试上限，下面给出可直接复现的参考答案。', resultText: `判断依据：${question.explanation}`, solution: question.answer });
  $('#bi-question-card').innerHTML = `<span class="question-label">练习 ${index + 1} / 3 · 尝试 ${attemptsFor(id, index)} / 3 ${done ? '· 已通过 ✓' : exhausted ? '· 已达上限' : ''}</span><h3>${escapeHtml(question.task)}</h3><p class="practice-checkpoint"><b>作品检查点：</b>${escapeHtml(question.checkpoint)}</p>${renderHintSection(id, index, question, 'bi')}`;
  $('#bi-choice-options').innerHTML = renderChoiceOptions(question, 'bi', done || exhausted); $('#retry-bi').classList.toggle('hidden', !(done || exhausted)); $('#complete-bi').textContent = lessonComplete(id) ? '本课已完成 ✓' : `完成本课 (${completedQuestions(id)}/3)`; applyBiFeedback(id, index); renderPracticeNote('#bi-practice-note', id, index, 'bi'); renderBiCharts();
}
function sqlRows(query) { const result = runSql(query); return (result.values || []).map(row => Object.fromEntries(result.columns.map((column, index) => [column, row[index]]))); }
function renderBiCharts() {
  if (!sqlRuntime.db || !window.echarts || !$('#chart-otd')) return;
  try {
    sqlRuntime.charts.forEach(chart => chart.dispose());
    const monthly = sqlRows('SELECT Month, ROUND(100.0 * AVG(CASE WHEN IsOnTime = 1 THEN 1.0 ELSE 0 END), 2) AS OTD FROM shipments GROUP BY Month ORDER BY Month;');
    const carriers = sqlRows('SELECT Carrier, ROUND(100.0 * AVG(CASE WHEN IsOnTime = 1 THEN 1.0 ELSE 0 END), 2) AS OTD FROM shipments GROUP BY Carrier ORDER BY OTD DESC;');
    const costs = sqlRows('SELECT TransportMode, ROUND(SUM(FreightCostUSD), 2) AS Cost FROM shipments GROUP BY TransportMode ORDER BY Cost DESC;');
    const base = { textStyle: { color: '#c8d6ee' }, grid: { left: 46, right: 18, top: 24, bottom: 38 }, xAxis: { axisLabel: { color: '#aebbd2' }, axisLine: { lineStyle: { color: '#38506d' } } }, yAxis: { axisLabel: { color: '#aebbd2' }, splitLine: { lineStyle: { color: '#26384f' } } } };
    const otd = window.echarts.init($('#chart-otd')); otd.setOption({ ...base, tooltip: { trigger: 'axis' }, xAxis: { ...base.xAxis, type: 'category', data: monthly.map(row => row.Month) }, yAxis: { ...base.yAxis, type: 'value', name: 'OTD %', min: 0, max: 100 }, series: [{ type: 'line', data: monthly.map(row => row.OTD), smooth: true, symbolSize: 7, lineStyle: { color: '#48a8ff', width: 3 }, itemStyle: { color: '#48a8ff' }, areaStyle: { color: 'rgba(72,168,255,.12)' } }] });
    const carrier = window.echarts.init($('#chart-carrier')); carrier.setOption({ ...base, tooltip: { trigger: 'axis' }, xAxis: { ...base.xAxis, type: 'value', max: 100 }, yAxis: { type: 'category', data: carriers.map(row => row.Carrier), axisLabel: { color: '#aebbd2' } }, series: [{ type: 'bar', data: carriers.map(row => row.OTD), barWidth: 13, itemStyle: { color: '#a582ff', borderRadius: [0, 6, 6, 0] } }] });
    const cost = window.echarts.init($('#chart-cost')); cost.setOption({ textStyle: base.textStyle, tooltip: { trigger: 'item', formatter: '{b}<br/>{c} USD ({d}%)' }, legend: { bottom: 0, textStyle: { color: '#aebbd2' } }, series: [{ type: 'pie', radius: ['38%', '66%'], label: { color: '#c8d6ee', formatter: '{b}\n{d}%' }, data: costs.map((row, index) => ({ name: row.TransportMode, value: row.Cost, itemStyle: { color: ['#32d0a0', '#48a8ff', '#a582ff'][index % 3] } })) }] });
    sqlRuntime.charts = [otd, carrier, cost]; $('#bi-data-status').textContent = '10,500 行真实数据已加载'; $('#bi-ready-label').textContent = '已就绪'; $('#bi-caption').textContent = '三个图表分别验证月度趋势、承运商对标和运输方式成本结构；课程练习要求把图表选择转化为可复现构建步骤。';
  } catch (error) { runtimeMetrics.lastError = String(error?.stack || error); $('#bi-data-status').textContent = '图表加载失败'; }
}

async function waitForLibraries() {
  if (window.CloudSchoolLibraries?.SQL) return window.CloudSchoolLibraries;
  return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('library timeout')), 12000); document.addEventListener('cloud-school:libraries-ready', () => { clearTimeout(timer); resolve(window.CloudSchoolLibraries); }, { once: true }); });
}
async function loadRealDatabase() {
  try {
    const libraries = await waitForLibraries(); const SQL = libraries?.SQL || await window.initSqlJs({ locateFile: file => `${SQL_WASM_CDN}${file}` }); const response = await fetch(SQL_DATA_URL); if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer()); sqlRuntime.db = new SQL.Database(bytes); sqlRuntime.dataReady = true; const count = runSql('SELECT COUNT(*) AS Total FROM shipments;').values[0][0]; if (count !== 10500) throw new Error(`Unexpected row count: ${count}`);
    setRuntimeStatus('#data-runtime-status', '真实数据库已连接 · 10,500 行', 'ready'); $('#sql-db-status').textContent = '✓ 10,500 行真实数据已加载'; $('#sql-ready-label').textContent = '已就绪'; renderSqlLab(); renderBiLab(); renderBiCharts();
  } catch (error) {
    runtimeMetrics.lastError = String(error?.stack || error); setRuntimeStatus('#data-runtime-status', '真实数据未加载', 'failed'); $('#sql-db-status').textContent = '未连接数据'; $('#sql-ready-label').textContent = '需本地服务'; $('#sql-feedback').textContent = '请运行本地服务后通过 http://localhost 打开页面。';
  }
}

let eventsBound = false;
function bindEvents() {
  if (eventsBound) return; eventsBound = true;
  document.addEventListener('click', event => {
    const viewLink = event.target.closest('[data-view-link]'); if (viewLink?.dataset.viewLink) { event.preventDefault(); openView(viewLink.dataset.viewLink); return; }
    const animationButton = event.target.closest('[data-watch-animation]'); if (animationButton?.dataset.watchAnimation) { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); playLessonAnimation(animationButton.dataset.watchAnimation); return; }
    const lessonButton = event.target.closest('[data-open-lesson]'); if (lessonButton?.dataset.openLesson) { event.preventDefault(); openLesson(lessonButton.dataset.openLesson); return; }
    const startButton = event.target.closest('[data-course-start]'); if (startButton?.dataset.courseStart) { event.preventDefault(); openLesson(startButton.dataset.courseStart); return; }
    const detailButton = event.target.closest('[data-show-course]'); if (detailButton?.dataset.showCourse) { event.preventDefault(); showCourseDetail(detailButton.dataset.showCourse, true); return; }
    const curriculumHint = event.target.closest('[data-curriculum-hint]'); if (curriculumHint?.dataset.curriculumHint) { const id = curriculumHint.dataset.curriculumHint; state.curriculumHints[id] = Math.min((state.curriculumHints[id] || 0) + 1, 3); saveState(); renderCurriculumDetail(); return; }
    const questionTab = event.target.closest('[data-question-kind]'); if (questionTab) { const kind = questionTab.dataset.questionKind; state[`${kind}Question`] = Number(questionTab.dataset.questionIndex); saveState(); if (kind === 'sql') renderSqlLab(); if (kind === 'excel') renderExcelLab(); if (kind === 'bi') renderBiLab(); return; }
    const hint = event.target.closest('[data-hint-id]'); if (hint) { const key = `hint-${hint.dataset.hintId}-${hint.dataset.hintIndex}`; state.hints[key] = Math.min((state.hints[key] || 0) + 1, 3); saveState(); if (hint.dataset.hintKind === 'sql') renderSqlLab(); if (hint.dataset.hintKind === 'excel') renderExcelLab(); if (hint.dataset.hintKind === 'bi') renderBiLab(); return; }
    const excelChoice = event.target.closest('[data-excel-choice]'); if (excelChoice) { markGuidedAttempt('excel', excelChoice.dataset.excelChoice); return; }
    const biChoice = event.target.closest('[data-bi-choice]'); if (biChoice) { markGuidedAttempt('bi', biChoice.dataset.biChoice); return; }
    const reviewButton = event.target.closest('[data-review-key]'); if (reviewButton?.dataset.reviewKey) { startMistakeReview(reviewButton.dataset.reviewKey); }
    const downloadAttachmentButton = event.target.closest('[data-download-note-attachment]'); if (downloadAttachmentButton) { downloadNoteAttachment(downloadAttachmentButton.dataset.downloadNoteAttachment).catch(error => toast(error.message || '附件下载失败', 'warning')); return; }
    const deleteAttachmentButton = event.target.closest('[data-delete-note-attachment]'); if (deleteAttachmentButton) { const id = deleteAttachmentButton.dataset.noteId; const index = Number(deleteAttachmentButton.dataset.noteIndex); deleteNoteAttachment(deleteAttachmentButton.dataset.deleteNoteAttachment).then(() => { const list = document.querySelector(`[data-note-attachment-key="${answerKey(id, index)}"]`); renderNoteAttachments(id, index, list); toast('附件已移除。'); }).catch(error => toast(error.message || '附件移除失败', 'warning')); return; }
    const saveNoteButton = event.target.closest('[data-save-note]'); if (saveNoteButton) { const id = saveNoteButton.dataset.saveNote; const index = Number(saveNoteButton.dataset.noteIndex); const input = document.querySelector(`[data-knowledge-note="${id}"][data-note-index="${index}"]`); saveKnowledgeNote(id, index, input?.value || ''); renderPracticeNote(id.startsWith('S') ? '#sql-practice-note' : id.startsWith('E') ? '#excel-practice-note' : '#bi-practice-note', id, index, lessonType(id)); renderKnowledgeNotes(); toast('本题知识笔记已保存。', 'success'); return; }
    const deleteNoteButton = event.target.closest('[data-delete-note]'); if (deleteNoteButton) { const id = deleteNoteButton.dataset.deleteNote; const index = Number(deleteNoteButton.dataset.noteIndex); saveKnowledgeNote(id, index, ''); renderKnowledgeNotes(); if (state.activeSql === id) renderPracticeNote('#sql-practice-note', id, index, 'sql'); if (state.activeExcel === id) renderPracticeNote('#excel-practice-note', id, index, 'excel'); if (state.activeBi === id) renderPracticeNote('#bi-practice-note', id, index, 'bi'); toast('本题知识笔记已清空。'); return; }
    const openNoteButton = event.target.closest('[data-open-note]'); if (openNoteButton) { const note = state.knowledgeNotes[openNoteButton.dataset.openNote]; if (note) { enterLesson(note.id, note.index); setTimeout(() => document.querySelector(`[data-knowledge-note="${note.id}"][data-note-index="${note.index}"]`)?.focus(), 60); } return; }
  });
  $$('.filter').forEach(button => button.addEventListener('click', () => { currentFilter = button.dataset.filter; $$('.filter').forEach(node => node.classList.toggle('active', node === button)); renderCourses(); }));
  $$('.review-filter').forEach(button => button.addEventListener('click', () => { reviewFilter = button.dataset.reviewFilter; $$('.review-filter').forEach(node => node.classList.toggle('active', node === button)); renderReviewBook(); }));
  $('#mobile-menu').addEventListener('click', () => $('.sidebar').classList.toggle('open'));
  $('#sql-lesson-picker').addEventListener('click', () => nextTrackLesson('sql', state.activeSql)); $('#excel-lesson-picker').addEventListener('click', () => nextTrackLesson('excel', state.activeExcel)); $('#bi-lesson-picker').addEventListener('click', () => nextTrackLesson('bi', state.activeBi));
  $('#run-sql').addEventListener('click', executeSqlPractice);
  $('#export-sql-csv').addEventListener('click', () => downloadSqlResult('csv'));
  $('#export-sql-excel').addEventListener('click', () => downloadSqlResult('excel'));
  $('#copy-sql').addEventListener('click', async () => { const value = $('#sql-editor').value; try { await navigator.clipboard.writeText(value); } catch { $('#sql-editor').select(); document.execCommand('copy'); } $('#copy-sql').textContent = '已复制 ✓'; setTimeout(() => { $('#copy-sql').textContent = '复制'; }, 1400); });
  $('#sql-editor').addEventListener('input', event => saveDraft(state.activeSql, state.sqlQuestion, event.target.value)); $('#reset-sql').addEventListener('click', () => { const key = answerKey(state.activeSql, state.sqlQuestion); state.drafts[key] = ''; if (!state.answers[key]) delete state.feedbacks[key]; saveState(); renderSqlLab(); });
  document.addEventListener('input', event => { const input = event.target.closest('[data-knowledge-note]'); if (!input) return; saveKnowledgeNote(input.dataset.knowledgeNote, Number(input.dataset.noteIndex), input.value); });
  document.addEventListener('change', event => { const input = event.target.closest('[data-note-file-input]'); if (!input) return; const id = input.dataset.noteFileInput; const index = Number(input.dataset.noteIndex); const files = Array.from(input.files || []); input.value = ''; saveNoteAttachments(id, index, files).then(count => { const list = document.querySelector(`[data-note-attachment-key="${answerKey(id, index)}"]`); renderNoteAttachments(id, index, list); toast(`已保存 ${count} 个参考附件。`, 'success'); }).catch(error => toast(error.message || '附件保存失败', 'warning')); });
  $('#retry-sql').addEventListener('click', () => resetPractice('sql'));
  $('#fullscreen-sql').addEventListener('click', () => { const workspace = $('.sql-workspace'); const active = workspace.classList.toggle('is-fullscreen'); document.body.classList.toggle('sql-fullscreen-open', active); $('#fullscreen-sql').textContent = active ? '退出全屏' : '全屏'; if (active) $('#sql-editor').focus(); });
  $('#complete-sql').addEventListener('click', () => lessonComplete(state.activeSql) ? toast('本课已完成，下一课已自动解锁。', 'success') : toast(`还差 ${3 - completedQuestions(state.activeSql)} 道练习。`, 'warning'));
  $('#formula-input').addEventListener('input', event => saveDraft(state.activeExcel, state.excelQuestion, event.target.value)); $('#validate-formula').addEventListener('click', () => { const input = $('#formula-input').value; try { markExcelAttempt(evaluateFormula(input), input); } catch (error) { markExcelFormulaError(error, input); } });
  $('#show-formula-answer').addEventListener('click', () => { const question = excelLessons[state.activeExcel].questions[state.excelQuestion]; $('#formula-result').textContent = `${question.mode === 'formula' ? '参考公式' : '标准答案'}：${question.answer}；${question.explanation || question.hints[0]}`; });
  $('#retry-excel').addEventListener('click', () => resetPractice('excel'));
  $('#complete-excel').addEventListener('click', () => lessonComplete(state.activeExcel) ? toast('本课已完成，下一课已自动解锁。', 'success') : toast(`还差 ${3 - completedQuestions(state.activeExcel)} 道练习。`, 'warning'));
  $('#complete-bi').addEventListener('click', () => lessonComplete(state.activeBi) ? toast('本课已完成，下一课已自动解锁。', 'success') : toast(`还差 ${3 - completedQuestions(state.activeBi)} 道练习。`, 'warning'));
  $('#retry-bi').addEventListener('click', () => resetPractice('bi'));
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && $('.sql-workspace').classList.contains('is-fullscreen')) { $('.sql-workspace').classList.remove('is-fullscreen'); document.body.classList.remove('sql-fullscreen-open'); $('#fullscreen-sql').textContent = '全屏'; } });
  window.addEventListener('resize', () => sqlRuntime.charts.forEach(chart => chart.resize()));
}

function init() {
  const badgeIds = new Set(BADGE_DEFINITIONS.map(badge => badge.id));
  state.badges = Object.fromEntries(Object.entries(state.badges || {}).filter(([id]) => badgeIds.has(id)).map(([id, value]) => [id, value && typeof value === 'object' ? value : { unlockedAt: new Date().toISOString() }]));
  state.studyStreak = { current: 0, best: 0, lastDate: null, activeDates: [], ...(state.studyStreak && typeof state.studyStreak === 'object' ? state.studyStreak : {}) };
  Object.values(state.mistakes || {}).forEach(item => { item.status = reviewStatus(item); item.reviewed = item.status === 'mastered'; });
  bindEvents(); renderSqlLab(); renderExcelLab(); renderBiLab(); updateProgress({ announceBadges: false }); if (!excelSample.length) $('#formula-feedback').textContent = 'Excel 实验数据未加载。'; openView(state.currentView || 'home', { persist: false }); loadRealDatabase();
  window.addEventListener('cloud-school:animation-watched', () => { renderCourses(); renderCurriculumDetail(); });
}

window.CloudSchoolLabDiagnostics = {
  version: COURSE_SOURCE.version,
  courseCatalog,
  courses,
  curriculum,
  sqlLessons,
  excelLessons,
  biLessons,
  evaluateFormula,
  normalizeRange,
  getState: () => JSON.parse(JSON.stringify(state)),
  lessonComplete,
  isLessonUnlocked,
  courseStatus,
  nextLessonId,
  reviewStatus,
  getMistakes: () => JSON.parse(JSON.stringify(Object.fromEntries(mistakeEntries()))),
  badgeDefinitions: BADGE_DEFINITIONS.map(({ condition, ...badge }) => badge),
  recordStudyActivity: date => { const changed = recordStudyActivity(date); saveState(); renderLearningLoop(); return changed; },
  startMistakeReview,
  playLessonAnimation,
  getMetrics: () => ({ ...runtimeMetrics, databaseReady: sqlRuntime.dataReady }),
  auditSqlStandardResults: () => Object.entries(sqlLessons).flatMap(([id, lesson]) => lesson.questions.map((question, index) => {
    try {
      const result = runSql(question.answer);
      return { id, index, rows: result.values?.length || 0, columns: result.columns?.length || 0, exportable: Boolean(result.values?.length && result.columns?.length) };
    } catch (error) { return { id, index, rows: 0, columns: 0, exportable: false, error: String(error?.message || error) }; }
  })),
  storageKey: STORAGE_KEY,
  animation: {
    available: id => Boolean(window.AnimationPlayer?.isScriptAvailable(id)),
    watched: () => window.AnimationPlayer?.getWatchedIds?.() || []
  }
};
window.addEventListener('load', init);
