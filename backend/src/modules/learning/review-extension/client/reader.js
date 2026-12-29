(() => {
  if (globalThis.bduReader) return;
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const clean = text => text?.normalize('NFC').trim().replace(/\s+/g, ' ') || '';
  const text = el => visible(el) ? clean(el.innerText || el.textContent) : '';
  const seen = new Set();
  const answers = new Map();
  let timer, generation = 0, activeProvider;
  const state = { running: false, message: '' };

  function* groups() {
    const buttons = [...document.querySelectorAll('#optionsContainer .option-button')];
    if (buttons.length) yield [document.querySelector('#questionText'), buttons];
    const roots = document.querySelectorAll('fieldset,[role="radiogroup"],[data-question],.question,.que,.quiz-question,[role="listitem"]');
    for (const root of roots) {
      const title = root.querySelector('legend,.qtext,.question-text,.questionText,.question-title,[role="heading"],h2,h3,h4')
        || document.getElementById(root.getAttribute('aria-labelledby'));
      let nodes = [...root.querySelectorAll('input[type="radio"],[role="radio"]')];
      if (!nodes.length) nodes = [...root.querySelectorAll('button.option-button,button[data-option],button.answer-option')];
      if (nodes.length) yield [title, nodes];
    }
    for (const form of document.forms) {
      const radios = [...form.querySelectorAll('input[type="radio"]')];
      if (radios.length && new Set(radios.map(n => n.name)).size === 1) {
        yield [form.querySelector('.prompt,.qtext,.question-text,h1,h2,h3'), radios];
      }
    }
  }

  function* available() {
    if (document.getElementById('submitConfirmation')) return;
    for (const [title, nodes] of groups()) {
      const question = text(title);
      if (!question || nodes.length < 2 || nodes.length > 10) continue;
      if (nodes.some(n => n.checked || n.matches(':disabled,.disabled,.selected,[aria-disabled="true"],[aria-checked="true"],[aria-pressed="true"]')
        || (n.tagName === 'BUTTON' && n.form && n.type === 'submit'))) continue;
      if (new Set(nodes.map(n => n.name || '')).size > 1) continue;
      const choices = nodes.map(n => {
        const label = n.labels?.[0] || document.getElementById(n.getAttribute('aria-labelledby'));
        if (!visible(n) && !visible(label)) return '';
        return (text(label) || text(n) || clean(n.getAttribute('aria-label'))).replace(/^[A-J][.)]\s+/, '');
      });
      if (choices.some(c => !c) || new Set(choices).size !== nodes.length) continue;
      const key = JSON.stringify([question, choices]);
      if (!seen.has(key)) yield { key, question, choices, nodes };
    }
  }

  function current() { return available().next().value; }

  function batchFor(item) {
    const batch = new Map();
    function add({ question, choices, key }) {
      if (!seen.has(key) && !answers.has(key)) batch.set(key, { question, choices });
    }
    add(item);
    const container = item.nodes[0].closest('#optionsContainer');
    if (location.origin === 'https://sv.bdu.io.vn' && container?.dataset.questionBatch) {
      let items;
      try { items = JSON.parse(container.dataset.questionBatch); } catch { return batch; }
      if (!Array.isArray(items)) return batch;
      for (const entry of items.slice(0, 10)) {
        if (typeof entry?.question !== 'string' || !Array.isArray(entry.choices) ||
            entry.choices.length < 2 || entry.choices.length > 10 || entry.choices.some(c => typeof c !== 'string')) break;
        const question = clean(entry.question);
        const choices = entry.choices.map(clean);
        const key = JSON.stringify([question, choices]);
        if (entry === items[0] && key !== item.key) break;
        if (!question || question.length > 2000 || choices.some(c => !c || c.length > 2000) ||
            new Set(choices).size !== choices.length) break;
        add({ question, choices, key });
      }
    } else {
      for (const candidate of available()) {
        add(candidate);
        if (batch.size === 10) break;
      }
    }
    return batch;
  }

  function stop(message = 'Đã dừng tự chọn.') {
    generation++;
    answers.clear();
    clearTimeout(timer);
    state.running = false;
    state.message = message;
    return state;
  }

  async function tick(id, provider) {
    if (id !== generation) return;
    try {
      if (document.body.dataset.bduAttempt && document.querySelector('#resultScreen.active')) {
        return stop('Bài đã kết thúc.');
      }
      const item = !document.hidden && current();
      if (item) {
        state.message = 'Đang tra đáp án…';
        const { question, choices } = item;
        if (!answers.has(item.key)) {
          const batch = batchFor(item);
          if (batch.size > 1) {
            state.message = 'Đang tra ' + batch.size + ' câu…';
            const reply = await chrome.runtime.sendMessage({ type: 'solve', provider, items: [...batch.values()] });
            if (id !== generation) return;
            if (reply?.error) return stop(reply.error);
            // Giữ cả kết quả thiếu để chỉ hỏi lại từng câu, không gửi lại cả nhóm.
            let i = 0;
            for (const [key, entry] of batch) {
              const n = reply?.indices?.[i++];
              answers.set(key, Number.isInteger(n) && n >= 0 && n < entry.choices.length ? n : null);
            }
          }
        }
        let index = answers.get(item.key);
        if (index == null) {
          if (document.hidden || current()?.key !== item.key) {
            timer = setTimeout(() => tick(id, provider), 900);
            return;
          }
          const reply = await chrome.runtime.sendMessage({ type: 'solve', provider, question, choices });
          if (id !== generation) return;
          if (reply?.error) return stop(reply.error);
          index = reply?.index;
          answers.set(item.key, index);
        }
        if (!Number.isInteger(index) || !item.nodes[index]) return stop('Không xác định được đáp án.');
        const next = !document.hidden && current();
        if (next?.key === item.key && next.nodes[index] === item.nodes[index]) {
          seen.add(item.key);
          answers.delete(item.key);
          next.nodes[index].click();
        }
      }
      state.message = 'Đã chọn ' + seen.size + ' câu. Đang chờ câu tiếp theo…';
      timer = setTimeout(() => tick(id, provider), item ? 2100 : 900);
    } catch (error) {
      if (id === generation) stop(error.message);
    }
  }
  globalThis.bduReader = {
    state, stop,
    start(provider) {
      if (state.running && activeProvider === provider) return state;
      stop();
      activeProvider = provider;
      seen.clear();
      state.running = true;
      state.message = 'Đang tìm câu hỏi…';
      tick(generation, provider);
      return state;
    }
  };
  window.addEventListener('pagehide', () => stop());
})();
