// storage.js - 封装对 chrome.storage.local 的 CRUD
// 数据结构：blocks: Array<{id:string, title:string, content:string, createdAt:number, updatedAt:number, order?:number}>
import { STORAGE_KEYS } from './constants.js';
const STORAGE_KEY = STORAGE_KEYS.BLOCKS;

export async function listBlocks() {
  const obj = await chrome.storage.local.get([STORAGE_KEY]);
  let blocks = obj[STORAGE_KEY] || [];
  // 兼容：为旧数据补充 order（保持现有顺序，按 createdAt 升序赋值）
  if (blocks.length && blocks.every(b => typeof b.order === 'undefined')) {
    // 基于 createdAt 排序再赋值，避免不同加载顺序导致混乱
    const sorted = blocks.slice().sort((a,b)=> a.createdAt - b.createdAt);
    sorted.forEach((b, idx) => { b.order = idx + 1; });
    // 写回（异步不阻塞调用方逻辑）
    chrome.storage.local.set({ [STORAGE_KEY]: sorted });
    blocks = sorted;
  }
  return blocks;
}

export async function saveBlocks(blocks) {
  await chrome.storage.local.set({ [STORAGE_KEY]: blocks });
}

export async function addBlock({ title, content }) {
  const blocks = await listBlocks();
  const id = crypto.randomUUID();
  const now = Date.now();
  const maxOrder = blocks.reduce((m, b) => b.order && b.order > m ? b.order : m, 0);
  const newBlock = { id, title: title?.trim() || '未命名', content: content || '', createdAt: now, updatedAt: now, order: maxOrder + 1 };
  blocks.push(newBlock);
  await saveBlocks(blocks);
  return newBlock;
}

export async function updateBlock(id, patch) {
  const blocks = await listBlocks();
  const idx = blocks.findIndex(b => b.id === id);
  if (idx === -1) throw new Error('未找到该信息块');
  blocks[idx] = { ...blocks[idx], ...patch, updatedAt: Date.now() };
  await saveBlocks(blocks);
  return blocks[idx];
}

export async function removeBlock(id) {
  const blocks = await listBlocks();
  const next = blocks.filter(b => b.id !== id);
  await saveBlocks(next);
  return true;
}
