/**
 * 就业树洞 API 调用封装
 * 开发环境通过 Vite proxy 转发到后端（:8000）
 * 生产环境同源部署，直接调用
 */

const BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: '请求失败' }));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }
  return res.json();
}

// ---- 类型 ----

export interface Message {
  id: number;
  content: string;
  image_url: string;
  avatar: string;
  user_local_id: string;
  display_nickname: string;
  like_count: number;
  reply_count: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
}

export interface Reply {
  id: number;
  message_id: number;
  content: string;
  user_local_id: string;
  display_nickname: string;
  parent_reply_id: number;
  is_deleted: number;
  created_at: string;
}

// ---- 留言 ----

export function getMessages() {
  return request<{ messages: Message[] }>('/messages');
}

export function searchMessages(q: string) {
  return request<{ messages: Message[] }>(`/messages/search?q=${encodeURIComponent(q)}`);
}

export function addMessage(body: {
  content: string;
  image_url?: string;
  avatar?: string;
  user_local_id: string;
  display_nickname: string;
}) {
  return request<{ id: number }>('/messages', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function updateMessage(id: number, body: { content: string; image_url?: string }) {
  return request(`/messages/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function deleteMessage(id: number) {
  return request(`/messages/${id}`, { method: 'DELETE' });
}

export function likeMessage(id: number) {
  return request(`/messages/${id}/like`, { method: 'POST' });
}

export function unlikeMessage(id: number) {
  return request(`/messages/${id}/unlike`, { method: 'POST' });
}

// ---- 回复 ----

export function getReplies(msgId: number) {
  return request<{ replies: Reply[] }>(`/messages/${msgId}/replies`);
}

export function addReply(msgId: number, body: {
  content: string;
  user_local_id: string;
  display_nickname: string;
  parent_reply_id?: number;
}) {
  return request<{ id: number }>(`/messages/${msgId}/replies`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteReply(replyId: number) {
  return request(`/replies/${replyId}`, { method: 'DELETE' });
}

export function updateReply(replyId: number, content: string) {
  return request(`/replies/${replyId}`, {
    method: 'PUT',
    body: JSON.stringify({ content }),
  });
}

// ---- 管理员 ----

export async function adminLogin(password: string) {
  const res = await request<{ token: string }>('/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  return res.token;
}

export async function adminDeleteMessage(id: number, token: string) {
  return request(`/admin/messages/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ token }),
  });
}

export async function adminDeleteReply(id: number, token: string) {
  return request(`/admin/replies/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ token }),
  });
}

// ---- 本地用户 ----

const UID_KEY = 'sd_user_id';
const NICK_KEY = 'sd_nickname';
const AVATAR_KEY = 'sd_avatar';
const LIKES_KEY = 'sd_likes';

function randId() {
  return Array.from({ length: 16 }, () =>
    'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]
  ).join('');
}

export function getMyId() {
  let id = localStorage.getItem(UID_KEY);
  if (!id) { id = randId(); localStorage.setItem(UID_KEY, id); }
  return id;
}

export function getMyNick() {
  return localStorage.getItem(NICK_KEY) || '匿名用户';
}

export function setMyNick(n: string) {
  localStorage.setItem(NICK_KEY, n.trim() || '匿名用户');
}

export function getMyAvatar() {
  return localStorage.getItem(AVATAR_KEY) || '';
}

export function setMyAvatar(dataUrl: string) {
  localStorage.setItem(AVATAR_KEY, dataUrl);
}

export function isLiked(id: number) {
  try {
    return JSON.parse(localStorage.getItem(LIKES_KEY) || '[]').includes(id);
  } catch { return false; }
}

export function toggleLiked(id: number, liked: boolean) {
  const list: number[] = JSON.parse(localStorage.getItem(LIKES_KEY) || '[]');
  const next = liked ? [...new Set([...list, id])] : list.filter((x) => x !== id);
  localStorage.setItem(LIKES_KEY, JSON.stringify(next));
}
