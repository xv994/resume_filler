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
let hideDelay = 800;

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
  panel.innerHTML = '<div style="font-size:11px; color:#64748b; margin-bottom:4px;">选择信息块填充</div>'
    +'<div id="__cv_panel_list"></div>'
    +'<div style="margin-top:4px; text-align:right;">'
    +'<button id="__cv_close_btn" style="padding:2px 6px; font-size:11px; cursor:pointer;">关闭</button>'
    +'</div>';
  document.documentElement.appendChild(panel);
  panel.addEventListener('mouseenter', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; } });
  panel.addEventListener('mouseleave', scheduleHidePanel);
  panel.querySelector('#__cv_close_btn').addEventListener('click', () => hidePanel());
  return panel;
}

function scheduleHidePanel() {
  if (hideTimer) clearTimeout(hideTimer);
  if (hideDelay === 0) { hidePanel(); return; }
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
  // 显示全部信息块（按最近更新时间降序），已去除原先的 40 条限制
  const display = blocksCache.slice().sort((a,b)=> b.updatedAt - a.updatedAt);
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
      if (!featureEnabled) hidePanel();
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
  if (isFillable(target)) {
    lastActiveElement = target;
    applyHighlight(target);
    if (featureEnabled) {
      // 先创建面板再加载数据，避免第一次没有容器
      createFloatPanel();
      await refreshBlocksCache();
      renderPanelList();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      let x = e.clientX + 12;
      let y = e.clientY + 12;
      const panel = createFloatPanel();
      panel.style.display = 'block';
      // 预设尺寸后再调整避免溢出
      const panelWidth = panel.offsetWidth || 240;
      const panelHeight = panel.offsetHeight || 200;
      if (x + panelWidth > viewportWidth - 8) x = viewportWidth - panelWidth - 8;
      if (y + panelHeight > viewportHeight - 8) y = viewportHeight - panelHeight - 8;
      showPanelAt(x, y);
    }
  } else {
    // 非可填充：如果点击不在面板内部则延迟隐藏
    const panel = document.getElementById(FLOAT_PANEL_ID);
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
