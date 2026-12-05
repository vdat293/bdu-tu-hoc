export const AUDIT_PREVIEW_TOKEN = 'bdu-audit-preview-token';
export const AUDIT_STORAGE_KEY = 'bdu_audit_preview_active';
export const AUDIT_SCENARIO_KEY = 'bdu_audit_preview_scenario';
export const AUDIT_EVENT = 'bdu:audit_preview_changed';

const VALID_SCENARIOS = new Set(['default', 'minimal', 'ttcds']);

function safeSessionGet(key) {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key, value) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Bỏ qua trong ngữ cảnh không cho phép lưu trữ
  }
}

function safeSessionRemove(key) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Bỏ qua trong ngữ cảnh không cho phép lưu trữ
  }
}

function normalizeScenario(scenario) {
  return VALID_SCENARIOS.has(scenario) ? scenario : 'default';
}

function dispatchAuditChange(detail) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AUDIT_EVENT, { detail }));
}

function stripAuditQueryParams(params) {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    params.delete('preview');
    params.delete('audit');
    params.delete('scenario');
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname || '/'}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch {
    // An toàn khi window.history bị mock hoặc giới hạn sandbox
  }
}

export function isAuditPreviewAllowed() {
  if (typeof import.meta === 'undefined' || !import.meta.env) return false;
  if (import.meta.env.MODE === 'test') {
    return Boolean(globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__);
  }
  return Boolean(
    import.meta.env.DEV
    || import.meta.env.MODE === 'audit-preview'
    || import.meta.env.VITE_AUDIT_PREVIEW === 'true'
  );
}

export function getAuditPreviewScenario() {
  return normalizeScenario(safeSessionGet(AUDIT_SCENARIO_KEY));
}

export function setAuditPreviewScenario(scenario) {
  const next = normalizeScenario(scenario);
  safeSessionSet(AUDIT_SCENARIO_KEY, next);
  dispatchAuditChange({ active: isAuditPreviewActive(), scenario: next });
  return next;
}

export function activateAuditPreview({ scenario } = {}) {
  if (!isAuditPreviewAllowed()) return false;
  safeSessionSet(AUDIT_STORAGE_KEY, 'on');
  if (scenario !== undefined) {
    safeSessionSet(AUDIT_SCENARIO_KEY, normalizeScenario(scenario));
  }
  dispatchAuditChange({ active: true, scenario: getAuditPreviewScenario() });
  return true;
}

export function deactivateAuditPreview() {
  const isPreviewMode = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'audit-preview';
  if (isPreviewMode) {
    safeSessionSet(AUDIT_STORAGE_KEY, 'off');
  } else {
    safeSessionRemove(AUDIT_STORAGE_KEY);
  }
  dispatchAuditChange({ active: false, scenario: getAuditPreviewScenario() });
  return true;
}

export function isAuditPreviewActive() {
  if (!isAuditPreviewAllowed()) return false;
  const isPreviewMode = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'audit-preview';
  if (typeof window === 'undefined') return isPreviewMode;

  const search = window.location?.search || '';
  if (search) {
    const params = new URLSearchParams(search);
    const previewParam = params.get('preview');
    const auditParam = params.get('audit');
    if (previewParam === 'off') {
      stripAuditQueryParams(params);
      const wasActive = safeSessionGet(AUDIT_STORAGE_KEY) === 'on' || (isPreviewMode && safeSessionGet(AUDIT_STORAGE_KEY) !== 'off');
      if (isPreviewMode) safeSessionSet(AUDIT_STORAGE_KEY, 'off');
      else safeSessionRemove(AUDIT_STORAGE_KEY);
      if (wasActive) dispatchAuditChange({ active: false, scenario: getAuditPreviewScenario() });
      return false;
    }
    if (previewParam === 'mock' || auditParam === '1') {
      const scenarioParam = params.get('scenario');
      stripAuditQueryParams(params);
      const wasActive = safeSessionGet(AUDIT_STORAGE_KEY) === 'on';
      safeSessionSet(AUDIT_STORAGE_KEY, 'on');
      if (scenarioParam && VALID_SCENARIOS.has(scenarioParam)) {
        safeSessionSet(AUDIT_SCENARIO_KEY, scenarioParam);
      }
      if (!wasActive) dispatchAuditChange({ active: true, scenario: getAuditPreviewScenario() });
      return true;
    }
  }

  const stored = safeSessionGet(AUDIT_STORAGE_KEY);
  if (isPreviewMode) {
    return stored !== 'off';
  }
  return stored === 'on';
}

export function getAuditPreviewSession() {
  const scenario = getAuditPreviewScenario();
  return {
    token: AUDIT_PREVIEW_TOKEN,
    refreshToken: 'bdu-audit-preview-refresh',
    user: {
      name: 'Nguyễn Vũ Đạt',
      mssv: '24050126',
      email: '24050126@student.bdu.edu.vn',
      idsv: 'SV24050126',
      roles: scenario === 'ttcds' ? ['student', 'ttcds'] : ['student']
    },
    expiresAt: Date.now() + 86400_000
  };
}
