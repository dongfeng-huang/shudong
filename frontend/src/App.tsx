import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Heart, Send, MessageCircle, Sparkles, Trash2, Edit3, Reply,
  Image as ImageIcon, X, ChevronDown, ChevronUp, User, Camera, Search,
} from 'lucide-react';
import * as api from './lib/api';

// ===== 工具 =====

function fmtTime(ts: string) {
  if (!ts) return '';
  const d = new Date(ts.replace(' ', 'T'));
  const now = Date.now();
  const diff = now - d.getTime();
  const min = Math.floor(diff / 60000);
  const hr = Math.floor(diff / 3600000);
  const day = Math.floor(diff / 86400000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min}分钟前`;
  if (hr < 24) return `${hr}小时前`;
  if (day < 7) return `${day}天前`;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function compressImage(file: File, maxKB = 200): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        const maxDim = 800;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.floor(width * ratio);
          height = Math.floor(height * ratio);
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
        let q = 0.8;
        while (q > 0.1) {
          const dataUrl = canvas.toDataURL('image/jpeg', q);
          if (dataUrl.length * 0.75 / 1024 <= maxKB) { resolve(dataUrl); return; }
          q -= 0.1;
        }
        resolve(canvas.toDataURL('image/jpeg', 0.1));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ===== App =====

export default function App() {
  const [msgs, setMsgs] = useState<api.Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [imgFile, setImgFile] = useState<File | null>(null);
  const [imgPreview, setImgPreview] = useState('');
  const [nick, setNick] = useState(api.getMyNick());
  const [showNick, setShowNick] = useState(false);
  const [nickInput, setNickInput] = useState(api.getMyNick());
  const [avatar, setAvatar] = useState(api.getMyAvatar());
  const [replyTarget, setReplyTarget] = useState<api.Message | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [expanded, setExpanded] = useState<Record<number, api.Reply[]>>({});
  const [loadingR, setLoadingR] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState<api.Message | null>(null);
  const [editText, setEditText] = useState('');
  const [editImg, setEditImg] = useState('');
  const [search, setSearch] = useState('');
  const [searchMode, setSearchMode] = useState(false);
  const [editReply, setEditReply] = useState<api.Reply | null>(null);
  const [editReplyText, setEditReplyText] = useState('');
  const [replyToReply, setReplyToReply] = useState<{ msgId: number; reply: api.Reply } | null>(null);
  const [replyToReplyText, setReplyToReplyText] = useState('');
  const [viewAvatar, setViewAvatar] = useState<api.Message | null>(null);
  const [adminToken, setAdminToken] = useState('');
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminPwd, setAdminPwd] = useState('');
  const myId = api.getMyId();

  const fileRef = useRef<HTMLInputElement>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const editReplyRef = useRef<HTMLTextAreaElement>(null);
  const replyToReplyRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { messages } = await api.getMessages();
      setMsgs(messages);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // 发布
  const post = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      let img = '';
      if (imgFile) img = await compressImage(imgFile);
      await api.addMessage({ content: t, image_url: img, avatar, user_local_id: myId, display_nickname: nick });
      setText(''); setImgFile(null); setImgPreview('');
      await load();
    } catch (e: any) { alert('发布失败：' + e.message); }
    finally { setSending(false); }
  };

  // 点赞
  const like = async (id: number) => {
    const liked = api.isLiked(id);
    api.toggleLiked(id, !liked);
    setMsgs((p) => p.map((m) => (m.id === id ? { ...m, like_count: m.like_count + (liked ? -1 : 1) } : m)));
    try {
      if (liked) await api.unlikeMessage(id);
      else await api.likeMessage(id);
    } catch { api.toggleLiked(id, liked); load(); }
  };

  // 删除
  const del = async (id: number) => {
    if (!confirm('确定删除？')) return;
    try { await api.deleteMessage(id); load(); } catch (e: any) { alert('删除失败：' + e.message); }
  };

  // 编辑留言
  const saveEdit = async () => {
    if (!editing || !editText.trim()) return;
    try {
      await api.updateMessage(editing.id, { content: editText.trim(), image_url: editImg });
      setEditing(null); load();
    } catch (e: any) { alert('编辑失败：' + e.message); }
  };

  // 回复
  const doReply = async () => {
    if (!replyTarget || !replyText.trim()) return;
    setReplying(true);
    try {
      await api.addReply(replyTarget.id, { content: replyText.trim(), user_local_id: myId, display_nickname: nick });
      setReplyText(''); setReplyTarget(null);
      loadReplies(replyTarget.id); load();
    } catch (e: any) { alert('回复失败：' + e.message); }
    finally { setReplying(false); }
  };

  // 加载回复
  const loadReplies = async (msgId: number) => {
    setLoadingR((p) => ({ ...p, [msgId]: true }));
    try {
      const { replies } = await api.getReplies(msgId);
      setExpanded((p) => ({ ...p, [msgId]: replies }));
    } catch (e) { console.error(e); }
    finally { setLoadingR((p) => ({ ...p, [msgId]: false })); }
  };

  const toggle = (msg: api.Message) => {
    if (expanded[msg.id]) setExpanded((p) => { const n = { ...p }; delete n[msg.id]; return n; });
    else loadReplies(msg.id);
  };

  // 删除回复
  const delReply = async (rid: number, msgId: number) => {
    if (!confirm('确定删除这条回复？')) return;
    try { await api.deleteReply(rid); loadReplies(msgId); load(); } catch (e: any) { alert('删除失败：' + e.message); }
  };

  // 编辑回复
  const saveEditReply = async () => {
    if (!editReply || !editReplyText.trim()) return;
    try {
      await api.updateReply(editReply.id, editReplyText.trim());
      setEditReply(null);
      // 找到 message_id 刷新
      const msgId = Object.keys(expanded).find((k) => expanded[+k]?.some((r) => r.id === editReply.id));
      if (msgId) loadReplies(+msgId);
    } catch (e: any) { alert('编辑失败：' + e.message); }
  };

  // 回复某条回复
  const doReplyToReply = async () => {
    if (!replyToReply || !replyToReplyText.trim()) return;
    try {
      await api.addReply(replyToReply.msgId, {
        content: replyToReplyText.trim(), user_local_id: myId, display_nickname: nick,
        parent_reply_id: replyToReply.reply.id,
      });
      setReplyToReplyText(''); setReplyToReply(null);
      loadReplies(replyToReply.msgId); load();
    } catch (e: any) { alert('回复失败：' + e.message); }
  };

  // 搜索
  const doSearch = async () => {
    const q = search.trim();
    if (!q) { setSearchMode(false); load(); return; }
    setSearchMode(true);
    try { const { messages } = await api.searchMessages(q); setMsgs(messages); } catch (e) { console.error(e); }
  };

  // 头像
  const handleAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { alert('头像不能超过 2MB'); return; }
    const dataUrl = await compressImage(f, 50);
    api.setMyAvatar(dataUrl); setAvatar(dataUrl);
  };

  // 管理员登录
  const adminDoLogin = async () => {
    try {
      const token = await api.adminLogin(adminPwd);
      setAdminToken(token);
      setAdminPwd('');
      setShowAdmin(false);
    } catch { alert('密码错误'); }
  };

  // 管理员删除留言
  const adminDel = async (id: number) => {
    if (!confirm('管理员删除此留言？')) return;
    try { await api.adminDeleteMessage(id, adminToken); load(); } catch { alert('删除失败'); }
  };

  // 管理员删除回复
  const adminDelReply = async (rid: number, msgId: number) => {
    if (!confirm('管理员删除此回复？')) return;
    try { await api.adminDeleteReply(rid, adminToken); loadReplies(msgId); load(); } catch { alert('删除失败'); }
  };

  // 键盘
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) post(); }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50 via-rose-50 to-pink-50">
      {/* 顶栏 */}
      <div className="bg-white/80 backdrop-blur-sm border-b sticky top-0 z-10 shadow-sm">
        <div className="max-w-2xl mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-orange-400 to-pink-500 rounded-full flex items-center justify-center shadow-sm">
              <Heart className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">就业树洞</h1>
              <p className="text-xs text-gray-500">匿名倾诉 · 温暖互助</p>
            </div>
            {adminToken ? (
              <div className="flex items-center gap-2">
                <span className="text-xs bg-red-100 text-red-500 px-2 py-1 rounded-full">管理员</span>
                <button onClick={() => setAdminToken('')} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
              </div>
            ) : (
              <button onClick={() => setShowAdmin(true)} className="text-xs text-gray-300 hover:text-gray-500" title="管理">管理</button>
            )}
          </div>
          {/* 搜索 */}
          <div className="mt-3 flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                placeholder="搜索留言..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && doSearch()}
                className="w-full pl-9 pr-3 py-2 text-sm border border-pink-100 rounded-lg outline-none focus:border-pink-300 bg-white/70"
              />
            </div>
            <button onClick={doSearch} className="px-3 py-2 text-sm bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg shrink-0">
              搜索
            </button>
            {searchMode && <button onClick={() => { setSearch(''); setSearchMode(false); load(); }} className="px-3 py-2 text-sm text-gray-500 bg-gray-100 rounded-lg shrink-0">清除</button>}
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6">
        {/* 引言 */}
        <div className="bg-gradient-to-r from-orange-400 to-pink-500 rounded-xl p-6 text-center text-white mb-6 shadow-md">
          <Sparkles className="w-8 h-8 mx-auto mb-2 opacity-90" />
          <p className="text-lg font-medium">求职路上，你并不孤单</p>
          <p className="text-sm text-white/80 mt-1">把心里的委屈说出来，这里没有人知道你是谁 🌸</p>
        </div>

        {/* 发布区 */}
        <div className="bg-white rounded-xl shadow-sm border border-pink-100 p-4 mb-6">
          {/* 昵称 + 头像 */}
          <div className="flex items-center justify-between mb-3 bg-pink-50/50 rounded-lg px-3 py-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-pink-100 flex items-center justify-center overflow-hidden cursor-pointer hover:ring-2 hover:ring-pink-300" onClick={() => avatarRef.current?.click()} title="点击设置头像">
                {avatar ? <img src={avatar} className="w-full h-full object-cover" alt="" /> : <Camera className="w-4 h-4 text-pink-400" />}
              </div>
              <span className="text-sm text-gray-600">当前昵称：<span className="font-medium text-pink-600">{nick}</span></span>
            </div>
            <button onClick={() => { setNickInput(nick); setShowNick(true); }} className="text-xs text-pink-500 hover:text-pink-600">修改昵称</button>
          </div>
          <input ref={avatarRef} type="file" accept="image/*" className="hidden" onChange={handleAvatar} />

          <textarea
            placeholder="今天在求职/实习中遇到了什么委屈？说出来吧..."
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey}
            className="w-full min-h-[100px] resize-none border border-pink-100 rounded-lg p-3 outline-none focus:border-pink-300 text-sm"
            disabled={sending}
          />

          {imgPreview && (
            <div className="relative mt-2 inline-block">
              <img src={imgPreview} className="h-24 rounded-lg object-cover border border-pink-100" alt="" />
              <button onClick={() => { setImgFile(null); setImgPreview(''); }} className="absolute -top-2 -right-2 w-5 h-5 bg-red-400 text-white rounded-full flex items-center justify-center"><X className="w-3 h-3" /></button>
            </div>
          )}

          <div className="flex items-center justify-between mt-3">
            <div className="flex items-center gap-2">
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0]; if (!f) return;
                if (f.size > 5 * 1024 * 1024) { alert('图片不能超过 5MB'); return; }
                setImgFile(f); const r = new FileReader(); r.onload = (ev) => setImgPreview(ev.target?.result as string); r.readAsDataURL(f);
              }} />
              <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-gray-500 hover:text-pink-500 hover:bg-pink-50" disabled={sending}>
                <ImageIcon className="w-4 h-4" />添加照片
              </button>
              <span className="text-xs text-gray-400">{text.length > 0 ? `${text.length} 字` : '匿名发布，放心倾诉'}</span>
            </div>
            <button onClick={post} disabled={!text.trim() || sending}
              className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg text-sm font-medium disabled:opacity-50 shadow-sm">
              <Send className="w-4 h-4" />{sending ? '发布中...' : '发布'}
            </button>
          </div>
        </div>

        {/* 留言列表 */}
        <div className="space-y-3">
          {searchMode && !loading && msgs.length > 0 && (
            <div className="flex items-center justify-between bg-pink-50 border border-pink-100 rounded-lg px-4 py-2">
              <p className="text-sm text-pink-700">搜索 "{search}" 共找到 <span className="font-semibold">{msgs.length}</span> 条留言</p>
            </div>
          )}
          {loading ? (
            <div className="bg-white/50 border-2 border-dashed border-pink-100 rounded-xl py-12 text-center text-gray-400">加载中...</div>
          ) : msgs.length === 0 ? (
            <div className="bg-white/50 border-2 border-dashed border-pink-100 rounded-xl py-12 text-center">
              <MessageCircle className="w-12 h-12 mx-auto mb-3 text-pink-200" />
              <p className="text-gray-500 font-medium">{searchMode ? '没有找到相关留言' : '还没有留言'}</p>
              <p className="text-sm text-gray-400 mt-1">{searchMode ? '试试其他关键词吧' : '成为第一个倾诉的人吧'}</p>
            </div>
          ) : (
            msgs.map((msg) => {
              const isOwn = msg.user_local_id === myId;
              const reps = expanded[msg.id] || [];
              const replyCount = reps.length || msg.reply_count;

              return (
                <div key={msg.id}>
                  <div className="bg-white/90 backdrop-blur-sm rounded-xl shadow-sm border border-pink-50 p-4 hover:shadow-md transition-shadow">
                    {/* 头像+昵称+时间 */}
                    <div className="flex items-center gap-2 mb-2">
                      <button onClick={() => setViewAvatar(msg)} className="w-7 h-7 rounded-full bg-pink-100 flex items-center justify-center overflow-hidden shrink-0 hover:ring-2 hover:ring-pink-300 cursor-pointer">
                        {msg.avatar ? <img src={msg.avatar} className="w-full h-full object-cover" alt="" /> : <User className="w-4 h-4 text-pink-400" />}
                      </button>
                      <button onClick={() => setViewAvatar(msg)} className="text-sm font-medium text-pink-600 hover:underline cursor-pointer">
                        {msg.display_nickname || '匿名用户'}
                      </button>
                      {isOwn && <span className="text-[10px] bg-pink-100 text-pink-500 px-1.5 py-0.5 rounded-full">我</span>}
                      <span className="text-xs text-gray-400">{fmtTime(msg.created_at)}</span>
                    </div>
                    {/* 内容 */}
                    <p className="text-gray-800 whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
                    {msg.image_url && (
                      <img src={msg.image_url} className="mt-2 max-h-48 rounded-lg object-cover border border-pink-100 cursor-pointer" onClick={() => window.open(msg.image_url)} alt="" />
                    )}
                    {/* 操作栏 */}
                    <div className="flex items-center justify-between mt-3 pt-2 border-t border-pink-50">
                      <div className="flex items-center gap-1">
                        <button onClick={() => like(msg.id)}
                          className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs ${api.isLiked(msg.id) ? 'text-pink-500 bg-pink-50' : 'text-gray-400 hover:text-pink-400 hover:bg-pink-50'}`}>
                          <Heart className={`w-3.5 h-3.5 ${api.isLiked(msg.id) ? 'fill-current' : ''}`} />
                          {msg.like_count > 0 && <span>{msg.like_count}</span>}
                        </button>
                        {isOwn && <button onClick={() => del(msg.id)} className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-400 hover:text-red-500 hover:bg-red-50"><Trash2 className="w-3.5 h-3.5" />删除</button>}
                        {isOwn && <button onClick={() => { setEditing(msg); setEditText(msg.content); setEditImg(msg.image_url); }} className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-400 hover:text-amber-500 hover:bg-amber-50"><Edit3 className="w-3.5 h-3.5" />调整</button>}
                        {adminToken && <button onClick={() => adminDel(msg.id)} className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-red-400 hover:text-red-600 hover:bg-red-50 border border-red-200">管理删除</button>}
                        <button onClick={() => { setReplyTarget(msg); setReplyText(''); setTimeout(() => replyRef.current?.focus(), 100); }} className="flex items-center gap-1 px-2 py-1 rounded-full text-xs text-gray-400 hover:text-blue-500 hover:bg-blue-50"><Reply className="w-3.5 h-3.5" />回复</button>
                      </div>
                      <button onClick={() => toggle(msg)} className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-600">
                        {expanded[msg.id] ? <><ChevronUp className="w-3.5 h-3.5" />收起回复</> : <><ChevronDown className="w-3.5 h-3.5" />{replyCount > 0 ? `${replyCount} 条回复` : '查看回复'}</>}
                      </button>
                    </div>
                  </div>

                  {/* 回复区域 */}
                  {expanded[msg.id] !== undefined && (
                    <div className="ml-0 mt-1 bg-gray-50 rounded-lg p-3 space-y-3">
                      {loadingR[msg.id] ? (
                        <div className="text-xs text-gray-400 text-center py-2">加载中...</div>
                      ) : reps.length === 0 ? null : (
                        reps.map((r) => {
                          const nested = r.parent_reply_id && r.parent_reply_id !== 0;
                          const parent = nested ? reps.find((x) => x.id === r.parent_reply_id) : null;
                          return (
                            <div key={r.id} className={`text-sm ${nested ? 'ml-4 pl-3 border-l-2 border-pink-200' : ''}`}>
                              <div className="flex items-center gap-2 mb-1">
                                <span className="font-medium text-gray-700 text-xs">{r.display_nickname}</span>
                                {r.user_local_id === myId && <span className="text-[10px] bg-blue-100 text-blue-500 px-1.5 py-0.5 rounded-full">我</span>}
                                <span className="text-[10px] text-gray-400">{fmtTime(r.created_at)}</span>
                              </div>
                              {nested && parent && (
                                <div className="text-xs text-gray-400 bg-white/50 rounded px-2 py-1 mb-1 italic">
                                  回复 <span className="text-pink-500 font-medium">@{parent.display_nickname}</span>：{parent.content.length > 30 ? parent.content.slice(0, 30) + '...' : parent.content}
                                </div>
                              )}
                              <p className="text-gray-700 whitespace-pre-wrap break-words">{r.content}</p>
                              <div className="flex items-center gap-1 mt-1">
                                {r.user_local_id === myId && <button onClick={() => delReply(r.id, msg.id)} className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-gray-400 hover:text-red-500 hover:bg-red-50"><Trash2 className="w-3 h-3" />删除</button>}
                                {r.user_local_id === myId && <button onClick={() => { setEditReply(r); setEditReplyText(r.content); setTimeout(() => editReplyRef.current?.focus(), 100); }} className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-gray-400 hover:text-amber-500 hover:bg-amber-50"><Edit3 className="w-3 h-3" />调整</button>}
                                {adminToken && <button onClick={() => adminDelReply(r.id, msg.id)} className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-red-400 hover:text-red-600 hover:bg-red-50 border border-red-200">删</button>}
                                <button onClick={() => { setReplyToReply({ msgId: msg.id, reply: r }); setReplyToReplyText(''); setTimeout(() => replyToReplyRef.current?.focus(), 100); }} className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-gray-400 hover:text-blue-500 hover:bg-blue-50"><Reply className="w-3 h-3" />回复</button>
                              </div>
                            </div>
                          );
                        })
                      )}
                      <button onClick={() => { setReplyTarget(msg); setReplyText(''); setTimeout(() => replyRef.current?.focus(), 100); }} className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-600 pt-1"><Reply className="w-3 h-3" />回复这条留言</button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {msgs.length > 0 && <div className="text-center text-xs text-gray-400 mt-6 pb-4">共 {msgs.length} 条留言 · 每一条都值得被听见</div>}
      </div>

      {/* ---- 弹窗们 ---- */}

      {/* 昵称弹窗 */}
      {showNick && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setShowNick(false)}>
          <div className="bg-white rounded-xl p-6 w-80 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-4">设置昵称</h3>
            <input className="w-full border border-pink-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-pink-400" placeholder="输入昵称" value={nickInput} onChange={(e) => setNickInput(e.target.value)} maxLength={20} />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setShowNick(false)} className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={() => { const n = nickInput.trim() || '匿名用户'; setNick(n); api.setMyNick(n); setShowNick(false); }} className="px-4 py-2 text-sm bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg">保存</button>
            </div>
          </div>
        </div>
      )}

      {/* 回复弹窗 */}
      {replyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setReplyTarget(null)}>
          <div className="bg-white rounded-xl p-6 w-[500px] max-w-[90vw] shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-4">回复留言</h3>
            <div className="bg-gray-50 rounded-lg p-3 text-sm text-gray-600 mb-4">
              <span className="font-medium">{replyTarget.display_nickname}：</span>{replyTarget.content}
            </div>
            <textarea ref={replyRef} className="w-full min-h-[80px] resize-none border border-pink-200 rounded-lg p-3 text-sm outline-none focus:border-pink-400" placeholder="输入回复..." value={replyText} onChange={(e) => setReplyText(e.target.value)} />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setReplyTarget(null)} className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={doReply} disabled={!replyText.trim() || replying} className="px-4 py-2 text-sm bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg disabled:opacity-50">{replying ? '发送中...' : '发送'}</button>
            </div>
          </div>
        </div>
      )}

      {/* 编辑留言弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setEditing(null)}>
          <div className="bg-white rounded-xl p-6 w-[500px] max-w-[90vw] shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-4">调整留言</h3>
            <textarea className="w-full min-h-[100px] resize-none border border-pink-200 rounded-lg p-3 text-sm outline-none focus:border-pink-400" value={editText} onChange={(e) => setEditText(e.target.value)} />
            {editImg && (
              <div className="relative mt-2 inline-block">
                <img src={editImg} className="h-24 rounded-lg object-cover border border-pink-100" alt="" />
                <button onClick={() => setEditImg('')} className="absolute -top-2 -right-2 w-5 h-5 bg-red-400 text-white rounded-full flex items-center justify-center"><X className="w-3 h-3" /></button>
              </div>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setEditing(null)} className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={saveEdit} disabled={!editText.trim()} className="px-4 py-2 text-sm bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg disabled:opacity-50">保存</button>
            </div>
          </div>
        </div>
      )}

      {/* 编辑回复弹窗 */}
      {editReply && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setEditReply(null)}>
          <div className="bg-white rounded-xl p-6 w-[500px] max-w-[90vw] shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-4">调整回复</h3>
            <textarea ref={editReplyRef} className="w-full min-h-[80px] resize-none border border-pink-200 rounded-lg p-3 text-sm outline-none focus:border-pink-400" value={editReplyText} onChange={(e) => setEditReplyText(e.target.value)} />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setEditReply(null)} className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={saveEditReply} disabled={!editReplyText.trim()} className="px-4 py-2 text-sm bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg disabled:opacity-50">保存</button>
            </div>
          </div>
        </div>
      )}

      {/* 回复某条回复弹窗 */}
      {replyToReply && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setReplyToReply(null)}>
          <div className="bg-white rounded-xl p-6 w-[500px] max-w-[90vw] shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-4">回复</h3>
            <div className="bg-gray-50 rounded-lg p-3 text-sm text-gray-600 mb-4">
              <span className="font-medium">@{replyToReply.reply.display_nickname}：</span>{replyToReply.reply.content}
            </div>
            <textarea ref={replyToReplyRef} className="w-full min-h-[80px] resize-none border border-pink-200 rounded-lg p-3 text-sm outline-none focus:border-pink-400" placeholder="输入回复..." value={replyToReplyText} onChange={(e) => setReplyToReplyText(e.target.value)} />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setReplyToReply(null)} className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={doReplyToReply} disabled={!replyToReplyText.trim()} className="px-4 py-2 text-sm bg-gradient-to-r from-orange-400 to-pink-500 text-white rounded-lg disabled:opacity-50">发送</button>
            </div>
          </div>
        </div>
      )}

      {/* 查看头像弹窗 */}
      {viewAvatar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setViewAvatar(null)}>
          <div className="bg-white rounded-xl p-6 w-64 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="w-24 h-24 rounded-full mx-auto mb-3 bg-pink-100 flex items-center justify-center overflow-hidden border-2 border-pink-200">
              {viewAvatar.avatar ? <img src={viewAvatar.avatar} className="w-full h-full object-cover" alt="" /> : <User className="w-12 h-12 text-pink-400" />}
            </div>
            <p className="font-medium text-gray-800">{viewAvatar.display_nickname || '匿名用户'}</p>
            <p className="text-xs text-gray-400 mt-1">点击任意处关闭</p>
          </div>
        </div>
      )}

      {/* 管理员登录弹窗 */}
      {showAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setShowAdmin(false)}>
          <div className="bg-white rounded-xl p-6 w-80 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-4">管理员登录</h3>
            <input type="password" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-pink-400" placeholder="输入管理密码" value={adminPwd} onChange={(e) => setAdminPwd(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && adminDoLogin()} />
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setShowAdmin(false)} className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={adminDoLogin} className="px-4 py-2 text-sm bg-red-500 text-white rounded-lg">登录</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
