# 古人同题

移动端历史人物趣味测试。正式题库包含 24 道原创情境题、16 位历史人物、完整报告和 PNG 分享卡。

## 本地打开

需要 Node.js 24 或更新版本。

```powershell
npm install
npm run dev -- --port 5174
```

打开 [本地预览](http://127.0.0.1:5174/)，输入开发演示码 `GT2026`。草稿和最近一次完整报告存于当前浏览器。上一版草稿可沿用已有答案，上一版已完成的报告按原来的八题规则回看。

## 访问码管理

在本机打开 [发码后台](http://127.0.0.1:5174/admin/)。首次进入由管理者设置密码，之后使用该密码登录。按订单编号逐行发码，或按数量批量发码，每批最多 50 个。生成或补发时可以复制交付文案，其中包含访问码和答题链接。列表只显示脱敏码，丢失原码时可以补发。被停用的码和基于它签发的会话即时失效，已打开的网页在重新验证时会要求有效访问码。

开发和正式服务默认共用 `.local/quiz.sqlite`，可用 `GUREN_DB_PATH` 指向独立文件。浏览器保存的答案和报告不会写入该库。录入订单编号时使用订单号或内部编号即可。

## 部署到 Netlify

Netlify 版本通过 Git 导入部署。真实发码与验码使用 Netlify Functions 和 Netlify Database（PostgreSQL）。所需的构建配置和数据库迁移均在项目内，设置步骤见 [Netlify 上线说明](Netlify上线说明.md)。

```powershell
npm run check   # TypeScript 检查
npm test        # 评分回归与访问码服务测试
npm run build   # 生成 dist/
npm start       # 启动正式服务，默认 http://127.0.0.1:4173/
```

正式服务使用后台签发的访问码。对外发布时，由站点管理者配置最终 HTTPS 来源 `GUREN_ORIGIN`、管理员密码 `GUREN_ADMIN_PASSWORD`、持久化数据库路径 `GUREN_DB_PATH`，再通过 HTTPS 入口对外提供服务。可用 `GUREN_HOST` 与 `GUREN_PORT` 指定监听地址与端口。

### 公网部署示例

在云服务器上运行 `npm ci --include=dev` 和 `npm run build`。把域名解析到服务器公网地址，在服务器开放网站所需的 80、443 端口。用系统服务运行 `npm start`，将应用绑定在 `127.0.0.1:4173`。服务器上的 SQLite 数据目录需要应用服务有写权限。

```dotenv
GUREN_ORIGIN=https://quiz.example.com
GUREN_HOST=127.0.0.1
GUREN_PORT=4173
GUREN_DB_PATH=/var/lib/guren/quiz.sqlite
GUREN_TRUST_LOCAL_PROXY=1
```

把示例域名换成实际域名，通过服务环境另设 `GUREN_ADMIN_PASSWORD`。启用本机代理信任时，由同机 Caddy 覆盖访客 IP 标头，应用按访客限流。

```caddyfile
quiz.example.com {
    reverse_proxy 127.0.0.1:4173 {
        header_up X-Real-IP {remote_host}
    }
}
```

客户使用域名首页。发码人员使用同一域名下的 `/admin/`，登录后生成访问码并复制交付信息。首次上线可用新库。已有访问码需要继续使用时，用 SQLite 备份迁移完整数据库。

## 内容维护

原有八题、匹配和版本规则在 `src/quiz.ts`，新增题目和人物在 `src/questions-expanded.ts` 与 `src/figures-expanded.ts`。历史故事附原文链接，人物插画为艺术演绎。人物资料、史料索引和评分说明见 [资料库](资料库/README.md)。

## 交付验收

手机浏览器核对项、模拟验收结果和订单交付文案见 [第三里程碑验收](验收/第三里程碑.md)。
