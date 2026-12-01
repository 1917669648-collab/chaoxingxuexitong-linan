# chaoxingxuexitong-linan

基于 CodingAQ 的 chaoxing-auto-js，面向明确允许 AI 和自动化的超星学习通练习。支持读取题干与选项、使用 DeepSeek Flash 解题、自动勾选单选／多选／判断，以及填写填空／简答。脚本会核对页面的实际选择或编辑器内容。提交和暂存由使用者操作。

## 1. 准备环境

- 安装 Node.js 22 或更新版本，以及 Edge 或 Chrome。
- 从浏览器扩展商店安装 Tampermonkey（篡改猴）。在扩展详情打开「允许用户脚本」或 **Allow User Scripts**。若没有此开关，按 Tampermonkey 的提示启用浏览器要求的用户脚本权限。
- 准备自己的 [DeepSeek API Key](https://platform.deepseek.com/api_keys)。它与网页端的 DeepSeek 登录互相独立。

## 2. 安装脚本

使用 Git，或下载并解压 GitHub 的 **Code → Download ZIP**，然后在项目目录打开终端。

    git clone https://github.com/1917669648-collab/chaoxingxuexitong-linan.git
    cd chaoxingxuexitong-linan

运行安装与本地练习服务，保留这个终端。

    node acceptance/serve.cjs

在浏览器地址栏打开 `http://127.0.0.1:18765/chaoxing-exam-local.user.js`，在 Tampermonkey 确认页点「安装」或 **Install**。更新时先拉取新版源码，再重新打开同一地址并点「更新」或 **Update**。

## 3. 配置 DeepSeek

1. 先打开 [本地三题练习](http://127.0.0.1:18765/exam-ans/mooc2/exam/local-practice)，确认右侧出现「AI 答题」。
2. 点面板右上角齿轮。「Base URL」填 `https://api.deepseek.com`，「Model」填 `deepseek-flash`。
3. 在「API Key」填自己的 Key，然后点输入框外保存。
4. 从第一题点「自动答题」。页面下方会独立显示实际勾选状态，可核对单选 **B**、多选 **A/C**、判断 **错误**。

## 4. 在授权学习通练习中使用

打开授权的学习通练习或作业答题页面。进入「题目列表」选择目标题，再点「只答当前题」。核对页面中的实际选项或文本框内容。面板的通过计数表示写入与页面状态一致，答案准确性仍需人工核对。

- 「获取答案」仅显示结果，适合先核对题干和解法。
- 「自动答题」从当前题开始处理后续题目，会逐题调用 API。可用「停止答题」中止。
- 新打开或动态加载的页面若未发现题目，可在齿轮设置中点「重新提取题目」。
- 已适配学习通 `mooc1.chaoxing.com` 的部分考试预览与 `work/dowork` 作业路径。平台页面结构变化时，脚本可能需要适配。

### 公式和题图

另开一个终端启动本机取图服务。它监听本机环回地址 `127.0.0.1:18766`。

    node acceptance/image-relay.cjs

脚本优先读取页面文字及可提取的公式。仍含图片时，取题图并交给官方 `deepseek-flash`。支持部分学习通 CDN 图片地址。如果自动取图失败，保存一张仅包含当前题题干和全部图片选项的截图，点「导入题图」选中 PNG、JPEG、GIF 或 WebP，再点「只答当前题」。截图上限 2 MB，只用于所选择的题目。简答可以写入换行及数学符号，例如 →、−、²、√、π。

### 常见问题

| 现象 | 排查 |
| --- | --- |
| 本地安装页或练习页打不开 | 确认 `node acceptance/serve.cjs` 仍在运行，并使用 `127.0.0.1:18765`。 |
| 练习页有题但没有脚本面板 | 确认 Tampermonkey 已启用、允许运行用户脚本，并刷新页面。 |
| API 返回 401 | 在本机核对 Key 是否有效，并检查 Base URL 是否为官方接口。 |
| 图片下载返回 403、408 或超时 | 确认取图服务已启动。自动获取仍失败时，使用「导入题图」。 |
| 答案已出现，选项或编辑器仍未写入 | 检查题型和页面结构，先复核面板里的模型答案，再手动录入。 |

## 5. 数据与隐私

仓库源码没有预置 API Key。脚本将用户输入的 Key 保存在 Tampermonkey 的本地脚本存储中，并随请求发送给自己配置的 API 服务。设置面板的密码输入框会载入已保存的 Key。建议仅在自己的设备上配置，反馈问题时避免粘贴 Key、带认证参数的作业链接或私人截图。

使用答题功能时，相关题目文本和题图会发送给 API 服务。取图服务仅用于获取受支持的图片资源，不接收登录 Cookie 或 DeepSeek Key。说明中的 `127.0.0.1` 是通用本机环回地址。

## 6. 测试与项目来源

在 Windows Edge 上运行这些测试，不需要 API Key。测试中的模型响应和题目是自编模拟数据。

    node acceptance/test.cjs
    node acceptance/work-test.cjs
    node acceptance/work-test.cjs --local-relay
    node acceptance/work-test.cjs --ananas
    node acceptance/work-test.cjs --extension-fallback
    node acceptance/work-test.cjs --manual-image

- 本项目入口为 [chaoxing-exam-local.user.js](local/chaoxing-exam-local.user.js)。
- 上游为 [CodingAQ/chaoxing-auto-js](https://github.com/CodingAQ/chaoxing-auto-js) v1.0.0，基准提交 [856c2e6](https://github.com/CodingAQ/chaoxing-auto-js/commit/856c2e65fc52a727408d63b8790de9da9388f148)。保留[上游源码](chaoxing-exam.user.js)、作者版权及 [MIT 许可证](LICENSE)。
- 本地版新增功能与修正见[修改记录](CHANGELOG.md)。
