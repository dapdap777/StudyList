"""知叶学习清单，Render 单用户课堂演示版。"""
import os
import hmac
from datetime import date, datetime, timedelta, timezone
from flask import Flask, request, jsonify, Response
import psycopg
from psycopg.rows import dict_row

app = Flask(__name__, static_folder="static", static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 16384
ZONE = timezone(timedelta(hours=8))
PASSWORD = os.environ["APP_PASSWORD"].encode()
if len(PASSWORD) < 12:
    raise RuntimeError("APP_PASSWORD must contain at least 12 characters")


def database():
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, connect_timeout=8)


def initialize():
    with database() as db:
        db.execute("SELECT pg_advisory_xact_lock(8765)")
        db.execute("""
        CREATE TABLE IF NOT EXISTS profile(
            id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS tasks(
            id SERIAL PRIMARY KEY, title TEXT NOT NULL,
            subject TEXT NOT NULL, kind TEXT NOT NULL, start TEXT NOT NULL,
            "end" TEXT, reminder TEXT, alarm_since TEXT, notes TEXT NOT NULL,
            finished TEXT, demo INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS checks(
            task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
            day TEXT NOT NULL, PRIMARY KEY(task_id, day));
        """)
        if not db.execute("SELECT 1 FROM profile").fetchone():
            db.execute("INSERT INTO profile VALUES (1,'小禾')")
            seed(db)


def seed(db):
    today = datetime.now(ZONE).date()
    def day(offset):
        return (today + timedelta(days=offset)).isoformat()

    # 首次启动提供示例，个人设置里可以只删除这批任务。
    samples = [
        ("背诵 30 个英语单词", "英语", "daily", -8, None, "08:30", [-8,-6,-4,-3,-2,-1,0]),
        ("完成高数第 5 章习题", "数学", "once", 0, 0, "10:00", [0]),
        ("复习数据结构与算法", "计算机", "long", -5, 16, "15:00", [-5,-4,-2,-1]),
        ("精读一篇英语外刊", "英语", "daily", -4, None, "17:30", [-4,-3,-1]),
        ("整理线性代数笔记", "数学", "once", 0, 0, "19:00", []),
        ("阅读《活着》30 分钟", "阅读", "long", -3, 9, "21:00", [-3,-2]),
        ("完成课程实验报告", "计算机", "once", 1, 1, "16:00", []),
    ]
    for title, subject, kind, start, end, alarm, checks in samples:
        cur = db.execute("""INSERT INTO tasks
            (title,subject,kind,start,"end",reminder,alarm_since,notes,demo)
            VALUES(%s,%s,%s,%s,%s,%s,%s,'',1) RETURNING id""",
            (title, subject, kind, day(start), day(end) if end is not None else None,
             alarm, datetime.now(ZONE).replace(tzinfo=None).isoformat(timespec="minutes")))
        tid = cur.fetchone()["id"]
        db.cursor().executemany("INSERT INTO checks VALUES(%s,%s)",
                       [(tid, day(d)) for d in checks])


def state(db):
    tasks = {}
    for row in db.execute("SELECT * FROM tasks ORDER BY id DESC"):
        tasks[row["id"]] = dict(row, checks=[])
    for c in db.execute("SELECT task_id, day FROM checks ORDER BY day"):
        tasks[c["task_id"]]["checks"].append(c["day"])
    return {"name": db.execute("SELECT name FROM profile").fetchone()["name"],
            "tasks": list(tasks.values()), "today": datetime.now(ZONE).date().isoformat()}


def field(data, key, limit, optional=False):
    s = data.get(key, "")
    if not isinstance(s, str) or len(s.strip()) > limit or (not optional and not s.strip()):
        raise ValueError("请检查输入内容和长度")
    return s.strip()


def valid_day(value):
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except (ValueError, TypeError):
        pass
    raise ValueError("日期无效")


def save_task(db, data, old):
    title = field(data, "title", 60)
    subject = field(data, "subject", 10)
    notes = field(data, "notes", 500, True)
    kind = data.get("kind")
    if kind not in ("once", "daily", "long"):
        raise ValueError("任务类型无效")
    start = valid_day(data.get("start"))
    end = start if kind == "once" else None
    if kind == "long":
        end = valid_day(data.get("end"))
        if end < start:
            raise ValueError("截止日期不能早于开始日期")
    reminder = field(data, "reminder", 5, True) or None
    if reminder:
        try:
            if datetime.strptime(reminder, "%H:%M").strftime("%H:%M") != reminder:
                raise ValueError()
        except ValueError:
            raise ValueError("提醒时间无效") from None
    since = datetime.now(ZONE).replace(tzinfo=None).isoformat(timespec="minutes")
    if old and old["reminder"] == reminder:
        since = old["alarm_since"]
    args = (title, subject, kind, start, end, reminder, since, notes)
    if not old:
        db.execute("""INSERT INTO tasks(title,subject,kind,start,"end",reminder,alarm_since,notes)
                      VALUES(%s,%s,%s,%s,%s,%s,%s,%s)""", args)
    else:
        bad = db.execute("""SELECT 1 FROM checks WHERE task_id=%s AND
                          (day < %s OR day > %s)""", (old["id"], start, end or "9999-12-31"))
        if bad.fetchone():
            raise ValueError("新日期范围未包含已有打卡记录，请先在日历中撤销相关打卡")
        db.execute("""UPDATE tasks SET title=%s, subject=%s, kind=%s, start=%s, "end"=%s,
                   reminder=%s, alarm_since=%s, notes=%s, demo=0 WHERE id=%s""", (*args, old["id"]))


def update(db, method, path, data):
    today = datetime.now(ZONE).date().isoformat()
    if (method, path) == ("PUT", "/api/profile"):
        db.execute("UPDATE profile SET name=%s", (field(data, "name", 12),))
    elif (method, path) == ("DELETE", "/api/demo"):
        db.execute("DELETE FROM tasks WHERE demo=1")
    elif (method, path) == ("POST", "/api/tasks"):
        save_task(db, data, None)
    else:
        parts = path.strip("/").split("/")
        if len(parts) not in (3, 4) or parts[:2] != ["api", "tasks"]:
            raise ValueError("请求路径无效")
        row = db.execute("SELECT * FROM tasks WHERE id=%s", (int(parts[2]),)).fetchone()
        if not row:
            raise ValueError("任务不存在，请刷新页面")
        tid = row["id"]
        action = parts[3] if len(parts) == 4 else ""
        if method == "DELETE" and not action:
            db.execute("DELETE FROM tasks WHERE id=%s", (tid,))
        elif method == "PUT" and not action:
            if row["finished"]:
                raise ValueError("请先恢复已结束的计划")
            save_task(db, data, row)
        elif method == "PUT" and action == "check":
            day = valid_day(data.get("day"))
            if (day > today or day < row["start"] or
                (row["end"] and day > row["end"]) or
                (row["finished"] and day > row["finished"])):
                raise ValueError("只能在计划范围内打卡，不能提前打卡")
            if data.get("done") is True:
                db.execute("INSERT INTO checks VALUES(%s,%s) ON CONFLICT DO NOTHING", (tid, day))
            elif data.get("done") is False:
                db.execute("DELETE FROM checks WHERE task_id=%s AND day=%s", (tid, day))
            else:
                raise ValueError("打卡状态有误")
        elif method == "PUT" and action == "finish" and row["kind"] != "once":
            if row["start"] > today or not isinstance(data.get("finished"), bool):
                raise ValueError("无法结束该计划")
            db.execute("UPDATE tasks SET finished=%s WHERE id=%s",
                       (today if data["finished"] else None, tid))
        else:
            raise ValueError("操作无效")



@app.before_request
def authorize():
    if request.path == "/healthz":
        return None
    auth = request.authorization
    if not (auth and auth.type == "basic" and auth.username == "student"
            and hmac.compare_digest((auth.password or "").encode(), PASSWORD)):
        return Response("Sign in", 401, {"WWW-Authenticate": 'Basic realm="StudyList", charset="UTF-8"'})
    if request.method not in ("GET", "HEAD"):
        if not request.is_json or request.headers.get("Sec-Fetch-Site") == "cross-site":
            return jsonify(error="请求格式无效"), 403
        origin = request.headers.get("Origin")
        if origin and origin != "https://" + request.host:
            return jsonify(error="来源无效"), 403


@app.after_request
def headers(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/healthz")
def health():
    return "ok"


@app.get("/")
def home():
    return app.send_static_file("index.html")


@app.route("/api/<path:route>", methods=["GET", "POST", "PUT", "DELETE"])
def api(route):
    try:
        with database() as db:
            if request.method == "GET":
                if route != "state":
                    return jsonify(error="未知接口"), 404
                db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            else:
                data = request.get_json(silent=True)
                if not isinstance(data, dict):
                    return jsonify(error="数据无效"), 400
                db.execute("SELECT pg_advisory_xact_lock(8765)")
                update(db, request.method, request.path, data)
            result = state(db)
        return jsonify(result)
    except ValueError as exc:
        return jsonify(error=str(exc)), 400
    except psycopg.Error:
        return jsonify(error="数据库暂时不可用"), 503


initialize()
