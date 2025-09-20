import { listBlocks, addBlock, updateBlock, removeBlock } from './storage.js';

const blockListEl = document.getElementById('blockList');
const emptyTipEl = document.getElementById('emptyTip');
const addBtn = document.getElementById('addBtn');
const editorSection = document.getElementById('editorSection');
const editorTitle = document.getElementById('editorTitle');
const titleInput = document.getElementById('titleInput');
const contentInput = document.getElementById('contentInput');
const saveBlockBtn = document.getElementById('saveBlockBtn');
const cancelEditBtn = document.getElementById('cancelEditBtn');

let editingId = null;

function resetEditor() {
  editingId = null;
  titleInput.value = '';
  contentInput.value = '';
  editorTitle.textContent = '新增信息块';
}

function showEditor(show) {
  editorSection.classList.toggle('hidden', !show);
}

async function refreshList() {
  const blocks = await listBlocks();
  blockListEl.innerHTML = '';
  if (!blocks.length) {
    emptyTipEl.style.display = 'block';
  } else {
    emptyTipEl.style.display = 'none';
  }
  blocks.sort((a,b)=> b.updatedAt - a.updatedAt).forEach(b => {
    const li = document.createElement('li');
    li.className = 'block-item';
    li.dataset.id = b.id;
    li.innerHTML = `
      <div class="item-actions">
        <button data-act="edit">编辑</button>
        <button data-act="delete" class="danger">删除</button>
      </div>
      <h3>${escapeHtml(b.title)}</h3>
      <pre>${escapeHtml(b.content)}</pre>
    `;
    li.addEventListener('click', (e) => {
      const act = e.target.getAttribute('data-act');
      if (act === 'edit') {
        e.stopPropagation();
        startEdit(b);
        return;
      } else if (act === 'delete') {
        e.stopPropagation();
        if (confirm('确认删除该信息块?')) {
          removeBlock(b.id).then(refreshList);
        }
        return;
      }
      sendFillRequest(b.content);
    });
    blockListEl.appendChild(li);
  });
}

function escapeHtml(str='') {
  return str.replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[s]));
}

function startEdit(block) {
  editingId = block.id;
  titleInput.value = block.title;
  contentInput.value = block.content;
  editorTitle.textContent = '编辑信息块';
  showEditor(true);
}

addBtn.addEventListener('click', () => {
  resetEditor();
  showEditor(true);
  titleInput.focus();
});

cancelEditBtn.addEventListener('click', () => {
  showEditor(false);
});

saveBlockBtn.addEventListener('click', async () => {
  const title = titleInput.value.trim();
  const content = contentInput.value;
  if (!content) {
    alert('内容不能为空');
    return;
  }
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

async function sendFillRequest(content) {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'FILL_CONTENT_REQUEST', payload: { value: content } });
    if (!response?.ok) {
      alert(response?.error || '填充失败');
    }
  } catch (e) {
    alert('通信失败: ' + e.message);
  }
}

refreshList();
