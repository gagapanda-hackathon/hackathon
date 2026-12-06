(function () {
  'use strict';
  if (window.AtlasPoetryUI) return;

  const Core = window.AtlasPoetryCore;
  const templates = window.AtlasPoetryTemplates;
  const asset = new URL('.', document.currentScript.src);
  const endpoint = new URL('../../api/poetry', asset);
  const storageKey = 'jiangshan.poetry.lesson.v1';
  const modes = { template: '示范课例', draft: '模型草稿 · 可校订', reviewed: '已校订课例', clues: '原文线索 · 可补充释义' };
  let current, request, activeLine, selectedPlace, teacherEdits;
  let mapQueue = Promise.resolve();
  let mapRevision = 0;
  let view = 'read';
  let practiceSession = 0;
  let panel, body, tabs, opener, status, inputBox, form, inputSummary, generateButton;
  const answers = new Map();
  const newTag = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = (label, action, className = '') => {
    const node = newTag('button', label, className);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  const group = (...items) => {
    const node = newTag('div', '', 'po-row');
    node.append(...items);
    return node;
  };
  const speak = text => { status.textContent = text; };
  const titleOf = lesson => lesson.poem.title || '自定义作品';
  const setInputValue = (name, value) => { form.elements[name].value = value ?? ''; };
  const catalogue = () => Core.atlasCatalogue(window.ATLAS_LORE_DATA, window.DYNASTY_DATA);

  function formField(labelText, name, type = 'text') {
    const label = newTag('label', labelText);
    const input = newTag(type === 'textarea' ? 'textarea' : 'input');
    input.name = name;
    if (type !== 'textarea') input.type = type;
    label.append(input);
    return { label, input };
  }

  function link(label, url) {
    const node = newTag('a', label);
    node.href = url;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
  }

  function readSaved() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) return importLesson(JSON.parse(raw));
    } catch (_) { /* An unavailable or invalid local draft should leave the panel usable. */ }
    return null;
  }

  function importLesson(value) {
    if (value?.version !== 1 || !value.poem || !value.analysis || !modes[value.mode]) {
      throw new Error('请选择由古诗词面板导出的课例文件。');
    }
    return Core.lesson(value.poem, value.analysis, value.mode);
  }

  function setLesson(lesson, { keepInput = false } = {}) {
    current = lesson;
    teacherEdits = null;
    mapRevision++;
    activeLine = null;
    selectedPlace = null;
    answers.clear();
    practiceSession++;
    view = 'read';
    if (!keepInput) {
      for (const name of ['title', 'author', 'era', 'year', 'source', 'text']) setInputValue(name, lesson.poem[name]);
      inputBox.open = false;
    }
    inputSummary.textContent = lesson.poem.text ? '更换原文或补充年代' : '添加古诗词';
    render();
  }

  function cancelRequest() {
    if (request) request.abort();
    request = null;
    generateButton.disabled = false;
  }

  function loadTemplate(key) {
    cancelRequest();
    setLesson(templates[key]);
    speak('已载入' + titleOf(current) + '。');
  }

  function openPanel(options = {}) {
    if (Object.hasOwn(templates, options.template)) loadTemplate(options.template);
    if (!current) loadTemplate('dufu');
    window.AtlasWorkspace?.activate('poetry');
    const wasHidden = panel.hidden;
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    if (wasHidden) panel.querySelector('h2').focus();
  }

  function closePanel(options = {}) {
    panel.hidden = true;
    document.getElementById('viewport-frame')?.classList.remove('has-poetry-open');
    opener.setAttribute('aria-expanded', 'false');
    if (options.focus !== false) opener.focus();
  }

  async function startAnalysis(event) {
    event.preventDefault();
    if (request) return;
    const fields = Object.fromEntries(new FormData(form));
    const input = { ...fields, year: fields.year ? Number(fields.year) : null };
    if (fields.year && Core.yearOf(input.year) === null) { speak('请输入地图可用的公元年份。'); return; }
    let local;
    try { local = Core.localDraft(input, catalogue()); }
    catch (error) { speak(error.message); return; }
    setLesson(local, { keepInput: true });
    inputBox.open = false;
    const controller = new AbortController();
    request = controller;
    generateButton.disabled = true;
    speak('正在生成逐句分析。原文线索已可查看。');
    try {
      const ready = await fetch(endpoint, { signal: controller.signal });
      if (!ready.ok || !(await ready.json()).configured) {
        speak('当前为本地线索模式。可以继续在教师视图补充释义和练习。');
        return;
      }
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(local.poem), signal: controller.signal
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      const draft = Core.withModel(local.poem, payload.analysis, catalogue());
      if (!draft) throw new Error('分析结果缺少可核对的逐句释义。');
      if (request !== controller || teacherEdits) {
        if (request === controller) speak('教师视图中的编辑已保留。重新分析可取得模型草稿。');
        return;
      }
      setLesson(draft, { keepInput: true });
      speak('完整分析草稿已生成。可点击原句和地点，也可以切到教师视图校订。');
    } catch (error) {
      if (!controller.signal.aborted) speak((error.message || '分析服务暂不可用。') + ' 原文线索已保留。');
    } finally {
      if (request === controller) cancelRequest();
    }
  }

  function original() {
    const document = current.poem;
    const card = newTag('section', '', 'po-original');
    card.append(newTag('p', [document.era, document.author, document.year ? document.year + ' 年' : ''].filter(Boolean).join(' · '), 'po-meta'));
    card.append(newTag('h3', titleOf(current)));
    if (document.source) card.append(link('查看原文出处', document.source));
    const lines = newTag('div', '', 'po-lines');
    for (const line of document.lines) {
      const node = button(line.text, () => showLine(line.id), 'po-verse');
      node.dataset.line = line.id;
      node.setAttribute('aria-pressed', String(activeLine === line.id));
      lines.append(node);
    }
    card.append(lines);
    return card;
  }

  function showLine(line, focus = true, scroll = true) {
    if (!line) return;
    activeLine = line;
    for (const node of panel.querySelectorAll('.po-verse')) {
      node.setAttribute('aria-pressed', String(Number(node.dataset.line) === line));
    }
    const target = panel.querySelector('.po-verse[data-line="' + line + '"]');
    if (focus) target?.focus({ preventScroll: true });
    if (scroll) target?.scrollIntoView({ block: 'nearest' });
    const paragraph = panel.querySelector('#po-line-help');
    if (!paragraph) return;
    const entry = current.analysis.reading.find(item => item.line === line);
    paragraph.textContent = [entry?.meaning, entry?.note].filter(Boolean).join(' ') || '这一句可由老师补充释义和批注。';
  }

  function evidenceButton(row) {
    return row.quote ? button('「' + row.quote + '」', () => showLine(row.line), 'po-evidence') : '';
  }

  function locationName(row) {
    const year = row.year ? row.year + ' 年' : '年代待核';
    return row.name + ' · ' + year;
  }

  function atlasMethod(method) {
    if (typeof window.atlasAPI?.[method] !== 'function') throw new Error('地图还在加载，请稍后重试。');
    return window.atlasAPI[method];
  }

  async function showMap(rows) {
    const owner = current;
    if (rows.some(item => item.year === null)) {
      const names = [...new Set(rows.map(item => item.place))].join('、');
      speak('地名候选：' + names + '。年代待核，可在教师视图补充年份再定位。');
      return;
    }
    const revision = ++mapRevision;
    speak('正在定位到地图…');
    mapQueue = mapQueue.catch(() => {}).then(async () => {
      if (owner !== current || revision !== mapRevision) return;
      try {
        const resolve = atlasMethod('resolvePlace');
        const hits = await Promise.all(rows.map(row => resolve(row.place, row.year)));
        if (owner !== current || revision !== mapRevision) return;
        if (hits.some(hit => !hit)) throw new Error('地图没有匹配该地名。可查看候选或校订地名。');
        const place = rows.map(row => row.place).join(',');
        const years = rows.map(row => row.year);
        const year = years.every(value => value === years[0]) ? years[0] : years.join(',');
        const app = window.atlasApp;
        if (app?._comparePair) app.closeComparison();
        if (!document.getElementById('experiment-panel')?.hidden) app?._closeExperimentLab();
        const result = await atlasMethod('locate')({ year, place });
        if (owner !== current || revision !== mapRevision) return;
        if (!result) throw new Error('地图未能完成定位，请重试。');
        if (window.matchMedia('(max-width: 720px)').matches) {
          closePanel();
          opener.textContent = '古诗词 · 返回';
        }
        const row = rows[0];
        speak(rows.length > 1 ? '已在主地图展开路线。' : '主地图已定位至 ' + locationName(row) + '。');
      } catch (error) {
        if (owner === current && revision === mapRevision) speak(error.message || '地图暂不可用。');
      }
    });
    await mapQueue;
  }

  function landmarkCard(row, index) {
    const item = newTag('article', '', 'po-place');
    const locate = button(locationName(row), () => {
      selectedPlace = index;
      showLine(row.line, false, false);
      for (const target of panel.querySelectorAll('.po-place > button[aria-pressed]')) {
        target.setAttribute('aria-pressed', String(target === locate));
      }
      void showMap([row]);
    });
    locate.setAttribute('aria-pressed', String(selectedPlace === index));
    item.append(locate, newTag('span', row.kind + (row.status === 'pending' ? ' · 待核' : ''), 'po-meta'));
    if (row.detail) item.append(newTag('p', row.detail));
    item.append(evidenceButton(row));
    return item;
  }

  function mapSection() {
    const { landmarks, route } = current.analysis;
    const block = newTag('section', '', 'po-section');
    block.append(newTag('h3', '在地图上读诗'));
    if (!landmarks.length) {
      block.append(newTag('p', '这一篇可以从意象或语言入手。也可在教师视图补充地图地点。'));
      return block;
    }
    if (route && landmarks.length > 1) {
      const display = landmarks.every(row => row.kind === '想象路线') ? '展开诗中设想的归程' : '展开多站教学路线';
      block.append(button(display, () => void showMap(landmarks), 'po-primary'));
    }
    landmarks.forEach((row, index) => block.append(landmarkCard(row, index)));
    return block;
  }

  function pointsSection(title, rows) {
    const block = newTag('section', '', 'po-section');
    block.append(newTag('h3', title));
    for (const row of rows) {
      const paragraph = newTag('p');
      paragraph.append(evidenceButton(row), ' ', row.text);
      block.append(paragraph);
    }
    return block;
  }

  function renderRead() {
    const analysis = current.analysis;
    body.append(original());
    const help = newTag('p', '点一句原文查看释义和字词提示。', 'po-line-help');
    help.id = 'po-line-help';
    help.setAttribute('aria-live', 'polite');
    body.append(help);
    if (activeLine) showLine(activeLine, false, false);
    if (analysis.summary) body.append(pointsSection('全篇解读', [{ text: analysis.summary }]));
    if (analysis.imagery.length) body.append(pointsSection('意象与情感', analysis.imagery));
    if (analysis.background.length) body.append(pointsSection('背景与典故 · 可核对', analysis.background));
    body.append(mapSection());
    if (analysis.sources.length) {
      const sources = newTag('section', '', 'po-section');
      sources.append(newTag('h3', '参考出处'));
      for (const item of analysis.sources) sources.append(link(item.label, item.url), newTag('br'));
      body.append(sources);
    }
  }

  function renderQuestion(question, index) {
    const card = newTag('section', '', 'po-question');
    const chosen = answers.get(index) || { selection: question.kind === 'order' ? [] : null };
    answers.set(index, chosen);
    const repaint = () => {
      const focus = card.contains(document.activeElement) ? document.activeElement.dataset.part : null;
      card.replaceChildren(newTag('h3', question.prompt));
      const choices = group();
      for (const [choice, text] of question.choices.entries()) {
        const position = question.kind === 'order' ? chosen.selection.indexOf(choice) : -1;
        const pressed = question.kind === 'order' ? position >= 0 : chosen.selection === choice;
        const option = button((position >= 0 ? position + 1 + '. ' : '') + text, () => {
          if (question.kind === 'order') {
            chosen.selection = pressed ? chosen.selection.filter(item => item !== choice) : [...chosen.selection, choice];
          } else chosen.selection = choice;
          chosen.checked = false;
          repaint();
        });
        option.dataset.part = 'choice-' + choice;
        option.setAttribute('aria-pressed', String(pressed));
        choices.append(option);
      }
      card.append(choices);
      if (question.kind === 'order') {
        card.append(newTag('p', chosen.selection.length ?
          chosen.selection.map(item => question.choices[item]).join(' → ') : '依次点选地点。再次点击可撤回。', 'po-selection'));
      }
      const check = button('提交', () => {
        chosen.checked = true;
        if (!chosen.reported && window.AtlasWorkspace?.recordPractice) {
          chosen.reported = true;
          chosen.practiceId ||= `poetry-${Date.now()}-${practiceSession}-${index}`;
          const score = Core.isCorrect(question, chosen.selection) ? 1 : 0;
          chosen.recordState = '正在保存本机练习记录…';
          void window.AtlasWorkspace.recordPractice({ id: chosen.practiceId, kind: 'poetry', results: [
            { skill: question.kind === 'order' ? 'spatial_reasoning' : 'evidence_use', score }
          ] }).then(result => { chosen.recordState = result.persisted ? '已记录本题首次作答。' : '本次练习仅在内存保留，可导出。'; repaint(); })
            .catch(() => { chosen.reported = false; chosen.recordState = '记录未保存，可再次提交重试。'; repaint(); });
        }
        repaint();
      }, 'po-primary');
      check.dataset.part = 'check';
      check.disabled = question.kind === 'order' ? chosen.selection.length !== question.choices.length : chosen.selection === null;
      const hint = button(chosen.hint ? '收起提示' : '查看提示', () => { chosen.hint = !chosen.hint; repaint(); });
      hint.dataset.part = 'hint';
      card.append(group(check, hint));
      if (chosen.hint) card.append(newTag('p', question.hint || '回到原文找直接依据。'));
      if (chosen.checked) {
        if (chosen.recordState) { const saved = newTag('p', chosen.recordState, 'po-help'); saved.setAttribute('role', 'status'); card.append(saved); }
        const correct = Core.isCorrect(question, chosen.selection);
        const result = newTag('p', correct ? '答对了。' : '再试一次。请对照原句后重新选择。', correct ? 'po-correct' : 'po-retry');
        result.setAttribute('role', 'status');
        card.append(result);
        if (correct) {
          card.append(newTag('p', question.explanation), evidenceButton(question));
          if (question.kind === 'order' && current.analysis.route) {
            card.append(button('在主地图揭晓路线', () => void showMap(current.analysis.landmarks), 'po-primary'));
          }
        }
      }
      if (focus) card.querySelector('[data-part="' + focus + '"]')?.focus();
    };
    repaint();
    return card;
  }

  function renderClass() {
    body.append(original());
    const { questions, landmarks, route } = current.analysis;
    const help = newTag('p', '点一句原文可定位证据。答案解析在作答后展开。', 'po-help');
    body.append(help);
    if (!questions.length) {
      body.append(newTag('p', '可先在教师视图添加课堂问题。'));
      return;
    }
    const pointsBeforeAnswer = !route && landmarks.length > 0;
    if (pointsBeforeAnswer) body.append(mapSection());
    questions.forEach((question, index) => body.append(renderQuestion(question, index)));
    body.append(button('重做本课', () => {
      answers.clear();
      render();
      body.scrollTop = 0;
      body.querySelector('h3')?.scrollIntoView({ block: 'nearest' });
      speak('已清空本次作答。');
    }));
  }

  function renderPresent() {
    body.append(original());
    const help = newTag('p', '点选原句、地点或问题，依次讲解。', 'po-line-help');
    help.id = 'po-line-help';
    body.append(help);
    if (activeLine) showLine(activeLine, false, false);
    const locations = current.analysis.landmarks;
    if (locations.length) {
      const deck = newTag('section', '', 'po-present-controls');
      const row = newTag('p', '先展示诗句，再用主地图观察。');
      const advance = delta => {
        const start = selectedPlace ?? (delta > 0 ? -1 : locations.length);
        selectedPlace = (start + delta + locations.length) % locations.length;
        const item = locations[selectedPlace];
        row.textContent = (selectedPlace + 1) + ' / ' + locations.length + ' · ' + locationName(item);
        showLine(item.line, false, false);
        void showMap([item]);
      };
      deck.append(newTag('h3', '逐站讲解'), row,
        group(button('上一站', () => advance(-1)), button('下一站', () => advance(1), 'po-primary')));
      body.append(deck);
    }
    for (const question of current.analysis.questions) {
      const card = newTag('details', '', 'po-question');
      card.append(newTag('summary', question.prompt), newTag('p',
        question.kind === 'order' ? question.answer.map(index => question.choices[index]).join(' → ') : question.choices[question.answer]));
      card.append(newTag('p', question.explanation), evidenceButton(question));
      body.append(card);
    }
  }

  function editorField(labelText, value, type, onChange) {
    const { label, input } = formField(labelText, '', type);
    input.value = value ?? '';
    input.addEventListener('input', () => onChange(input.value));
    return label;
  }

  function yearValue(value) { return value.trim() ? Number(value) : null; }

  function editableEvidence(row, edits) {
    const select = newTag('select');
    const label = newTag('label', '原句依据');
    for (const line of edits.poem.lines) {
      const option = newTag('option', line.text);
      option.value = line.id;
      option.selected = line.id === row.line;
      select.append(option);
    }
    select.addEventListener('change', () => {
      const line = edits.poem.lines.find(item => item.id === Number(select.value));
      row.line = line.id;
      row.quote = line.text;
    });
    label.append(select);
    return label;
  }

  function fieldSet(legend, rows, make, draw) {
    const section = newTag('section', '', 'po-section');
    const contents = newTag('div');
    const repaint = () => {
      contents.replaceChildren();
      for (const row of rows) {
        const card = newTag('div', '', 'po-edit-card');
        card.append(...draw(row), button('删除此项', () => {
          rows.splice(rows.indexOf(row), 1);
          repaint();
          add.focus();
        }));
        contents.append(card);
      }
    };
    const add = button('添加' + legend, () => {
      rows.push(make());
      repaint();
      contents.lastElementChild?.querySelector('input,select,textarea')?.focus();
    });
    section.append(newTag('h3', legend), contents, add);
    repaint();
    return section;
  }

  async function alternatives(row, output) {
    if (!row.place) { output.textContent = '请先填写要查询的地名。'; return; }
    output.textContent = '正在查询地名录…';
    try {
      const raw = await atlasMethod('search')(row.place);
      const results = Array.isArray(raw) ? raw : raw?.results || [];
      const choices = [...new Set(results.filter(item => ['city', 'gazetteer', 'pass'].includes(item.kind || item.type))
        .map(item => item.titleZh || item.title || item.label || item.name).filter(Boolean))].slice(0, 5);
      const gazetteer = window.ATLAS_LORE_DATA?.PLACE_GAZETTEER || [];
      for (const record of gazetteer) {
        if ([record.name, ...(record.aliases || [])].includes(row.place) && !choices.includes(record.name)) choices.unshift(record.name);
      }
      output.textContent = choices.length ? '地图候选 ' + choices.slice(0, 5).join('、') : '未找到确切候选，可改用古名或今名查询。';
    } catch (_) { output.textContent = '地图搜索暂不可用。'; }
  }

  function keepFile(lesson) {
    try { localStorage.setItem(storageKey, JSON.stringify(lesson)); }
    catch (_) { speak('本机存储不可用，可导出课例。'); return false; }
    speak('已保存到本机浏览器。');
    return true;
  }

  function download(lesson) {
    const file = new Blob([JSON.stringify(lesson, null, 2) + '\n'], { type: 'application/json' });
    const address = URL.createObjectURL(file);
    const anchor = newTag('a');
    anchor.href = address;
    anchor.download = titleOf(lesson).replace(/[<>:"/\\|?*]/g, '-') + '.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
    speak('课例文件已导出。');
  }

  function renderTeacher() {
    const edits = teacherEdits ||= structuredClone(current);
    const { analysis, poem } = edits;
    const first = poem.lines[0];
    const newEvidence = () => ({ line: first.id, quote: first.text });
    const summary = editorField('全篇解读', analysis.summary, 'textarea', value => { analysis.summary = value; });
    body.append(newTag('p', '校订后点击「保存校订」。导出也会包含当前编辑内容。', 'po-help'), summary);
    const readings = newTag('details', '', 'po-section');
    readings.append(newTag('summary', '逐句释义与批注'));
    for (const line of poem.lines) {
      let row = analysis.reading.find(item => item.line === line.id);
      if (!row) {
        row = { line: line.id, quote: line.text, meaning: '', note: '' };
        analysis.reading.push(row);
      }
      const fields = group(editorField('白话释义', row.meaning, 'textarea', value => { row.meaning = value; }),
        editorField('字词与修辞', row.note, 'textarea', value => { row.note = value; }));
      readings.append(newTag('h4', line.text), fields);
    }
    body.append(readings);
    for (const [label, rows] of [['意象与情感', analysis.imagery], ['背景与典故', analysis.background]]) {
      body.append(fieldSet(label, rows, () => ({ ...newEvidence(), text: '' }), row => [
        editableEvidence(row, edits), editorField('解读', row.text, 'textarea', value => { row.text = value; })
      ]));
    }
    body.append(fieldSet('地图地点', analysis.landmarks, () => ({
      ...newEvidence(), name: '', place: '', year: poem.year, kind: '地点', status: 'pending'
    }), row => {
      const output = newTag('p', '', 'po-meta');
      const kind = newTag('select');
      const kindLabel = newTag('label', '地图关系');
      for (const value of Core.KINDS) {
        const option = newTag('option', value);
        option.selected = value === row.kind;
        kind.append(option);
      }
      kind.addEventListener('change', () => { row.kind = kind.value; });
      kindLabel.append(kind);
      return [
        group(editorField('显示名称', row.name, 'text', value => { row.name = value; }),
          editorField('地图检索名', row.place, 'text', value => { row.place = value; row.status = 'pending'; })),
        group(editorField('公元年', row.year, 'number', value => { row.year = yearValue(value); row.status = 'pending'; }), kindLabel),
        editableEvidence(row, edits), editorField('地点说明', row.detail, 'textarea', value => { row.detail = value; }),
        button('查看地名候选', () => void alternatives(row, output)), output
      ];
    }));
    const route = newTag('input');
    route.type = 'checkbox';
    route.checked = analysis.route;
    route.addEventListener('change', () => { analysis.route = route.checked; });
    const routeLabel = newTag('label', '按上方列表顺序绘制多站路线', 'po-check');
    routeLabel.prepend(route);
    body.append(routeLabel);
    body.append(fieldSet('练习', analysis.questions, () => ({
      ...newEvidence(), kind: 'choice', prompt: '', choices: ['', ''], answer: 0
    }), row => {
      const type = newTag('select');
      const label = newTag('label', '题型');
      for (const [value, name] of [['choice', '单选'], ['order', '排序']]) {
        const option = newTag('option', name);
        option.value = value;
        option.selected = value === row.kind;
        type.append(option);
      }
      const format = value => value.split(/[,，\s]+/).filter(Boolean).map(item => Number(item) - 1);
      const answer = editorField('正确项序号，排序用逗号分隔', Array.isArray(row.answer) ?
        row.answer.map(item => item + 1).join(', ') : row.answer + 1, 'text',
      value => { const indices = format(value); row.answer = row.kind === 'order' ? indices : indices[0]; });
      type.addEventListener('change', () => {
        row.kind = type.value;
        answer.querySelector('input').dispatchEvent(new Event('input'));
      });
      label.append(type);
      return [label, editableEvidence(row, edits),
        editorField('问题', row.prompt, 'text', value => { row.prompt = value; }),
        editorField('选项，每行一个', row.choices.join('\n'), 'textarea', value => { row.choices = value.split('\n'); }),
        answer, editorField('提示', row.hint, 'text', value => { row.hint = value; }),
        editorField('解析', row.explanation, 'textarea', value => { row.explanation = value; })];
    }));
    body.append(fieldSet('参考出处', analysis.sources, () => ({ label: '', url: '' }), row => [
      editorField('来源名称', row.label, 'text', value => { row.label = value; }),
      editorField('链接', row.url, 'url', value => { row.url = value; })
    ]));
    const finish = action => {
      const revised = Core.lesson(poem, analysis, 'reviewed');
      if (['landmarks', 'questions', 'imagery', 'background', 'sources'].some(key =>
        revised.analysis[key].length !== analysis[key].length)) {
        speak('有内容为空、无法核对或格式有误。请检查地点、出处和题目选项后再保存。');
        return;
      }
      if (analysis.landmarks.some(row => row.year !== null && Core.yearOf(row.year) === null)) {
        speak('请检查地点年份。年代不明时请留空。');
        return;
      }
      action(revised);
    };
    body.append(group(button('保存校订', () => finish(revised => {
      cancelRequest();
      current = revised;
      answers.clear();
      keepFile(revised);
    }), 'po-primary'), button('导出课例', () => finish(download))));
  }

  function render() {
    body.replaceChildren();
    for (const tab of tabs.children) {
      tab.disabled = !current;
      tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
    }
    panel.dataset.view = view;
    opener.textContent = '古诗词';
    if (!current) return;
    body.append(newTag('p', modes[current.mode], 'po-mode'));
    if (view === 'teach') renderTeacher();
    else if (view === 'class') renderClass();
    else if (view === 'present') renderPresent();
    else renderRead();
  }

  function init() {
    const toolbar = document.querySelector('.control-strip');
    if (!toolbar || !Core || !templates || window.atlasApp?.__guardBlocked ||
        new URLSearchParams(location.search).get('embed') === '1') return;
    if (!document.getElementById('poetry-style')) {
      const style = newTag('link'); style.id = 'poetry-style'; style.rel = 'stylesheet';
      style.href = new URL('panel.css', asset).href; document.head.append(style);
    }
    opener = document.getElementById('act-poetry');
    const reused = Boolean(opener);
    if (!opener) opener = newTag('button', '古诗词', 'action-btn subtle');
    opener.type = 'button';
    opener.addEventListener('click', () => panel.hidden ? openPanel() : closePanel());
    opener.id = 'act-poetry';
    opener.setAttribute('aria-controls', 'atlas-poetry');
    opener.setAttribute('aria-expanded', 'false');
    const tutor = document.querySelector('#act-tutor');
    if (!reused) { if (tutor) tutor.after(opener); else toolbar.append(opener); }
    panel = newTag('aside');
    panel.id = 'atlas-poetry';
    panel.hidden = true;
    panel.setAttribute('aria-labelledby', 'po-heading');
    const heading = newTag('h2', '古诗词');
    heading.id = 'po-heading';
    heading.tabIndex = -1;
    const close = button('返回主地图', closePanel, 'po-close');
    const header = group(heading, close);
    header.classList.add('po-header');
    status = newTag('p', '', 'po-status');
    status.setAttribute('role', 'status');
    const templateBar = group(button('杜甫 · 归程', () => loadTemplate('dufu')), button('苏轼 · 赤壁', () => loadTemplate('sushi')));
    templateBar.append(button('询问导师', async () => {
      if (!current) return;
      const poem = current.poem, active = poem.lines.find(line => line.id === activeLine);
      const question = active ? `《${titleOf(current)}》中“${active.text}”是什么意思？` : `《${titleOf(current)}》的创作背景是什么？`;
      const year = Core.yearOf(poem.year) ?? window.atlasApp.year;
      try { await window.atlasAPI.askTutor({ message: question, context: { year } }); }
      catch (error) { speak(error.message); }
    }));
    templateBar.classList.add('po-templates');
    const file = newTag('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.addEventListener('change', async () => {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      try {
        if (selected.size > 150000) throw new Error('课例文件过大。');
        const lesson = importLesson(JSON.parse(await selected.text()));
        cancelRequest();
            setLesson(lesson);
        speak('已导入课例。');
      } catch (error) { speak(error instanceof SyntaxError ? '课例文件格式有误。' : error.message); }
    });
    templateBar.append(button('导入课例', () => file.click()), file);
    inputBox = newTag('details', '', 'po-input');
    inputBox.open = true;
    inputSummary = newTag('summary', '添加古诗词');
    form = newTag('form');
    form.addEventListener('submit', startAnalysis);
    const text = formField('原文', 'text', 'textarea');
    text.input.placeholder = '粘贴诗或词的原文';
    text.input.required = true;
    text.input.maxLength = Core.MAX_TEXT;
    const extras = newTag('details', '', 'po-extra');
    extras.append(newTag('summary', '补充作品信息'));
    extras.append(group(formField('题目', 'title').label, formField('作者', 'author').label),
      group(formField('朝代', 'era').label, formField('公元年', 'year', 'number').label),
      formField('原文出处链接', 'source', 'url').label);
    generateButton = newTag('button', '分析这首诗词', 'po-primary');
    generateButton.type = 'submit';
    form.append(text.label, extras, generateButton);
    inputBox.append(inputSummary, form);
    tabs = group();
    tabs.classList.add('po-tabs');
    tabs.setAttribute('aria-label', '古诗词教学视图');
    for (const [key, label] of [['read', '阅读'], ['teach', '教师'], ['class', '学生'], ['present', '投屏']]) {
      const tab = button(label, () => {
        view = key;
        render();
        body.scrollTop = 0;
      });
      tab.dataset.view = key;
      tabs.append(tab);
    }
    body = newTag('div', '', 'po-body');
    const content = newTag('div', '', 'po-scroll');
    content.append(templateBar, inputBox, tabs, status, body);
    panel.append(header, content);
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closePanel();
      }
    });
    document.body.append(panel);
    const saved = readSaved();
    const autostart = new URLSearchParams(location.search).get('poetry');
    if (Object.hasOwn(templates, autostart)) loadTemplate(autostart);
    else if (saved) setLesson(saved);
    else render();
    window.AtlasPoetryUI = { open: openPanel, close: closePanel, getLesson: () => current };
    if (autostart !== null && !window.AtlasWorkspace) openPanel();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
