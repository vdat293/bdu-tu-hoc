import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  extractEditablePlainText,
  getMultiParagraphSelection,
  hasInlineRichFormatting,
  normalizeRuns,
  restoreMultiParagraphSelection,
  runsToPlainText,
  splitRunsAtOffset,
  updateRunsWithPlainTextDiff
} from './rich-runs.js';

function applyRunStyleToSpan(span, run, baseStyle) {
  const baseFont = baseStyle?.fontFamily || 'Times New Roman';
  const baseSize = baseStyle?.fontSizePt;
  const baseColor = baseStyle?.color || '000000';

  if (run.fontFamily && run.fontFamily !== baseFont) {
    span.style.fontFamily = `'${run.fontFamily}', serif`;
  }
  if (run.fontSizePt && (!baseSize || Math.abs(run.fontSizePt - baseSize) > 0.1)) {
    span.style.fontSize = `calc(${run.fontSizePt}pt * var(--wf-scale, 1))`;
  }
  if (run.bold !== undefined && Boolean(run.bold) !== Boolean(baseStyle?.bold)) {
    span.style.fontWeight = run.bold ? '700' : '400';
  }
  if (run.italic !== undefined && Boolean(run.italic) !== Boolean(baseStyle?.italic)) {
    span.style.fontStyle = run.italic ? 'italic' : 'normal';
  }
  if (run.underline !== undefined && Boolean(run.underline) !== Boolean(baseStyle?.underline)) {
    span.style.textDecoration = run.underline ? 'underline' : 'none';
  }
  if (run.color && run.color !== baseColor) {
    span.style.color = `#${run.color}`;
  }
  if (run.vertAlign === 'superscript') {
    span.style.verticalAlign = 'super';
    span.style.fontSize = '0.75em';
  } else if (run.vertAlign === 'subscript') {
    span.style.verticalAlign = 'sub';
    span.style.fontSize = '0.75em';
  }
}

function applyStyleObject(el, styleObj) {
  el.removeAttribute('style');
  if (!styleObj) return;
  for (const [prop, val] of Object.entries(styleObj)) {
    if (val !== undefined && val !== null && val !== '') {
      el.style[prop] = String(val);
    }
  }
}

function buildParagraphDom(entry) {
  const pEl = document.createElement('div');
  pEl.id = `wf-pv-${entry.key}`;
  pEl.setAttribute('data-wf-key', String(entry.key));
  pEl.setAttribute('data-source-index', String(entry.sourceIndex));
  pEl.className = [
    'wf-word-p',
    'wf-pv-block',
    `wf-pv-${entry.role}`,
    entry.isChanged ? 'is-changed' : '',
    entry.isForced ? 'is-forced' : '',
    entry.isSuspect ? 'is-suspect' : '',
    entry.isActive ? 'is-active' : '',
    entry.isFlashing ? 'is-flash-target' : '',
    entry.hasNote ? 'has-note' : ''
  ].filter(Boolean).join(' ');

  if (entry.marker) {
    const markerSpan = document.createElement('span');
    markerSpan.className = 'wf-a4-list-marker';
    markerSpan.setAttribute('data-wf-nonedit', 'true');
    markerSpan.setAttribute('contenteditable', 'false');
    markerSpan.textContent = `${entry.marker} `;
    pEl.appendChild(markerSpan);
  }

  const textHost = document.createElement('span');
  textHost.className = 'wf-pv-text';
  applyStyleObject(textHost, entry.pStyle);

  const normRuns = normalizeRuns(entry.runs);
  const plainText = runsToPlainText(normRuns);
  if (!plainText) {
    const br = document.createElement('br');
    br.setAttribute('data-wf-placeholder-br', 'true');
    textHost.appendChild(br);
  } else if (normRuns.length === 1 && !hasInlineRichFormatting(normRuns) && !plainText.includes('\n')) {
    textHost.appendChild(document.createTextNode(plainText));
  } else {
    normRuns.forEach((run, idx) => {
      const span = document.createElement('span');
      span.setAttribute('data-run-idx', String(idx));
      applyRunStyleToSpan(span, run, entry.baseStyle);
      const parts = String(run.text ?? '').split('\n');
      parts.forEach((part, pIdx) => {
        if (pIdx > 0) span.appendChild(document.createElement('br'));
        if (part) span.appendChild(document.createTextNode(part));
      });
      textHost.appendChild(span);
    });
  }

  pEl.appendChild(textHost);

  if (entry.isSuspect && entry.suspectText) {
    const hint = document.createElement('span');
    hint.className = 'wf-pv-hint';
    hint.setAttribute('data-wf-nonedit', 'true');
    hint.setAttribute('contenteditable', 'false');
    hint.textContent = `Có thể là tiêu đề? · ${entry.suspectText}`;
    pEl.appendChild(hint);
  }

  return pEl;
}

function syncParagraphClasses(pEl, entry) {
  pEl.className = [
    'wf-word-p',
    'wf-pv-block',
    `wf-pv-${entry.role}`,
    entry.isChanged ? 'is-changed' : '',
    entry.isForced ? 'is-forced' : '',
    entry.isSuspect ? 'is-suspect' : '',
    entry.isActive ? 'is-active' : '',
    entry.isFlashing ? 'is-flash-target' : '',
    entry.hasNote ? 'has-note' : ''
  ].filter(Boolean).join(' ');
}

function computeEntrySignature(entry) {
  return JSON.stringify({
    k: entry.key,
    r: entry.role,
    runs: normalizeRuns(entry.runs),
    st: entry.pStyle,
    bs: entry.baseStyle,
    s: entry.isSuspect,
    m: entry.marker || ''
  });
}

/**
 * Continuous Microsoft Word / Google Docs-like document surface for contiguous
 * editable paragraphs on an A4 page. Supports click-anywhere typing with zero
 * modal boxes or layout jump, native cross-paragraph mouse drag-selection,
 * Enter paragraph split, Backspace/Delete paragraph merge, and Ctrl+B/I/U.
 */
export default function WordDocumentFlow({
  entries = [],
  formatRevision = 0,
  selectionRange = null,
  onFocusParagraph,
  onSelectionChange,
  onRichChange,
  onSplitOrInsertAfter,
  onReplaceRangeWithMerged,
  onShortcutFormat
}) {
  const flowRef = useRef(null);
  const entriesRef = useRef(entries);
  const domSigByKeyRef = useRef(new Map());
  const keyOrderRef = useRef('');
  const pendingSelectionRef = useRef(null);
  const prevFormatRevisionRef = useRef(formatRevision);

  entriesRef.current = entries;

  const entryKeyOrder = entries.map((e) => String(e.key)).join('|');
  const entrySignatures = entries.map((e) => [String(e.key), computeEntrySignature(e)]);
  const overallSignature = entrySignatures.map(([, s]) => s).join('§');
  const classStateSignature = entries
    .map((e) => `${e.key}:${+e.isChanged}:${+e.isForced}:${+e.isActive}:${+e.isFlashing}:${+e.hasNote}`)
    .join('|');

  // Imperatively reconcile ONLY changed paragraphs (never replacing DOM nodes on focus/active class changes!)
  useLayoutEffect(() => {
    const flowEl = flowRef.current;
    if (!flowEl || typeof document === 'undefined') return;

    const formatChanged = prevFormatRevisionRef.current !== formatRevision;
    prevFormatRevisionRef.current = formatRevision;

    let domMutated = false;

    if (keyOrderRef.current !== entryKeyOrder) {
      const frag = document.createDocumentFragment();
      const nextSigMap = new Map();
      entries.forEach((entry, idx) => {
        frag.appendChild(buildParagraphDom(entry));
        nextSigMap.set(String(entry.key), entrySignatures[idx][1]);
      });
      flowEl.innerHTML = '';
      flowEl.appendChild(frag);
      domSigByKeyRef.current = nextSigMap;
      keyOrderRef.current = entryKeyOrder;
      domMutated = true;
    } else {
      const existingNodes = Array.from(flowEl.children);
      entries.forEach((entry, idx) => {
        const key = String(entry.key);
        const nextSig = entrySignatures[idx][1];
        if (domSigByKeyRef.current.get(key) !== nextSig) {
          const nextNode = buildParagraphDom(entry);
          if (existingNodes[idx]) {
            flowEl.replaceChild(nextNode, existingNodes[idx]);
          } else {
            flowEl.appendChild(nextNode);
          }
          domSigByKeyRef.current.set(key, nextSig);
          domMutated = true;
        } else if (existingNodes[idx]) {
          syncParagraphClasses(existingNodes[idx], entry);
        }
      });
    }

    const pending = pendingSelectionRef.current;
    pendingSelectionRef.current = null;

    if (pending) {
      if (document.activeElement !== flowEl) flowEl.focus({ preventScroll: true });
      restoreMultiParagraphSelection(
        flowEl,
        pending.startKey,
        pending.startOffset,
        pending.endKey ?? pending.startKey,
        pending.endOffset ?? pending.startOffset
      );
      return;
    }

    if (formatChanged && selectionRange) {
      const startKey = String(selectionRange.startKey ?? selectionRange.key ?? '');
      const endKey = String(selectionRange.endKey ?? startKey);
      const belongsHere = entries.some((e) => String(e.key) === startKey);
      if (belongsHere) {
        if (document.activeElement !== flowEl) flowEl.focus({ preventScroll: true });
        restoreMultiParagraphSelection(
          flowEl,
          startKey,
          selectionRange.startOffset ?? selectionRange.start ?? 0,
          endKey,
          selectionRange.endOffset ?? selectionRange.end ?? 0
        );
      }
    } else if (domMutated && document.activeElement === flowEl && selectionRange) {
      const startKey = String(selectionRange.startKey ?? selectionRange.key ?? '');
      const endKey = String(selectionRange.endKey ?? startKey);
      if (entries.some((e) => String(e.key) === startKey)) {
        restoreMultiParagraphSelection(
          flowEl,
          startKey,
          selectionRange.startOffset ?? selectionRange.start ?? 0,
          endKey,
          selectionRange.endOffset ?? selectionRange.end ?? 0
        );
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overallSignature, classStateSignature, entryKeyOrder, formatRevision]);

  const emitSelectionFromDom = (fallbackEventTarget = null) => {
    const flowEl = flowRef.current;
    if (!flowEl) return null;
    const sel = getMultiParagraphSelection(flowEl);
    if (sel) {
      const entry = entriesRef.current.find((e) => String(e.key) === String(sel.startKey));
      if (entry) onFocusParagraph?.(entry.sourceIndex);
      onSelectionChange?.(sel);
      return sel;
    }
    if (fallbackEventTarget && typeof fallbackEventTarget.closest === 'function') {
      const pEl = fallbackEventTarget.closest('[data-wf-key]');
      if (pEl && flowEl.contains(pEl)) {
        const key = pEl.getAttribute('data-wf-key');
        const entry = entriesRef.current.find((e) => String(e.key) === String(key));
        if (entry) {
          const len = runsToPlainText(entry.runs).length;
          const synthetic = {
            key,
            start: len,
            end: len,
            startKey: key,
            endKey: key,
            startOffset: len,
            endOffset: len,
            hasSelection: false,
            isMultiParagraph: false,
            segments: [{ key, start: len, end: len }],
            totalChars: 0
          };
          onFocusParagraph?.(entry.sourceIndex);
          onSelectionChange?.(synthetic);
          return synthetic;
        }
      }
    }
    return null;
  };

  const focusedRef = useRef(false);
  const composingRef = useRef(false);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onDocSelectionChange = () => {
      if (!focusedRef.current) return;
      const flowEl = flowRef.current;
      if (!flowEl || document.activeElement !== flowEl) return;
      emitSelectionFromDom();
    };
    document.addEventListener('selectionchange', onDocSelectionChange);
    return () => document.removeEventListener('selectionchange', onDocSelectionChange);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const readParagraphText = (pEl) => {
    const textHost = pEl.querySelector('.wf-pv-text') || pEl;
    if (textHost.children.length === 1 && textHost.firstChild?.getAttribute?.('data-wf-placeholder-br') === 'true') {
      return '';
    }
    return extractEditablePlainText(textHost).replace(/\n$/, (m) => (
      textHost.querySelector('[data-wf-placeholder-br="true"]') ? '' : m
    ));
  };

  const handleInput = () => {
    if (composingRef.current) return;
    const flowEl = flowRef.current;
    if (!flowEl) return;
    const paraEls = Array.from(flowEl.querySelectorAll('[data-wf-key]'));
    const entryMap = new Map(entriesRef.current.map((e) => [String(e.key), e]));

    for (const pEl of paraEls) {
      const key = pEl.getAttribute('data-wf-key');
      const entry = entryMap.get(key);
      if (!entry) continue;
      const prevPlain = runsToPlainText(entry.runs);
      const nextPlain = readParagraphText(pEl);
      if (nextPlain !== prevPlain) {
        const nextRuns = updateRunsWithPlainTextDiff(entry.runs, nextPlain);
        // Update cached signature so our own typing doesn't trigger a full DOM rewrite
        const updatedEntry = { ...entry, runs: nextRuns };
        domSigByKeyRef.current.set(key, computeEntrySignature(updatedEntry));
        onRichChange?.(entry.sourceIndex, nextRuns, nextPlain);
      }
    }

    emitSelectionFromDom();
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text/plain');
    if (pasted === undefined) return;
    const flowEl = flowRef.current;
    if (!flowEl) return;
    const sel = getMultiParagraphSelection(flowEl);
    if (!sel) return;

    e.preventDefault();
    const clean = pasted.replace(/\r\n/g, '\n');
    const entryMap = new Map(entriesRef.current.map((en) => [String(en.key), en]));
    const firstEntry = entryMap.get(String(sel.startKey));
    const lastEntry = entryMap.get(String(sel.endKey));
    if (!firstEntry || !lastEntry) return;

    const beforeRuns = splitRunsAtOffset(firstEntry.runs, sel.startOffset).beforeRuns;
    const afterRuns = splitRunsAtOffset(lastEntry.runs, sel.endOffset).afterRuns;
    const beforeText = runsToPlainText(beforeRuns);
    const afterText = runsToPlainText(afterRuns);
    const deletedKeys = sel.segments.slice(1).map((seg) => seg.key);

    const lines = clean.split('\n');
    const mergedFirstPlain = beforeText + lines[0] + (lines.length === 1 ? afterText : '');
    const mergedFirstRuns = lines.length === 1
      ? normalizeRuns([
        ...beforeRuns,
        { text: lines[0] },
        ...afterRuns
      ])
      : updateRunsWithPlainTextDiff(beforeRuns, beforeText + lines[0]);

    const caretOffset = beforeText.length + lines[0].length;
    pendingSelectionRef.current = {
      startKey: String(sel.startKey),
      startOffset: caretOffset,
      endKey: String(sel.startKey),
      endOffset: caretOffset
    };
    keyOrderRef.current = '';

    if (deletedKeys.length > 0) {
      onReplaceRangeWithMerged?.(firstEntry.sourceIndex, mergedFirstRuns, deletedKeys);
    } else {
      onRichChange?.(firstEntry.sourceIndex, mergedFirstRuns, mergedFirstPlain);
    }
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || e.isComposing || composingRef.current) return;
    const flowEl = flowRef.current;
    if (!flowEl) return;

    const isMod = e.ctrlKey || e.metaKey;
    if (isMod) {
      const k = e.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === 'u') {
        e.preventDefault();
        const sel = getMultiParagraphSelection(flowEl);
        if (sel) {
          pendingSelectionRef.current = {
            startKey: sel.startKey,
            startOffset: sel.startOffset,
            endKey: sel.endKey,
            endOffset: sel.endOffset
          };
          onShortcutFormat?.(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline', sel);
        }
        return;
      }
    }

    const sel = getMultiParagraphSelection(flowEl);
    if (!sel) return;
    const list = entriesRef.current;
    const entryMap = new Map(list.map((en) => [String(en.key), en]));

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const startEntry = entryMap.get(String(sel.startKey));
      const endEntry = entryMap.get(String(sel.endKey));
      if (!startEntry || !endEntry) return;

      const beforeRuns = splitRunsAtOffset(startEntry.runs, sel.startOffset).beforeRuns;
      const afterRuns = splitRunsAtOffset(endEntry.runs, sel.endOffset).afterRuns;
      if (sel.isMultiParagraph) {
        const deletedMid = sel.segments.slice(1).map((seg) => seg.key);
        onReplaceRangeWithMerged?.(startEntry.sourceIndex, beforeRuns, deletedMid);
      }
      const newId = onSplitOrInsertAfter?.(
        startEntry.sourceIndex,
        runsToPlainText(beforeRuns),
        runsToPlainText(afterRuns),
        beforeRuns,
        afterRuns
      );
      if (newId) {
        pendingSelectionRef.current = {
          startKey: String(newId),
          startOffset: 0,
          endKey: String(newId),
          endOffset: 0
        };
      }
      keyOrderRef.current = '';
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (sel.isMultiParagraph) {
        e.preventDefault();
        const startEntry = entryMap.get(String(sel.startKey));
        const endEntry = entryMap.get(String(sel.endKey));
        if (!startEntry || !endEntry) return;
        const beforeRuns = splitRunsAtOffset(startEntry.runs, sel.startOffset).beforeRuns;
        const afterRuns = splitRunsAtOffset(endEntry.runs, sel.endOffset).afterRuns;
        const mergedRuns = normalizeRuns([...beforeRuns, ...afterRuns]);
        const deletedKeys = sel.segments.slice(1).map((seg) => seg.key);
        pendingSelectionRef.current = {
          startKey: String(sel.startKey),
          startOffset: sel.startOffset,
          endKey: String(sel.startKey),
          endOffset: sel.startOffset
        };
        keyOrderRef.current = '';
        onReplaceRangeWithMerged?.(startEntry.sourceIndex, mergedRuns, deletedKeys);
        return;
      }

      const curIdx = list.findIndex((en) => String(en.key) === String(sel.startKey));
      if (curIdx < 0) return;
      const curEntry = list[curIdx];
      const curLen = runsToPlainText(curEntry.runs).length;

      // Backspace at offset 0 of paragraph i > 0 -> merge seamlessly into previous paragraph
      if (e.key === 'Backspace' && !sel.hasSelection && sel.startOffset === 0 && curIdx > 0) {
        e.preventDefault();
        const prevEntry = list[curIdx - 1];
        const prevLen = runsToPlainText(prevEntry.runs).length;
        const mergedRuns = normalizeRuns([...prevEntry.runs, ...curEntry.runs]);
        pendingSelectionRef.current = {
          startKey: String(prevEntry.key),
          startOffset: prevLen,
          endKey: String(prevEntry.key),
          endOffset: prevLen
        };
        keyOrderRef.current = '';
        onReplaceRangeWithMerged?.(prevEntry.sourceIndex, mergedRuns, [curEntry.key]);
        return;
      }

      // Delete at end of paragraph i < last -> merge next paragraph up into current paragraph
      if (e.key === 'Delete' && !sel.hasSelection && sel.startOffset === curLen && curIdx < list.length - 1) {
        e.preventDefault();
        const nextEntry = list[curIdx + 1];
        const mergedRuns = normalizeRuns([...curEntry.runs, ...nextEntry.runs]);
        pendingSelectionRef.current = {
          startKey: String(curEntry.key),
          startOffset: curLen,
          endKey: String(curEntry.key),
          endOffset: curLen
        };
        keyOrderRef.current = '';
        onReplaceRangeWithMerged?.(curEntry.sourceIndex, mergedRuns, [nextEntry.key]);
      }
    }
  };

  return (
    <div
      ref={flowRef}
      role="textbox"
      aria-multiline="true"
      aria-label="Soạn thảo trực tiếp trên trang A4"
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      className="wf-word-flow"
      onFocus={() => { focusedRef.current = true; }}
      onBlur={() => { focusedRef.current = false; composingRef.current = false; }}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={() => {
        composingRef.current = false;
        handleInput();
      }}
      onClick={(e) => emitSelectionFromDom(e.target)}
      onMouseUp={(e) => emitSelectionFromDom(e.target)}
      onKeyUp={() => emitSelectionFromDom()}
      onInput={handleInput}
      onPaste={handlePaste}
      onKeyDown={handleKeyDown}
    />
  );
}
