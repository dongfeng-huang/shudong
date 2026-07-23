"""
就业树洞 — 独立后端
FastAPI + SQLite，零外部依赖，启动即用
"""
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import sqlite3
import datetime
import os
import hashlib

app = FastAPI(title="就业树洞 API", version="1.0.0")

# 管理员密码（SHA256），默认: admin123
# 修改方式：部署前改 ADMIN_PASSWORD_HASH 的值
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin123")
ADMIN_HASH = hashlib.sha256(ADMIN_PASSWORD.encode()).hexdigest()

# 允许前端跨域访问
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = os.environ.get("DB_PATH", os.path.join(os.path.dirname(__file__), "shudong.db"))


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")  # 支持并发读写
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """建表，只跑一次"""
    db = get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS messages (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            content     TEXT    NOT NULL,
            image_url   TEXT    DEFAULT '',
            avatar      TEXT    DEFAULT '',
            user_local_id TEXT   NOT NULL,
            display_nickname TEXT NOT NULL DEFAULT '匿名用户',
            like_count  INTEGER DEFAULT 0,
            is_deleted  INTEGER DEFAULT 0,
            created_at  TEXT    NOT NULL,
            updated_at  TEXT    NOT NULL
        );

        CREATE TABLE IF NOT EXISTS replies (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            message_id    INTEGER NOT NULL,
            content       TEXT    NOT NULL,
            user_local_id TEXT   NOT NULL,
            display_nickname TEXT NOT NULL DEFAULT '匿名用户',
            parent_reply_id INTEGER DEFAULT 0,
            is_deleted    INTEGER DEFAULT 0,
            created_at    TEXT    NOT NULL,
            FOREIGN KEY (message_id) REFERENCES messages(id)
        );

        CREATE INDEX IF NOT EXISTS idx_replies_msg ON replies(message_id);
        CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at DESC);
    """)
    db.commit()
    db.close()


# ---- 启动时建表 ----
@app.on_event("startup")
def startup():
    init_db()


# ==============================
#  留言 API
# ==============================

@app.get("/api/messages")
def get_messages():
    """获取全部留言（倒序）"""
    db = get_db()
    rows = db.execute("""
        SELECT m.*,
               (SELECT COUNT(*) FROM replies r
                WHERE r.message_id = m.id AND r.is_deleted = 0) AS reply_count
        FROM messages m
        WHERE m.is_deleted = 0 AND m.content IS NOT NULL AND m.content != ''
        ORDER BY m.created_at DESC
    """).fetchall()
    db.close()
    return {"messages": [dict(r) for r in rows]}


@app.get("/api/messages/search")
def search_messages(q: str = ""):
    """搜索留言"""
    db = get_db()
    keyword = f"%{q}%"
    rows = db.execute("""
        SELECT m.*,
               (SELECT COUNT(*) FROM replies r
                WHERE r.message_id = m.id AND r.is_deleted = 0) AS reply_count
        FROM messages m
        WHERE m.is_deleted = 0
          AND (m.content LIKE ? OR m.display_nickname LIKE ?)
        ORDER BY m.created_at DESC
    """, [keyword, keyword]).fetchall()
    db.close()
    return {"messages": [dict(r) for r in rows]}


@app.post("/api/messages")
def add_message(body: dict):
    """发布留言"""
    content = (body.get("content") or "").strip()
    if not content:
        raise HTTPException(400, "内容不能为空")

    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    db = get_db()
    cur = db.execute("""
        INSERT INTO messages (content, image_url, avatar, user_local_id,
                              display_nickname, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, [
        content,
        body.get("image_url", ""),
        body.get("avatar", ""),
        body.get("user_local_id", ""),
        body.get("display_nickname", "匿名用户"),
        now, now,
    ])
    db.commit()
    msg_id = cur.lastrowid
    db.close()
    return {"id": msg_id, "message": "发布成功"}


@app.put("/api/messages/{msg_id}")
def update_message(msg_id: int, body: dict):
    """编辑留言"""
    db = get_db()
    db.execute("""
        UPDATE messages SET content=?, image_url=?, updated_at=?
        WHERE id=? AND is_deleted=0
    """, [
        body.get("content", ""),
        body.get("image_url", ""),
        datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        msg_id,
    ])
    db.commit()
    db.close()
    return {"message": "编辑成功"}


@app.delete("/api/messages/{msg_id}")
def delete_message(msg_id: int):
    """软删除留言"""
    db = get_db()
    db.execute("UPDATE messages SET is_deleted=1 WHERE id=?", [msg_id])
    db.commit()
    db.close()
    return {"message": "删除成功"}


@app.post("/api/messages/{msg_id}/like")
def like_message(msg_id: int):
    """点赞"""
    db = get_db()
    db.execute("UPDATE messages SET like_count = like_count + 1 WHERE id=?", [msg_id])
    db.commit()
    db.close()
    return {"message": "点赞成功"}


@app.post("/api/messages/{msg_id}/unlike")
def unlike_message(msg_id: int):
    """取消点赞（like_count 最小为 0）"""
    db = get_db()
    db.execute("""
        UPDATE messages SET like_count = like_count - 1
        WHERE id=? AND like_count > 0
    """, [msg_id])
    db.commit()
    db.close()
    return {"message": "取消点赞成功"}


# ==============================
#  管理员 API
# ==============================

@app.post("/api/admin/login")
def admin_login(body: dict):
    """管理员登录"""
    pwd = body.get("password", "")
    if hashlib.sha256(pwd.encode()).hexdigest() == ADMIN_HASH:
        return {"token": ADMIN_HASH, "message": "登录成功"}
    raise HTTPException(401, "密码错误")


@app.delete("/api/admin/messages/{msg_id}")
def admin_delete_message(msg_id: int, body: dict):
    """管理员删除任意留言"""
    if body.get("token") != ADMIN_HASH:
        raise HTTPException(401, "无权限")
    db = get_db()
    db.execute("UPDATE messages SET is_deleted=1 WHERE id=?", [msg_id])
    db.commit()
    db.close()
    return {"message": "删除成功"}


@app.delete("/api/admin/replies/{reply_id}")
def admin_delete_reply(reply_id: int, body: dict):
    """管理员删除任意回复"""
    if body.get("token") != ADMIN_HASH:
        raise HTTPException(401, "无权限")
    db = get_db()
    db.execute("UPDATE replies SET is_deleted=1 WHERE id=?", [reply_id])
    db.commit()
    db.close()
    return {"message": "删除成功"}


# ==============================
#  回复 API
# ==============================

@app.get("/api/messages/{msg_id}/replies")
def get_replies(msg_id: int):
    """获取某条留言的全部回复"""
    db = get_db()
    rows = db.execute("""
        SELECT * FROM replies
        WHERE message_id = ? AND is_deleted = 0
        ORDER BY created_at ASC
    """, [msg_id]).fetchall()
    db.close()
    return {"replies": [dict(r) for r in rows]}


@app.post("/api/messages/{msg_id}/replies")
def add_reply(msg_id: int, body: dict):
    """回复留言"""
    content = (body.get("content") or "").strip()
    if not content:
        raise HTTPException(400, "内容不能为空")

    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    db = get_db()
    cur = db.execute("""
        INSERT INTO replies (message_id, content, user_local_id,
                             display_nickname, parent_reply_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, [
        msg_id,
        content,
        body.get("user_local_id", ""),
        body.get("display_nickname", "匿名用户"),
        body.get("parent_reply_id", 0),
        now,
    ])
    db.commit()
    reply_id = cur.lastrowid
    db.close()
    return {"id": reply_id, "message": "回复成功"}


@app.delete("/api/replies/{reply_id}")
def delete_reply(reply_id: int):
    """软删除回复"""
    db = get_db()
    db.execute("UPDATE replies SET is_deleted=1 WHERE id=?", [reply_id])
    db.commit()
    db.close()
    return {"message": "删除成功"}


@app.put("/api/replies/{reply_id}")
def update_reply(reply_id: int, body: dict):
    """编辑回复"""
    db = get_db()
    db.execute("UPDATE replies SET content=? WHERE id=? AND is_deleted=0",
               [body.get("content", ""), reply_id])
    db.commit()
    db.close()
    return {"message": "编辑成功"}


# ==============================
#  部署时托管前端静态文件
# ==============================
FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")
if os.path.exists(FRONTEND_DIR):
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


# ---- 直接运行 ----
if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
