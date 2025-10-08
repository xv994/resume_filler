import { listBlocks, addBlock, updateBlock, removeBlock, saveBlocks } from './storage.js';

const blockListEl = document.getElementById('blockList');
const emptyTipEl = document.getElementById('emptyTip');
const addBtn = document.getElementById('addBtn');
const editorSection = document.getElementById('editorSection');
const editorTitle = document.getElementById('editorTitle');
const titleInput = document.getElementById('titleInput');
const contentInput = document.getElementById('contentInput');
const saveBlockBtn = document.getElementById('saveBlockBtn');
const cancelEditBtn = document.getElementById('cancelEditBtn');
const searchInput = document.getElementById('searchInput');
const backBtn = document.getElementById('backBtn');
const exportBtn = document.getElementById('exportBtn');
const importBtn = document.getElementById('importBtn');
const importFileInput = document.getElementById('importFile');

let editingId = null;
let allBlocks = [];
let dragState = { draggingId: null };
let insertingAfterId = null; // 用于“在某一项后插入”行内新增状态

function resetEditor() {
  editingId = null;
  titleInput.value = '';
  contentInput.value = '';
  editorTitle.textContent = '新增信息块';
}
function showEditor(show) { editorSection.classList.toggle('hidden', !show); }
function escapeHtml(str='') { return str.replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[s])); }
function startEdit(block) {
  // 改为行内编辑：不再使用顶部 editorSection（保留其用于新增）
  editingId = block.id;
  insertingAfterId = null; // 互斥
  // 重新渲染列表，目标行会呈现编辑 UI
  renderFiltered();
  // 滚动到该项位置，增强可见性
  const targetLi = blockListEl.querySelector(`li[data-id="${block.id}"]`);
  if (targetLi) targetLi.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

async function refreshList() {
  allBlocks = await listBlocks();
  renderFiltered();
}

function renderFiltered() {
  const keyword = searchInput.value.trim().toLowerCase();
  const blocks = !keyword ? allBlocks : allBlocks.filter(b => (b.title + '\n' + b.content).toLowerCase().includes(keyword));
  blockListEl.innerHTML = '';
  if (!blocks.length) {
    emptyTipEl.style.display = 'block';
  } else {
    emptyTipEl.style.display = 'none';
  }
  blocks.sort((a,b)=> (a.order||0) - (b.order||0)).forEach(b => {
    const li = document.createElement('li');
    li.className = 'block-item';
    li.dataset.id = b.id;
    li.draggable = true;
    if (editingId === b.id) {
      li.innerHTML = `
        <div class="item-actions">
          <button data-act="save-inline" class="cv-btn cv-btn--primary cv-btn--sm" title="保存">保存</button>
          <button data-act="cancel-inline" class="cv-btn cv-btn--ghost cv-btn--sm" title="取消">取消</button>
        </div>
        <div class="cv-field">
          <span class="cv-label">标题</span>
          <input data-ref="title" value="${escapeHtml(b.title)}" placeholder="标题" class="cv-input" />
        </div>
        <div class="cv-field">
          <span class="cv-label">内容</span>
          <textarea data-ref="content" rows="6" class="cv-textarea">${escapeHtml(b.content)}</textarea>
        </div>
      `;
    } else {
      li.innerHTML = `
        <div class="item-actions">
          <button data-act="up" class="cv-btn cv-btn--ghost cv-btn--sm" title="上移">上移</button>
          <button data-act="down" class="cv-btn cv-btn--ghost cv-btn--sm" title="下移">下移</button>
          <button data-act="edit" class="cv-btn cv-btn--soft cv-btn--sm">编辑</button>
          <button data-act="copy" class="cv-btn cv-btn--ghost cv-btn--sm" title="复制该信息块内容到剪贴板">复制</button>
          <button data-act="insert-after" class="cv-btn cv-btn--ghost cv-btn--sm" title="在此后插入新信息块">下方新增</button>
          <button data-act="delete" class="cv-btn cv-btn--danger cv-btn--sm">删除</button>
        </div>
        <h3>${escapeHtml(b.title)}</h3>
        <pre>${escapeHtml(b.content)}</pre>
      `;
    }
    // Drag handlers
    li.addEventListener('dragstart', e => {
      dragState.draggingId = b.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', b.id);
      li.classList.add('dragging');
    });
    li.addEventListener('dragend', () => {
      dragState.draggingId = null;
      document.querySelectorAll('.drag-over').forEach(n=> n.classList.remove('drag-over'));
      document.querySelectorAll('.dragging').forEach(n=> n.classList.remove('dragging'));
    });
    li.addEventListener('dragover', e => {
      if (!dragState.draggingId || dragState.draggingId === b.id) return;
      e.preventDefault();
      document.querySelectorAll('.drag-over').forEach(n=> n.classList.remove('drag-over'));
      li.classList.add('drag-over');
    });
    li.addEventListener('drop', async e => {
      e.preventDefault();
      const fromId = dragState.draggingId;
      const toId = b.id;
      if (!fromId || fromId === toId) return;
      await reorderByDrag(fromId, toId);
    });
    li.addEventListener('click', (e) => {
      const act = e.target.getAttribute('data-act');
      if (!act) return;
      e.stopPropagation();
      if (act === 'edit') { startEdit(b); return; }
      if (act === 'copy') {
        const btn = e.target;
        copyToClipboard(b.content).then(() => {
          const prev = btn.textContent;
          btn.textContent = '已复制';
          btn.disabled = true;
          setTimeout(() => { btn.textContent = prev; btn.disabled = false; }, 1200);
        }).catch(err => {
          console.error('复制失败', err);
          alert('复制失败，请重试');
        });
        return;
      }
      if (act === 'delete') {
        if (confirm('确认删除该信息块?')) {
          removeBlock(b.id).then(async () => {
            // 重新获取最新列表后再归一 order，避免使用旧的 allBlocks 复写已删除结果
            allBlocks = await listBlocks();
            await ensureContiguousOrders();
            await refreshList();
          });
        }
        return;
      }
      if (act === 'up') { moveBlock(b.id, -1); return; }
      if (act === 'down') { moveBlock(b.id, 1); return; }
      if (act === 'cancel-inline') { editingId = null; renderFiltered(); return; }
      if (act === 'save-inline') {
        const titleEl = li.querySelector('input[data-ref="title"]');
        const contentEl = li.querySelector('textarea[data-ref="content"]');
        const newTitle = titleEl.value.trim();
        const newContent = contentEl.value;
        if (!newContent) { contentEl.focus(); return; }
        updateBlock(b.id, { title: newTitle, content: newContent }).then(()=> {
          editingId = null;
          refreshList();
        });
        return;
      }
      if (act === 'insert-after') {
        // 进入在该项后插入模式
        insertingAfterId = b.id;
        editingId = null; // 互斥
        renderFiltered();
        return;
      }
    });
    blockListEl.appendChild(li);
    if (editingId === b.id) {
      const contentEl = li.querySelector('textarea[data-ref="content"]');
      if (contentEl) contentEl.focus();
    }

    // 如果当前项是我们要在其后插入的位置，则渲染一个行内新增编辑块
    if (insertingAfterId === b.id) {
      const insertLi = document.createElement('li');
      insertLi.className = 'block-item inline-new';
      insertLi.innerHTML = `
  <div class="cv-inline-heading">在此后新增信息块</div>
        <div class="item-actions">
          <button data-act="save-insert-after" class="cv-btn cv-btn--primary cv-btn--sm" title="保存新增">保存</button>
          <button data-act="cancel-insert-after" class="cv-btn cv-btn--ghost cv-btn--sm" title="取消">取消</button>
        </div>
        <div class="cv-field">
          <span class="cv-label">标题 (可选)</span>
          <input data-ref="new-title" class="cv-input" placeholder="如：擅长技能概述" />
        </div>
        <div class="cv-field">
          <span class="cv-label">内容 (必填)</span>
          <textarea data-ref="new-content" rows="5" class="cv-textarea" placeholder="输入该信息块内容"></textarea>
        </div>
      `;
      blockListEl.appendChild(insertLi);
      const newContentEl = insertLi.querySelector('textarea[data-ref="new-content"]');
      if (newContentEl) newContentEl.focus();
    }
  });
}

async function addBlockAfter(targetId, { title, content }) {
  // 读取当前列表，计算order
  const list = allBlocks.slice().sort((a,b)=> (a.order||0)-(b.order||0));
  const idx = list.findIndex(b => b.id === targetId);
  if (idx === -1) {
    // fallback: 普通新增
    await addBlock({ title, content });
    return;
  }
  const targetOrder = list[idx].order || (idx + 1);
  // 将后续项 order +1
  for (let i = 0; i < list.length; i++) {
    if ((list[i].order||0) > targetOrder) {
      list[i].order = (list[i].order||0) + 1;
    }
  }
  // 插入新项：order = targetOrder + 1
  const id = crypto.randomUUID();
  const now = Date.now();
  const newBlock = { id, title: title?.trim() || '未命名', content: content || '', createdAt: now, updatedAt: now, order: targetOrder + 1 };
  list.push(newBlock);
  // 归一排序（避免重复 order）
  list.sort((a,b)=> (a.order||0)-(b.order||0)).forEach((b,i)=> { b.order = i + 1; });
  await saveBlocks(list);
  allBlocks = list;
}

async function moveBlock(id, delta) {
  // 基于 order 交换位置
  const list = allBlocks.slice().sort((a,b)=> (a.order||0)-(b.order||0));
  const idx = list.findIndex(b => b.id === id);
  if (idx === -1) return;
  const targetIdx = idx + delta;
  if (targetIdx < 0 || targetIdx >= list.length) return; // 边界
  // 交换 order
  const a = list[idx];
  const c = list[targetIdx];
  const temp = a.order; a.order = c.order; c.order = temp;
  // 写回原数组对象（保持引用一致）
  const map = new Map(list.map(b => [b.id, b.order]));
  allBlocks.forEach(b => { if (map.has(b.id)) b.order = map.get(b.id); });
  await saveBlocks(allBlocks);
  renderFiltered();
}

async function reorderByDrag(fromId, toId) {
  const list = allBlocks.slice().sort((a,b)=> (a.order||0)-(b.order||0));
  const fromIdx = list.findIndex(b => b.id === fromId);
  const toIdx = list.findIndex(b => b.id === toId);
  if (fromIdx === -1 || toIdx === -1) return;
  const [moved] = list.splice(fromIdx, 1);
  list.splice(toIdx, 0, moved);
  list.forEach((b,i)=> { b.order = i + 1; });
  const map = new Map(list.map(b => [b.id, b.order]));
  allBlocks.forEach(b => { if (map.has(b.id)) b.order = map.get(b.id); });
  await saveBlocks(allBlocks);
  renderFiltered();
}

async function ensureContiguousOrders() {
  // 始终从存储读取最新数据，避免并发/状态不同步导致删除后被旧数据回写
  let list = await listBlocks();
  list = list.slice().sort((a,b)=> (a.order||0)-(b.order||0));
  list.forEach((b,i)=> { b.order = i + 1; });
  await saveBlocks(list);
  allBlocks = list;
}

async function copyToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // 兼容性回退：使用隐藏 textarea + execCommand
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); }
  finally { document.body.removeChild(ta); }
}

addBtn.addEventListener('click', () => { resetEditor(); insertingAfterId = null; showEditor(true); titleInput.focus(); });
cancelEditBtn.addEventListener('click', () => { showEditor(false); });
searchInput.addEventListener('input', () => renderFiltered());
backBtn.addEventListener('click', () => { chrome.tabs.create({ url: 'chrome://extensions/' }); });

saveBlockBtn.addEventListener('click', async () => {
  const title = titleInput.value.trim();
  const content = contentInput.value;
  if (!content) { alert('内容不能为空'); return; }
  try {
    if (editingId) {
      await updateBlock(editingId, { title, content });
    } else {
      await addBlock({ title, content });
    }
    showEditor(false);
    await refreshList();
  } catch (e) {
    alert(e.message);
  }
});

refreshList();

// 处理行内“在后插入”保存/取消（因为插入区是新建的 li，与原有项分离，采用事件委托到 blockListEl）
blockListEl.addEventListener('click', async (e) => {
  const act = e.target.getAttribute('data-act');
  if (!act) return;
  if (act === 'cancel-insert-after') {
    insertingAfterId = null;
    renderFiltered();
    return;
  }
  if (act === 'save-insert-after') {
    const insertLi = e.target.closest('li.inline-new');
    if (!insertLi) return;
    const titleEl = insertLi.querySelector('input[data-ref="new-title"]');
    const contentEl = insertLi.querySelector('textarea[data-ref="new-content"]');
    const title = titleEl.value.trim();
    const content = contentEl.value;
    if (!content) { contentEl.focus(); return; }
    const targetId = insertingAfterId;
    await addBlockAfter(targetId, { title, content });
    insertingAfterId = null;
    await refreshList();
  }
});

// ===== 导出 =====
function exportBlocks() {
  const data = JSON.stringify(allBlocks, null, 2);
  const blob = new Blob([data], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  const ts = new Date();
  const pad = n => String(n).padStart(2, '0');
  const fileName = `cv_blocks_${ts.getFullYear()}${pad(ts.getMonth()+1)}${pad(ts.getDate())}_${pad(ts.getHours())}${pad(ts.getMinutes())}${pad(ts.getSeconds())}.json`;
  a.download = fileName;
  a.href = URL.createObjectURL(blob);
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

exportBtn?.addEventListener('click', () => {
  if (!allBlocks.length) { if (!confirm('当前没有信息块，仍要导出空文件?')) return; }
  exportBlocks();
});

// ===== 导入 =====
importBtn?.addEventListener('click', () => { importFileInput.click(); });

// ===== 自定义导入模式选择模态 =====
function chooseImportMode(existingCount, incomingCount) {
  // 若没有现有数据，直接返回 'replace'（等价于首次导入）
  if (!existingCount) return Promise.resolve('replace');
  return new Promise(resolve => {
    const mask = document.getElementById('importModeMask');
    const modal = document.getElementById('importModeModal');
    const summary = document.getElementById('importModeSummary');
    if (!mask || !modal || !summary) { return resolve(confirm('使用追加导入? 取消=替换') ? 'append' : 'replace'); }
    summary.textContent = `当前已有 ${existingCount} 条，文件可导入 ${incomingCount} 条有效信息块。`;
    mask.style.display = 'flex';
    // 焦点管理
    const appendBtn = modal.querySelector('[data-im-act="append"]');
    const replaceBtn = modal.querySelector('[data-im-act="replace"]');
    const cancelBtn = modal.querySelector('[data-im-act="cancel"]');
    (appendBtn||replaceBtn||cancelBtn)?.focus();

    const cleanup = (result) => {
      mask.style.display = 'none';
      resolve(result);
    };
    mask.addEventListener('click', (ev) => { if (ev.target === mask) cleanup(null); }, { once: true });
    modal.addEventListener('click', (ev) => {
      const act = ev.target.getAttribute('data-im-act');
      if (!act) return;
      if (act === 'append') return cleanup('append');
      if (act === 'replace') return cleanup('replace');
      if (act === 'cancel' || act === 'close') return cleanup(null);
    });
    const keyHandler = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); cleanup(null); } };
    document.addEventListener('keydown', keyHandler, { once: true });
  });
}
importFileInput?.addEventListener('change', handleImportFile);

async function handleImportFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 1024 * 1024 * 2) { // 2MB 限制
      alert('文件过大，最大允许 2MB');
      e.target.value = '';
      return;
    }
    const text = await file.text();
    let json;
    try { json = JSON.parse(text); } catch { throw new Error('JSON 解析失败'); }
    if (!Array.isArray(json)) throw new Error('文件格式错误：应为数组');
    // 基础清洗与校验
    const now = Date.now();
    const cleaned = json.map((item, idx) => {
      if (typeof item !== 'object' || !item) return null;
      let title = typeof item.title === 'string' ? item.title.trim() : '';
      let content = typeof item.content === 'string' ? item.content : '';
      if (!content) return null; // 必须有内容
      const createdAt = typeof item.createdAt === 'number' ? item.createdAt : now;
      const updatedAt = typeof item.updatedAt === 'number' ? item.updatedAt : createdAt;
      const id = typeof item.id === 'string' && item.id ? item.id : crypto.randomUUID();
      return { id, title: title || '未命名', content, createdAt, updatedAt };
    }).filter(Boolean);
    if (!cleaned.length) throw new Error('没有可导入的有效信息块');
    // 选择导入模式（自定义模态）
    const mode = await chooseImportMode(allBlocks.length, cleaned.length);
    if (!mode) { e.target.value=''; return; } // 用户取消
    // ========== 顺序(order) 处理策略 ========== 
    // 兼容老文件：老版本可能没有 order 字段；同时也可能出现非连续或重复 order。
    // 目标：
    // 1. 替换模式：完全重建连续 order，从 1 开始；保持文件中原先的相对出现顺序（给用户可预期性）。
    // 2. 追加模式：保留现有顺序（先对现有数据归一），新追加项接在末尾，保持用户“追加到后面”的直觉。
    // 3. 去重后若没有新增则直接返回。
    // 4. 最终持久化前再次做一次全量连续化，清除重复/空洞。

    let result;
    if (mode === 'append') {
      // 先对当前列表的 order 进行一次归一，避免存在空洞或缺失影响后续基准。
      let normalizedExisting = allBlocks.slice().sort((a,b)=> (a.order||0)-(b.order||0));
      normalizedExisting.forEach((b,i)=> { b.order = i + 1; });

      const existingKey = new Set(normalizedExisting.map(b => b.title + '\u0000' + b.content));
      const appended = cleaned.filter(b => !existingKey.has(b.title + '\u0000' + b.content));
      if (!appended.length) { alert('没有新的信息块需要追加'); e.target.value=''; return; }

      // 为新追加的项目分配顺序：从当前最大 order 之后开始。
      let startOrder = normalizedExisting.length;
      appended.forEach((b, idx) => {
        // 若导入文件自带一个合理数值 order（>0），此处仍忽略，统一重新编排，保证连续性与简单心智模型。
        b.order = startOrder + idx + 1;
      });
      result = normalizedExisting.concat(appended).slice(0, 2000);
    } else {
      // 替换：直接按文件出现顺序重排 order
      const sliced = cleaned.slice(0, 2000);
      sliced.forEach((b,i)=> { b.order = i + 1; });
      result = sliced;
    }

    // 最终再做一次连续归一（理论上已连续，这里是保险 & 防止极端情况）
    result = result.slice().sort((a,b)=> (a.order||0)-(b.order||0));
    result.forEach((b,i)=> { b.order = i + 1; });

    await saveBlocks(result);
    await refreshList();
    alert(`导入成功，当前共 ${result.length} 条信息块（顺序已整理）`);
  } catch (err) {
    alert('导入失败：' + err.message);
  } finally {
    e.target.value = '';
  }
}
