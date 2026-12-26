"""Run only against a dedicated local PostgreSQL test database."""
import os
import secrets
import sys
from urllib.parse import urlparse

import psycopg
from psycopg import sql

url=os.environ["TEST_DATABASE_URL"]
assert urlparse(url).hostname in ("localhost","127.0.0.1")
schema="test_"+secrets.token_hex(8)
os.environ.update(DATABASE_URL=url, APP_PASSWORD=secrets.token_hex(18))
with psycopg.connect(url) as db:
    db.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
os.environ["PGOPTIONS"]="-c search_path="+schema
if "--legacy" in sys.argv:
    import legacy
    with legacy.database() as db:
        old=legacy.state(db)
import app
app.app.testing=True
alice,bob,second,student=[app.app.test_client() for i in range(4)]
pw=secrets.token_hex(16)
def call(c,route,method="GET",data=None,code=200,name="alice"):
    r=c.open("/api/"+route,method=method,base_url="https://localhost",
             headers={"Origin":"https://localhost","X-Account":name},json=data)
    assert r.status_code==code,(route,r.status_code,r.data[:100])
    return r.get_json()

call(alice,"state",code=401)
s=call(student,"login","POST",dict(username="student",password=os.environ["APP_PASSWORD"]))
if "--legacy" in sys.argv:
    assert s["tasks"]==[dict(t,priority="normal") for t in old["tasks"]] and s["name"]==old["name"]
app.initialize()
assert call(student,"state")["tasks"]==s["tasks"]
for c,user in ((alice,"alice"),(bob,"bob")):
    assert call(c,"register","POST",dict(username=user,password=pw))["tasks"]==[]
call(second,"register","POST",dict(username="ALICE",password=pw),409)
call(second,"login","POST",dict(username="alice",password=pw))
data=dict(title="私人学习计划",kind="daily",subject="数学",start=s["today"])
task=call(alice,"tasks","POST",data)["tasks"][0]
path="tasks/"+str(task["id"])
assert task["priority"]=="normal"
call(alice,path,"PUT",dict(data,priority="urgent"),400)
call(alice,path,"PUT",dict(data,priority="high"))
call(alice,path,"PUT",data)
app.initialize()
assert call(second,"state")["tasks"][0]["priority"]=="high"
check=dict(day=s["today"],done=True)
for _ in range(2):
    call(second,path+"/check","PUT",check)
assert call(alice,"state")["tasks"][0]["checks"]==[s["today"]]
assert call(bob,"state")["tasks"]==[]
for suffix,method,body in [("","DELETE",{}),("","PUT",data),("/check","PUT",check),("/finish","PUT",dict(finished=True))]:
    call(bob,path+suffix,method,body,400,"bob")
call(bob,"profile","PUT",dict(name="小张"),name="bob")
call(bob,"demo","DELETE",{},name="bob")
assert call(student,"state")==s
assert call(alice,"state")["name"]=="alice"
call(second,"logout","POST",{})
call(second,"state",code=401)
call(alice,"state")
call(second,"login","POST",dict(username="alice",password=pw))
new=secrets.token_hex(18)
call(alice,"password","PUT",dict(old="bad",password=new),400)
call(alice,"password","PUT",dict(old=pw,password=new))
call(alice,"state")
call(second,"state",code=401)
call(second,"login","POST",dict(username="alice",password=pw),401)
assert call(second,"login","POST",dict(username="alice",password=new))["tasks"][0]["title"]==data["title"]
print("PASS priorities, migration, isolation, registration, login, sync, logout, password rotation")
