# chaoxingxuexitong-linan

适用于明确允许使用 AI 和自动化的超星学习通练习。可读取题干和选项，调用 DeepSeek Flash 识图解题，勾选单选、多选和判断题，并填写填空与简答。支持「只答当前题」及手动导入当前题截图。请自行复核答案和提交。

## 安装

1. 安装并启用 Tampermonkey，确认浏览器允许扩展运行用户脚本。
2. 在仓库目录打开终端，运行 node acceptance/serve.cjs。访问本地安装地址 http://127.0.0.1:18765/chaoxing-exam-local.user.js 并安装。
3. 打开授权练习页，点击脚本齿轮。本地版默认 API 地址为 https://api.deepseek.com，模型为 deepseek-flash。在面板填写自己的 API Key，离开输入框保存。
4. 从题目列表选中目标题，点「只答当前题」，核对实际选择或编辑器内容。

## 公式图片

另开一个终端运行 node acceptance/image-relay.cjs。该服务只监听 127.0.0.1:18766，为支持的学习通图片地址获取原图。遇到无法自动取得的图片，可用「导入题图」选择截图后再答题。图片题需要官方 deepseek-flash 模型。

脚本在解题时将题目和需要识别的图片发送给配置的 API。Key 保存在 Tampermonkey 的脚本存储中，脚本设置面板打开时，网页上的密码输入框会载入该 Key。不要在问题反馈中粘贴 Key 或带凭据的链接。

## 本地验收

启动安装服务后，用浏览器打开 http://127.0.0.1:18765/exam-ans/mooc2/exam/local-practice 进行三题练习。项目中的无 Key 测试使用 Windows Edge 与模拟 API 响应。可在仓库目录运行以下命令。

    node acceptance/test.cjs
    node acceptance/work-test.cjs
    node acceptance/work-test.cjs --ananas
    node acceptance/work-test.cjs --manual-image

本地版入口为 [chaoxing-exam-local.user.js](local/chaoxing-exam-local.user.js)。

## 上游与许可

本项目基于 [CodingAQ/chaoxing-auto-js](https://github.com/CodingAQ/chaoxing-auto-js) 的 v1.0.0，原版入口为 [chaoxing-exam.user.js](chaoxing-exam.user.js)。保留上游提交历史、作者署名和 [MIT 许可证](LICENSE)。
