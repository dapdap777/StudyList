"""知叶学习清单，Render 多用户课堂演示版。"""
import os
import secrets
import re
import hashlib
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import date, datetime, timedelta, timezone
from flask import Flask, request, jsonify
import psycopg
from psycopg.rows import dict_row

app = Flask(__name__, static_folder="static", static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 16384
ZONE = timezone(timedelta(hours=8))
COOKIE = "__Host-zhiye"
DUMMY_HASH = generate_password_hash(secrets.token_urlsafe(32))


def database():
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, connect_timeout=8)


def ensure_priority(db):
    db.execute("""ALTER TABLE study_tasks ADD COLUMN IF NOT EXISTS
                  priority TEXT NOT NULL DEFAULT 'normal'
                  CHECK (priority IN ('high','normal','low'))""")


def initialize():
    with database() as db:
        db.execute("SELECT pg_advisory_xact_lock(8765)")
        db.execute("""
        CREATE TABLE IF NOT EXISTS accounts(
            id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL,
            name TEXT NOT NULL, password_hash TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS user_sessions(
            token TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES accounts(id)
            ON DELETE CASCADE, expires TIMESTAMPTZ NOT NULL);
        CREATE INDEX IF NOT EXISTS session_owner ON user_sessions(owner);
        CREATE TABLE IF NOT EXISTS auth_attempts(
            bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_at TIMESTAMPTZ NOT NULL);
        """)
        if db.execute("SELECT 1 FROM accounts WHERE username='student'").fetchone():
            ensure_priority(db)
            return
        # Preserve all original IDs and foreign keys. Old servers only see student via the view.
        db.execute("""
        CREATE TABLE IF NOT EXISTS profile(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
        INSERT INTO profile VALUES(1, '小禾') ON CONFLICT DO NOTHING;
        CREATE TABLE IF NOT EXISTS tasks(
            id SERIAL PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL,
            kind TEXT NOT NULL, start TEXT NOT NULL, "end" TEXT, reminder TEXT,
            alarm_since TEXT, notes TEXT NOT NULL, finished TEXT, demo INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS checks(
            task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
            day TEXT NOT NULL, PRIMARY KEY(task_id,day));
        LOCK TABLE tasks, checks, profile IN ACCESS EXCLUSIVE MODE;
        """)
        original = db.execute("SELECT count(*) AS total FROM tasks").fetchone()
        records = db.execute("SELECT count(*) AS total FROM checks").fetchone()
        password = os.environ["APP_PASSWORD"]
        if len(password) < 12:
            raise RuntimeError("Invalid initial password")
        db.execute("""INSERT INTO accounts(username,name,password_hash)
                      SELECT 'student',name,%s FROM profile WHERE id=1""",
                   (generate_password_hash(password),))
        db.execute("""
        ALTER TABLE tasks RENAME TO study_tasks;
        ALTER TABLE study_tasks ADD COLUMN owner INTEGER NOT NULL DEFAULT 1 REFERENCES accounts(id);
        CREATE INDEX task_owner ON study_tasks(owner);
        ALTER TABLE checks RENAME TO study_checks;
        CREATE VIEW tasks AS SELECT id,title,subject,kind,start,"end",reminder,alarm_since,
                notes,finished,demo FROM study_tasks WHERE owner=1 WITH CHECK OPTION;
        CREATE VIEW checks AS SELECT task_id,day FROM study_checks
                WHERE task_id IN (SELECT id FROM tasks) WITH CHECK OPTION;
        """)
        if (original != db.execute("SELECT count(*) AS total FROM tasks").fetchone()
                or records != db.execute("SELECT count(*) AS total FROM checks").fetchone()
                or not db.execute("SELECT 1 FROM accounts WHERE id=1 AND username='student'").fetchone()):
            raise RuntimeError("Migration verification failed")
        ensure_priority(db)
        print("Migration verified: legacy tasks and checks preserved", flush=True)


def state(db, uid):
    account = db.execute("SELECT username,name FROM accounts WHERE id=%s", (uid,)).fetchone()
    tasks = {}
    for row in db.execute("SELECT * FROM study_tasks WHERE owner=%s ORDER BY id DESC", (uid,)):
        del row["owner"]
        tasks[row["id"]] = dict(row, checks=[])
    for c in db.execute("""SELECT task_id,day FROM study_checks JOIN study_tasks
                           ON task_id=id WHERE owner=%s ORDER BY day""", (uid,)):
        tasks[c["task_id"]]["checks"].append(c["day"])
    return {**account, "tasks": list(tasks.values()), "today": datetime.now(ZONE).date().isoformat()}


def field(data, key, limit, optional=False):
    s = data.get(key, "")
    if not isinstance(s, str) or "\x00" in s or len(s.strip()) > limit or (not optional and not s.strip()):
        raise ValueError("请检查输入内容和长度")
    return s.strip()


def valid_day(value):
    try:
        if date.fromisoformat(value).isoformat() == value:
            return value
    except (ValueError, TypeError):
        pass
    raise ValueError("日期无效")


def save_task(db, uid, data, old):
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
    priority = data.get("priority", old["priority"] if old else "normal")
    if priority not in ("high", "normal", "low"):
        raise ValueError("任务优先级无效")
    args = (title, subject, kind, start, end, reminder, since, notes, priority)
    if not old:
        db.execute("""INSERT INTO study_tasks(owner,title,subject,kind,start,"end",reminder,alarm_since,notes,priority)
                      VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""", (uid,*args))
    else:
        bad = db.execute("""SELECT 1 FROM study_checks WHERE task_id=%s AND
                          (day < %s OR day > %s)""", (old["id"], start, end or "9999-12-31"))
        if bad.fetchone():
            raise ValueError("新日期范围未包含已有打卡记录，请先在日历中撤销相关打卡")
        db.execute("""UPDATE study_tasks SET title=%s, subject=%s, kind=%s, start=%s, "end"=%s,
                   reminder=%s, alarm_since=%s, notes=%s, priority=%s, demo=0 WHERE id=%s""", (*args, old["id"]))


def update(db, uid, method, path, data):
    today = datetime.now(ZONE).date().isoformat()
    if (method, path) == ("PUT", "/api/profile"):
        db.execute("UPDATE accounts SET name=%s WHERE id=%s", (field(data, "name", 12),uid))
    elif (method, path) == ("DELETE", "/api/demo"):
        db.execute("DELETE FROM study_tasks WHERE demo=1 AND owner=%s", (uid,))
    elif (method, path) == ("POST", "/api/tasks"):
        save_task(db, uid, data, None)
    else:
        parts = path.strip("/").split("/")
        if len(parts) not in (3, 4) or parts[:2] != ["api", "tasks"]:
            raise ValueError("请求路径无效")
        row = db.execute("SELECT * FROM study_tasks WHERE id=%s AND owner=%s FOR UPDATE", (int(parts[2]),uid)).fetchone()
        if not row:
            raise ValueError("任务不存在，请刷新页面")
        tid = row["id"]
        action = parts[3] if len(parts) == 4 else ""
        if method == "DELETE" and not action:
            db.execute("DELETE FROM study_tasks WHERE id=%s", (tid,))
        elif method == "PUT" and not action:
            if row["finished"]:
                raise ValueError("请先恢复已结束的计划")
            save_task(db, uid, data, row)
        elif method == "PUT" and action == "check":
            day = valid_day(data.get("day"))
            if (day > today or day < row["start"] or
                (row["end"] and day > row["end"]) or
                (row["finished"] and day > row["finished"])):
                raise ValueError("只能在计划范围内打卡，不能提前打卡")
            if data.get("done") is True:
                db.execute("INSERT INTO study_checks VALUES(%s,%s) ON CONFLICT DO NOTHING", (tid, day))
            elif data.get("done") is False:
                db.execute("DELETE FROM study_checks WHERE task_id=%s AND day=%s", (tid, day))
            else:
                raise ValueError("打卡状态有误")
        elif method == "PUT" and action == "finish" and row["kind"] != "once":
            if row["start"] > today or not isinstance(data.get("finished"), bool):
                raise ValueError("无法结束该计划")
            db.execute("UPDATE study_tasks SET finished=%s WHERE id=%s",
                       (today if data["finished"] else None, tid))
        else:
            raise ValueError("操作无效")



@app.before_request
def authorize():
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


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def issue(db, uid):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM user_sessions WHERE expires<=now()")
    db.execute("INSERT INTO user_sessions VALUES(%s,%s,now()+interval '7 days')",
               (digest(token),uid))
    response = jsonify(state(db,uid))
    response.set_cookie(COOKIE,token,secure=True,httponly=True,samesite="Lax",max_age=604800)
    return response


def password(data, key="password", new=False):
    value=data.get(key)
    if not isinstance(value,str) or not 1<=len(value)<=128 or (new and len(value.strip())<12):
        raise ValueError("新密码需为 12 至 128 个字符，首尾空白不计入最短长度")
    return value


def allowed(db, bucket, maximum):
    db.execute("DELETE FROM auth_attempts WHERE until_at<=now()")
    row=db.execute("""INSERT INTO auth_attempts VALUES(%s,1,now()+interval '10 minutes')
                    ON CONFLICT (bucket) DO UPDATE SET attempts=auth_attempts.attempts+1
                    RETURNING attempts""",(bucket,)).fetchone()
    return row["attempts"]<=maximum


def authenticate(db, route, data):
    username=field(data,"username",24).lower()
    if not re.fullmatch(r"[a-z0-9_]{3,24}",username):
        raise ValueError("用户名需为 3 至 24 位英文字母、数字或下划线")
    signup=route=="register"
    pw=password(data,new=signup)
    address=request.access_route[-1] if request.access_route else request.remote_addr
    if not allowed(db,route+":"+digest(address or "unknown"),60):
        return jsonify(error="操作过于频繁，请稍后再试"),429
    if signup:
        account=db.execute("""INSERT INTO accounts(username,name,password_hash)
                      VALUES(%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id""",
                      (username,username[:12],generate_password_hash(pw))).fetchone()
        if not account:
            return jsonify(error="用户名已被使用"),409
    else:
        key="login-name:"+username
        if not allowed(db,key,12):
            return jsonify(error="尝试次数过多，请十分钟后再试"),429
        account=db.execute("SELECT * FROM accounts WHERE username=%s FOR UPDATE",(username,)).fetchone()
        if not check_password_hash(account["password_hash"] if account else DUMMY_HASH,pw) or not account:
            return jsonify(error="用户名或密码不正确"),401
        db.execute("DELETE FROM auth_attempts WHERE bucket=%s",(key,))
    db.execute("DELETE FROM user_sessions WHERE token=%s",(digest(request.cookies.get(COOKIE,"")),))
    return issue(db,account["id"])


@app.route("/api/<path:route>",methods=["GET","POST","PUT","DELETE"])
def api(route):
    try:
        method=request.method
        data={} if method=="GET" else request.get_json(silent=True)
        if not isinstance(data,dict):
            return jsonify(error="请求格式无效"),400
        with database() as db:
            if route in ("login","register") and method=="POST":
                return authenticate(db,route,data)
            if method=="GET":
                db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            else:
                db.execute("SELECT pg_advisory_xact_lock(8765)")
            token=digest(request.cookies.get(COOKIE,""))
            user=db.execute("""SELECT a.id,a.username,a.password_hash FROM accounts a
                    JOIN user_sessions s ON a.id=s.owner WHERE s.token=%s AND s.expires>now()""",
                    (token,)).fetchone()
            if not user:
                return jsonify(error="请重新登录"),401
            if method!="GET" and request.headers.get("X-Account")!=user["username"]:
                return jsonify(error="登录账号已切换，请刷新"),409
            uid=user["id"]
            if route=="logout" and method=="POST":
                db.execute("DELETE FROM user_sessions WHERE token=%s",(token,))
                res=jsonify(ok=True)
                res.delete_cookie(COOKIE,secure=True,httponly=True,samesite="Lax")
                return res
            if route=="password" and method=="PUT":
                new=password(data,new=True)
                old=password(data,"old")
                if not allowed(db,"change:"+str(uid),12):
                    return jsonify(error="尝试次数过多，请十分钟后再试"),429
                if not check_password_hash(user["password_hash"],old):
                    return jsonify(error="当前密码不正确"),400
                if old==new:
                    return jsonify(error="新密码不能和当前密码相同"),400
                db.execute("UPDATE accounts SET password_hash=%s WHERE id=%s",
                           (generate_password_hash(new),uid))
                db.execute("DELETE FROM user_sessions WHERE owner=%s",(uid,))
                return issue(db,uid)
            if method=="GET":
                if route!="state":
                    return jsonify(error="未知接口"),404
            else:
                update(db,uid,method,request.path,data)
            return jsonify(state(db,uid))
    except ValueError as exc:
        return jsonify(error=str(exc)),400
    except psycopg.Error:
        return jsonify(error="数据库暂时不可用"),503


initialize()
