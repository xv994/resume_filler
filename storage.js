// storage.js - 封装对 chrome.storage.local 的 CRUD
// 数据结构：blocks: Array<{id:string, title:string, content:string, createdAt:number, updatedAt:number}>
import { STORAGE_KEYS } from './constants.js';
const STORAGE_KEY = STORAGE_KEYS.BLOCKS;

export async function listBlocks() {
  const obj = await chrome.storage.local.get([STORAGE_KEY]);
  return obj[STORAGE_KEY] || [];
}

export async function saveBlocks(blocks) {
  await chrome.storage.local.set({ [STORAGE_KEY]: blocks });
}

export async function addBlock({ title, content }) {
  const blocks = await listBlocks();
  const id = crypto.randomUUID();
  const now = Date.now();
  const newBlock = { id, title: title?.trim() || '未命名', content: content || '', createdAt: now, updatedAt: now };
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
