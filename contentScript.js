// contentScript.js
// 负责：
// 1. 监听用户点击可填充元素，记录最后激活的输入元素
// 2. 接收填充请求并写入内容
// 3. 提供视觉高亮反馈

let lastActiveElement = null;
const HIGHLIGHT_CLASS = '__cv_resume_highlight_target';
const FLOAT_PANEL_ID = '__cv_resume_float_panel';
const FEATURE_FLAG_KEY = 'cv_resume_feature_enabled';
let featureEnabled = false;
let blocksCache = [];
let hideTimer = null;
let hideDelay = 800; // 从设置读取的延迟，用于鼠标离开面板后以及初次展示的自动关闭

function createFloatPanel() {
  let panel = document.getElementById(FLOAT_PANEL_ID);
  if (panel) return panel;
  panel = document.createElement('div');
  panel.id = FLOAT_PANEL_ID;
  panel.style.position = 'fixed';
  panel.style.zIndex = '2147483647';
  panel.style.minWidth = '220px';
  panel.style.maxWidth = '360px';
  panel.style.maxHeight = '300px';
  panel.style.overflow = 'auto';
  panel.style.background = '#ffffff';
  panel.style.border = '1px solid #e2e8f0';
  panel.style.borderRadius = '8px';
  panel.style.boxShadow = '0 4px 16px rgba(0,0,0,.18)';
  panel.style.fontFamily = 'system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif';
  panel.style.fontSize = '12px';
  panel.style.padding = '6px 6px 8px';
  panel.style.display = 'none';
  panel.style.lineHeight = '1.35';
  panel.innerHTML = `
    <div style="font-size:11px; color:#64748b; margin-bottom:4px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
      <span>选择信息块填充</span>
      <button id="__cv_toggle_add" style="padding:2px 6px; font-size:11px; cursor:pointer;">新增</button>
    </div>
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
    <div style="margin-top:4px; text-align:right;">
      <button id="__cv_close_btn" style="padding:2px 6px; font-size:11px; cursor:pointer;">关闭</button>
    </div>`;
  document.documentElement.appendChild(panel);
  panel.addEventListener('mouseenter', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } });
  panel.addEventListener('mouseleave', scheduleHidePanel);
  panel.querySelector('#__cv_close_btn').addEventListener('click', () => hidePanel());
  // 用户在面板内部点击（选择 / 编辑 / 保存）视为“活跃”，清除当前隐藏计时，延长停留
  panel.addEventListener('click', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } });
  // 打字或聚焦输入时也保持面板不隐藏，避免编辑过程中突然消失
  panel.addEventListener('focusin', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } }, true);
  panel.addEventListener('keydown', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } }, true);
  initQuickAdd(panel);
  return panel;
}

// 计划隐藏面板
// immediateOk: 在 hideDelay === 0 时是否允许立即隐藏；初次显示时我们不希望立刻隐藏
function scheduleHidePanel(immediateOk = true) {
  if (hideTimer) clearTimeout(hideTimer);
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
  if (panel) panel.style.display = 'none';
}

function showPanelAt(x, y) {
  const panel = createFloatPanel();
  panel.style.left = x + 'px';
  panel.style.top = y + 'px';
  panel.style.display = 'block';
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  // 修复：之前只有当鼠标先进入再离开面板才会触发自动关闭；
  // 现在在初次展示后就开始计时（不打断用户快速移动到面板的机会）。
  // 若用户进入面板，mouseenter 会清除计时。
  scheduleHidePanel(false); // false => hideDelay=0 时不立刻关闭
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

function renderPanelList() {
  // 确保面板已存在
  if (!document.getElementById(FLOAT_PANEL_ID)) {
    createFloatPanel();
  }
  const listContainer = document.getElementById('__cv_panel_list');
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
    html = '<div style="padding:4px 2px; color:#94a3b8;">暂无信息块</div>';
  } else {
    html = display.map(b => `<div data-id="${b.id}" style="padding:4px 6px; border-radius:4px; cursor:pointer; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; border:1px solid transparent; margin-bottom:4px; background:#f8fafc;">${escapeHtml(b.title)}</div>`).join('');
  }
  listContainer.innerHTML = html;
  listContainer.querySelectorAll('div[data-id]').forEach(div => {
    div.addEventListener('mouseenter', () => { div.style.background = '#eef2ff'; div.style.borderColor = '#c7d2fe'; });
    div.addEventListener('mouseleave', () => { div.style.background = '#f8fafc'; div.style.borderColor = 'transparent'; });
    div.addEventListener('click', () => {
      const id = div.getAttribute('data-id');
      const block = blocksCache.find(b => b.id === id);
      if (block) {
        sendFill(block.content);
        hidePanel();
      }
    });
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
      const list = panelRoot.querySelector('#__cv_panel_list');
      if (list) list.scrollTop = 0;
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
    if (changes['cv_resume_blocks']) {
      refreshBlocksCache().then(renderPanelList);
    }
    if (changes['cv_resume_panel_hide_delay']) {
      loadHideDelay();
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
      panel2.style.display = 'block';
      // 预设尺寸后再调整避免溢出
      const panelWidth = panel2.offsetWidth || 240;
      const panelHeight = panel2.offsetHeight || 200;
      if (x + panelWidth > viewportWidth - 8) x = viewportWidth - panelWidth - 8;
      if (y + panelHeight > viewportHeight - 8) y = viewportHeight - panelHeight - 8;
      showPanelAt(x, y);
    } else {
      // 功能关闭时不记录 lastActiveElement 不高亮
      return;
    }
  } else {
    // 非可填充：如果点击不在面板内部则延迟隐藏
    if (panel && !panel.contains(target)) {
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
