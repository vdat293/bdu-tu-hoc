(() => {
  const BduApi = {
    async request(url, { method = 'GET', token = null, body = null } = {}, fallbackMessage = 'Yêu cầu thất bại.') {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== null) headers['Content-Type'] = 'application/json';
      const response = await fetch(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.result) {
        throw new Error(data.message || fallbackMessage);
      }
      return data;
    },
    async login(username, password) {
      return this.request('/api/login', {
        method: 'POST',
        body: { username, password }
      }, 'Đăng nhập không thành công.');
    },
    async getAdminIdentityItems(token, params = {}) {
      const query = new URLSearchParams();
      if (params.type) query.set('type', params.type);
      if (params.includeInactive) query.set('includeInactive', 'true');
      const data = await this.request(`/api/admin/identity/items?${query.toString()}`, { token }, 'Không thể tải catalog quyền hiển thị.');
      return data.data || [];
    },
    async createAdminIdentityItem(token, itemData) {
      const data = await this.request('/api/admin/identity/items', { method: 'POST', token, body: itemData }, 'Không thể tạo item mới.');
      return data.data;
    },
    async updateAdminIdentityItem(token, itemId, itemData) {
      const data = await this.request(`/api/admin/identity/items/${encodeURIComponent(itemId)}`, { method: 'PUT', token, body: itemData }, 'Không thể cập nhật item.');
      return data.data;
    },
    async deleteAdminIdentityItem(token, itemId, reason = '') {
      const data = await this.request(`/api/admin/identity/items/${encodeURIComponent(itemId)}`, { method: 'DELETE', token, body: { reason } }, 'Không thể xóa item.');
      return data.data;
    },
    async getAdminIdentityGrants(token, mssv) {
      const data = await this.request(`/api/admin/identity/students/${encodeURIComponent(mssv)}/grants`, { token }, 'Không thể tải grant của sinh viên.');
      return data.data || [];
    },
    async createAdminIdentityGrant(token, grant) {
      const data = await this.request('/api/admin/identity/grants', { method: 'POST', token, body: grant }, 'Không thể cấp quyền hiển thị.');
      return data.data;
    },
    async revokeAdminIdentityGrant(token, grantId, reason = '') {
      const data = await this.request(`/api/admin/identity/grants/${encodeURIComponent(grantId)}`, { method: 'DELETE', token, body: { reason } }, 'Không thể thu hồi quyền hiển thị.');
      return data.data;
    },
    async getAdminIdentityAudit(token, params = {}) {
      const query = new URLSearchParams();
      if (params.mssv) query.set('mssv', params.mssv);
      if (params.limit) query.set('limit', params.limit);
      const data = await this.request(`/api/admin/identity/audit?${query.toString()}`, { token }, 'Không thể tải audit log.');
      return data.data || [];
    },
    async getAdminBroadcast(token) {
      const data = await this.request('/api/admin/broadcast', { token }, 'Không thể tải thông tin thông báo cập nhật.');
      return data.data || { recipients: { discord: 0 }, recent: [] };
    },
    async sendAdminBroadcast(token, text) {
      const data = await this.request('/api/admin/broadcast', { method: 'POST', token, body: { text } }, 'Không thể gửi thông báo cập nhật.');
      return data.data;
    },
    async getAdminAvatars(token, { search = '', limit = 100 } = {}) {
      const query = new URLSearchParams();
      if (search) query.set('search', search);
      query.set('limit', limit);
      const data = await this.request(`/api/admin/avatars?${query.toString()}`, { token }, 'Không thể tải danh sách avatar.');
      return data.data || [];
    },
    async getAdminAvatar(token, mssv) {
      const data = await this.request(`/api/admin/avatars/${encodeURIComponent(mssv)}`, { token }, 'Không thể tải avatar sinh viên.');
      return data.data;
    },
    async deleteAdminAvatar(token, mssv) {
      const data = await this.request(`/api/admin/avatars/${encodeURIComponent(mssv)}`, { method: 'DELETE', token }, 'Không thể gỡ ảnh đại diện.');
      return data.data;
    }
  };

  let sessionToken = localStorage.getItem('bdu_token') || sessionStorage.getItem('bdu_token');
  const savedUser = localStorage.getItem('bdu_user') || sessionStorage.getItem('bdu_user');
  let currentMssv = null;
  let items = [];

  const $ = (selector) => document.querySelector(selector);
  const alertBox = $('#admin-alert');
  const reviewForm = $('#review-form');
  async function syncReview(body) {
    const token = sessionToken;
    if (!token || !reviewForm) return;
    const fields = reviewForm.elements;
    const box = reviewForm.querySelector('fieldset');
    const status = $('#review-status');
    box.disabled = true;
    fields.apiKey.value = '';
    status.textContent = 'Đang xử lý…';
    try {
      const { data } = await BduApi.request('/api/admin/review-extension/ai', {
        method: body ? 'PUT' : 'GET', token, body
      });
      if (token !== sessionToken) return;
      fields.review_enabled.checked = data.review_enabled;
      fields.enabled.checked = data.enabled;
      fields.model.value = data.model;
      status.textContent = (body ? 'Đã lưu. ' : '') +
        (data.configured ? 'Đã có khóa DeepSeek.' : 'Chưa cấu hình khóa DeepSeek.');
      box.disabled = false;
    } catch (error) {
      if (token !== sessionToken) return;
      status.textContent = error.message || 'Không thể đồng bộ. Đóng rồi mở lại mục này để thử lại.';
      box.disabled = !body;
    }
  }
  let reviewBankItems = [];
  const reviewBankStatus = $('#review-bank-status');
  const reviewBankBody = $('#review-bank-body');
  const reviewBankSearch = $('#review-bank-search');
  const reviewBankExportBtn = $('#review-bank-export');

  function renderReviewBank() {
    if (!reviewBankBody) return;
    const keyword = String(reviewBankSearch?.value || '').trim().toLowerCase();
    const filtered = keyword
      ? reviewBankItems.filter(item =>
          String(item.question || '').toLowerCase().includes(keyword) ||
          String(item.answer || '').toLowerCase().includes(keyword) ||
          (Array.isArray(item.options) && item.options.some(opt => String(opt || '').toLowerCase().includes(keyword)))
        )
      : reviewBankItems;
    const answeredCount = reviewBankItems.filter(item => item.answer).length;
    if (reviewBankStatus) {
      reviewBankStatus.textContent = keyword
        ? `Hiển thị ${filtered.length}/${reviewBankItems.length} câu hỏi (${answeredCount} câu đã có đáp án).`
        : `Kho DB chung hiện có ${reviewBankItems.length} câu hỏi (${answeredCount} câu đã có đáp án).`;
    }
    if (reviewBankExportBtn) reviewBankExportBtn.disabled = reviewBankItems.length === 0;
    reviewBankBody.replaceChildren();
    if (!filtered.length) {
      const tr = reviewBankBody.insertRow();
      const td = tr.insertCell();
      td.colSpan = 5;
      td.className = 'admin-empty';
      td.textContent = reviewBankItems.length ? 'Không có câu hỏi khớp từ khóa.' : 'Kho câu hỏi DB chung đang trống.';
      return;
    }
    filtered.slice(0, 300).forEach((item, index) => {
      const tr = reviewBankBody.insertRow();
      tr.insertCell().textContent = String(index + 1);
      const qCell = tr.insertCell();
      const qTitle = document.createElement('div');
      qTitle.style.fontWeight = '600';
      qTitle.textContent = item.question || '';
      qCell.appendChild(qTitle);
      if (item.image) {
        const imgNote = document.createElement('small');
        imgNote.style.display = 'block';
        imgNote.textContent = `Ảnh: ${item.image}`;
        qCell.appendChild(imgNote);
      }
      if (Array.isArray(item.options) && item.options.length) {
        const ul = document.createElement('ul');
        ul.style.margin = '4px 0 0 16px';
        ul.style.padding = '0';
        ul.style.fontSize = '0.85em';
        item.options.forEach(opt => {
          const li = document.createElement('li');
          li.textContent = String(opt);
          ul.appendChild(li);
        });
        qCell.appendChild(ul);
      }
      tr.insertCell().textContent = item.answer || '—';
      tr.insertCell().textContent = item.source === 'exam' ? 'Bài thi' : 'Extension';
      const ts = item.updated_at || item.created_at;
      tr.insertCell().textContent = ts ? new Date(ts).toLocaleString('vi-VN') : '—';
    });
  }

  async function loadReviewBank() {
    const token = sessionToken;
    if (!token || !reviewBankBody) return;
    if (reviewBankStatus) reviewBankStatus.textContent = 'Đang tải kho câu hỏi từ DB chung…';
    if (reviewBankExportBtn) reviewBankExportBtn.disabled = true;
    try {
      const { data } = await BduApi.request('/api/admin/review-extension/bank', { method: 'GET', token });
      if (token !== sessionToken) return;
      reviewBankItems = Array.isArray(data?.items) ? data.items : [];
      renderReviewBank();
    } catch (error) {
      if (token !== sessionToken) return;
      if (reviewBankStatus) reviewBankStatus.textContent = error.message || 'Không tải được kho câu hỏi.';
    }
  }

  $('#review-bank-refresh')?.addEventListener('click', loadReviewBank);
  reviewBankSearch?.addEventListener('input', renderReviewBank);
  reviewBankExportBtn?.addEventListener('click', () => {
    if (!reviewBankItems.length) return;
    const rows = reviewBankItems.map(({ question, options, image, answer }) => ({
      question,
      options: Array.isArray(options) ? options : [],
      image: image || '',
      answer: answer || null
    }));
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kho-cau-hoi-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('#review-settings')?.addEventListener('toggle', e => {
    if (e.target.open) {
      syncReview();
      loadReviewBank();
    }
  });
  reviewForm?.addEventListener('submit', e => {
    e.preventDefault();
    const f = reviewForm.elements;
    syncReview({ review_enabled: f.review_enabled.checked, enabled: f.enabled.checked,
      model: f.model.value.trim(), apiKey: f.apiKey.value.trim() });
  });

  const aiForm = $('#lab-ai-form');
  async function syncAI(method = 'GET', body) {
    const token = sessionToken;
    const status = $('#lab-ai-status');
    const fields = aiForm.elements;
    const box = aiForm.querySelector('fieldset');
    box.disabled = true;
    status.textContent = 'Đang xử lý…';
    try {
      const path = '/api/admin/inf1003/ai' + (method === 'POST' ? '/test' : '');
      const { data } = await BduApi.request(path, { method, token, body });
      if (sessionToken !== token) return;
      if (data.connected) {
        status.textContent = 'Kết nối DeepSeek thành công.';
        return;
      }
      for (const k of ['model', 'student_limit', 'daily_limit']) fields[k].value = data[k];
      fields.enabled.checked = data.enabled;
      fields.apiKey.value = '';
      const calls = data.usage.reduce((sum, item) => sum + Number(item.calls), 0);
      const tokens = data.usage.reduce((sum, item) => sum + Number(item.tokens), 0);
      const errors = data.usage.reduce((sum, item) => sum + Number(item.errors), 0);
      status.textContent = (data.configured ? 'Đã lưu key mã hóa.' : 'Chưa cấu hình key.') +
        ` Hôm nay có ${data.usage.length} người dùng, ${calls}/${data.daily_limit} lượt, ${tokens} token và ${errors} lỗi.`;
      const table = $('#lab-ai-usage');
      table.replaceChildren();
      for (const item of data.usage) {
        const row = table.insertRow();
        for (const k of ['mssv', 'calls', 'tokens', 'errors']) row.insertCell().textContent = item[k];
      }
    } catch (error) { status.textContent = error.message; }
    finally { box.disabled = !sessionToken; }
  }
  $('#lab-ai')?.addEventListener('toggle', e => { if (e.target.open && sessionToken) syncAI(); });
  $('#lab-ai-refresh')?.addEventListener('click', () => syncAI());
  $('#lab-ai-test')?.addEventListener('click', () => syncAI('POST'));
  $('#lab-ai-revoke')?.addEventListener('click', () => {
    if (confirm('Xóa key DeepSeek đã lưu và thu hồi tất cả phiên AI BDU?')) syncAI('DELETE');
  });
  aiForm?.addEventListener('submit', e => {
    e.preventDefault();
    const f = aiForm.elements;
    syncAI('PUT', { apiKey: f.apiKey.value.trim(), model: f.model.value.trim(), enabled: f.enabled.checked,
      student_limit: Number(f.student_limit.value), daily_limit: Number(f.daily_limit.value) });
    f.apiKey.value = '';
  });

  const examSettingsForm = $('#inf0983-exam-settings-form');
  async function syncInf0983ExamSettings(method = 'GET', body = null) {
    if (!examSettingsForm) return;
    const token = sessionToken;
    const status = $('#inf0983-exam-settings-status');
    const fields = examSettingsForm.elements;
    const box = examSettingsForm.querySelector('fieldset');
    if (box) box.disabled = true;
    if (status) status.textContent = 'Đang xử lý…';
    try {
      const { data } = await BduApi.request('/api/admin/inf0983/exam-settings', {
        method,
        token,
        body
      }, 'Không thể đồng bộ cài đặt phòng thi INF0983.');
      if (sessionToken !== token) return;
      const enabled = Boolean(data?.antiCheatEnabled);
      if (fields.antiCheatEnabled) fields.antiCheatEnabled.checked = enabled;
      if (status) {
        const updatedInfo = data?.updatedAt
          ? ` (cập nhật lúc ${new Date(data.updatedAt).toLocaleString('vi-VN')}${data.updatedBy ? ` bởi ${data.updatedBy}` : ''})`
          : '';
        status.textContent = enabled
          ? `Trạng thái: ĐANG BẬT chống gian lận (Anti-Cheat)${updatedInfo}.`
          : `Trạng thái: ĐANG TẮT chống gian lận (Anti-Cheat)${updatedInfo}.`;
      }
    } catch (error) {
      if (status) status.textContent = error.message || 'Không thể tải cài đặt phòng thi INF0983.';
    } finally {
      if (box) box.disabled = !sessionToken;
    }
  }
  $('#inf0983-exam-settings')?.addEventListener('toggle', e => {
    if (e.target.open && sessionToken) syncInf0983ExamSettings();
  });
  $('#inf0983-exam-settings-refresh')?.addEventListener('click', () => {
    if (sessionToken) syncInf0983ExamSettings();
  });
  examSettingsForm?.addEventListener('submit', e => {
    e.preventDefault();
    if (!sessionToken) return;
    syncInf0983ExamSettings('PUT', {
      antiCheatEnabled: Boolean(examSettingsForm.elements.antiCheatEnabled?.checked)
    });
  });

  const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');

  const showAlert = (message, isError = false) => {
    if (!alertBox) return;
    alertBox.textContent = message || '';
    alertBox.classList.toggle('is-error', isError);
    if (!message) {
      alertBox.style.display = 'none';
    } else {
      alertBox.style.display = 'block';
    }
  };

  const setAuthenticatedUi = (authenticated) => {
    if (authenticated && location.hash === '#lab-ai' && $('#lab-ai')) $('#lab-ai').open = true;
    $('#admin-login-card')?.classList.toggle('is-authenticated', authenticated);
    document.querySelectorAll('.admin-protected').forEach((element) => {
      element.classList.toggle('is-locked', !authenticated);
    });
    $('#admin-logout-btn')?.classList.toggle('is-hidden', !authenticated);
  };

  const logout = (message = '', isError = true) => {
    if (reviewForm) {
      $('#review-settings').open = false;
      reviewForm.reset();
      reviewForm.querySelector('fieldset').disabled = true;
      $('#review-status').textContent = '';
    }
    if (aiForm) {
      $('#lab-ai').open = false;
      aiForm.reset();
      $('#lab-ai-usage').replaceChildren();
      $('#lab-ai-status').textContent = '';
    }
    sessionToken = null;
    currentMssv = null;
    localStorage.removeItem('bdu_token');
    localStorage.removeItem('bdu_user');
    sessionStorage.removeItem('bdu_token');
    sessionStorage.removeItem('bdu_user');

    setAuthenticatedUi(false);
    $('#admin-identity').textContent = 'Chưa đăng nhập';
    $('#student-status-panel')?.classList.add('is-hidden');
    $('#student-actions-panel')?.classList.add('is-hidden');
    if (message) {
      showAlert(message, isError);
    }
  };

  if (savedUser) {
    try {
      const user = JSON.parse(savedUser);
      $('#admin-identity').textContent = `${user.name || 'Quản trị viên'} · ${user.mssv || ''}`;
    } catch {}
  }

  const renderCatalog = () => {
    const list = $('#catalog-list');
    if (list) {
      $('#catalog-count').textContent = String(items.length);
      list.innerHTML = items.map((item) => `
        <div class="catalog-row ${item.is_active ? '' : 'is-inactive'}">
          <div class="catalog-copy">
            <div class="catalog-title-row">
              <strong>${escapeHtml(item.label)}</strong>
              <span class="rarity-badge rarity-${escapeHtml(item.rarity || 'common')}">${escapeHtml(item.rarity || 'thường')}</span>
              ${item.is_active ? '' : '<span class="status-inactive-badge">Đã tắt</span>'}
            </div>
            <small>${escapeHtml(item.id)} · ${escapeHtml(item.description || 'Chưa có mô tả')}</small>
          </div>
          <div class="catalog-actions-cell">
            <span class="catalog-type catalog-type-${escapeHtml(item.item_type)}">${escapeHtml(item.item_type)}</span>
            <button class="btn-catalog-edit" type="button" data-edit-item="${escapeHtml(item.id)}">Sửa</button>
            <button class="btn-catalog-delete ${item.is_active ? '' : 'is-reactivate'}" type="button" data-delete-item="${escapeHtml(item.id)}" title="${item.is_active ? 'Tắt hoặc xóa item' : 'Kích hoạt lại'}">
              ${item.is_active ? 'Tắt' : 'Bật'}
            </button>
          </div>
        </div>
      `).join('');

      list.querySelectorAll('[data-edit-item]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = items.find((i) => i.id === btn.dataset.editItem);
          if (item) openItemEditor('edit', item);
        });
      });

      list.querySelectorAll('[data-delete-item]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const item = items.find((i) => i.id === btn.dataset.deleteItem);
          if (!item) return;
          if (item.is_active) {
            if (!window.confirm(`Bạn có chắc muốn tắt item "${item.label}" (${item.id})? (Sinh viên đang sở hữu sẽ không bị mất dữ liệu).`)) return;
            try {
              await BduApi.deleteAdminIdentityItem(sessionToken, item.id, 'Tắt item từ Admin Tool');
              showAlert(`Đã tắt item "${item.label}".`);
              await refreshCatalog();
              await loadAudit();
            } catch (err) {
              showAlert(err.message || 'Không thể tắt item.', true);
            }
          } else {
            try {
              await BduApi.updateAdminIdentityItem(sessionToken, item.id, { isActive: true });
              showAlert(`Đã kích hoạt lại item "${item.label}".`);
              await refreshCatalog();
              await loadAudit();
            } catch (err) {
              showAlert(err.message || 'Không thể kích hoạt lại item.', true);
            }
          }
        });
      });
    }

    // Phân loại danh hiệu và khung vào 2 form cấp quyền riêng biệt (chỉ lấy item đang active)
    const activeItems = items.filter((item) => item.is_active !== false);
    const titleSelect = $('#grant-title-item');
    if (titleSelect) {
      const titleItems = activeItems.filter((item) => item.item_type === 'title');
      titleSelect.innerHTML = '<option value="">-- Chọn danh hiệu cần cấp --</option>' + titleItems.map((item) =>
        `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)} (${escapeHtml(item.rarity || 'thường')})</option>`
      ).join('');
    }

    const frameSelect = $('#grant-frame-item');
    if (frameSelect) {
      const showRanking = Boolean($('#toggle-ranking-frames')?.checked);
      const isRankingFrame = (id) => /^frame:(truong|vien|khoa|lop)-/.test(id);
      const manualFrames = activeItems.filter((item) => item.item_type === 'frame' && !isRankingFrame(item.id));
      const rankingFrames = activeItems.filter((item) => item.item_type === 'frame' && isRankingFrame(item.id));

      let optionsHtml = '<option value="">-- Chọn khung cần cấp --</option>';
      if (manualFrames.length) {
        optionsHtml += `<optgroup label="Khung Đặc Biệt / Thủ công (${manualFrames.length})">` +
          manualFrames.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)} (${escapeHtml(item.rarity || 'thường')})</option>`).join('') +
          `</optgroup>`;
      }
      if (showRanking && rankingFrames.length) {
        optionsHtml += `<optgroup label="Khung Học Thuật / Ranking (${rankingFrames.length})">` +
          rankingFrames.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.label)} (${escapeHtml(item.rarity || 'thường')})</option>`).join('') +
          `</optgroup>`;
      }
      frameSelect.innerHTML = optionsHtml;
    }
  };

  const refreshCatalog = async () => {
    items = await BduApi.getAdminIdentityItems(sessionToken, { includeInactive: true });
    renderCatalog();
  };

  const openItemEditor = (mode = 'create', item = null) => {
    const card = $('#item-editor-card');
    const title = $('#item-editor-title');
    const modeInput = $('#item-editor-mode');
    const idInput = $('#item-editor-id');
    const typeInput = $('#item-editor-type');
    const labelInput = $('#item-editor-label');
    const rarityInput = $('#item-editor-rarity');
    const assetInput = $('#item-editor-asset');
    const policyInput = $('#item-editor-policy');
    const descInput = $('#item-editor-desc');
    const manualInput = $('#item-editor-manual');

    if (!card) return;
    modeInput.value = mode;

    if (mode === 'edit' && item) {
      title.textContent = `Chỉnh sửa Item: ${item.id}`;
      idInput.value = item.id;
      idInput.disabled = true;
      typeInput.value = item.item_type;
      typeInput.disabled = true;
      labelInput.value = item.label || '';
      rarityInput.value = item.rarity || 'common';
      assetInput.value = item.asset_key || '';
      policyInput.value = item.display_policy || 'optional';
      descInput.value = item.description || '';
      manualInput.checked = item.metadata?.manual_grantable !== false;
    } else {
      title.textContent = 'Tạo vật phẩm mới';
      idInput.disabled = false;
      idInput.value = 'frame:';
      typeInput.disabled = false;
      typeInput.value = 'frame';
      labelInput.value = '';
      rarityInput.value = 'legendary';
      assetInput.value = '';
      policyInput.value = 'optional';
      descInput.value = '';
      manualInput.checked = true;
    }

    card.classList.remove('is-hidden');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const closeItemEditor = () => {
    $('#item-editor-card')?.classList.add('is-hidden');
  };

  const renderAvatarPreview = (record) => {
    const preview = $('#avatar-preview');
    const circlePreview = $('#status-avatar-circle');
    const source = $('#avatar-preview-source');
    const resolvedUrl = record?.resolved_url || '';
    const name = record?.name || record?.mssv || currentMssv || 'Sinh viên';

    const avatarHtml = resolvedUrl
      ? `<img src="${escapeHtml(resolvedUrl)}" alt="Ảnh của ${escapeHtml(name)}">`
      : escapeHtml((name.charAt(0) || 'S').toUpperCase());

    if (preview) preview.innerHTML = avatarHtml;
    if (circlePreview) circlePreview.innerHTML = avatarHtml;

    if ($('#avatar-preview-name')) $('#avatar-preview-name').textContent = name;
    if ($('#status-student-name')) $('#status-student-name').textContent = name;

    const sourceVal = record?.source || 'initials';
    let sourceText = 'Chưa có ảnh (Initials)';
    let badgeClass = '';
    if (sourceVal === 'override') {
      sourceText = 'Ảnh R2 (tự upload)';
      badgeClass = 'is-override';
    } else if (sourceVal === 'bdu') {
      sourceText = 'Ảnh API BDU';
      badgeClass = 'is-bdu';
    }

    if (source) {
      source.textContent = sourceText;
      source.className = `avatar-source-badge ${badgeClass}`;
    }
    if ($('#stat-avatar-source-label')) {
      $('#stat-avatar-source-label').textContent = sourceText;
    }

    if ($('#avatar-preview-url')) {
      $('#avatar-preview-url').textContent = record?.override_url
        || record?.bdu_url
        || 'Chưa cài đặt URL ảnh; đang hiển thị chữ cái đầu tên.';
    }

    const hasOverride = record?.source === 'override';
    $('#avatar-override-actions')?.classList.toggle('is-hidden', !hasOverride);
    const removeBtn = $('#avatar-remove');
    if (removeBtn) removeBtn.disabled = !hasOverride;
  };

  const checkStudentStatus = async (targetMssv) => {
    const cleanMssv = String(targetMssv || '').trim().toUpperCase();
    if (!cleanMssv) {
      showAlert('Vui lòng nhập MSSV sinh viên.', true);
      return;
    }

    const btn = $('#btn-check-status');
    if (btn) btn.disabled = true;
    showAlert(`Đang tải trạng thái của sinh viên ${cleanMssv}…`);

    try {
      const [grants, avatarRecord] = await Promise.all([
        BduApi.getAdminIdentityGrants(sessionToken, cleanMssv).catch((err) => {
          console.warn('Lỗi tải grants:', err);
          return [];
        }),
        BduApi.getAdminAvatar(sessionToken, cleanMssv).catch((err) => {
          console.warn('Lỗi tải avatar:', err);
          return { mssv: cleanMssv, name: cleanMssv, source: 'initials' };
        })
      ]);

      currentMssv = cleanMssv;
      $('#avatar-mssv').value = cleanMssv;
      $('#status-mssv-badge').textContent = `MSSV: ${cleanMssv}`;
      $('#actions-target-label').textContent = `Áp dụng cho MSSV: ${cleanMssv}`;

      // 1. Phân loại và hiển thị Danh hiệu đang sở hữu
      const activeTitles = grants.filter((g) => g.item_type === 'title' && !g.revoked_at);
      $('#current-titles-count').textContent = String(activeTitles.length);
      $('#stat-titles-count').textContent = String(activeTitles.length);
      const titlesList = $('#current-titles-list');
      if (titlesList) {
        titlesList.innerHTML = activeTitles.length ? activeTitles.map((g) => `
          <div class="status-item-row">
            <div class="status-item-copy">
              <div class="status-item-header">
                <strong>${escapeHtml(g.label || g.item_id)}</strong>
                <span class="rarity-badge rarity-${escapeHtml(g.rarity || 'common')}">${escapeHtml(g.rarity || 'thường')}</span>
              </div>
              <small>${escapeHtml(g.item_id)}${g.reason ? ` · Lý do: ${escapeHtml(g.reason)}` : ''}</small>
            </div>
            <button class="btn-revoke" type="button" data-revoke-grant="${g.id}">Thu hồi</button>
          </div>
        `).join('') : '<p class="admin-empty">Sinh viên chưa sở hữu danh hiệu nào.</p>';
      }

      // 2. Phân loại và hiển thị Khung đang sở hữu
      const activeFrames = grants.filter((g) => g.item_type === 'frame' && !g.revoked_at);
      const ownedFrameCount = new Set(activeFrames.map((g) => g.item_id)).size;
      $('#current-frames-count').textContent = String(ownedFrameCount);
      $('#stat-frames-count').textContent = String(ownedFrameCount);
      const framesList = $('#current-frames-list');
      if (framesList) {
        framesList.innerHTML = activeFrames.length ? activeFrames.map((g) => `
          <div class="status-item-row">
            <div class="status-item-copy">
              <div class="status-item-header">
                <strong>${escapeHtml(g.label || g.item_id)}</strong>
                <span class="rarity-badge rarity-${escapeHtml(g.rarity || 'common')}">${escapeHtml(g.rarity || 'thường')}</span>
              </div>
              <small>${escapeHtml(g.item_id)} · Nguồn: ${g.source === 'quest' ? `Nhiệm vụ ${escapeHtml(g.source_ref || '')}` : g.source === 'manual' ? 'Admin' : escapeHtml(g.source || 'Hệ thống')}${g.reason ? ` · Lý do: ${escapeHtml(g.reason)}` : ''}</small>
            </div>
            <button class="btn-revoke" type="button" data-revoke-grant="${g.id}">Thu hồi nguồn này</button>
          </div>
        `).join('') : '<p class="admin-empty">Sinh viên chưa sở hữu khung nào.</p>';
      }

      // Gắn sự kiện thu hồi
      document.querySelectorAll('[data-revoke-grant]').forEach((button) => {
        button.addEventListener('click', async () => {
          const reason = window.prompt('Lý do thu hồi quyền:', 'Điều chỉnh quyền hiển thị từ Admin');
          if (reason === null) return;
          try {
            await BduApi.revokeAdminIdentityGrant(sessionToken, button.dataset.revokeGrant, reason);
            showAlert('Đã thu hồi quyền hiển thị thành công.');
            await Promise.all([checkStudentStatus(currentMssv), loadAudit()]);
          } catch (error) {
            showAlert(error.message || 'Không thể thu hồi quyền.', true);
          }
        });
      });

      // 3. Hiển thị trạng thái avatar hiện tại
      renderAvatarPreview(avatarRecord);

      // Hiển thị 2 section Bước 2 và Bước 3
      $('#student-status-panel')?.classList.remove('is-hidden');
      $('#student-actions-panel')?.classList.remove('is-hidden');

      showAlert(`Đã nạp đầy đủ thông tin của sinh viên ${cleanMssv}.`);
    } catch (error) {
      showAlert(error.message || 'Không thể tải thông tin sinh viên.', true);
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  const loadAvatarList = async () => {
    const list = $('#avatar-list');
    if (!list) return;
    try {
      const rows = await BduApi.getAdminAvatars(sessionToken, { limit: 100 });
      $('#avatar-count').textContent = String(rows.length);
      list.innerHTML = rows.length ? rows.map((row) => `
        <div class="avatar-list-row">
          <div class="avatar-list-thumb"><img src="${escapeHtml(row.override_url)}" alt=""></div>
          <div class="avatar-list-copy">
            <strong>${escapeHtml(row.mssv)} · ${escapeHtml(row.name || '')}</strong>
            <small>${escapeHtml(row.override_url || '')}</small>
          </div>
          <button type="button" data-avatar-select="${escapeHtml(row.mssv)}">Xem trạng thái</button>
        </div>
      `).join('') : '<p class="admin-empty">Chưa có ảnh đại diện tự upload.</p>';

      list.querySelectorAll('[data-avatar-select]').forEach((button) => {
        button.addEventListener('click', async () => {
          const mssv = button.dataset.avatarSelect;
          $('#target-mssv').value = mssv;
          await checkStudentStatus(mssv);
          window.scrollTo({ top: $('#student-status-panel')?.offsetTop - 80 || 0, behavior: 'smooth' });
        });
      });
    } catch (error) {
      list.innerHTML = `<p class="admin-empty">${escapeHtml(error.message || 'Không thể tải avatar.')}</p>`;
    }
  };

  const loadAudit = async () => {
    try {
      const rows = await BduApi.getAdminIdentityAudit(sessionToken, { limit: 100 });
      const body = $('#audit-body');
      if (!body) return;
      body.innerHTML = rows.length ? rows.map((row) => `
        <tr>
          <td>${escapeHtml(new Date(row.created_at).toLocaleString('vi-VN'))}</td>
          <td><strong>${escapeHtml(row.mssv)}</strong></td>
          <td>${escapeHtml(row.item_id)}</td>
          <td><span class="audit-action-tag audit-action-${escapeHtml(row.action)}">${escapeHtml(row.action)}</span></td>
          <td>${escapeHtml(row.actor_mssv || '—')}</td>
          <td>${escapeHtml(row.reason || '')}</td>
        </tr>
      `).join('') : '<tr><td colspan="6" class="admin-empty">Chưa có audit log nào.</td></tr>';
    } catch (error) {
      $('#audit-body').innerHTML = `<tr><td colspan="6" class="admin-empty">${escapeHtml(error.message || 'Không thể tải audit.')}</td></tr>`;
    }
  };

  // Thông báo cập nhật website qua Discord DM
  const BROADCAST_TEMPLATE = [
    '🎉 Website BDU Tự Học vừa có bản cập nhật mới!',
    '',
    '📘 Luyện ngữ pháp: 8 lộ trình (Ngữ pháp cơ bản, Grammar In Use, TOEIC cơ bản/500–700/700+, Destination B1/B2/C1&C2) — 246 bài học, hơn 10.400 câu hỏi kèm lý thuyết, đáp án và giải thích; có cả bài đọc hiểu TOEIC.',
    '🔁 Ôn tập từ vựng theo lịch: đánh dấu đã thuộc rồi ôn lại sau 1 ngày → 7 ngày → 30 ngày, kèm độ chính xác từng bộ từ.',
    '🎨 Giao diện mục Luyện từ vựng & Luyện ngữ pháp gọn gàng, dễ nhìn hơn.',
    '',
    'Mở mục "Luyện ngữ pháp" và "Luyện từ vựng" trên website nhé. Chúc bạn học tốt! 📚'
  ].join('\n');

  const updateBroadcastCharCount = () => {
    const area = $('#broadcast-text');
    if (area) $('#broadcast-char-count').textContent = String(area.value.length);
  };

  const renderBroadcastHistory = (recent) => {
    const box = $('#broadcast-history');
    if (!box) return;
    if (!recent.length) {
      box.innerHTML = '<p class="admin-empty">Chưa có đợt thông báo nào.</p>';
      return;
    }
    box.innerHTML = recent.map((row) => `
      <article class="broadcast-item">
        <div class="broadcast-item-head">
          <strong>${escapeHtml(new Date(row.created_at).toLocaleString('vi-VN'))}</strong>
          <span class="broadcast-item-stats">
            ${Number(row.recipients) || 0} người nhận · ${Number(row.sent) || 0} đã gửi${row.pending ? ` · ${Number(row.pending)} đang chờ` : ''}${row.failed ? ` · ${Number(row.failed)} lỗi` : ''}${row.actor ? ` · bởi ${escapeHtml(row.actor)}` : ''}
          </span>
        </div>
        <p class="broadcast-item-text">${escapeHtml(row.text)}</p>
        <small class="broadcast-item-key">${escapeHtml(row.occurrence_key)}</small>
      </article>
    `).join('');
  };

  const loadBroadcast = async () => {
    try {
      const data = await BduApi.getAdminBroadcast(sessionToken);
      $('#broadcast-recipients').textContent = `${Number(data?.recipients?.discord) || 0} sinh viên`;
      renderBroadcastHistory(Array.isArray(data?.recent) ? data.recent : []);
    } catch (error) {
      const box = $('#broadcast-history');
      if (box) {
        box.innerHTML = `<p class="admin-empty">${escapeHtml(error.message || 'Không thể tải thông tin thông báo.')}</p>`;
      }
    }
  };

  // Xác thực quyền quản trị của session hiện tại
  const verifyAndLoad = async () => {
    if (!sessionToken) {
      setAuthenticatedUi(false);
      $('#admin-identity').textContent = 'Chưa đăng nhập';
      return;
    }

    try {
      // Thử gọi API lấy danh mục quyền quản trị để kiểm tra token & role (kèm cả item đã tắt)
      items = await BduApi.getAdminIdentityItems(sessionToken, { includeInactive: true });
      setAuthenticatedUi(true);
      renderCatalog();
      await Promise.all([loadAudit(), loadAvatarList(), loadBroadcast(), syncInf0983ExamSettings()]);
      showAlert('Kết nối thành công với quyền quản trị viên.');
    } catch (error) {
      console.warn('Xác thực quyền quản trị thất bại:', error.message);
      // "Nếu không phải user được cấp quyền tự động log out"
      logout('Tài khoản của bạn không có quyền quản trị. Hệ thống đã tự động đăng xuất.', true);
    }
  };

  // 1. Submit Form Tra cứu sinh viên
  $('#student-search-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const mssv = $('#target-mssv')?.value?.trim();
    await checkStudentStatus(mssv);
  });

  // 2. Submit Form Cấp Danh Hiệu
  $('#grant-title-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentMssv) {
      showAlert('Vui lòng tra cứu MSSV sinh viên trước khi cấp danh hiệu.', true);
      return;
    }
    const itemId = $('#grant-title-item')?.value;
    const reason = $('#grant-title-reason')?.value?.trim() || '';
    if (!itemId) {
      showAlert('Vui lòng chọn danh hiệu cần cấp.', true);
      return;
    }

    try {
      await BduApi.createAdminIdentityGrant(sessionToken, {
        mssv: currentMssv,
        itemId,
        reason
      });
      showAlert(`Đã cấp danh hiệu thành công cho sinh viên ${currentMssv}.`);
      $('#grant-title-reason').value = '';
      await Promise.all([checkStudentStatus(currentMssv), loadAudit()]);
    } catch (error) {
      showAlert(error.message || 'Không thể cấp danh hiệu.', true);
    }
  });

  // 3. Submit Form Cấp Khung
  $('#grant-frame-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentMssv) {
      showAlert('Vui lòng tra cứu MSSV sinh viên trước khi cấp khung.', true);
      return;
    }
    const itemId = $('#grant-frame-item')?.value;
    const reason = $('#grant-frame-reason')?.value?.trim() || '';
    if (!itemId) {
      showAlert('Vui lòng chọn khung avatar cần cấp.', true);
      return;
    }

    try {
      await BduApi.createAdminIdentityGrant(sessionToken, {
        mssv: currentMssv,
        itemId,
        reason
      });
      showAlert(`Đã cấp khung avatar thành công cho sinh viên ${currentMssv}.`);
      $('#grant-frame-reason').value = '';
      await Promise.all([checkStudentStatus(currentMssv), loadAudit()]);
    } catch (error) {
      showAlert(error.message || 'Không thể cấp khung.', true);
    }
  });

  // 4. Gỡ ảnh đại diện (Dùng lại ảnh BDU)
  // Sinh viên tự tải ảnh đại diện ở trang Confession; admin-tool chỉ kiểm
  // duyệt và gỡ ảnh không phù hợp.
  $('#avatar-remove')?.addEventListener('click', async () => {
    if (!currentMssv) return;
    if (!window.confirm(`Gỡ ảnh đại diện của sinh viên ${currentMssv} và dùng lại ảnh từ cổng BDU?`)) return;

    try {
      const record = await BduApi.deleteAdminAvatar(sessionToken, currentMssv);
      renderAvatarPreview(record);
      showAlert(`Đã gỡ ảnh đại diện của sinh viên ${currentMssv} và chuyển về ảnh BDU.`);
      await Promise.all([loadAvatarList(), loadAudit()]);
    } catch (error) {
      showAlert(error.message || 'Không thể gỡ ảnh đại diện.', true);
    }
  });

  // 5. Đăng nhập Admin form
  $('#admin-login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#admin-login-submit');
    button.disabled = true;
    showAlert('Đang xác thực tài khoản quản trị…');

    try {
      const result = await BduApi.login(
        $('#admin-login-username').value.trim(),
        $('#admin-login-password').value
      );

      // Kiểm tra ngay xem tài khoản này có quyền quản trị không
      try {
        items = await BduApi.getAdminIdentityItems(result.token);
      } catch (roleErr) {
        // "Nếu không phải user được cấp quyền tự động log out"
        logout('Tài khoản này không có quyền quản trị. Đã tự động đăng xuất.', true);
        return;
      }

      sessionToken = result.token;
      const user = { name: result.name, mssv: result.mssv, email: result.email, roles: result.roles };
      const remember = $('#admin-login-remember').checked;
      const storage = remember ? localStorage : sessionStorage;
      const otherStorage = remember ? sessionStorage : localStorage;
      storage.setItem('bdu_token', result.token);
      storage.setItem('bdu_user', JSON.stringify(user));
      otherStorage.removeItem('bdu_token');
      otherStorage.removeItem('bdu_user');

      $('#admin-login-password').value = '';
      $('#admin-identity').textContent = `${result.name || 'Quản trị viên'} · ${result.mssv || ''}`;
      setAuthenticatedUi(true);
      renderCatalog();
      await Promise.all([loadAudit(), loadAvatarList(), loadBroadcast(), syncInf0983ExamSettings()]);
      showAlert('Đăng nhập thành công với quyền quản trị viên.');
    } catch (error) {
      showAlert(error.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại tài khoản và mật khẩu.', true);
      setAuthenticatedUi(false);
    } finally {
      button.disabled = false;
    }
  });

  // Nút hành động trên Header
  $('#admin-logout-btn')?.addEventListener('click', () => {
    if (window.confirm('Bạn có chắc chắn muốn đăng xuất khỏi trang Quản trị Admin?')) {
      logout('Đã đăng xuất tài khoản quản trị thành công.', false);
    }
  });

  $('#admin-refresh')?.addEventListener('click', async () => {
    await verifyAndLoad();
    if (currentMssv) {
      await checkStudentStatus(currentMssv);
    }
  });

  $('#avatar-refresh')?.addEventListener('click', loadAvatarList);
  $('#toggle-ranking-frames')?.addEventListener('change', renderCatalog);

  // Gửi thông báo cập nhật qua Discord DM
  $('#broadcast-text')?.addEventListener('input', updateBroadcastCharCount);
  $('#broadcast-refresh')?.addEventListener('click', loadBroadcast);

  $('#btn-broadcast-template')?.addEventListener('click', () => {
    const area = $('#broadcast-text');
    if (!area) return;
    area.value = BROADCAST_TEMPLATE;
    updateBroadcastCharCount();
    showAlert('Đã điền mẫu thông báo cập nhật. Kiểm tra nội dung rồi bấm "Gửi thông báo".');
  });

  $('#broadcast-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = $('#broadcast-text')?.value.trim() || '';
    if (!text) {
      showAlert('Nội dung thông báo không được để trống.', true);
      return;
    }
    const recipientsLabel = $('#broadcast-recipients')?.textContent || 'danh sách đã liên kết Discord';
    const preview = `${text.slice(0, 400)}${text.length > 400 ? '…' : ''}`;
    if (!window.confirm(`Gửi thông báo qua Discord DM cho ${recipientsLabel}?\n\n${preview}`)) return;

    const button = $('#btn-broadcast-submit');
    button.disabled = true;
    showAlert('Đang xếp hàng gửi thông báo…');
    try {
      const result = await BduApi.sendAdminBroadcast(sessionToken, text);
      showAlert(`Đã xếp hàng ${result.enqueued} tin nhắn (mã đợt: ${result.occurrence_key}). Bot sẽ gửi trong ~20 giây.`);
      await loadBroadcast();
    } catch (error) {
      showAlert(error.message || 'Không thể gửi thông báo.', true);
    } finally {
      button.disabled = false;
    }
  });

  const broadcastArea = $('#broadcast-text');
  if (broadcastArea && !broadcastArea.value) {
    broadcastArea.value = BROADCAST_TEMPLATE;
    updateBroadcastCharCount();
  }

  // 8. Quản lý Item Editor (Thêm mới, Chỉnh sửa, Đóng form)
  $('#btn-open-create-item')?.addEventListener('click', () => openItemEditor('create'));
  $('#btn-close-item-editor')?.addEventListener('click', closeItemEditor);
  $('#btn-cancel-item-editor')?.addEventListener('click', closeItemEditor);

  $('#item-editor-type')?.addEventListener('change', (e) => {
    const idInput = $('#item-editor-id');
    if ($('#item-editor-mode')?.value === 'create' && idInput) {
      const currentSuffix = idInput.value.replace(/^(frame|title|capability):/, '');
      idInput.value = `${e.target.value}:${currentSuffix || ''}`;
    }
  });

  $('#item-editor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = $('#item-editor-mode')?.value;
    const itemId = $('#item-editor-id')?.value.trim();
    const itemType = $('#item-editor-type')?.value;
    const label = $('#item-editor-label')?.value.trim();
    const rarity = $('#item-editor-rarity')?.value;
    const assetKey = $('#item-editor-asset')?.value.trim() || null;
    const displayPolicy = $('#item-editor-policy')?.value;
    const description = $('#item-editor-desc')?.value.trim();
    const manualGrantable = Boolean($('#item-editor-manual')?.checked);

    const btn = $('#btn-submit-item-editor');
    btn.disabled = true;
    showAlert('Đang lưu thông tin item…');

    try {
      if (mode === 'create') {
        await BduApi.createAdminIdentityItem(sessionToken, {
          id: itemId,
          itemType,
          label,
          rarity,
          assetKey,
          displayPolicy,
          description,
          metadata: { manual_grantable: manualGrantable }
        });
        showAlert(`Đã tạo thành công item "${label}" (${itemId}).`);
      } else {
        await BduApi.updateAdminIdentityItem(sessionToken, itemId, {
          label,
          rarity,
          assetKey,
          displayPolicy,
          description,
          metadata: { manual_grantable: manualGrantable }
        });
        showAlert(`Đã cập nhật thành công item "${label}".`);
      }
      closeItemEditor();
      await refreshCatalog();
      await loadAudit();
    } catch (err) {
      showAlert(err.message || 'Không thể lưu item.', true);
    } finally {
      btn.disabled = false;
    }
  });

  // Khởi động trang: kiểm tra quyền và tải dữ liệu
  verifyAndLoad();
})();
