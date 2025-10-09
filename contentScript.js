// contentScript.js
// 负责：
// 1. 监听用户点击可填充元素，记录最后激活的输入元素
// 2. 接收填充请求并写入内容
// 3. 提供视觉高亮反馈

let lastActiveElement = null;
const HIGHLIGHT_CLASS = '__cv_resume_highlight_target';
const FLOAT_PANEL_ID = '__cv_resume_float_panel';
const FEATURE_FLAG_KEY = 'cv_resume_feature_enabled';
const PANEL_PINNED_KEY = 'cv_resume_panel_pinned';
const PANEL_POS_KEY = 'cv_resume_panel_pos'; // { x:number, y:number }
const PANEL_LAYOUT_KEY = 'cv_resume_panel_layout';
const PANEL_SCROLL_KEY = 'cv_resume_panel_scroll';
let featureEnabled = false;
let blocksCache = [];
let hideTimer = null;
let hideDelay = 800; // 从设置读取的延迟，用于鼠标离开面板后以及初次展示的自动关闭
let isPinned = false;
let pinHideMode = 'close-only'; // 'close-only' | 'never'
let savedPos = null; // {x,y} | null
let panelLayoutMode = 'single'; // 'single' | 'double'
let savedPanelScrollTop = 0;
let panelScrollLoaded = false;
let panelScrollSaveTimer = null;
const dragState = { active: false, startX: 0, startY: 0, panelStartLeft: 0, panelStartTop: 0 };
const resizeState = { active: false, startX: 0, startY: 0, startW: 0, startH: 0 };

function createFloatPanel() {
  let panel = document.getElementById(FLOAT_PANEL_ID);
  if (panel) {
    applyPanelLayoutClass(panel);
    return panel;
  }
  panel = document.createElement('div');
  panel.id = FLOAT_PANEL_ID;
  panel.style.position = 'fixed';
  panel.style.zIndex = '2147483647';
  // 默认尺寸，可通过右下角拖拽自由调整并持久化
  panel.style.width = '300px';
  panel.style.height = '240px';
  // 外层不滚动，内部内容区滚动，确保标题栏/底部固定
  panel.style.overflow = 'hidden';
  panel.style.background = '#ffffff';
  panel.style.border = '1px solid #e2e8f0';
  panel.style.borderRadius = '8px';
  panel.style.boxShadow = '0 6px 20px rgba(2, 6, 23, 0.20), 0 2px 6px rgba(2, 6, 23, 0.12)';
  panel.style.fontFamily = 'system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif';
  panel.style.fontSize = '12px';
  panel.style.padding = '6px 6px 8px';
  panel.style.display = 'none';
  panel.style.lineHeight = '1.35';
  panel.style.display = 'flex';
  panel.style.flexDirection = 'column';
  // 初始动效样式
  panel.style.opacity = '0';
  panel.style.transform = 'translateY(6px)';
  panel.style.transition = 'opacity .15s ease, transform .18s ease';
  injectPanelThemeStylesOnce();
  panel.innerHTML = `
    <div id="__cv_header" style="font-size:11px; color:#475569; margin-bottom:4px; display:flex; justify-content:space-between; align-items:center; gap:8px; cursor:move; user-select:none; padding-bottom:4px; border-bottom:1px solid #e2e8f0;">
      <span style="pointer-events:none; font-weight:600; color:#334155;">选择信息块填充</span>
      <div style="display:flex; gap:6px; align-items:center; cursor:default; user-select:auto;">
        <button id="__cv_pin_btn" style="padding:2px 8px; font-size:11px; cursor:pointer;">固定</button>
        <button id="__cv_toggle_add" style="padding:2px 8px; font-size:11px; cursor:pointer;">新增</button>
      </div>
    </div>
    <div id="__cv_body" style="flex:1; min-height:0; min-width:0; overflow:auto; padding-right:2px;">
      <div id="__cv_quick_add" style="display:none; border:1px solid #e2e8f0; border-radius:6px; padding:6px; background:#f8fafc; margin-bottom:6px;">
        <input id="__cv_add_title" placeholder="标题(可空)" style="width:100%; box-sizing:border-box; padding:4px 6px; font-size:12px; margin-bottom:4px; border:1px solid #cbd5e1; border-radius:4px;" />
        <textarea id="__cv_add_content" rows="3" placeholder="内容" style="width:100%; box-sizing:border-box; padding:4px 6px; font-size:12px; border:1px solid #cbd5e1; border-radius:4px; resize:vertical;"></textarea>
        <div style="display:flex; justify-content:space-between; margin-top:4px;">
          <span id="__cv_add_status" style="font-size:11px; color:#64748b; display:none;">已保存</span>
          <div style="text-align:right; display:flex; gap:4px;">
            <button id="__cv_add_cancel" style="padding:2px 6px; font-size:11px; cursor:pointer;">取消</button>
            <button id="__cv_add_save" style="padding:2px 8px; font-size:11px; cursor:pointer; background:#2563eb; color:#fff; border:1px solid #1d4ed8; border-radius:4px;">保存</button>
          </div>
        </div>
      </div>
      <div id="__cv_panel_list"></div>
    </div>
    <div id="__cv_footer" style="margin-top:6px; padding-top:6px; padding-right:18px; text-align:right; border-top:1px solid #e2e8f0; background:#fff;">
      <button id="__cv_close_btn" style="padding:4px 10px; font-size:12px; cursor:pointer;">关闭</button>
    </div>`;
  document.documentElement.appendChild(panel);
  const bodyEl = panel.querySelector('#__cv_body');
  if (bodyEl) {
    bodyEl.addEventListener('scroll', onPanelBodyScroll, { passive: true });
    applySavedPanelScroll();
  }
  const footerEl = panel.querySelector('#__cv_footer');
  if (footerEl) {
    footerEl.style.position = 'relative';
  }
  applyPanelLayoutClass(panel);
  // 统一按钮风格
  try {
    const pinBtn0 = panel.querySelector('#__cv_pin_btn');
    const addBtn0 = panel.querySelector('#__cv_toggle_add');
    const closeBtn0 = panel.querySelector('#__cv_close_btn');
    const saveBtn0 = panel.querySelector('#__cv_add_save');
    const cancelBtn0 = panel.querySelector('#__cv_add_cancel');
    [pinBtn0, addBtn0, closeBtn0].forEach(b => b && b.classList.add('__cv_btn','__cv_btn-ghost'));
    saveBtn0 && saveBtn0.classList.add('__cv_btn','__cv_btn-primary');
    cancelBtn0 && cancelBtn0.classList.add('__cv_btn','__cv_btn-ghost');
  } catch {}
  panel.addEventListener('mouseenter', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } });
  panel.addEventListener('mouseleave', () => { if (!isPinned) scheduleHidePanel(); });
  panel.querySelector('#__cv_close_btn').addEventListener('click', () => hidePanel());
  // 用户在面板内部点击（选择 / 编辑 / 保存）视为“活跃”，清除当前隐藏计时，延长停留
  panel.addEventListener('click', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } });
  // 打字或聚焦输入时也保持面板不隐藏，避免编辑过程中突然消失
  panel.addEventListener('focusin', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } }, true);
  panel.addEventListener('keydown', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } }, true);
  initQuickAdd(panel);

  // 绑定固定按钮与拖拽
  const pinBtn = panel.querySelector('#__cv_pin_btn');
  const header = panel.querySelector('#__cv_header');
  if (pinBtn) {
    pinBtn.addEventListener('click', async (e) => {
      isPinned = !isPinned;
      updatePinBtnText(pinBtn);
      await savePinnedState();
      if (isPinned) {
        // 固定后不再自动隐藏
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      } else {
        // 取消固定：恢复自动隐藏计时（轻延迟）
        scheduleHidePanel(false);
      }
    });
    // 初始化按钮文本
    updatePinBtnText(pinBtn);
  }
  if (header) {
    header.addEventListener('mousedown', (ev) => {
      // 点击到按钮不触发拖拽
      if (ev.target.closest('button')) return;
      const rect = panel.getBoundingClientRect();
      dragState.active = true;
      dragState.startX = ev.clientX;
      dragState.startY = ev.clientY;
      dragState.panelStartLeft = rect.left;
      dragState.panelStartTop = rect.top;
      ev.preventDefault();
      // 拖动期间不自动隐藏
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      const onMove = (e2) => {
        if (!dragState.active) return;
        const dx = e2.clientX - dragState.startX;
        const dy = e2.clientY - dragState.startY;
        setPanelPosition(dragState.panelStartLeft + dx, dragState.panelStartTop + dy, true);
      };
      const onUp = async () => {
        dragState.active = false;
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('mouseup', onUp, true);
        // 保存位置
        await savePanelPosFromStyle();
      };
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('mouseup', onUp, true);
    });
  }
  // 右下角拖拽调整尺寸（使用额外的 resize handle）
  const handle = document.createElement('div');
  handle.id = '__cv_resize_handle';
  handle.style.position = 'absolute';
  handle.style.right = '2px';
  handle.style.bottom = '2px';
  handle.style.width = '14px';
  handle.style.height = '14px';
  handle.style.cursor = 'nwse-resize';
  handle.style.background = 'linear-gradient(135deg, transparent 50%, #94a3b8 50%), linear-gradient(45deg, transparent 50%, #cbd5e1 50%)';
  handle.style.backgroundSize = '100% 100%';
  handle.style.opacity = '0.6';
  handle.title = '拖拽调整大小';
  panel.style.position = 'fixed';
  panel.style.resize = 'none';
  panel.style.boxSizing = 'border-box';
  if (footerEl) {
    handle.style.bottom = '2px';
    handle.style.right = '2px';
    footerEl.appendChild(handle);
  } else {
    panel.appendChild(handle);
  }

  handle.addEventListener('mousedown', (ev) => {
    ev.stopPropagation();
    const rect = panel.getBoundingClientRect();
    resizeState.active = true;
    resizeState.startX = ev.clientX;
    resizeState.startY = ev.clientY;
    resizeState.startW = rect.width;
    resizeState.startH = rect.height;
    document.addEventListener('mousemove', onResizeMove, true);
    document.addEventListener('mouseup', onResizeUp, true);
  });

  function onResizeMove(e2) {
    if (!resizeState.active) return;
    const dx = e2.clientX - resizeState.startX;
    const dy = e2.clientY - resizeState.startY;
  const minW = 120, maxW = Math.max(120, window.innerWidth - 8);
  const minH = 80,  maxH = Math.max(80, window.innerHeight - 8);
    const newW = Math.max(minW, Math.min(resizeState.startW + dx, maxW));
    const newH = Math.max(minH, Math.min(resizeState.startH + dy, maxH));
    panel.style.width = newW + 'px';
    panel.style.height = newH + 'px';
  }
  async function onResizeUp() {
    if (!resizeState.active) return;
    resizeState.active = false;
    document.removeEventListener('mousemove', onResizeMove, true);
    document.removeEventListener('mouseup', onResizeUp, true);
    await savePanelSizeFromStyle();
  }
  return panel;
}

// 计划隐藏面板
// immediateOk: 在 hideDelay === 0 时是否允许立即隐藏；初次显示时我们不希望立刻隐藏
function scheduleHidePanel(immediateOk = true) {
  if (hideTimer) clearTimeout(hideTimer);
  if (isPinned) {
    // 固定时：根据 pinHideMode 决定是否永不隐藏
    if (pinHideMode === 'never') return;
    // close-only: 仍允许按计时关闭，但频率很低；此处沿用原逻辑但通常不会触发，因固定状态下多数交互在面板内
    // 可选：直接 return 表示仅通过“关闭”按钮隐藏
    return; // 选择严格执行“仅通过关闭按钮隐藏”
  }
  if (hideDelay === 0) {
    if (immediateOk) hidePanel();
    return;
  }
  hideTimer = setTimeout(() => hidePanel(), hideDelay);
}
function loadHideDelay() {
  chrome.storage.local.get(['cv_resume_panel_hide_delay'], obj => {
    if (typeof obj['cv_resume_panel_hide_delay'] === 'number') {
      hideDelay = obj['cv_resume_panel_hide_delay'];
    }
  });
}

function hidePanel() {
  const panel = document.getElementById(FLOAT_PANEL_ID);
  if (!panel) return;
  if (panel.style.display === 'none') return;
  panel.style.opacity = '0';
  panel.style.transform = 'translateY(6px)';
  setTimeout(() => { if (panel) panel.style.display = 'none'; }, 180);
}

function showPanelAt(x, y) {
  const panel = createFloatPanel();
  // 若处于固定且存在保存位置，优先使用保存位置
  if (isPinned && savedPos && typeof savedPos.x === 'number' && typeof savedPos.y === 'number') {
    setPanelPosition(savedPos.x, savedPos.y, true);
  } else {
    setPanelPosition(x, y, true);
  }
  panel.style.display = 'flex';
  applyPanelLayoutClass(panel);
  // 进入动效
  requestAnimationFrame(() => {
    panel.style.opacity = '1';
    panel.style.transform = 'translateY(0)';
  });
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  // 修复：之前只有当鼠标先进入再离开面板才会触发自动关闭；
  // 现在在初次展示后就开始计时（不打断用户快速移动到面板的机会）。
  // 若用户进入面板，mouseenter 会清除计时。
  if (!isPinned) scheduleHidePanel(false); // 固定时不自动隐藏
}

async function loadBlocks() {
  return new Promise(resolve => {
    chrome.storage.local.get(['cv_resume_blocks'], obj => {
      resolve(obj['cv_resume_blocks'] || []);
    });
  });
}

async function refreshBlocksCache() {
  blocksCache = await loadBlocks();
}

function copyToClipboard(text) {
  if (navigator?.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve, reject) => {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (ok) resolve(); else reject(new Error('复制失败'));
    } catch (err) {
      reject(err);
    }
  });
}

function renderPanelList() {
  const panel = createFloatPanel();
  applyPanelLayoutClass(panel);
  const listContainer = panel.querySelector('#__cv_panel_list');
  if (!listContainer) return; // 仍未创建成功则放弃
  let html = '';
  // 显示全部信息块；排序规则：
  // 1. 若存在 order 字段 => 按 order 升序（与管理界面保持一致）
  // 2. 否则回退按 createdAt 升序；再无则按 updatedAt 降序
  const anyOrder = blocksCache.some(b => typeof b.order === 'number');
  let display = blocksCache.slice();
  if (anyOrder) {
    display.sort((a,b)=> (a.order||0) - (b.order||0));
  } else if (display.length && display.every(b => typeof b.createdAt === 'number')) {
    display.sort((a,b)=> a.createdAt - b.createdAt);
  } else {
    display.sort((a,b)=> (b.updatedAt||0) - (a.updatedAt||0));
  }
  if (!display.length) {
    html = '<div class="__cv_panel_empty">暂无信息块</div>';
  } else {
    html = display.map(b => {
      const safeTitle = escapeHtml(b.title || '未命名');
      const normalizedContent = (b.content || '').replace(/\s+/g, ' ').trim();
      const preview = normalizedContent.length > 100 ? normalizedContent.slice(0, 100) + '…' : normalizedContent;
      const safePreview = escapeHtml(preview || '（无内容）');
      return `
        <div data-id="${b.id}" class="__cv_panel_item">
          <button type="button" class="__cv_copy_btn" data-copy-id="${b.id}" title="复制内容" aria-label="复制内容">
            <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="__cv_copy_icon">
              <path d="M6.5 3.5h7a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
              <path d="M4.5 6.5h-1a1 1 0 0 0-1 1V16a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            </svg>
          </button>
          <div class="__cv_panel_text">
            <span class="__cv_item_title">${safeTitle}</span>
            <span class="__cv_item_content${normalizedContent ? '' : ' is-empty'}">${safePreview}</span>
          </div>
        </div>
      `;
    }).join('');
  }
  listContainer.innerHTML = html;
  listContainer.querySelectorAll('div[data-id]').forEach(div => {
    const copyBtn = div.querySelector('button.__cv_copy_btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const id = copyBtn.getAttribute('data-copy-id');
        const block = blocksCache.find(b => b.id === id);
        if (!block) return;
        if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
        copyBtn.classList.remove('is-copied', 'is-error');
        try {
          await copyToClipboard(block.content || '');
          copyBtn.classList.add('is-copied');
          setTimeout(() => copyBtn.classList.remove('is-copied'), 1200);
        } catch (err) {
          copyBtn.classList.add('is-error');
          setTimeout(() => copyBtn.classList.remove('is-error'), 1200);
        }
      });
    }
    div.addEventListener('click', () => {
      const id = div.getAttribute('data-id');
      const block = blocksCache.find(b => b.id === id);
      if (block) {
        sendFill(block.content);
        if (!isPinned) hidePanel();
      }
    });
  });
  applySavedPanelScroll();
}

function onPanelBodyScroll(ev) {
  if (!ev || !ev.target) return;
  updatePanelScrollState(ev.target.scrollTop || 0, true);
}

function updatePanelScrollState(value, persist = true) {
  const numeric = Number.isFinite(value) ? value : 0;
  const sanitized = Math.max(0, Math.round(numeric));
  if (sanitized === savedPanelScrollTop && (persist ? panelScrollLoaded : true)) {
    return;
  }
  savedPanelScrollTop = sanitized;
  if (!persist) {
    return;
  }
  panelScrollLoaded = true;
  if (panelScrollSaveTimer) {
    clearTimeout(panelScrollSaveTimer);
  }
  panelScrollSaveTimer = setTimeout(() => {
    panelScrollSaveTimer = null;
    try {
      chrome.storage.local.set({ [PANEL_SCROLL_KEY]: savedPanelScrollTop });
    } catch {}
  }, 160);
}

function applySavedPanelScroll() {
  if (!panelScrollLoaded) return;
  const panel = document.getElementById(FLOAT_PANEL_ID);
  if (!panel) return;
  const body = panel.querySelector('#__cv_body');
  if (!body) return;
  if (Math.abs((body.scrollTop || 0) - savedPanelScrollTop) <= 1) return;
  body.scrollTop = savedPanelScrollTop;
}

function loadPanelScrollPosition() {
  chrome.storage.local.get([PANEL_SCROLL_KEY], (obj) => {
    const raw = obj ? obj[PANEL_SCROLL_KEY] : 0;
    if (typeof raw === 'number' && raw >= 0) {
      savedPanelScrollTop = Math.round(raw);
    } else {
      savedPanelScrollTop = 0;
    }
    panelScrollLoaded = true;
    applySavedPanelScroll();
  });
}

// ====== Quick Add Block ======
function initQuickAdd(panelRoot) {
  const toggleBtn = panelRoot.querySelector('#__cv_toggle_add');
  const wrap = panelRoot.querySelector('#__cv_quick_add');
  const titleInput = panelRoot.querySelector('#__cv_add_title');
  const contentInput = panelRoot.querySelector('#__cv_add_content');
  const saveBtn = panelRoot.querySelector('#__cv_add_save');
  const cancelBtn = panelRoot.querySelector('#__cv_add_cancel');
  const statusEl = panelRoot.querySelector('#__cv_add_status');
  if (!toggleBtn) return;

  const showWrap = (show) => {
    wrap.style.display = show ? 'block' : 'none';
    if (show) {
      // 阻止自动隐藏：进入编辑区域也会触发 mouseenter 已清除 timer；这里再保险防止正在编辑被关闭
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      titleInput.value = '';
      contentInput.value = '';
      statusEl.style.display = 'none';
      setTimeout(()=> contentInput.focus(), 0);
    }
  };

  toggleBtn.addEventListener('click', () => {
    if (wrap.style.display === 'none') showWrap(true); else showWrap(false);
  });
  cancelBtn.addEventListener('click', () => showWrap(false));

  saveBtn.addEventListener('click', async () => {
    const rawContent = contentInput.value.trim();
    if (!rawContent) {
      contentInput.focus();
      contentInput.style.outline = '2px solid #dc2626';
      setTimeout(()=> contentInput.style.outline='', 900);
      return;
    }
    const rawTitle = titleInput.value.trim();
    try {
      const newBlock = await quickAddBlock({ title: rawTitle, content: rawContent });
      statusEl.textContent = '已保存';
      statusEl.style.display = 'inline';
      // 刷新列表
      await refreshBlocksCache();
      renderPanelList();
      // 高亮刚添加的（可选：暂时滚动到顶部）
      const body = panelRoot.querySelector('#__cv_body');
      if (body) {
        body.scrollTop = 0;
        updatePanelScrollState(0, true);
      }
      // 保留输入框便于继续添加；如果想自动关闭可 showWrap(false)
      contentInput.value = '';
      titleInput.value = '';
      contentInput.focus();
    } catch (e) {
      statusEl.textContent = '失败: ' + e.message;
      statusEl.style.display = 'inline';
    }
  });
}

async function quickAddBlock({ title, content }) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(['cv_resume_blocks'], obj => {
      const list = Array.isArray(obj['cv_resume_blocks']) ? obj['cv_resume_blocks'] : [];
      // 若尚未有 order 字段，先按 createdAt 升序补齐
      if (list.length && list.every(b => typeof b.order === 'undefined')) {
        list.slice().sort((a,b)=> (a.createdAt||0)-(b.createdAt||0)).forEach((b,i)=> { b.order = i + 1; });
      }
      const now = Date.now();
      const maxOrder = list.reduce((m,b)=> typeof b.order === 'number' && b.order > m ? b.order : m, 0);
      const block = {
        id: crypto.randomUUID(),
        title: title || '未命名',
        content: content || '',
        createdAt: now,
        updatedAt: now,
        order: maxOrder + 1
      };
      list.push(block);
      chrome.storage.local.set({ 'cv_resume_blocks': list }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(block);
        }
      });
    });
  });
}

function sendFill(value) {
  if (!lastActiveElement || !isFillable(lastActiveElement)) return;
  try {
    if (lastActiveElement.isContentEditable) {
      lastActiveElement.focus();
      lastActiveElement.innerText = value;
    } else {
      lastActiveElement.focus();
      lastActiveElement.value = value;
      lastActiveElement.dispatchEvent(new Event('input', { bubbles: true }));
      lastActiveElement.dispatchEvent(new Event('change', { bubbles: true }));
    }
    applyHighlight(lastActiveElement);
  } catch {}
}

function escapeHtml(str='') { return str.replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[s])); }

async function loadFeatureFlag() {
  return new Promise(resolve => {
    chrome.storage.local.get(['cv_resume_feature_enabled'], obj => resolve(!!obj['cv_resume_feature_enabled']));
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') {
    if (changes['cv_resume_feature_enabled']) {
      featureEnabled = !!changes['cv_resume_feature_enabled'].newValue;
      if (!featureEnabled) { hidePanel(); clearHighlight(); }
    }
    if (changes[PANEL_PINNED_KEY]) {
      isPinned = !!changes[PANEL_PINNED_KEY].newValue;
    }
    if (changes[PANEL_POS_KEY]) {
      const v = changes[PANEL_POS_KEY].newValue;
      savedPos = (v && typeof v.x === 'number' && typeof v.y === 'number') ? v : null;
    }
    if (changes['cv_resume_blocks']) {
      refreshBlocksCache().then(renderPanelList);
    }
    if (changes['__cv_resume_panel_size']) {
      const panel = document.getElementById(FLOAT_PANEL_ID) || createFloatPanel();
      const size = changes['__cv_resume_panel_size'].newValue;
      if (size && typeof size.w === 'number' && typeof size.h === 'number') {
        const w = Math.max(120, Math.min(size.w, Math.max(120, window.innerWidth - 8)));
        const h = Math.max(80, Math.min(size.h, Math.max(80, window.innerHeight - 8)));
        panel.style.width = w + 'px';
        panel.style.height = h + 'px';
      } else {
        // 恢复默认尺寸
        panel.style.width = '300px';
        panel.style.height = '240px';
      }
    }
    if (changes['cv_resume_panel_hide_delay']) {
      loadHideDelay();
    }
    if (changes['cv_resume_pin_hide_mode']) {
      const v = changes['cv_resume_pin_hide_mode'].newValue;
      if (v === 'never' || v === 'close-only') pinHideMode = v;
    }
    if (changes[PANEL_LAYOUT_KEY]) {
      const v = changes[PANEL_LAYOUT_KEY].newValue;
      panelLayoutMode = (v === 'double' || v === 'single') ? v : 'single';
      applyPanelLayoutClass(document.getElementById(FLOAT_PANEL_ID));
      renderPanelList();
    }
    if (changes[PANEL_SCROLL_KEY]) {
      const v = changes[PANEL_SCROLL_KEY].newValue;
      if (typeof v === 'number' && v >= 0) {
        savedPanelScrollTop = Math.round(v);
        panelScrollLoaded = true;
        if (!panelScrollSaveTimer) {
          applySavedPanelScroll();
        }
      }
    }
  }
});

function isFillable(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toLowerCase();
  if (['textarea', 'input'].includes(tag)) {
    const type = el.getAttribute('type');
    if (!type || ['text', 'email', 'tel', 'url', 'search', 'number'].includes(type)) {
      return true;
    }
  }
  return false;
}

function clearHighlight() {
  document.querySelectorAll('.' + HIGHLIGHT_CLASS).forEach(n => n.classList.remove(HIGHLIGHT_CLASS));
}

function applyHighlight(el) {
  clearHighlight();
  if (!el) return;
  el.classList.add(HIGHLIGHT_CLASS);
}

function injectHighlightStyleOnce() {
  if (document.getElementById('__cv_resume_highlight_style')) return;
  const style = document.createElement('style');
  style.id = '__cv_resume_highlight_style';
  style.textContent = `.${HIGHLIGHT_CLASS}{outline:2px solid #ff9800 !important; outline-offset:2px; transition:outline .2s;}`;
  document.documentElement.appendChild(style);
}

function injectPanelThemeStylesOnce() {
  if (document.getElementById('__cv_resume_panel_theme')) return;
  const css = `
  /* Scoped to the floating panel */
  #${FLOAT_PANEL_ID} {
    -webkit-font-smoothing: antialiased;
    backdrop-filter: saturate(140%) contrast(98%);
  }
  #${FLOAT_PANEL_ID} .__cv_btn {
    appearance: none;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #334155;
    border-radius: 6px;
    line-height: 1.6;
    transition: background .15s ease, border-color .15s ease, box-shadow .15s ease, color .15s ease, transform .04s ease;
  }
  #${FLOAT_PANEL_ID} .__cv_btn:hover {
    background: #f8fafc;
    border-color: #94a3b8;
  }
  #${FLOAT_PANEL_ID} .__cv_btn:active { transform: translateY(1px); }
  #${FLOAT_PANEL_ID} .__cv_btn-ghost { background: #fff; }
  #${FLOAT_PANEL_ID} .__cv_btn-primary {
    background: #2563eb;
    border-color: #1d4ed8;
    color: #fff;
  }
  #${FLOAT_PANEL_ID} .__cv_btn-primary:hover { background:#1d4ed8; border-color:#1e40af; }
  #${FLOAT_PANEL_ID} #__cv_pin_btn.is-active {
    background: #0ea5e9;
    border-color: #0284c7;
    color: #fff;
  }
  #${FLOAT_PANEL_ID} input, #${FLOAT_PANEL_ID} textarea {
    outline: none;
    box-shadow: 0 0 0 0 rgba(37,99,235,0);
    transition: box-shadow .15s ease, border-color .15s ease;
  }
  #${FLOAT_PANEL_ID} input:focus, #${FLOAT_PANEL_ID} textarea:focus {
    border-color: #60a5fa !important;
    box-shadow: 0 0 0 3px rgba(59,130,246,0.15);
  }
  #${FLOAT_PANEL_ID} #__cv_panel_list > div[data-id] {
    border: 1px solid transparent;
    background: #f8fafc;
  }
  #${FLOAT_PANEL_ID} .__cv_panel_empty {
    padding: 6px 4px;
    color: #94a3b8;
  }
  #${FLOAT_PANEL_ID} .__cv_panel_item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    cursor: pointer;
    border: 1px solid transparent;
    background: #f8fafc;
    transition: background .15s ease, border-color .15s ease, box-shadow .15s ease;
  }
  #${FLOAT_PANEL_ID} .__cv_panel_item:hover {
    background: #eef2ff !important;
    border-color: #c7d2fe !important;
  }
  #${FLOAT_PANEL_ID} .__cv_panel_item + .__cv_panel_item { margin-top: 4px; }
  #${FLOAT_PANEL_ID} .__cv_panel_text {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    align-items: center;
    column-gap: 6px;
  }
  #${FLOAT_PANEL_ID} .__cv_item_title {
    font-weight: 600;
    color: #1f2937;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  #${FLOAT_PANEL_ID} .__cv_item_content {
    font-size: 11px;
    color: #64748b;
    line-height: 1.4;
    display: inline-flex;
    align-items: center;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  #${FLOAT_PANEL_ID} .__cv_item_content::before {
    content: '·';
    margin: 0 4px;
    color: #cbd5e1;
    font-weight: 600;
    flex: 0 0 auto;
  }
  #${FLOAT_PANEL_ID} .__cv_item_content.is-empty {
    color: #9ca3af;
  }
  #${FLOAT_PANEL_ID} .__cv_item_content.is-empty::before {
    content: '';
    margin: 0;
  }
  #${FLOAT_PANEL_ID}.__cv_layout-double .__cv_panel_item {
    align-items: flex-start;
  }
  #${FLOAT_PANEL_ID}.__cv_layout-double .__cv_panel_text {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
  }
  #${FLOAT_PANEL_ID}.__cv_layout-double .__cv_item_title {
    white-space: normal;
  }
  #${FLOAT_PANEL_ID}.__cv_layout-double .__cv_item_content {
    display: block;
    white-space: normal;
    text-overflow: unset;
    line-height: 1.45;
  }
  #${FLOAT_PANEL_ID}.__cv_layout-double .__cv_item_content::before {
    content: '';
    margin: 0;
  }
  #${FLOAT_PANEL_ID} .__cv_copy_btn {
    border: none;
    background: transparent;
    color: #64748b;
    padding: 4px;
    border-radius: 6px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background .15s ease, color .15s ease, transform .04s ease;
    flex: 0 0 auto;
  }
  #${FLOAT_PANEL_ID} .__cv_copy_btn:hover {
    background: rgba(99,102,241,0.12);
    color: #4338ca;
  }
  #${FLOAT_PANEL_ID} .__cv_copy_btn:active { transform: translateY(1px); }
  #${FLOAT_PANEL_ID} .__cv_copy_btn.is-copied {
    color: #0f766e;
    background: rgba(16,185,129,0.12);
  }
  #${FLOAT_PANEL_ID} .__cv_copy_btn.is-error {
    color: #dc2626;
    background: rgba(220,38,38,0.12);
  }
  #${FLOAT_PANEL_ID} .__cv_copy_icon {
    width: 16px;
    height: 16px;
    pointer-events: none;
  }
  /* scrollbar */
  #${FLOAT_PANEL_ID} #__cv_body { scrollbar-width: thin; scrollbar-color: #94a3b8 #e2e8f0; }
  #${FLOAT_PANEL_ID} #__cv_body::-webkit-scrollbar { width: 10px; height: 10px; }
  #${FLOAT_PANEL_ID} #__cv_body::-webkit-scrollbar-track { background: #f1f5f9; border-radius: 8px; }
  #${FLOAT_PANEL_ID} #__cv_body::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 8px; border: 2px solid #f1f5f9; }
  #${FLOAT_PANEL_ID} #__cv_body::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
  `;
  const style = document.createElement('style');
  style.id = '__cv_resume_panel_theme';
  style.textContent = css;
  document.documentElement.appendChild(style);
}

window.addEventListener('click', async (e) => {
  const target = e.target;
  const panel = document.getElementById(FLOAT_PANEL_ID);
  // 如果点击发生在浮动面板内部（包括快速新增输入框），不触发重新定位/显示逻辑
  if (panel && panel.contains(target)) {
    return; // 直接忽略，保持当前面板位置
  }
  if (isFillable(target)) {
    if (featureEnabled) {
      lastActiveElement = target;
      applyHighlight(target);
      // 先创建面板再加载数据，避免第一次没有容器
      createFloatPanel();
      await refreshBlocksCache();
      renderPanelList();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      let x = e.clientX + 12;
      let y = e.clientY + 12;
      const panel2 = createFloatPanel();
  panel2.style.display = 'flex';
      // 预设尺寸后再调整避免溢出
      const panelWidth = panel2.offsetWidth || 240;
      const panelHeight = panel2.offsetHeight || 200;
      if (x + panelWidth > viewportWidth - 8) x = viewportWidth - panelWidth - 8;
      if (y + panelHeight > viewportHeight - 8) y = viewportHeight - panelHeight - 8;
      if (isPinned) {
        // 固定状态下，保持原位置显示；若之前从未移动过，则用计算位置并保存
        if (!savedPos) {
          setPanelPosition(x, y, true);
          await savePanelPosFromStyle();
        }
        showPanelAt(x, y); // 内部会优先使用 savedPos
      } else {
        showPanelAt(x, y);
      }
    } else {
      // 功能关闭时不记录 lastActiveElement 不高亮
      return;
    }
  } else {
    // 非可填充：如果点击不在面板内部则延迟隐藏
    if (panel && !panel.contains(target) && !isPinned) {
      scheduleHidePanel();
    }
  }
}, true);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'FILL_CONTENT_REQUEST') {
    injectHighlightStyleOnce();
    if (!lastActiveElement || !isFillable(lastActiveElement)) {
      sendResponse({ ok: false, error: '未选择输入框，请先点击页面上的一个输入区域。' });
      return;
    }
    try {
      const value = msg.payload?.value ?? '';
      if (lastActiveElement.isContentEditable) {
        lastActiveElement.focus();
        // 覆盖或插入：简单策略直接替换全部
        lastActiveElement.innerText = value;
      } else if (lastActiveElement.tagName.toLowerCase() === 'textarea') {
        lastActiveElement.focus();
        lastActiveElement.value = value;
        lastActiveElement.dispatchEvent(new Event('input', { bubbles: true }));
        lastActiveElement.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (lastActiveElement.tagName.toLowerCase() === 'input') {
        lastActiveElement.focus();
        lastActiveElement.value = value;
        lastActiveElement.dispatchEvent(new Event('input', { bubbles: true }));
        lastActiveElement.dispatchEvent(new Event('change', { bubbles: true }));
      }
      applyHighlight(lastActiveElement);
      sendResponse({ ok: true });
    } catch (e) {
      sendResponse({ ok: false, error: e.message });
    }
    return true; // 异步
  }
});

injectHighlightStyleOnce();

// 初始化特性开关和块缓存
loadFeatureFlag().then(v => { featureEnabled = v; });
refreshBlocksCache();
loadHideDelay();
loadPinnedState();
loadSavedPos();
loadPinHideMode();
loadPanelLayoutMode();
loadPanelScrollPosition();

function updatePinBtnText(btn) {
  btn.textContent = isPinned ? '取消固定' : '固定';
  if (isPinned) {
    btn.classList.add('is-active');
  } else {
    btn.classList.remove('is-active');
  }
}

function applyPanelLayoutClass(panel) {
  if (!panel) return;
  panel.classList.remove('__cv_layout-single', '__cv_layout-double');
  panel.classList.add(panelLayoutMode === 'double' ? '__cv_layout-double' : '__cv_layout-single');
}

function setPanelPosition(x, y, clamp = true) {
  const panel = createFloatPanel();
  let nx = x, ny = y;
  if (clamp) {
    const pw = panel.offsetWidth || 240;
    const ph = panel.offsetHeight || 200;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    nx = Math.max(8, Math.min(nx, vw - pw - 8));
    ny = Math.max(8, Math.min(ny, vh - ph - 8));
  }
  panel.style.left = nx + 'px';
  panel.style.top = ny + 'px';
}

async function savePinnedState() {
  try {
    await chrome.storage.local.set({ [PANEL_PINNED_KEY]: isPinned });
  } catch {}
}

function loadPinnedState() {
  chrome.storage.local.get([PANEL_PINNED_KEY], (obj) => {
    isPinned = !!obj[PANEL_PINNED_KEY];
    const panel = document.getElementById(FLOAT_PANEL_ID);
    if (panel) {
      const pinBtn = panel.querySelector('#__cv_pin_btn');
      if (pinBtn) updatePinBtnText(pinBtn);
    }
  });
}

async function savePanelPosFromStyle() {
  const panel = document.getElementById(FLOAT_PANEL_ID);
  if (!panel) return;
  const left = parseFloat(panel.style.left || '0');
  const top = parseFloat(panel.style.top || '0');
  savedPos = { x: left, y: top };
  try { await chrome.storage.local.set({ [PANEL_POS_KEY]: savedPos }); } catch {}
}

function loadSavedPos() {
  chrome.storage.local.get([PANEL_POS_KEY], (obj) => {
    const v = obj[PANEL_POS_KEY];
    savedPos = (v && typeof v.x === 'number' && typeof v.y === 'number') ? v : null;
  });
}

async function savePanelSizeFromStyle() {
  const panel = document.getElementById(FLOAT_PANEL_ID);
  if (!panel) return;
  const w = parseFloat(panel.style.width || '0');
  const h = parseFloat(panel.style.height || '0');
  try { await chrome.storage.local.set({ '__cv_resume_panel_size': { w, h } }); } catch {}
}

function loadPinHideMode() {
  chrome.storage.local.get(['cv_resume_pin_hide_mode', '__cv_resume_panel_size'], (obj) => {
    const v = obj['cv_resume_pin_hide_mode'];
    if (v === 'never' || v === 'close-only') pinHideMode = v; else pinHideMode = 'never';
    const size = obj['__cv_resume_panel_size'];
    const panel = document.getElementById(FLOAT_PANEL_ID) || createFloatPanel();
    if (size && typeof size.w === 'number' && typeof size.h === 'number') {
      const w = Math.max(120, Math.min(size.w, Math.max(120, window.innerWidth - 8)));
      const h = Math.max(80, Math.min(size.h, Math.max(80, window.innerHeight - 8)));
      panel.style.width = w + 'px';
      panel.style.height = h + 'px';
    }
  });
}

function loadPanelLayoutMode() {
  chrome.storage.local.get([PANEL_LAYOUT_KEY], (obj) => {
    const v = obj[PANEL_LAYOUT_KEY];
    panelLayoutMode = (v === 'double' || v === 'single') ? v : 'single';
    applyPanelLayoutClass(document.getElementById(FLOAT_PANEL_ID));
    renderPanelList();
  });
}
