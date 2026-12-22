# 成长进行时 · Google 云同步版

日录日期和公开更新时间统一使用加州时间 `America/Los_Angeles`。下面的 Google 和 GitHub 按钮名按英文界面写。自己制作的作者页仍然显示中文。

## 一次性搭建 Google 作者区

如果已经看到 `Execution completed`，并拿到了以 `/exec` 结尾的 **Web app URL**，可以直接跳到下一节。

1. 在 [Google Apps Script](https://script.google.com/) 点 **New project**。打开左边 **Editor**，把包内的 `Code.gs` 粘贴到项目里的同名文件。用 **Files → + → Script** 建立 `Game`，粘贴 `Game.gs`。用 **Files → + → HTML** 建立 `Author`，粘贴 `Author.html`。文件编辑完点 **Save project**。
2. 在左边齿轮 **Project Settings** 勾选 **Show "appsscript.json" manifest file in editor**。回 **Editor**，打开 `appsscript.json`，用包里的同名文件替换内容，再点 **Save project**。
3. 在顶部函数下拉框选择 **initialize**，点 **Run**。第一次运行时，依次点 **Review permissions**、选择自己的 Google 账号、点 **Allow**。在 **Execution log** 看到 **Execution completed** 后，记下 `publicSheet` 链接和 `publicSheetId`。
4. 点 **Deploy → New deployment**。在 **Select type** 旁的齿轮选择 **Web app**。将 **Execute as** 设为 **Me**，将 **Who has access** 设为 **Only myself**。点 **Deploy**，复制 **Web app → URL** 下以 `/exec` 结尾的作者网址。只在 Google 页面登录或授权。

## 一次性搭建 GitHub Pages

### 1. 给网站读取公开汇总表的权限

打开执行日志里 **publicSheet** 对应的表格。点右上角 **Share**，在 **General access** 下选择 **Anyone with the link**，右侧角色选择 **Viewer**，再点 **Done**。另一张 **privateSheet** 保持 **Restricted**。

### 2. 启用 Google Sheets API 并创建浏览器密钥

1. 打开 Google Cloud Console 的 [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com)。顶部点 **Select a project** 或已有项目名，选择一个项目。如果还没有，点 **New Project**，填写 **Project name**，点 **Create**，然后切到这个项目。
2. 在 **Google Sheets API** 页面点 **Enable**。如果按钮已经显示 **Manage**，说明已启用。
3. 确认仍在同一个项目，打开 **APIs & Services → Credentials**，点 **Create credentials → API key**。 [Credentials](https://console.cloud.google.com/apis/credentials)
4. 在创建或编辑密钥的页面，将 **Application restrictions** 设为 **Websites**。在网站列表点 **Add**，填你的 GitHub Pages 域名，例如 `https://yourname.github.io/*`，将 `yourname` 换成自己的 GitHub 用户名。
5. 将 **API restrictions** 设为 **Restrict key**，选 **Google Sheets API**，然后点 **Save**。如果是新建时出现这个表单，底部可能显示 **Create**。如果密钥先生成了，再回 **Credentials → API Keys** 点密钥名称编辑。保存后复制浏览器 API key。

### 3. 填写网站配置

用文本编辑器打开 `github-pages/config.js`，只改引号中间的内容。

| 配置项 | 对应的值 |
|---|---|
| `publicSheetId` | **Execution log** 里的 `publicSheetId`，填 ID 那一串字符。 |
| `sheetsApiKey` | **Credentials → API Keys** 里刚建并限制过的浏览器密钥。 |
| `authorUrl` | **Web app → URL** 下以 `/exec` 结尾的私有作者网址。可以留空，继续用自己收藏的作者链接。 |

### 4. 推送到 GitHub

1. 在 **GitHub Desktop** 选择存放网站的仓库。打开 **Repository → Show in Explorer**（Windows）或 **Show in Finder**（Mac）。把 `github-pages/` **里面的文件**复制到仓库根目录，确保 `index.html`、`config.js` 和隐藏文件 `.nojekyll` 都在根目录。
2. 回到 GitHub Desktop，在 **Summary** 填写提交说明，点 **Commit to main**，再点 **Push origin**。刚建的本地仓库第一次会显示 **Publish repository**。
3. 如果还没启用 Pages，在 GitHub 网页的仓库里打开 **Settings → Pages**。在 **Build and deployment** 下，将 **Source** 设为 **Deploy from a branch**，在 **Branch** 选 `main` 和 `/(root)`，点 **Save**。发布后用 **Visit site** 打开网站。

这一版从公开汇总表实时读取。用包内的空 `public.json` 替换旧站点遗留的同名文件，以清空旧公开数据文件的当前版本。以前公开推送过的明细可能仍在提交历史里。仓库的发布目录只放 `github-pages/` 的内容，Apps Script 源文件和私人备份留在仓库之外。

## 第一次试用

1. 打开你收藏的 **Web app URL**。作者页面里的按钮是中文。先选加州日期，点 **确认日期**，再用 **上传 JSON** 选择文件，或粘贴后点 **预览导入**。同一个日期的日录和计划分开判断是否覆盖。
2. 点 **保存并更新公开汇总**。看到 **公开汇总已更新** 后，在 Chrome 点 **⋮ → New Incognito window**，打开 GitHub Pages 网站验证。访客只看到境界、经验、分类时长和更新时间。页面打开时会读取汇总，保持打开时每分钟会刷新一次。
3. 如果显示日录已经保存但公开更新未完成，在作者页点 **重试更新公开页**。如果你刚更改了公开汇总表的共享，可以先在作者页点同一个按钮。
4. 要迁移之前的本机存档，在旧版作者区点 **下载全部记录 JSON**，把这个文件作为第一批导入新作者区。确认后保留原记录日期、标题和内容。首次导入可读取备份里的修为进度。
