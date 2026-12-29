(() => {
  if (globalThis.bduReader) return;
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
  const clean = text => text?.normalize('NFC').trim().replace(/\s+/g, ' ') || '';
  const text = el => visible(el) ? clean(el.innerText || el.textContent) : '';
  const seen = new Set();
  let timer, generation = 0;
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

  function current() {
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
      if (!seen.has(key)) return { key, question, choices, nodes };
    }
  }

  function stop(message = 'Đã dừng tự chọn.') {
    generation++;
    clearTimeout(timer);
    state.running = false;
    state.message = message;
    return state;
  }

  async function tick(id, provider) {
    if (id !== generation) return;
    try {
      const item = !document.hidden && current();
      if (item) {
        state.message = 'Đang tra đáp án…';
        const { question, choices } = item;
        const reply = await chrome.runtime.sendMessage({ type: 'solve', provider, question, choices });
        if (id !== generation) return;
        if (reply?.error) return stop(reply.error);
        const index = reply?.index;
        if (!Number.isInteger(index) || !item.nodes[index]) return stop('Không xác định được đáp án.');
        const next = !document.hidden && current();
        if (next?.key === item.key && next.nodes[index] === item.nodes[index]) {
          seen.add(item.key);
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
      stop();
      seen.clear();
      state.running = true;
      state.message = 'Đang tìm câu hỏi…';
      tick(generation, provider);
      return state;
    }
  };
  window.addEventListener('pagehide', () => stop());
})();
