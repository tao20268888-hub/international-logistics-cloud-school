(() => {
  'use strict';

  const DEFAULT_WATCHED_KEY = 'il_watched_animations';
  const AUDIO_PREFERENCE_KEY = 'il_animation_audio_enabled';
  const VOICE_PREFERENCE_KEY = 'il_animation_voice_preferences';
  const PILOT_LESSONS = new Set(['S01']);
  const VOICE_STYLES = {
    lively: { label: '活泼', rate: 1.08, pitch: 1.12 },
    standard: { label: '标准', rate: .98, pitch: 1 },
    calm: { label: '沉稳', rate: .88, pitch: .94 }
  };
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
  const formatTime = seconds => {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };
  const watchedKey = () => {
    const value = new URLSearchParams(location.search).get('animationStorageKey');
    return value && /^il-[a-z0-9-]+$/i.test(value) ? value : DEFAULT_WATCHED_KEY;
  };
  const voicePreferenceKey = () => {
    const value = new URLSearchParams(location.search).get('voicePreferenceKey');
    return value && /^il-[a-z0-9-]+$/i.test(value) ? value : VOICE_PREFERENCE_KEY;
  };
  const highlightSql = code => escapeHtml(code).replace(/\b(SELECT|FROM|WHERE|ORDER BY|LIMIT|AND|OR|AS|DESC|ASC)\b/g, '<span class="anim-sql-keyword">$1</span>').replace(/\b(IsDelayed|ShipmentID|Carrier|DelayHours|shipments)\b/g, '<span class="anim-sql-field">$1</span>').replace(/\b(\d+)\b/g, '<span class="anim-sql-number">$1</span>');

  class AnimationPlayer {
    static isScriptAvailable(id) { return PILOT_LESSONS.has(id); }
    static getWatchedIds() {
      try { const value = JSON.parse(localStorage.getItem(watchedKey()) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; }
    }
    static hasWatched(id) { return AnimationPlayer.getWatchedIds().includes(id); }

    constructor() {
      this.overlay = $('#animation-overlay');
      this.el = {
        title: $('#anim-title'), duration: $('#anim-duration'), sceneIndex: $('#anim-scene-index'), sceneName: $('#anim-scene-name'),
        editor: $('#anim-editor'), code: $('#anim-code-display'), cursor: $('#anim-cursor'), run: $('#anim-run-btn'),
        results: $('#anim-results'), resultsLabel: $('#anim-results-label'), table: $('#anim-result-table'),
        text: $('#anim-text-overlay'), textEyebrow: $('#anim-text-eyebrow'), textTitle: $('#anim-text-title'), textPoints: $('#anim-text-points'), practice: $('#anim-practice-btn'),
        narration: $('#anim-narration-text'), play: $('#anim-play-btn'), replay: $('#anim-replay-btn'), skip: $('#anim-skip-btn'), audio: $('#anim-audio-btn'), progress: $('#anim-progress'), time: $('#anim-time'), speed: $('#anim-speed'), voice: $('#anim-voice'), styleButtons: Array.from(document.querySelectorAll('[data-voice-style]'))
      };
      this.script = null;
      this.scenes = [];
      this.lessonId = null;
      this.onComplete = null;
      this.currentTime = 0;
      this.isPlaying = false;
      this.awaitingPractice = false;
      this.frame = null;
      this.lastFrameAt = 0;
      this.requestId = 0;
      this.renderSignature = '';
      this.finished = false;
      this.idleTimer = null;
      this.idleTarget = null;
      this.idleListener = null;
      this.speechSupported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
      this.audioEnabled = this.loadAudioPreference();
      this.voicePreference = this.loadVoicePreference();
      this.selectedVoiceURI = this.voicePreference.voiceURI;
      this.voiceStyle = this.voicePreference.style;
      this.spokenSceneId = null;
      this.bindControls();
      this.renderAudioControl();
      this.renderVoiceControls();
      if (this.speechSupported) {
        const refreshVoices = () => this.renderVoiceControls();
        try { window.speechSynthesis.addEventListener('voiceschanged', refreshVoices); } catch { window.speechSynthesis.onvoiceschanged = refreshVoices; }
      }
    }

    bindControls() {
      this.el.play.addEventListener('click', () => this.togglePlay());
      this.el.replay.addEventListener('click', () => this.replay());
      this.el.skip.addEventListener('click', () => this.finish('skipped'));
      this.el.practice.addEventListener('click', () => this.finish('completed'));
      this.el.progress.addEventListener('input', event => this.seek(Number(event.target.value) / 100 * this.duration()));
      this.el.speed.addEventListener('change', () => { if (this.isPlaying) { this.lastFrameAt = performance.now(); this.speakScene(this.currentScene(), true); } });
      this.el.audio.addEventListener('click', () => this.toggleAudio());
      this.el.voice.addEventListener('change', event => this.selectVoice(event.target.value));
      this.el.styleButtons.forEach(button => button.addEventListener('click', () => this.selectVoiceStyle(button.dataset.voiceStyle)));
      this.overlay.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); this.finish('skipped'); } });
    }

    loadAudioPreference() {
      try { return localStorage.getItem(AUDIO_PREFERENCE_KEY) !== 'false'; } catch { return true; }
    }
    saveAudioPreference() {
      try { localStorage.setItem(AUDIO_PREFERENCE_KEY, String(this.audioEnabled)); } catch { /* storage is optional for voice preference */ }
    }
    loadVoicePreference() {
      try {
        const value = JSON.parse(localStorage.getItem(voicePreferenceKey()) || '{}');
        return { voiceURI: typeof value.voiceURI === 'string' ? value.voiceURI : '', style: VOICE_STYLES[value.style] ? value.style : 'lively' };
      } catch { return { voiceURI: '', style: 'lively' }; }
    }
    saveVoicePreference() {
      try { localStorage.setItem(voicePreferenceKey(), JSON.stringify({ voiceURI: this.selectedVoiceURI, style: this.voiceStyle })); } catch { /* storage is optional for voice preference */ }
    }
    renderAudioControl() {
      if (!this.speechSupported) {
        this.el.audio.disabled = true;
        this.el.audio.innerHTML = '🔇 <span>无系统语音</span>';
        this.el.audio.setAttribute('aria-label', '当前浏览器不支持语音讲解');
        return;
      }
      this.el.audio.innerHTML = this.audioEnabled ? '🔊 <span>声音开</span>' : '🔇 <span>已静音</span>';
      this.el.audio.setAttribute('aria-pressed', String(this.audioEnabled));
      this.el.audio.setAttribute('aria-label', this.audioEnabled ? '关闭讲解声音' : '开启讲解声音');
    }
    availableChineseVoices() {
      try { return window.speechSynthesis.getVoices().filter(voice => /^zh(-|_)/i.test(voice.lang)); } catch { return []; }
    }
    renderVoiceControls() {
      const controls = this.el.styleButtons;
      if (!this.speechSupported) {
        this.el.voice.innerHTML = '<option value="">无系统语音</option>';
        this.el.voice.disabled = true;
        controls.forEach(button => { button.disabled = true; button.setAttribute('aria-pressed', 'false'); });
        return;
      }
      const voices = this.availableChineseVoices();
      const hasSelectedVoice = voices.some(voice => voice.voiceURI === this.selectedVoiceURI);
      if (this.selectedVoiceURI && !hasSelectedVoice) this.selectedVoiceURI = '';
      const options = voices.length
        ? [`<option value="">系统默认中文</option>`, ...voices.map(voice => `<option value="${escapeHtml(voice.voiceURI)}">${escapeHtml(voice.name)}</option>`)]
        : ['<option value="">系统默认中文（正在加载声音）</option>'];
      this.el.voice.innerHTML = options.join('');
      this.el.voice.value = this.selectedVoiceURI;
      this.el.voice.disabled = false;
      controls.forEach(button => {
        const selected = button.dataset.voiceStyle === this.voiceStyle;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
        button.disabled = false;
      });
    }
    selectVoice(voiceURI) {
      this.selectedVoiceURI = voiceURI || '';
      this.saveVoicePreference();
      if (this.isPlaying) this.speakScene(this.currentScene(), true);
    }
    selectVoiceStyle(style) {
      if (!VOICE_STYLES[style]) return;
      this.voiceStyle = style;
      this.saveVoicePreference();
      this.renderVoiceControls();
      if (this.isPlaying) this.speakScene(this.currentScene(), true);
    }
    toggleAudio() {
      if (!this.speechSupported) return;
      this.audioEnabled = !this.audioEnabled;
      this.saveAudioPreference();
      this.renderAudioControl();
      if (!this.audioEnabled) { this.stopSpeech(); return; }
      if (this.isPlaying) this.speakScene(this.currentScene(), true);
    }
    selectedVoice() {
      const voices = this.availableChineseVoices();
      return voices.find(voice => voice.voiceURI === this.selectedVoiceURI) || voices[0] || null;
    }
    stopSpeech() {
      if (!this.speechSupported) return;
      try { window.speechSynthesis.cancel(); } catch { /* optional browser capability */ }
    }
    pauseSpeech() {
      if (!this.speechSupported || !this.audioEnabled) return;
      try { if (window.speechSynthesis.speaking) window.speechSynthesis.pause(); } catch { /* optional browser capability */ }
    }
    speakScene(scene, restart = false) {
      if (!this.speechSupported || !this.audioEnabled || !scene?.narration) return;
      if (!restart && this.spokenSceneId === scene.sceneId) return;
      this.stopSpeech();
      this.spokenSceneId = scene.sceneId;
      const utterance = new window.SpeechSynthesisUtterance(scene.narration);
      utterance.lang = 'zh-CN';
      const style = VOICE_STYLES[this.voiceStyle] || VOICE_STYLES.lively;
      const playbackSpeed = Number(this.el.speed.value) || 1;
      utterance.rate = Math.max(.7, Math.min(1.8, style.rate * playbackSpeed));
      utterance.pitch = style.pitch;
      const voice = this.selectedVoice();
      if (voice) utterance.voice = voice;
      try { window.speechSynthesis.speak(utterance); } catch { /* the on-screen transcript remains available */ }
    }

    async loadScript(lessonId) {
      if (!AnimationPlayer.isScriptAvailable(lessonId)) return null;
      try {
        const response = await fetch(`data/animations/${encodeURIComponent(lessonId)}.json`, { cache: 'no-store' });
        if (!response.ok) return null;
        const script = await response.json();
        const scenes = Array.isArray(script.scenes) ? script.scenes : Array.isArray(script.steps) ? script.steps : [];
        if (script.lessonId !== lessonId || !scenes.length || !Number.isFinite(Number(script.totalDuration))) return null;
        return { ...script, scenes, totalDuration: Number(script.totalDuration) };
      } catch { return null; }
    }

    async play(lessonId, onComplete) {
      const requestId = ++this.requestId;
      this.stopFrame();
      this.clearPracticeReminder();
      this.lessonId = lessonId;
      this.onComplete = onComplete;
      const script = await this.loadScript(lessonId);
      if (requestId !== this.requestId) return;
      if (!script) { onComplete?.(); return; }
      this.script = script;
      this.scenes = script.scenes;
      this.currentTime = 0;
      this.awaitingPractice = false;
      this.finished = false;
      this.renderSignature = '';
      this.spokenSceneId = null;
      this.stopSpeech();
      this.el.title.textContent = `${script.lessonId} · ${script.title}`;
      this.el.duration.textContent = `约 ${formatTime(script.totalDuration)}`;
      this.el.speed.value = '1';
      this.show();
      this.render(true);
      this.resume();
    }

    duration() { return this.script?.totalDuration || 0; }
    currentScene() { return this.scenes.find(scene => this.currentTime >= scene.startTime && this.currentTime < scene.startTime + scene.duration) || this.scenes[this.scenes.length - 1]; }

    show() {
      this.overlay.hidden = false;
      this.overlay.classList.add('is-open');
      document.body.classList.add('animation-open');
      requestAnimationFrame(() => this.el.play.focus());
    }

    hide() {
      this.stopFrame();
      this.stopSpeech();
      this.overlay.classList.remove('is-open');
      this.overlay.hidden = true;
      document.body.classList.remove('animation-open');
    }

    resume() {
      if (this.awaitingPractice || this.currentTime >= this.duration()) return;
      this.isPlaying = true;
      this.lastFrameAt = performance.now();
      this.el.play.innerHTML = 'Ⅱ <span>暂停</span>';
      this.el.play.setAttribute('aria-label', '暂停动画');
      if (this.speechSupported && this.audioEnabled && window.speechSynthesis.paused) {
        try { window.speechSynthesis.resume(); } catch { /* optional browser capability */ }
      } else if (this.speechSupported && this.audioEnabled && !window.speechSynthesis.speaking) {
        this.speakScene(this.currentScene(), true);
      }
      this.frame = requestAnimationFrame(now => this.tick(now));
    }

    pause() {
      this.isPlaying = false;
      this.stopFrame();
      this.pauseSpeech();
      this.el.play.innerHTML = '▶ <span>播放</span>';
      this.el.play.setAttribute('aria-label', '播放动画');
    }

    stopFrame() { if (this.frame) cancelAnimationFrame(this.frame); this.frame = null; }
    togglePlay() { if (this.awaitingPractice) return; this.isPlaying ? this.pause() : this.resume(); }

    tick(now) {
      if (!this.isPlaying) return;
      const speed = Number(this.el.speed.value) || 1;
      const delta = Math.max(0, now - this.lastFrameAt) / 1000 * speed;
      this.lastFrameAt = now;
      this.currentTime = Math.min(this.duration(), this.currentTime + delta);
      this.render();
      if (this.currentTime >= this.duration()) { this.pause(); this.showCompletion(); return; }
      this.frame = requestAnimationFrame(next => this.tick(next));
    }

    seek(time) {
      this.currentTime = Math.max(0, Math.min(this.duration(), Number(time) || 0));
      this.awaitingPractice = false;
      this.el.practice.hidden = true;
      this.el.play.disabled = false;
      this.renderSignature = '';
      this.spokenSceneId = null;
      this.stopSpeech();
      this.render(true);
      if (this.currentTime >= this.duration()) { this.pause(); this.showCompletion(); }
    }

    replay() {
      this.pause();
      this.currentTime = 0;
      this.awaitingPractice = false;
      this.el.practice.hidden = true;
      this.el.play.disabled = false;
      this.renderSignature = '';
      this.spokenSceneId = null;
      this.stopSpeech();
      this.render(true);
      this.resume();
    }

    sceneElapsed(scene) { return Math.max(0, Math.min(scene.duration, this.currentTime - scene.startTime)); }
    codeAt(scene, elapsed) {
      let code = '';
      for (const item of this.scenes) {
        if (item.visual?.type !== 'typing') continue;
        if (item.startTime < scene.startTime) code += item.visual.text || '';
        if (item.sceneId === scene.sceneId) {
          const speed = Math.max(10, Number(item.visual.typingSpeed) || 50);
          code += String(item.visual.text || '').slice(0, Math.floor(elapsed * 1000 / speed));
        }
      }
      return code;
    }

    resetPanels() {
      this.el.editor.hidden = true;
      this.el.results.hidden = true;
      this.el.text.hidden = true;
      this.el.run.hidden = true;
      this.el.run.classList.remove('is-clicked');
      this.el.practice.hidden = true;
    }

    render(force = false) {
      const scene = this.currentScene();
      if (!scene) return;
      const elapsed = this.sceneElapsed(scene);
      const type = scene.visual?.type || 'text-overlay';
      const dynamic = type === 'typing' ? Math.floor(elapsed * 1000 / Math.max(10, Number(scene.visual.typingSpeed) || 50)) : type === 'show-results' ? Math.floor(elapsed * 1000 / Math.max(80, Number(scene.visual.rowDelay) || 180)) : type === 'click-button' ? Math.floor(elapsed * 2) : 0;
      const signature = `${scene.sceneId}:${type}:${dynamic}:${this.awaitingPractice}`;
      this.el.progress.value = String((this.currentTime / this.duration()) * 100 || 0);
      this.el.time.textContent = `${formatTime(this.currentTime)} / ${formatTime(this.duration())}`;
      this.el.sceneIndex.textContent = String(scene.sceneId).padStart(2, '0');
      this.el.sceneName.textContent = scene.name;
      this.el.narration.textContent = scene.narration || '';
      this.speakScene(scene, force);
      if (!force && signature === this.renderSignature) return;
      this.renderSignature = signature;
      this.resetPanels();
      this.el.stage = $('#anim-stage');
      this.el.stage.dataset.sceneType = type;

      if (type === 'typing') this.renderTyping(scene, elapsed);
      if (type === 'table-preview') this.renderTablePreview(scene);
      if (type === 'click-button') this.renderClick(scene, elapsed);
      if (type === 'show-results') this.renderResultRows(scene, elapsed);
      if (type === 'highlight-cell') this.renderHighlightedResult(scene);
      if (['text-overlay', 'summary-card', 'transition'].includes(type)) this.renderTextScene(scene, type);
    }

    renderTyping(scene, elapsed) {
      this.el.editor.hidden = false;
      const code = this.codeAt(scene, elapsed);
      this.el.code.innerHTML = highlightSql(code);
      this.el.cursor.hidden = code.length >= this.codeAt(scene, scene.duration).length;
    }

    renderTablePreview(scene) {
      this.el.results.hidden = false;
      this.el.results.classList.add('is-preview');
      this.el.resultsLabel.textContent = '真实运单字段预览';
      this.renderTable(scene.visual.headers, scene.visual.rows, { highlightHeaders: scene.visual.highlight || [] });
    }

    renderClick(scene, elapsed) {
      this.el.editor.hidden = false;
      this.el.run.hidden = false;
      this.el.run.classList.toggle('is-clicked', elapsed > 1.1);
      const code = this.scenes.filter(item => item.visual?.type === 'typing').map(item => item.visual.text || '').join('');
      this.el.code.innerHTML = highlightSql(code);
      this.el.cursor.hidden = true;
    }

    renderResultRows(scene, elapsed) {
      this.el.results.hidden = false;
      this.el.results.classList.remove('is-preview');
      this.el.resultsLabel.textContent = '查询结果 · 已按延误时长定位异常';
      const delay = Math.max(80, Number(scene.visual.rowDelay) || 180) / 1000;
      const visibleCount = Math.min(scene.visual.rows.length, Math.max(0, Math.floor(elapsed / delay) + 1));
      this.renderTable(scene.visual.headers, scene.visual.rows.slice(0, visibleCount), { entering: true });
    }

    renderHighlightedResult(scene) {
      const resultScene = [...this.scenes].reverse().find(item => item.visual?.type === 'show-results');
      this.el.results.hidden = false;
      this.el.resultsLabel.textContent = '查询结果 · 异常时长需要优先跟进';
      this.renderTable(resultScene?.visual.headers || [], resultScene?.visual.rows || [], { highlightCell: [scene.visual.rowIndex, scene.visual.colIndex] });
    }

    renderTextScene(scene, type) {
      this.el.text.hidden = false;
      this.el.text.className = `anim-text-overlay is-${type}`;
      this.el.textEyebrow.textContent = type === 'summary-card' ? '带走这 3 个要点' : type === 'transition' ? '动手时刻' : '国际物流数据分析云学堂';
      this.el.textTitle.textContent = scene.visual.content || (type === 'summary-card' ? '把 WHERE 用在真实业务条件上' : '下一步，开始练习');
      const points = Array.isArray(scene.visual.points) ? scene.visual.points : [];
      this.el.textPoints.innerHTML = points.map(point => `<li>${escapeHtml(point)}</li>`).join('');
      this.el.practice.hidden = !(type === 'transition' && this.awaitingPractice);
    }

    renderTable(headers, rows, options = {}) {
      const highlighted = new Set((options.highlightHeaders || []).map(String));
      const headerHtml = headers.map(header => `<th class="${highlighted.has(String(header)) ? 'is-highlighted' : ''}">${escapeHtml(header)}</th>`).join('');
      const bodyHtml = rows.map((row, rowIndex) => `<tr class="${options.entering ? 'is-entering' : ''}" style="--row:${rowIndex}">${row.map((cell, colIndex) => `<td class="${options.highlightCell?.[0] === rowIndex && options.highlightCell?.[1] === colIndex ? 'is-alerted' : ''}">${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
      this.el.table.querySelector('thead').innerHTML = `<tr>${headerHtml}</tr>`;
      this.el.table.querySelector('tbody').innerHTML = bodyHtml || `<tr><td colspan="${Math.max(1, headers.length)}">正在读取结果…</td></tr>`;
    }

    showCompletion() {
      if (this.awaitingPractice) return;
      this.awaitingPractice = true;
      this.renderSignature = '';
      this.el.play.disabled = true;
      this.el.play.innerHTML = '✓ <span>已完成</span>';
      this.render(true);
    }

    finish(reason) {
      if (this.finished) return;
      this.finished = true;
      this.pause();
      const watched = new Set(AnimationPlayer.getWatchedIds());
      watched.add(this.lessonId);
      localStorage.setItem(watchedKey(), JSON.stringify([...watched]));
      this.hide();
      window.dispatchEvent(new CustomEvent('cloud-school:animation-watched', { detail: { lessonId: this.lessonId, reason } }));
      const callback = this.onComplete;
      this.onComplete = null;
      callback?.();
    }

    armPracticeReminder(onIdle) {
      this.clearPracticeReminder();
      const lessonType = this.lessonId?.startsWith('S') ? 'sql' : this.lessonId?.startsWith('E') ? 'excel' : 'bi';
      this.idleTarget = document.querySelector(lessonType === 'sql' ? '#sql-editor' : lessonType === 'excel' ? '#formula-input' : '#bi-choice-options');
      if (!this.idleTarget) return;
      this.idleListener = () => this.clearPracticeReminder();
      document.addEventListener('input', this.idleListener, { capture: true, once: true });
      document.addEventListener('click', this.idleListener, { capture: true, once: true });
      this.idleTimer = setTimeout(() => { this.clearPracticeReminder(); onIdle?.(); }, 60000);
    }

    clearPracticeReminder() {
      if (this.idleTimer) clearTimeout(this.idleTimer);
      this.idleTimer = null;
      if (this.idleListener) {
        document.removeEventListener('input', this.idleListener, { capture: true });
        document.removeEventListener('click', this.idleListener, { capture: true });
      }
      this.idleListener = null;
      this.idleTarget = null;
    }
  }

  window.AnimationPlayer = AnimationPlayer;
})();
