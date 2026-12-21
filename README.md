# 知叶学习清单 Render 课堂演示版

使用 Flask、Gunicorn 和 PostgreSQL，按东八区日期计算打卡。请用东八区设备演示，提醒按浏览器本地时钟触发。使用期间请保持网页开启。不同设备共用一份任务清单，其他设备可刷新获取最新记录。

1. 在 https://github.com/new 新建私有仓库，勾选添加 README，创建后可用 Add file → Upload files 上传。若已勾选 README，上传时跳过本文件即可。把 static 文件夹、app.py、requirements.txt 和 render.yaml 一起拖进上传区域，点击 Commit changes。打开仓库首页确认能直接看到 render.yaml。请勿上传密码、个人数据库或整个压缩包。
2. 进入 https://dashboard.render.com ，点击 New → Blueprint，连接 GitHub 并授权这个仓库，选中仓库。Blueprint 可命名为 zhiye-study，配置文件路径使用 render.yaml。配置会在新加坡创建 zhiye-study 网站及 zhiye-db 数据库，并自动连接数据库。已有同名资源时先检查是否需要另起名称，避免修改已有服务。
3. 在 APP_PASSWORD 中设置专用的随机密码，建议使用 16 位以上随机英文字母和数字，至少 12 位。请勿使用 GitHub 或 Render 登录密码。确认两项服务都显示 Free，再点击 Deploy Blueprint。如未提供免费数据库，先不要确认收费方案。
4. 打开 Web Service 页面，状态为 Live 后，点击实际生成的 https://...onrender.com 地址。浏览器会弹出登录框，用户名为 student，密码为刚设置的 APP_PASSWORD。请勿把登录凭据发到聊天或提交到 GitHub。共用电脑建议用隐私窗口，演示后关闭全部隐私窗口。
5. 新建一条测试任务并打卡，再换另一台电脑登录同一网址查看结果。持有账号密码的人都能修改和删除全部任务。此版本为共享演示账号，没有多用户隔离功能。首次启动会自动创建示例数据，不会读取原本电脑上的 SQLite 数据。

## 常见情况

- 免费 Web 服务约 15 分钟无流量后休眠，第一次访问可能需要等待。答辩前提前打开并确认一次。
- 免费 Render Postgres 数据库创建 30 天后到期，适合短期课堂演示。需要长期保留时请提前备份或迁移，保留原本地版作为课堂备用。
- 提示找不到 render.yaml 时，检查是否把外层文件夹一起上传了。应在仓库根目录直接看到 app.py、render.yaml、requirements.txt、static/。
- 部署失败时先查看 Web Service 的 Logs，注意隐藏数据库连接串和其他凭据。
- 官方说明见 https://render.com/docs/infrastructure-as-code 和 https://render.com/docs/free 。
