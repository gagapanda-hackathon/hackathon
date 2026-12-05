# 江山时序 · 古诗词

在仓库的江山地图目录运行 Node.js 24 启动教学版。浏览器打开 [地图](http://127.0.0.1:8790/) 后，点击工具栏里的「古诗词」。

    cd jiangshan-map
    node server/poetry.cjs

课堂可用两份模板。杜甫课例用路线排序和原句判断读懂设想中的归程，苏轼课例用黄州赤鼻矶与赤壁之战参考点理解「人道是」。也可以直达 [杜甫模板](http://127.0.0.1:8790/?poetry=dufu) 和 [苏轼模板](http://127.0.0.1:8790/?poetry=sushi)。

## 自定义作品

粘贴原文后点击「分析这首诗词」。年份使用带符号的公元年，例如 763。地点可在同一张地图中定位。教师视图可编改释义、题目、地点和来源，并保存到当前浏览器或导出 JSON。学生视图提供作答和提示，答对后展开解析。投屏视图用较大的原文和逐站地图按钮，可按需展开答案。

连接本地 Ollama 后启用逐句释义、意象、背景与练习的自动草稿。以下是 PowerShell 启动示例。模型需先下载并能在本机运行。

    ollama pull qwen2.5:3b
    $env:POETRY_MODEL = 'qwen2.5:3b'
    node server/poetry.cjs

默认请求本机 Ollama。也可在服务器进程中设定 POETRY_PROVIDER 为 openai-compatible，配置 POETRY_BASE_URL、POETRY_MODEL 和需要时使用的 POETRY_API_KEY。模型服务会收到用户填写的题目、作者、年代及原文。模型释义和背景为待校订草稿，地名表命中表示地图中存在该候选。没有编年依据时请保留「年代待核」。模型不可用时照常可查原文线索、使用模板和手动编课。

## 打包与检查

继承现有公开数据校验，生成目录须为空。静态版包括模板、地图、编辑和本地原文线索。启用模型分析时使用教学版启动命令。

    node scripts/build_seo_topics.js --html-only
    node server/poetry.cjs --stage _site-poetry
    node --test scripts/tests/poetry.test.cjs
    node scripts/tests/browser_poetry.cjs

静态包从现有地图目录生成，教学模块在构建产物中注册。开发服务器按请求从原地图首页加载教学模块。Windows 浏览器验收默认使用已安装的 Chrome，也可将浏览器可执行文件作为第二个命令的参数传入。
